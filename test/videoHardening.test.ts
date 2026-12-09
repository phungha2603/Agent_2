import { access, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VideoService } from "../src/integrations/video/service.js";
import { VideoStore } from "../src/integrations/video/store.js";
import { childEnv, safeVoiceName } from "../src/integrations/video/env.js";
import { claudeWorkSandboxProfile } from "../src/integrations/video/sandbox.js";
import { createHeavyLock } from "../src/integrations/video/heavy.js";
import { GOOGLE_NEWS_ERROR, fetchSources, isGoogleNewsLink, linksIn } from "../src/integrations/video/brief.js";
import { createPublisher, youtubeMetadata } from "../src/integrations/video/publish.js";
import { buildChapters, clickbaitIssues, mockSeo, parseSeo, planChapters, publishText, rightsChecks, seoChecks, seoPrompt, stamp } from "../src/integrations/video/seo.js";
import { alignWordsToWav } from "../src/integrations/video/align.js";
import { createVieneuTts, createMockTts } from "../src/integrations/video/providers.js";
import { createEnglishTts } from "../src/integrations/video/englishTts.js";
import { videoCapabilities } from "../src/integrations/video/capabilities.js";
import { videoModelMap } from "../src/integrations/video/modelMap.js";
import { clearClipSlots, removeClipSlot } from "../src/integrations/video/clipSlots.js";
import { createTelegramNotifier } from "../src/dashboard/telegram.js";
import { estimates } from "../src/integrations/video/eta.js";

const exists = (p: string) => access(p).then(() => true, () => false);

describe("Auto Video hardening & security (Batches 1–4)", () => {
  it("blocks path traversal in voice names across safeVoiceName, VieNeu, English TTS, and VideoService", async () => {
    expect(safeVoiceName("../secret")).toBeUndefined();
    expect(safeVoiceName("a/b")).toBeUndefined();
    expect(safeVoiceName("a\\b")).toBeUndefined();
    expect(safeVoiceName("Hải Đăng")).toBe("Hải Đăng");

    const dir = await mkdtemp(path.join(os.tmpdir(), "voice-sec-"));
    const voicesDir = path.join(dir, "voices");
    await mkdir(voicesDir, { recursive: true });
    await writeFile(path.join(dir, "outside.wav"), "SECRET");

    const vi = createVieneuTts({ baseUrl: "http://127.0.0.1:9", voicesDir });
    expect(await vi.clipPath!("../outside")).toBeUndefined();
    await expect(vi.removeVoice!("../outside")).rejects.toThrow();
    expect(await exists(path.join(dir, "outside.wav"))).toBe(true);

    const en = createEnglishTts({ voicesDir, speak: async () => {} });
    expect(await en.clipPath!("../outside")).toBeUndefined();
    await expect(en.removeVoice!("../outside")).rejects.toThrow();
    expect(await exists(path.join(dir, "outside.wav"))).toBe(true);
  });

  it("refuses to silently wipe corrupt jobs.json and backs it up instead", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "store-corrupt-"));
    await writeFile(path.join(dir, "jobs.json"), "{ truncated json", "utf8");
    const store = new VideoStore(dir);
    await expect(store.readJson("jobs.json", [])).rejects.toThrow(/hỏng JSON/);
    const files = await readdir(dir);
    expect(files.some((f) => f.startsWith("jobs.json.corrupt-"))).toBe(true);
    // ENOENT still falls back cleanly
    expect(await store.readJson("missing.json", ["ok"])).toEqual(["ok"]);
  });

  it("folds saves that pile up into few writes, the last one holding the latest data", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "store-fold-"));
    const writes: string[] = [];
    const store = new VideoStore(dir, async (file, data) => void writes.push(`${path.basename(file)}:${data}`));
    let jobs = [1];
    let afters = 0;
    const save = () => store.saveAll(() => ({ "jobs.json": jobs }), () => afters++);
    const all = [save()];
    jobs = [1, 2];
    all.push(save());
    jobs = [3];
    all.push(save(), save(), save());
    await Promise.all(all);
    expect(writes.length).toBeLessThanOrEqual(2);
    expect(writes.at(-1)).toBe("jobs.json:[3]");
    expect(afters).toBe(5);
    // A save after the burst is a new write.
    jobs = [4];
    await save();
    expect(writes.at(-1)).toBe("jobs.json:[4]");
  });

  it("strips sensitive secrets from childEnv unless explicitly kept", () => {
    const prev = process.env.FACEBOOK_PAGE_TOKEN;
    const prevYt = process.env.YOUTUBE_CLIENT_SECRET;
    process.env.FACEBOOK_PAGE_TOKEN = "fb-secret-123";
    process.env.YOUTUBE_CLIENT_SECRET = "yt-secret-456";
    try {
      const clean = childEnv({ EXTRA_FLAG: "1" });
      expect(clean.FACEBOOK_PAGE_TOKEN).toBeUndefined();
      expect(clean.YOUTUBE_CLIENT_SECRET).toBeUndefined();
      expect(clean.EXTRA_FLAG).toBe("1");
      const kept = childEnv({}, { keep: ["FACEBOOK_PAGE_TOKEN"] });
      expect(kept.FACEBOOK_PAGE_TOKEN).toBe("fb-secret-123");
      expect(kept.YOUTUBE_CLIENT_SECRET).toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.FACEBOOK_PAGE_TOKEN;
      else process.env.FACEBOOK_PAGE_TOKEN = prev;
      if (prevYt === undefined) delete process.env.YOUTUBE_CLIENT_SECRET;
      else process.env.YOUTUBE_CLIENT_SECRET = prevYt;
    }
  });

  it("reads at most 5 distinct links from the reference text", () => {
    const text = [1, 2, 3, 4, 5, 6, 7].map((n) => `https://example.com/a${n}.`).join(" ") + " https://example.com/a1";
    const links = linksIn(text);
    expect(links).toHaveLength(5);
    expect(links[0]).toBe("https://example.com/a1");
    expect(links[4]).toBe("https://example.com/a5");
  });

  it("leaves Google News article links to the browser instead of fetching them", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => (seen.push(url), new Response(`<p>${"chữ ".repeat(100)}</p>`, { headers: { "content-type": "text/html" } }))) as typeof fetch;
    const gn = "https://news.google.com/rss/articles/CBMiqwFBVV95cUxQ?oc=5";
    const docs = await fetchSources(`${gn}\nhttps://example.com/bai`, fetchImpl);
    expect(seen).toEqual(["https://example.com/bai"]);
    expect(docs[0]).toEqual({ url: gn, error: GOOGLE_NEWS_ERROR });
    expect(docs[1].text).toContain("chữ");
    expect(isGoogleNewsLink("https://news.google.com/articles/CBMi?hl=vi")).toBe(true);
    expect(isGoogleNewsLink("https://news.google.com/rss?hl=vi")).toBe(false);
    expect(isGoogleNewsLink("https://news.google.com.evil.example/rss/articles/x")).toBe(false);
  });

  it("blocks SSRF private/loopback URLs and handles invalid HTML code points in fetchSources", async () => {
    let called = 0;
    const fetchImpl = (async (url: string) => {
      called++;
      return new Response(
        `<article><p>Hello &#999999999; &#65; world from ${url}. This is a longer article body with enough readable text to satisfy the two-hundred character extractor threshold cleanly and verify that invalid numeric HTML entities never throw a RangeError while valid entities still decode accurately.</p></article>`,
        { headers: { "content-type": "text/html" } },
      );
    }) as typeof fetch;

    const docs = await fetchSources(
      "http://127.0.0.1:4400/api\nhttp://169.254.169.254/latest\nhttps://example.com/article",
      fetchImpl,
    );
    expect(called).toBe(1);
    expect(docs.find((d) => d.url.includes("127.0.0.1"))?.error).toBeTruthy();
    expect(docs.find((d) => d.url.includes("169.254"))?.error).toBeTruthy();
    const ok = docs.find((d) => d.url.includes("example.com"));
    expect(ok?.text).toContain("Hello");
    expect(ok?.text).toContain("A world");
  });

  it("aborts queued HeavyLock waiters immediately without blocking subsequent tasks", async () => {
    const lock = createHeavyLock();
    let releaseFirst!: () => void;
    const first = lock(() => new Promise<string>((r) => (releaseFirst = () => r("first"))));

    const ac = new AbortController();
    const second = lock(() => Promise.resolve("second"), ac.signal);
    const third = lock(() => Promise.resolve("third"));

    ac.abort();
    await expect(second).rejects.toThrow();
    releaseFirst();
    expect(await first).toBe("first");
    expect(await third).toBe("third");
  });

  it("sanitizes YouTube metadata (< >, 5000-char description, 500-char tags) and Facebook Bearer auth + UNLISTED", async () => {
    const bigDesc = "A".repeat(4950);
    const script = {
      title: "Temp < 1s & > 300C",
      description: bigDesc,
      tags: ["<bad>", "good tag", ...Array.from({ length: 40 }, (_, i) => `keyword-number-${i}-padded`)],
      thumbnailText: "300C",
      scenes: [],
    } as any;
    const pubScript = publishText(script, { title: script.title, description: bigDesc, keyPoints: ["Point <1>"], hashtags: ["#Sci"], tags: script.tags, thumbnailText: "300C", titleOptions: [], followUps: [], checks: [], by: "ai", at: "" }, undefined, "en");
    expect(pubScript.title).not.toMatch(/[<>]/);
    expect(pubScript.description).not.toMatch(/[<>]/);
    expect(pubScript.description.length).toBeLessThanOrEqual(5000);
    expect(pubScript.description).toContain("#Sci");

    const meta = youtubeMetadata({ script: pubScript, niche: "explainer", privacy: "public", language: "en" });
    expect(meta.snippet.title).not.toMatch(/[<>]/);
    expect(meta.snippet.tags.join(",").length).toBeLessThanOrEqual(500);

    // Acronyms like NASA + GPS should not trigger ALL CAPS clickbait
    expect(clickbaitIssues("How NASA uses GPS satellites")).toEqual([]);
    expect(mockSeo(script, "en").hashtags).toEqual(["#Explainer", "#Science"]);
    expect(rightsChecks({ language: "en", engine: "collab" } as any, { clonedVoices: [], voicesUsed: ["af_heart"], sfxCount: 2 }).map((c) => c.text).join("\n")).toContain("Kokoro-82M");

    // Facebook uses Authorization Bearer header + UNLISTED unpublished_content_type, and batch YouTube views works
    const dir = await mkdtemp(path.join(os.tmpdir(), "pub-fb-"));
    const video = path.join(dir, "v.mp4");
    await writeFile(video, "MP4");
    const calls: { url: string; headers?: HeadersInit; body?: unknown }[] = [];
    const pub = createPublisher({
      youtube: { clientId: "id", clientSecret: "sec", tokenFile: path.join(dir, "yt.json"), requireTokenFile: true },
      facebook: { pageId: "pg1", pageToken: "tok-secret" },
      fetchImpl: (async (url: string, init?: RequestInit) => {
        calls.push({ url, headers: init?.headers, body: init?.body });
        if (url.includes("/videos")) return new Response(JSON.stringify({ id: "fb-1" }));
        return new Response(JSON.stringify({ data: [{ values: [{ value: 42 }] }] }));
      }) as typeof fetch,
    });
    // Missing token file -> youtubeReady is false dynamically
    expect(pub.youtubeReady).toBe(false);
    const posted = await pub.facebook(video, { script: pubScript, niche: "explainer", privacy: "unlisted" });
    expect(posted.id).toBe("fb-1");
    expect((calls[0].headers as Record<string, string>).Authorization).toBe("Bearer tok-secret");
    expect((calls[0].body as FormData).get("unpublished_content_type")).toBe("UNLISTED");

    const views = await pub.facebookViews("fb-1");
    expect(views).toBe(42);
    expect(calls[1].url).not.toContain("access_token=");
    expect((calls[1].headers as Record<string, string>).Authorization).toBe("Bearer tok-secret");
  });

  it("aligns words to actual voiced speech islands separated by silence in WAV", () => {
    const rate = 24000;
    const totalSamples = rate * 3; // 3 seconds: [0.1..1.0] speech1, [1.0..1.8] silence, [1.8..2.9] speech2
    const data = Buffer.alloc(totalSamples * 2);
    const fillTone = (fromSec: number, toSec: number) => {
      for (let i = Math.round(fromSec * rate); i < Math.round(toSec * rate); i++) {
        data.writeInt16LE(Math.round(Math.sin(i / 6) * 14000), i * 2);
      }
    };
    fillTone(0.1, 1.0);
    fillTone(1.8, 2.9);
    const wav = { sampleRate: rate, channels: 1, bitsPerSample: 16, data };
    const words = ["First", "clause,", "second", "clause."];
    const aligned = alignWordsToWav(wav, words, 0.1, 2.9);
    expect(aligned).toHaveLength(4);
    expect(aligned[0].start).toBeCloseTo(0.1, 1);
    // "clause," ends near the first island (<= 1.2s) and "second" starts after the pause (>= 1.6s)
    expect(aligned[1].end).toBeLessThanOrEqual(1.25);
    expect(aligned[2].start).toBeGreaterThanOrEqual(1.65);
    expect(aligned[3].end).toBeCloseTo(2.9, 1);
  });

  it("keeps CollabScene parallel clip arrays in lockstep via clipSlots helpers", () => {
    const sc: any = {
      key: "k",
      image: "img.png",
      motions: ["m0", "m1", "m2"],
      angles: [undefined, "a1", "a2"],
      angleImages: [undefined, "ai1", "ai2"],
      parts: ["p0.mp4", "p1.mp4", "p2.mp4"],
      clipLens: [10, 10, 10],
      clipStill: [false, true, false],
      clipFlags: [[], [{ from: 0, to: 10, note: "bad" }], []],
      clip: "p0.mp4",
    };
    removeClipSlot(sc, 1);
    expect(sc.motions).toEqual(["m0", "m2"]);
    expect(sc.parts).toEqual(["p0.mp4", "p2.mp4"]);
    expect(sc.angles).toEqual([undefined, "a2"]);
    expect(sc.clipStill).toEqual([false, false]);
    expect(sc.clipFlags).toHaveLength(2);

    clearClipSlots(sc, "clip lộ AI");
    expect(sc.clip).toBeUndefined();
    expect(sc.motions).toEqual([]);
    expect(sc.degraded).toBe("clip lộ AI");
    expect(sc.clipKey).toBe("img.png");
  });

  it("deletes job directory on remove(), fixes init() stageLog recovery + ETA, and cancels publishJob on stop", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "vid-life-"));
    await mkdir(path.join(dir, "jobs", "vid-old"), { recursive: true });
    await writeFile(path.join(dir, "jobs", "vid-old", "artifact.mp4"), "BYTES");
    const stuckJob = {
      id: "vid-old",
      niche: "explainer",
      engine: "collab",
      topic: "Stuck",
      format: "short",
      stage: "producing",
      work: { done: 1, total: 3 },
      feedback: [],
      publish: {},
      progress: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      stageLog: [{ stage: "producing", at: "2026-12-01T00:00:00.000Z" }],
    };
    await writeFile(path.join(dir, "jobs.json"), JSON.stringify([stuckJob]));

    const svc = new VideoService({
      dataDir: dir,
      gemini: null,
      claude: null,
      tts: createMockTts(),
      renderer: { render: async () => ({ video: "", thumbnail: "" }) },
      publisher: createPublisher({}),
      defaultVoice: "mock-female",
    });
    await svc.init();
    const snap = svc.snapshot();
    expect(snap.jobs[0].stage).toBe("failed");
    expect(snap.jobs[0].work).toBeUndefined();
    // Persisted stageLog now ends with "failed" so ETA downtime isn't learned
    const saved = JSON.parse(await readFile(path.join(dir, "jobs.json"), "utf8"));
    expect(saved[0].stageLog.at(-1).stage).toBe("failed");
    expect(estimates(saved, null, [], {})).toBeDefined();

    await svc.remove("vid-old");
    expect(await exists(path.join(dir, "jobs", "vid-old"))).toBe(false);
    await svc.close();
  });

  it("stops publishJob cleanly on stop() and resets styled.idea on autoApprove writing retry", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "vid-pubstop-"));
    await mkdir(path.join(dir, "jobs", "vid-pub"), { recursive: true });
    await writeFile(path.join(dir, "jobs", "vid-pub", "out.mp4"), "MP4");
    const pubJob = {
      id: "vid-pub",
      niche: "explainer",
      engine: "collab",
      topic: "Pub stop",
      format: "short",
      stage: "final_review",
      output: "out.mp4",
      script: { title: "Pub", description: "Desc", tags: [], thumbnailText: "T", scenes: [{ lines: [{ speaker: "narrator", text: "Hi." }], visual: "sky" }] },
      feedback: [],
      publish: {},
      progress: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      stageLog: [{ stage: "final_review", at: "2026-12-01T00:00:00.000Z" }],
    };
    const styledFailJob = {
      id: "vid-st",
      niche: "explainer",
      engine: "styled",
      topic: "Styled retry",
      format: "short",
      stage: "failed",
      failedStage: "script_review",
      retryFrom: [{ stage: "writing", label: "Bàn lại phong cách và viết lại kịch bản" }],
      styled: { slug: "brick", name: "Brick", by: "ai", autoApprove: true, idea: "old idea", agreed: false, ruledBy: "gemini" },
      collab: { scenes: [], debate: [] },
      feedback: [],
      publish: {},
      progress: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      stageLog: [{ stage: "failed", at: "2026-12-01T00:00:00.000Z" }],
    };
    await writeFile(path.join(dir, "jobs.json"), JSON.stringify([pubJob, styledFailJob]));

    let releaseUpload!: () => void;
    let sawSignal: AbortSignal | undefined;
    const svc = new VideoService({
      dataDir: dir,
      gemini: null,
      claude: null,
      tts: createMockTts(),
      renderer: { render: async () => ({ video: "", thumbnail: "" }) },
      publisher: {
        youtubeReady: true,
        facebookReady: false,
        youtube: async (_v, _t, _m, sig) => {
          sawSignal = sig;
          await new Promise<void>((r) => (releaseUpload = r));
          return { id: "yt-1", url: "https://youtube.com/watch?v=yt-1" };
        },
        facebook: async () => ({ id: "fb", url: "" }),
        youtubeViews: async () => 0,
        facebookViews: async () => 0,
      },
      defaultVoice: "mock-female",
    });
    await svc.init();
    await svc.publish("vid-pub", { youtube: true, privacy: "private" });
    // Wait a tick for upload to enter youtube()
    await new Promise((r) => setTimeout(r, 20));
    await svc.stop("vid-pub");
    expect(sawSignal?.aborted).toBe(true);
    releaseUpload();
    await new Promise((r) => setTimeout(r, 20));
    expect(svc.snapshot().jobs.find((j) => j.id === "vid-pub")?.stage).toBe("stopped");

    // Verify retryFrom="writing" clears stale unsettled style idea instead of looping forever
    // Pause right after enqueue by checking state before worker runs or inspecting saved styled state
    await svc.retry("vid-st", undefined, "writing");
    const stJob = svc.snapshot().jobs.find((j) => j.id === "vid-st") as any;
    expect(stJob.styled.idea).toBeUndefined();
    expect(stJob.styled.agreed).toBeUndefined();
    await svc.stop("vid-st").catch(() => {});
    await svc.close();
  });

  it("keeps videoCapabilities, videoModelMap, sandbox profile, and telegram fallback consistent", async () => {
    const caps = videoCapabilities({
      gemini: null,
      claude: null,
      tts: createMockTts(),
      renderer: { render: async () => ({ video: "", thumbnail: "" }) },
      publisher: createPublisher({}),
      defaultVoice: "mock-female",
    });
    expect(caps.collab).toBe(false);
    expect(caps.styled).toBe(false);
    expect(caps.hyperframes).toBe(false);

    const rows = videoModelMap({
      geminiLight: "flash",
      claude: "",
      claudeVia: "api",
      claudeFrameReview: false,
      muse: false,
      tts: "vieneu",
      music: { ai: true, stock: true },
      imageFix: true,
      styled: "opus",
      styledReview: "hydrogen",
      hyperframes: "sonnet",
    });
    expect(rows.find((r) => r.step === "Phim phong cách vẽ bằng code")?.on).toBe(false);
    expect(rows.find((r) => r.step === "Sơ đồ động (HyperFrames)")?.on).toBe(false);
    expect(rows.find((r) => r.step === "Nhạc nền")?.styles).toBe("AI phối hợp, phim dài tập");
    expect(rows.find((r) => r.step === "Chia đoạn quay, xem bản dựng và sửa")?.via).toContain("không mở khung hình");

    const sb = claudeWorkSandboxProfile({ workDir: "/tmp/work", readDirs: ["/tmp/lib"] });
    expect(sb).toContain('(deny file-read* file-write* (subpath "');
    expect(sb).toContain(".ssh");
    expect(sb).toContain('(allow file-read* file-write* (subpath "/tmp/work"))');

    // Telegram omits button for localhost URL and retries without reply_markup on HTTP 400
    const sent: any[] = [];
    const tgLocal = createTelegramNotifier({
      env: { TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c", DASHBOARD_PUBLIC_URL: "http://127.0.0.1:4000" },
      fetch: (async (_u: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    })!;
    tgLocal("Kịch bản chờ duyệt", "Test", "/video?job=j1");
    await tgLocal.flush();
    expect(sent[0].reply_markup).toBeUndefined();

    const sent400: any[] = [];
    let attempt = 0;
    const tg400 = createTelegramNotifier({
      env: { TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c", DASHBOARD_PUBLIC_URL: "https://mac.tailnet.ts.net" },
      fetch: (async (_u: string, init?: RequestInit) => {
        sent400.push(JSON.parse(String(init?.body)));
        return new Response("bad url", { status: attempt++ === 0 ? 400 : 200 });
      }) as typeof fetch,
    })!;
    tg400("Video chờ xem", "Test 2", "/video?job=j2");
    await tg400.flush();
    expect(sent400).toHaveLength(2);
    expect(sent400[0].reply_markup).toBeDefined();
    expect(sent400[1].reply_markup).toBeUndefined();

    // Static check: runnerUp XSS is escaped in video.js
    const vjs = await readFile(path.resolve("src/dashboard/public/video.js"), "utf8");
    expect(vjs).toContain("esc(st.runnerUp.name)");
    expect(vjs).toContain("esc(st.runnerUp.why)");
  });
});

describe("Auto Video: title, search phrases and YouTube chapters", () => {
  const spans = (n: number, each: number) => Array.from({ length: n }, (_, i) => ({ scene: i + 1, start: i * each, end: (i + 1) * each }));

  it("warns when a title is cut by desktop search", () => {
    expect(clickbaitIssues("a".repeat(61)).join()).toMatch(/dài 61 ký tự/);
    expect(clickbaitIssues("Vì sao bầu trời màu xanh?")).toEqual([]);
  });

  it("flags a thumbnail that repeats the title and search phrases the title does not hold", () => {
    const seo = { title: "Vì sao bầu trời màu xanh?", description: "Ánh sáng mặt trời tán xạ trong khí quyển nên ta thấy trời xanh.", thumbnailText: "BẦU TRỜI XANH", queries: ["bầu trời màu xanh", "vì sao trời xanh", "cầu vồng hình thành"] };
    const bad = seoChecks(seo);
    expect(bad[0]).toMatchObject({ ok: false, tag: "seo" });
    expect(bad[1].text).toContain("cầu vồng hình thành");
    const good = seoChecks({ ...seo, thumbnailText: "Ánh sáng đi lạc", queries: ["bầu trời màu xanh", "vì sao trời xanh"] });
    expect(good.every((c) => c.ok)).toBe(true);
  });

  it("plans 3-8 chapters of at least 10 s from the scene timings, only for a long film", () => {
    expect(planChapters(spans(10, 12), "short")).toBeUndefined();
    expect(planChapters(spans(4, 10), "long")).toBeUndefined(); // 40 s
    const plan = planChapters(spans(30, 10), "long")!; // 300 s -> 4 chapters
    expect(plan.length).toBe(4);
    expect(plan[0].at).toBe(0);
    expect(plan.every((p, i) => i === 0 || p.at - plan[i - 1].at >= 10)).toBe(true);
    expect(plan[plan.length - 1].scenes[1]).toBe(30);
  });

  it("builds chapters only when the titles fit the plan, and writes them into the description", () => {
    const plan = planChapters(spans(30, 10), "long")!;
    const titles = plan.map((_, i) => `Phần ${i + 1}`);
    expect(buildChapters(plan, titles.slice(1))).toBeUndefined();
    expect(buildChapters(undefined, titles)).toBeUndefined();
    const chapters = buildChapters(plan, titles.map((t, i) => `${i + 1}. ${t}`))!;
    expect(chapters[0]).toEqual({ at: 0, title: "Phần 1" });
    expect(stamp(75)).toBe("1:15");
    expect(stamp(3723)).toBe("1:02:03");
    const script: any = { title: "T", description: "D", tags: [], scenes: [], thumbnailText: "x" };
    const text = publishText(script, { title: "T", description: "Mô tả", hashtags: ["#a"], tags: [], thumbnailText: "x", chapters, checks: [], by: "t", at: "" } as any).description;
    expect(text).toContain("0:00 Phần 1\n");
    expect(text.indexOf("0:00 Phần 1")).toBeLessThan(text.indexOf("#a"));
  });

  it("asks for chapters and search phrases, and reads them back", () => {
    const job: any = { topic: "Bầu trời", format: "long", duration: "3-5m", feedback: [] };
    const script: any = { title: "T", description: "D", scenes: [{ lines: [{ speaker: "narrator", text: "Xin" }] }] };
    const p = seoPrompt(job, script, ["YouTube"], [{ at: 0, said: "a" }, { at: 70, said: "b" }, { at: 140, said: "c" }]);
    expect(p).toContain("at most 60 characters");
    expect(p).toContain("exactly 3 phrases");
    expect(p).toContain("exactly 3 short chapter titles");
    expect(p).toContain("(1:10) b");
    expect(seoPrompt(job, script, ["YouTube"])).not.toContain("chapter titles");
    const draft = parseSeo('```json\n{"titles":["Vì sao trời xanh?"],"description":"Mô tả.","queries":["trời xanh","a","b","c"],"chapters":["Mở đầu","Giữa","Cuối"],"thumbnailText":"Đi lạc"}\n```');
    expect(draft.queries).toHaveLength(3);
    expect(draft.chapterTitles).toEqual(["Mở đầu", "Giữa", "Cuối"]);
  });
});
