import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { captionChunks, concatPcm, encodeWav, parseWav, solidPng, wavDurationSec } from "../src/integrations/video/media.js";
import { createMockTts, createVieneuTts } from "../src/integrations/video/providers.js";
import { createPublisher, saveYoutubeToken, youtubeMetadata, type Publisher } from "../src/integrations/video/publish.js";
import type { Renderer } from "../src/integrations/video/render.js";
import { extractJson, parseScript } from "../src/integrations/video/script.js";
import { VideoService, type VideoDeps } from "../src/integrations/video/service.js";
import type { Agent } from "../src/types.js";

const pcm = (seconds: number) => ({ sampleRate: 24000, channels: 1, bitsPerSample: 16, data: Buffer.alloc(Math.round(seconds * 24000) * 2) });

describe("video media helpers", () => {
  it("round-trips a WAV and reads its duration", () => {
    const back = parseWav(encodeWav(pcm(1.5)));
    expect(back.sampleRate).toBe(24000);
    expect(wavDurationSec(back)).toBeCloseTo(1.5, 5);
  });

  it("joins clips with a gap and reports where each starts", () => {
    const { pcm: joined, starts } = concatPcm([pcm(1), pcm(2)], 0.5);
    expect(starts).toEqual([0, 1.5]);
    expect(wavDurationSec(joined)).toBeCloseTo(3.5, 5);
  });

  it("refuses to join clips of different formats", () => {
    expect(() => concatPcm([pcm(1), { ...pcm(1), sampleRate: 16000 }], 0.2)).toThrow(/different formats/);
  });

  it("splits a line into caption chunks that cover its duration exactly", () => {
    const chunks = captionChunks("Một hai ba bốn năm sáu bảy tám chín mười, mười một mười hai.", 2, 4, 5);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].start).toBe(2);
    expect(chunks.at(-1)!.end).toBeCloseTo(6, 2);
    for (const c of chunks) expect(c.text.split(" ").length).toBeLessThanOrEqual(5);
  });

  it("writes a valid PNG", () => {
    const png = solidPng(4, 2, [10, 20, 30]);
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(4);
  });
});

const goodScript = {
  title: "Vì sao trời xanh",
  description: "Mô tả.\n#khoahoc",
  tags: ["khoa học"],
  thumbnailText: "Bầu trời",
  scenes: [{ lines: [{ speaker: "narrator", text: "Câu mở đầu." }], visual: "blue sky" }],
};

describe("video script parsing", () => {
  it("reads a fenced JSON block", () => {
    expect(extractJson("Here:\n```json\n{\"a\":1}\n```")).toEqual({ a: 1 });
  });

  it("accepts a valid script and fills defaults", () => {
    const s = parseScript("```json\n" + JSON.stringify({ ...goodScript, thumbnailText: "" }) + "\n```");
    expect(s.scenes[0].lines[0].speaker).toBe("narrator");
    expect(s.thumbnailText).toBe("Vì sao trời xanh");
  });

  it("rejects a speaker who is not in the series bible", () => {
    const bad = { ...goodScript, scenes: [{ lines: [{ speaker: "Hùng", text: "Xin chào" }], visual: "x" }] };
    expect(() => parseScript(JSON.stringify(bad), ["Minh"])).toThrow(/unknown speaker "Hùng"/);
  });

  it("rejects a scene without a picture", () => {
    expect(() => parseScript(JSON.stringify({ ...goodScript, scenes: [{ lines: [{ text: "a" }] }] }))).toThrow(/no "visual"/);
  });
});

function fakeRenderer(): Renderer & { calls: number } {
  const r = {
    calls: 0,
    async render(jobDir: string) {
      r.calls++;
      await writeFile(path.join(jobDir, "final.mp4"), "mp4");
      await writeFile(path.join(jobDir, "thumbnail.png"), "png");
      return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
    },
  };
  return r;
}

function fakePublisher(opts: { failFacebook?: boolean } = {}): Publisher & { sent: string[] } {
  const p = {
    sent: [] as string[],
    youtubeReady: true,
    facebookReady: true,
    failFacebook: opts.failFacebook ?? false,
    async youtube() {
      p.sent.push("youtube");
      return { id: "yt1", url: "https://www.youtube.com/watch?v=yt1" };
    },
    async facebook() {
      p.sent.push("facebook");
      if (p.failFacebook) throw new Error("Facebook từ chối");
      return { id: "fb1", url: "https://www.facebook.com/p/videos/fb1" };
    },
    async youtubeViews() {
      return 42;
    },
    async facebookViews() {
      return 7;
    },
  };
  return p;
}

async function service(over: Partial<VideoDeps> = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "video-"));
  const deps: VideoDeps = {
    dataDir,
    gemini: null,
    claude: null,
    tts: createMockTts(),
    renderer: fakeRenderer(),
    publisher: fakePublisher(),
    defaultVoice: "mock-female",
    ...over,
  };
  const svc = new VideoService(deps);
  await svc.init();
  return { svc, deps, dataDir };
}

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(cond()).toBe(true);
};

/**
 * Fake Claude, Gemini and Muse for the collab engine, answering by the prompt's first word.
 * `answer` takes a prompt first (return undefined to fall through); `failMedia` makes a Muse request fail.
 */
function collabAgents(
  opt: { long?: boolean; review?: string; rejectAll?: boolean; approveAfter?: number; script?: object; answer?: (who: "claude" | "gemini", prompt: string) => string | undefined; failMedia?: (prompt: string) => boolean } = {},
) {
  const models: Record<string, Set<string | undefined>> = { claude: new Set(), gemini: new Set() };
  const claudeOpts: any[] = [];
  // ~16 s with the mock voice (14 characters a second): two Muse clips.
  const longLine = "Ánh sáng mặt trời đi qua khí quyển, gặp các phân tử khí rất nhỏ, và ánh sáng xanh có bước sóng ngắn bị tán xạ mạnh hơn nhiều lần so với ánh sáng đỏ, nên khắp bầu trời đều sáng lên một màu xanh dịu.";
  let critiques = 0;
  let reviews = 0;
  const prompts: string[] = [];
  const script = {
    title: "Vì sao trời xanh",
    description: "Mô tả.\n#khoahoc",
    tags: ["khoa học"],
    thumbnailText: "Trời xanh",
    scenes: [1, 2, 3].map((n) => ({ lines: [{ speaker: "narrator", text: n === 3 && opt.long ? longLine : `Câu đọc của cảnh ${n}.` }], visual: `sky picture ${n}` })),
    ...opt.script,
  };
  const claude: Agent = {
    role: "claude",
    async send(prompt, _c, o) {
      prompts.push(prompt);
      models.claude.add(o?.model);
      const custom = opt.answer?.("claude", prompt);
      if (custom !== undefined) return { role: "claude", content: custom};
      if (prompt.startsWith("RESEARCH REVISION:")) return { role: "claude", content: "PHẢN HỒI: 1. Nhận — thêm số liệu\n=== BẢN NGHIÊN CỨU ===\nbản nghiên cứu v2" };
      if (prompt.startsWith("RESEARCH:")) return { role: "claude", content: "bản nghiên cứu v1" };
      if (prompt.startsWith("SCRIPT REVIEW:")) {
        const n = ++reviews;
        const reject = opt.approveAfter !== undefined ? n <= opt.approveAfter : n === 1 || opt.rejectAll;
        return { role: "claude", content: reject ? "1. Câu mở chưa đủ mạnh\n2. Cảnh 3: thêm chữ 'hiện đại'\nVERDICT: REJECT" : "VERDICT: APPROVE" };
      }
      if (prompt.startsWith("SCRIPT POLISH:")) return { role: "claude", content: "NOTES:\n- Đã thêm 'hiện đại' ở cảnh 3.\n```json\n" + JSON.stringify(script) + "\n```"};
      if (prompt.startsWith("EDIT REVIEW:")) return (claudeOpts.push(o), { role: "claude", content: opt.review ?? "VERDICT: APPROVE" });
      if (prompt.startsWith("EDIT PLAN:")) return { role: "claude", content: '{"scenes":[{"scene":1,"clipStart":0,"rate":1},{"scene":2,"clipStart":1,"rate":1,"transition":"cut"},{"scene":3,"clipStart":0,"rate":1}],"thumbnail":{"scene":2,"text":"Ánh sáng tán xạ"}}' };
      throw new Error(`unexpected Claude prompt: ${prompt.slice(0, 40)}`);
    },
  };
  const gemini: Agent = {
    role: "gemini",
    async send(prompt, _c, o) {
      prompts.push(prompt);
      models.gemini.add(o?.model);
      const custom = opt.answer?.("gemini", prompt);
      if (custom !== undefined) return { role: "gemini", content: custom };
      if (prompt.startsWith("RESEARCH CRITIQUE:")) return { role: "gemini", content: ++critiques === 1 ? "1. Thiếu số liệu bước sóng\nAGREE: NO" : "Ổn rồi.\nAGREE: YES" };
      if (prompt.startsWith("VIDEO SCRIPT:")) return { role: "gemini", content: "```json\n" + JSON.stringify(script) + "\n```" };
      if (prompt.startsWith("IMAGE REQUESTS:")) return { role: "gemini", content: JSON.stringify({ style: "flat illustration", scenes: [1, 2, 3].map((n) => ({ scene: n, request: `draw scene ${n}${prompt.includes("owner's note") ? " brighter" : ""}` })) }) };
      if (prompt.startsWith("MOTION REQUESTS:")) return { role: "gemini", content: JSON.stringify({ scenes: [1, 2, 3].map((n) => ({ scene: n, clips: n === 3 && opt.long ? ["đẩy chậm vào bầu trời", "tiếp tục đẩy lên đỉnh trời"] : [`slow push-in ${n}`] })) }) };
      throw new Error(`unexpected Gemini prompt: ${prompt.slice(0, 40)}`);
    },
  };
  const mediaCalls: { prompt: string; files?: string[] }[] = [];
  const muse = {
    role: "muse" as const,
    async send(prompt: string) {
      prompts.push(prompt);
      return { role: "muse" as const, content: "Kịch bản ổn.\nAGREE: YES" };
    },
    parallel: 2,
    running: 0,
    peak: 0,
    async media(prompt: string, o: { dir: string; files?: string[] }) {
      mediaCalls.push({ prompt, files: o.files });
      if (opt.failMedia?.(prompt)) throw new Error("Muse lỗi mạng");
      muse.peak = Math.max(muse.peak, ++muse.running);
      await new Promise((r) => setTimeout(r, 5));
      muse.running--;
      const video = prompt.includes("video");
      const file = path.join(o.dir, `m${mediaCalls.length}`);
      await writeFile(file, Buffer.concat([Buffer.from(video ? "\0\0\0\x20ftypisom" : "RIFF\0\0\0\0WEBPVP8 "), Buffer.alloc(20_000)]));
      return { reply: "Xong", threadUrl: "t", files: [{ path: file, kind: video ? ("video" as const) : ("image" as const), ext: video ? "mp4" : "webp", bytes: 20_016 }] };
    },
  };
  return { claude, gemini, muse, models, prompts, mediaCalls, claudeOpts };
}

function fakeLumreels(opts: { failFirst?: boolean } = {}) {
  const created: { content: string; voice: string; model: string }[] = [];
  let fail = opts.failFirst ?? false;
  const client = {
    baseUrl: "http://lr",
    templates: async () => [{ id: "011", name: "Giấy cắt dán", blurb: "", category: "faceless", genre: "", technique: ["svg"], narration: true }],
    voices: async () => ["Hải Đăng", "Mai Anh", "mock-female"],
    createJob: async (input: any) => (created.push(input), { id: `lr${created.length}`, status: "queued" }),
    job: async (id: string) => {
      if (fail) {
        fail = false;
        return { id, status: "error", error: "shader lỗi" };
      }
      return { id, status: "done" };
    },
    download: async (_id: string, out: string) => writeFile(out, "mp4"),
    thumb: async () => new Response(""),
    narration: async () => ["Câu mở đầu."],
    close: () => {},
  };
  return { client, created };
}

/** A service with the fake collab agents. */
async function collabService(over: Partial<VideoDeps> = {}, opt: Parameters<typeof collabAgents>[0] = {}) {
  const a = collabAgents(opt);
  const s = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse as any, collab: { claudeModel: "claude-opus-5-5", geminiModel: "gemini-3.5-flash-lite", rounds: 3 }, ...over });
  return { ...s, a };
}

/** The CEO approves the script and the pictures; waits for the final review. */
async function approveToFinal(svc: VideoService, job: any) {
  await until(() => job.stage === "script_review");
  await svc.decideScript(job.id, "approve");
  await until(() => job.stage === "image_review");
  await svc.decideImages(job.id, "approve");
  await until(() => job.stage === "final_review");
}

/** A LumReels explainer: the shortest real engine, for what does not depend on how the video is made. */
const lumreelsExplainer = (svc: VideoService, input: Parameters<VideoService["createExplainer"]>[0] = {}) => svc.createExplainer({ engine: "lumreels", templateId: "011", ...input });

describe("voiceScene spoken scores", () => {
  const scene = { lines: [{ speaker: "narrator", text: "Man City vẫn thua Barcelona 1-2." }], visual: "stadium" };
  const run = async (job: any) => {
    const texts: string[] = [];
    const base = createMockTts();
    const tts = { ...base, synthesize: async (text: string, voice: string, out: string) => (texts.push(text), base.synthesize(text, voice, out)) };
    const { svc } = await collabService({ tts });
    const dir = await mkdtemp(path.join(os.tmpdir(), "voice-"));
    const asset = await svc.voiceScene({ id: "v1", format: "short", ...job }, scene as any, 0, dir);
    return { texts, asset };
  };
  it("sends the voice the spoken form but keeps the written score in captions", async () => {
    const { texts, asset } = await run({});
    expect(texts).toEqual(["Man City vẫn thua Barcelona 1 2."]);
    expect(asset.captions.map((c: any) => c.text).join(" ")).toContain("1-2.");
  });
  it("respells names for the voice of a film with the viewer rules, and keeps the written form in captions", async () => {
    const say = [{ term: "Barcelona", say: "Bác-xê-lô-na" }];
    const { texts, asset } = await run({ engine: "styled", styled: { viewer: { say } } });
    expect(texts).toEqual(["Man City vẫn thua Bác-xê-lô-na 1 2."]);
    expect(asset.captions.map((c: any) => c.text).join(" ")).toContain("Barcelona");
    expect((await run({ engine: "styled", styled: {} })).texts).toEqual(["Man City vẫn thua Barcelona 1 2."]);
  });
  it("leaves English text untouched", async () => {
    const { texts } = await run({ language: "en" });
    expect(texts).toEqual(["Man City vẫn thua Barcelona 1-2."]);
  });
});

describe("VideoService flow", () => {
  it("stops for the CEO at the script, then produces and renders up to the final review", async () => {
    const { svc } = await collabService();
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short" });
    await until(() => job.stage === "script_review");
    expect(job.script?.scenes.length).toBeGreaterThan(0);
    await approveToFinal(svc, job);
    expect(job.output).toBe("final.mp4");
    expect(job.scenes?.every((s: any) => s.durationSec > 1 && s.captions.length > 0)).toBe(true);
  });

  it("rewrites with the CEO's note, keeping earlier notes", async () => {
    const prompts: string[] = [];
    const claude: Agent = {
      role: "claude",
      async send(prompt) {
        prompts.push(prompt);
        return { role: "claude", content: "```json\n" + JSON.stringify(goodScript) + "\n```" };
      },
    };
    const gemini: Agent = { role: "gemini", send: async () => ({ role: "gemini", content: "research brief" }) };
    const { svc } = await service({ claude, gemini, lumreels: fakeLumreels().client });
    const job = await lumreelsExplainer(svc, { topic: "Trời xanh" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "revise", "Mở đầu bằng một câu hỏi");
    const writes = () => prompts.filter((p) => p.startsWith("VIDEO SCRIPT:"));
    await until(() => job.stage === "script_review" && writes().length === 2);
    expect(writes()[1]).toContain("Mở đầu bằng một câu hỏi");
    expect(writes()[1]).toContain("Your previous draft");
    // The retention edit keeps the owner's requests in view.
    expect(prompts.filter((p) => p.startsWith("SCRIPT POLISH:")).at(-1)).toContain("Mở đầu bằng một câu hỏi");
    await expect(svc.decideScript(job.id, "revise", "  ")).rejects.toThrow(/Ghi rõ/);
  });

  it("asks the model again once when its JSON is invalid", async () => {
    let n = 0;
    const claude: Agent = {
      role: "claude",
      async send(prompt) {
        if (prompt.startsWith("SCRIPT POLISH:")) return { role: "claude", content: JSON.stringify(goodScript) };
        n++;
        return { role: "claude", content: n === 1 ? "not json" : JSON.stringify(goodScript) };
      },
    };
    const gemini: Agent = { role: "gemini", send: async () => ({ role: "gemini", content: "brief" }) };
    const { svc } = await service({ claude, gemini, lumreels: fakeLumreels().client });
    const job = await lumreelsExplainer(svc, { topic: "Trời xanh" });
    await until(() => job.stage === "script_review");
    expect(n).toBe(2);
  });

  it("publishes only after the CEO asks, and a retry resends only what failed", async () => {
    const publisher = fakePublisher({ failFacebook: true });
    const { svc } = await service({ publisher, lumreels: fakeLumreels().client, ffmpeg: "/nonexistent/ffmpeg" });
    const job = await lumreelsExplainer(svc, { topic: "Trời xanh" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(publisher.sent).toEqual([]);
    await svc.publish(job.id, { youtube: true, facebook: true, privacy: "unlisted" });
    await until(() => job.stage === "failed");
    expect(job.publish.youtube?.id).toBe("yt1");
    (publisher as any).failFacebook = false;
    await svc.retry(job.id);
    await until(() => job.stage === "published");
    expect(publisher.sent).toEqual(["youtube", "facebook", "facebook"]);
    await svc.refreshStats(job.id);
    expect(job.publish.youtube?.views).toBe(42);
    // A second refresh the same day replaces that day's point instead of adding one.
    await svc.refreshStats(job.id);
    expect(job.publish.youtube?.viewsLog).toHaveLength(1);
    expect(await svc.refreshAllStats()).toEqual({ refreshed: 1, errors: [] });
    expect(svc.waitingCount()).toBe(0);
  });

  it("checks a scheduled publish time and tells YouTube to make the video public then", async () => {
    const { scheduleTime } = await import("../src/integrations/video/service.js");
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(scheduleTime("", true, now)).toBeUndefined();
    expect(() => scheduleTime("2026-12-01T00:05:00Z", false, now)).toThrow(/15 phút/);
    expect(() => scheduleTime("2027-02-01T00:00:00Z", true, now)).toThrow(/30 ngày/);
    expect(scheduleTime("2027-02-01T00:00:00Z", false, now)).toBe("2027-02-01T00:00:00.000Z");
    const meta = youtubeMetadata({ script: { ...goodScript, scenes: [] } as any, niche: "series", privacy: "public", publishAt: "2027-02-01T00:00:00.000Z" });
    expect(meta.status).toMatchObject({ privacyStatus: "private", publishAt: "2027-02-01T00:00:00.000Z" });
  });

  it("works out how long each step took, keeping the time spent waiting for the CEO apart", async () => {
    const { stageTimes } = await import("../src/integrations/video/service.js");
    const log: any[] = [
      { stage: "researching", at: "2026-12-01T00:00:00Z" },
      { stage: "writing", at: "2026-12-01T00:02:00Z" },
      { stage: "script_review", at: "2026-12-01T00:07:00Z" },
      { stage: "writing", at: "2026-12-01T01:07:00Z" },
      { stage: "script_review", at: "2026-12-01T01:10:00Z" },
    ];
    const t = stageTimes(log, Date.parse("2026-12-01T01:20:00Z"));
    expect(t).toEqual([
      { stage: "researching", sec: 120, wait: false },
      { stage: "writing", sec: 480, wait: false },
      { stage: "script_review", sec: 4200, wait: true, running: true },
    ]);
  });

  it("makes each episode with the collab engine: characters' lines and voices, pictures in the series style from the portraits", async () => {
    const episode = {
      title: "Đèn lồng — Tập 1",
      description: "Tập mở đầu.\n#phim",
      tags: ["phim"],
      thumbnailText: "Tập 1",
      summary: "Minh tìm thấy chiếc đèn lồng.",
      scenes: [
        { lines: [{ speaker: "Minh", text: "Cái đèn này đang phát sáng kìa!" }], visual: "Minh holds a glowing lantern" },
        { lines: [{ speaker: "narrator", text: "Chuyến đi bắt đầu." }, { speaker: "Lan", text: "Đi thôi!" }], visual: "Minh and Lan run down an old street" },
      ],
    };
    const voices: string[] = [];
    const base = createMockTts();
    const tts = { ...base, synthesize: async (text: string, voice: string, out: string) => (voices.push(voice), base.synthesize(text, voice, out)) };
    const { svc, a } = await collabService(
      { tts },
      {
        script: episode,
        answer: (who, p) => {
          if (who === "claude" && p.startsWith("SERIES BIBLE:")) return JSON.stringify({ title: "Đèn lồng", style: "2D anime, soft cel shading", characters: [{ name: "Minh", look: "boy, round glasses", personality: "tò mò", voice: "mock-male" }, { name: "Lan", look: "girl, red scarf", personality: "bình tĩnh" }] });
          if (who === "gemini" && p.startsWith("OUTLINE:")) return "Dàn ý tập 1: Minh tìm thấy đèn lồng ở Hội An.";
          if (who === "gemini" && p.startsWith("IMAGE REQUESTS:")) return JSON.stringify({ scenes: [{ scene: 1, uses: ["minh"], request: "Minh cầm đèn lồng" }, { scene: 2, uses: ["minh", "lan"], request: "Minh và Lan chạy trên phố cổ" }] });
          return undefined;
        },
      },
    );
    const series = await svc.createSeries({ premise: "Hai học sinh phát hiện chiếc đèn lồng kỳ lạ ở Hội An", genre: "bí ẩn" });
    expect(series.characters.map((c) => c.name)).toEqual(["Minh", "Lan"]);
    await svc.makePortraits(series.id);
    expect(series.characters.every((c) => c.refImage)).toBe(true);
    expect(a.mediaCalls[0].prompt).toContain("2D anime, soft cel shading");

    const ep1: any = await svc.createEpisode(series.id, {});
    expect(ep1).toMatchObject({ episode: 1, engine: "collab" });
    await until(() => ep1.stage === "script_review");
    // Gemini outlines (no research debate), then writes with the bible; Muse and Claude review it as an episode.
    expect(ep1.research).toContain("Dàn ý tập 1");
    expect(a.prompts.some((p) => p.startsWith("RESEARCH:"))).toBe(false);
    expect(a.prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))).toContain("Series bible");
    expect(a.prompts.find((p) => p.startsWith("SCRIPT CRITIQUE:"))).toContain("phim hoạt hình dài tập");
    expect(a.prompts.find((p) => p.startsWith("SCRIPT REVIEW:"))).toContain("episode 1");
    expect(a.prompts.some((p) => p.startsWith("SCRIPT POLISH:"))).toBe(false);

    const portraits = a.mediaCalls.length;
    await svc.decideScript(ep1.id, "approve");
    await until(() => ep1.stage === "image_review");
    expect(voices).toEqual(expect.arrayContaining(["mock-male", "mock-female"]));
    const pictures = a.mediaCalls.slice(portraits);
    expect(pictures).toHaveLength(2);
    // The series' style, not the explainers' photographic realism; each character's portrait goes along.
    expect(pictures.every((c) => c.prompt.includes("2D anime, soft cel shading") && !c.prompt.includes("đời thường"))).toBe(true);
    expect(pictures[1].files).toHaveLength(2);
    expect(pictures[1].files!.every((f) => f.includes("series"))).toBe(true);

    const ep2 = await svc.createEpisode(series.id, { topic: "Chuyến đi đầu tiên" });
    expect(ep2.episode).toBe(2);
    await expect(svc.updateSeries(series.id, { characters: [] })).rejects.toThrow(/ít nhất một nhân vật/);
    const { svc: plain } = await service();
    const other = await plain.createSeries({ premise: "Một chú mèo đi tìm đường về nhà qua thành phố", genre: "phiêu lưu" });
    await expect(plain.createEpisode(other.id, {})).rejects.toThrow(/AI phối hợp/);
  });
  it("keeps the research and the AIs' talk out of the list, and hands them over per video", async () => {
    const { svc } = await collabService();
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    const listed: any = svc.snapshot().jobs.find((j: any) => j.id === job.id);
    expect(listed.research).toBeUndefined();
    expect(listed.sourceDocs).toBeUndefined();
    expect(listed.collab.debate).toBeUndefined();
    expect(listed.collab.debateCount).toBe(job.collab.debate.length);
    expect(listed.collab.debateCount).toBeGreaterThan(0);
    const detail = svc.jobDetail(job.id);
    expect(detail.research).toBe(job.research);
    expect(detail.debate).toHaveLength(listed.collab.debateCount);
    expect(() => svc.jobDetail("nope")).toThrow();
  });

  it("lets the owner approve a finished video without posting it, and posts it later", async () => {
    const { svc } = await collabService();
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    await svc.decideFinal(job.id, "approve");
    expect(job.stage).toBe("approved");
    await expect(svc.stop(job.id)).rejects.toThrow(/đã kết thúc/);
    await expect(svc.decideFinal(job.id, "approve")).rejects.toThrow(/không ở bước duyệt/);
    // A downloadable post text once the publishing pack exists.
    expect((await svc.postText(job.id)).text).toContain(job.seo.title.slice(0, 20));
    // Not final: it can still be posted afterwards.
    await svc.publish(job.id, { youtube: true });
    await until(() => job.stage === "published");
  });

  it("marks an earlier stopped video that had its final review as approved, but not one that never got a cut", async () => {
    const { svc } = await collabService();
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    await svc.stop(job.id).catch(() => undefined);
    if (job.stage !== "stopped") await svc.decideFinal(job.id, "reject");
    expect(job.stage).toBe("stopped");
    await svc.decideFinal(job.id, "approve");
    expect(job.stage).toBe("approved");
    const bare: any = await svc.createExplainer({ topic: "Biển mặn", engine: "collab" });
    await until(() => bare.stage === "script_review");
    await svc.decideScript(bare.id, "reject");
    expect(bare.stage).toBe("stopped");
    await expect(svc.decideFinal(bare.id, "approve")).rejects.toThrow(/không ở bước duyệt/);
  });

  it("serves only known files with safe names", async () => {
    const { svc } = await service({ lumreels: fakeLumreels().client });
    const job = await lumreelsExplainer(svc, { topic: "Trời xanh" });
    expect(svc.filePath("job", job.id, "final.mp4")).toBe(path.join(svc.jobDir(job.id), "final.mp4"));
    expect(svc.filePath("job", job.id, "../jobs.json")).toBeUndefined();
    expect(svc.filePath("job", "nope", "final.mp4")).toBeUndefined();
  });

  it("marks a job that was mid-way when the dashboard stopped as failed, resumable", async () => {
    const { dataDir } = await service();
    await mkdir(dataDir, { recursive: true });
    const stuck = { id: "vid-1", niche: "explainer", format: "short", topic: "x", stage: "rendering", feedback: [], publish: {}, progress: [], createdAt: "", updatedAt: "", engine: "collab" };
    await writeFile(path.join(dataDir, "jobs.json"), JSON.stringify([stuck]));
    const svc = new VideoService({ dataDir, gemini: null, claude: null, tts: createMockTts(), renderer: fakeRenderer(), publisher: fakePublisher(), defaultVoice: "x" });
    await svc.init();
    const job = svc.snapshot().jobs[0];
    expect(job.stage).toBe("failed");
    expect(job.failedStage).toBe("rendering");
  });
});

describe("Auto Video queue, frame and publishing pack", () => {
  const twoScenes = {
    ...goodScript,
    scenes: [
      { lines: [{ speaker: "narrator", text: "Cảnh một." }], visual: "sky one" },
      { lines: [{ speaker: "narrator", text: "Cảnh hai." }], visual: "sky two" },
    ],
  };
  const writer = (prompts: string[], seo?: object) => ({
    claude: { role: "claude", send: async (p: string) => (prompts.push(p), { role: "claude", content: JSON.stringify(twoScenes) }) } as Agent,
    gemini: {
      role: "gemini",
      send: async (p: string) => (prompts.push(p), { role: "gemini", content: p.startsWith("SEO:") ? JSON.stringify(seo) : "brief" }),
    } as Agent,
  });

  it("keeps the frame and the length apart, down to the writer's prompt", async () => {
    const { svc, a } = await collabService();
    const job = await svc.createExplainer({ topic: "Trời xanh", engine: "collab", format: "square", duration: "30s" });
    await until(() => job.stage === "script_review");
    expect(job).toMatchObject({ format: "square", duration: "30s" });
    expect(a.prompts.find((p) => p.startsWith("RESEARCH:"))).toContain("square 1:1 video, about 30 seconds");
    const old = await svc.createExplainer({ topic: "Trời xanh", engine: "collab", format: "long" });
    expect(old.duration).toBe("3-5m");
  });

  it("pauses a running video and resumes it from the same stage", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const gemini: Agent = { role: "gemini", send: async (_p, _c, o) => (await Promise.race([gate, new Promise((r) => o?.signal?.addEventListener("abort", r))]), { role: "gemini", content: "brief" }) };
    const { svc } = await service({ gemini, claude: writer([]).claude, lumreels: fakeLumreels().client });
    const job = await lumreelsExplainer(svc, { topic: "Trời xanh" });
    await until(() => svc.snapshot().running === job.id);
    await svc.pause(job.id);
    expect(job).toMatchObject({ stage: "paused", pausedStage: "researching" });
    await svc.resume(job.id);
    release();
    await until(() => job.stage === "script_review");
    await expect(svc.resume(job.id)).rejects.toThrow(/không tạm dừng/);
  });

  it("estimates when each queued video reaches its gate, one after another", async () => {
    const { svc } = await service({ lumreels: fakeLumreels().client });
    const a = await lumreelsExplainer(svc, { topic: "Chủ đề một" });
    const b = await lumreelsExplainer(svc, { topic: "Chủ đề hai" });
    const snap = svc.snapshot();
    const ea = snap.eta[a.id];
    const eb = snap.eta[b.id];
    expect(ea?.gate).toBe("script_review");
    expect(eb?.startsAt).toBe(ea?.at);
    expect(Date.parse(eb!.at)).toBeGreaterThan(Date.parse(ea!.at));
    expect(snap.jobs[0].flow).toContain("seo"); // the fake publisher counts as connected
  });

  it("finishes the other scenes when one fails, and retries only that scene", async () => {
    let failTwo = true;
    const { svc, a } = await collabService({}, { failMedia: (p) => failTwo && p.includes("draw scene 2") });
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "failed");
    expect(job.sceneErrors).toEqual([{ scene: 2, error: "Muse lỗi mạng" }]);
    const drawn = a.mediaCalls.length;
    await expect(svc.retry(job.id, 1)).rejects.toThrow(/không lỗi/);
    failTwo = false;
    await svc.retry(job.id, 2);
    await until(() => job.stage === "image_review");
    expect(a.mediaCalls.length).toBe(drawn + 1); // scenes 1 and 3 kept their pictures
    expect(job.sceneErrors).toBeUndefined();
  });
  it("publishes the cut with real goals instead of the film when the dashboard names one, and says what a cut needs of a job", async () => {
    let sentPath = "";
    const publisher = { ...fakePublisher(), youtube: async (v: string) => ((sentPath = v), { id: "yt1", url: "https://youtu.be/yt1" }) };
    const { svc } = await collabService({ publisher });
    const job = await svc.createExplainer({ topic: "Barca hạ Man City 2-1", engine: "collab" });
    await approveToFinal(svc, job);
    expect(svc.cutSource(job.id)).toMatchObject({ id: job.id, output: job.output, published: false, stage: "final_review" });
    expect(svc.cutSource("nope")).toBeUndefined();
    // Only a styled film that is built and reviewed or later, made in the last 3 days, is a candidate for a highlight.
    expect(svc.highlightCandidates().map((c) => c.id)).not.toContain(job.id);
    (job as any).engine = "styled";
    expect(svc.highlightCandidates().find((c) => c.id === job.id)?.text).toContain("Barca hạ Man City 2-1");
    const created = job.createdAt;
    job.createdAt = new Date(Date.now() - 4 * 86_400_000).toISOString();
    expect(svc.highlightCandidates().map((c) => c.id)).not.toContain(job.id);
    job.createdAt = created;
    (job as any).engine = "collab";
    svc.publishFileOverride = () => "film-hl-abcd1234.mp4";
    await svc.publish(job.id, { youtube: true });
    await until(() => job.stage === "published");
    expect(path.basename(sentPath)).toBe("film-hl-abcd1234.mp4");
    expect(svc.cutSource(job.id)?.published).toBe(true);
    expect(job.stageLog?.length).toBeGreaterThan(0);
  });

  it("writes the publishing pack after the render, uploads it, and redraws the thumbnail on a new text", async () => {
    const prompts: string[] = [];
    const seo = { title: "Vì sao bầu trời có màu xanh?", description: "Mô tả chuẩn SEO.", hashtags: ["KhoaHoc", "#BauTroi"], tags: ["bầu trời", "tán xạ"], thumbnailText: "Ánh sáng xanh" };
    const thumbs: string[] = [];
    const renderer = { ...fakeRenderer(), thumbnail: async (dir: string, input: any, name: string) => (thumbs.push(input.thumbnailText), await writeFile(path.join(dir, name), "png"), path.join(dir, name)) };
    let sent: any;
    const publisher = { ...fakePublisher(), youtube: async (_v: string, _t: string | undefined, meta: any) => ((sent = meta.script), { id: "yt9", url: "https://youtu.be/yt9" }) };
    const { svc } = await collabService({ renderer, publisher }, { answer: (who, p) => (who === "gemini" && p.startsWith("SEO:") ? (prompts.push(p), JSON.stringify(seo)) : undefined) });
    const job = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    expect(job.seo).toMatchObject({ title: seo.title, hashtags: ["#KhoaHoc", "#BauTroi"], by: "Gemini" });
    expect(job.seo!.checks.some((c) => c.text.startsWith("Hình"))).toBe(true);
    expect(thumbs).toEqual(["Ánh sáng xanh"]);
    const first = job.thumbnail;
    await svc.updateSeo(job.id, { thumbnailText: "Màu của trời" });
    await until(() => job.stage === "final_review" && job.thumbnail !== first);
    expect(thumbs).toEqual(["Ánh sáng xanh", "Màu của trời"]);
    await svc.publish(job.id, { youtube: true });
    await until(() => job.stage === "published");
    expect(sent).toMatchObject({ title: seo.title, tags: seo.tags });
    expect(sent.description).toBe("Mô tả chuẩn SEO.\n\n#KhoaHoc #BauTroi");
    expect(svc.scriptText(job.id).text).toContain("--- Cảnh 2 ---");
    const narration = await svc.narrationFile(job.id);
    expect(narration.name).toBe("vi-sao-troi-xanh-giong-doc.wav");
  });

  it("checks speed and pitch, and turns them into one ffmpeg filter", async () => {
    const { fxFilter, cleanFx } = await import("../src/integrations/video/voiceFx.js");
    expect(fxFilter({ speed: 1.2, pitch: 0 }, 48000)).toBe("atempo=1.2000");
    expect(fxFilter({ speed: 1, pitch: 12 }, 24000)).toBe("asetrate=48000,aresample=24000,atempo=0.5000");
    expect(() => cleanFx({ speed: 3 })).toThrow(/Tốc độ/);
    const { svc } = await service();
    await expect(svc.setVoiceFx("mock-male", { pitch: 9 })).rejects.toThrow(/Cao độ/);
    expect(await svc.setVoiceFx("mock-male", { speed: 1.1, pitch: -1 })).toEqual({ speed: 1.1, pitch: -1 });
    expect(svc.snapshot().voiceFx["mock-male"]).toEqual({ speed: 1.1, pitch: -1 });
    await svc.setVoiceFx("mock-male", { speed: 1, pitch: 0 });
    expect(svc.snapshot().voiceFx["mock-male"]).toBeUndefined();
    await expect(svc.removeVoice("mock-male")).rejects.toThrow(/VieNeu/);
  });
});

describe("Auto Video: brief controls, scene kinds, picture check, publishing pack", () => {
  const kinded = {
    ...goodScript,
    scenes: [
      { lines: [{ speaker: "narrator", text: "Ánh sáng gồm nhiều màu." }], kind: "concept", visual: "sunlight through a prism", onScreenText: "7 màu" },
      { lines: [{ speaker: "narrator", text: "Xanh tán xạ mạnh hơn đỏ." }], kind: "compare", visual: "sky", graphic: { title: "Tán xạ", items: ["Xanh: mạnh", "Đỏ: yếu"] } },
      { lines: [{ speaker: "narrator", text: "Hoàng hôn ở Hà Nội." }], kind: "example", visual: "sunset", search: "hanoi sunset" },
    ],
  };
  const agents = (prompts: string[], extra: (p: string) => string | undefined = () => undefined) => ({
    claude: { role: "claude", send: async (p: string) => (prompts.push(p), { role: "claude", content: JSON.stringify(kinded) }) } as Agent,
    gemini: { role: "gemini", send: async (p: string) => (prompts.push(p), { role: "gemini", content: extra(p) ?? "brief" }) } as Agent,
  });
  it("puts the audience, the opening and the reference material (with its links read) into the writers' prompts", async () => {
    const prompts: string[] = [];
    const fetchImpl = (async (url: string) =>
      url.includes("good")
        ? new Response(`<html><script>x()</script><p>${"Tán xạ Rayleigh tỉ lệ nghịch với lũy thừa bậc bốn của bước sóng. ".repeat(5)}</p></html>`, { headers: { "content-type": "text/html" } })
        : new Response("", { status: 404 })) as typeof fetch;
    const { svc } = await service({ ...agents(prompts), fetch: fetchImpl, lumreels: fakeLumreels().client });
    const job = await lumreelsExplainer(svc, { topic: "Trời xanh", audience: "student", hook: "myth", sources: "Ghi chú: bước sóng xanh 450 nm.\nhttps://good.example/a https://bad.example/b" });
    await until(() => job.stage === "script_review");
    expect(job.sourceDocs?.map((d) => Boolean(d.text))).toEqual([true, false]);
    const research = prompts.find((p) => p.startsWith("RESEARCH:"))!;
    expect(research).toContain("Students.");
    expect(research).toContain("bước sóng xanh 450 nm");
    expect(research).toContain("lũy thừa bậc bốn");
    expect(research).not.toContain("x()");
    expect(research).toContain("could not be read");
    expect(research).not.toContain("Opening (scene 1)");
    const script = prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))!;
    expect(script).toContain("common misconception");
    expect(script).toContain('"kind"');
    expect(job.script?.scenes.map((s) => s.kind)).toEqual(["concept", "compare", "example"]);
  });

  it("reads the picture check's answer", async () => {
    const { parseVerdict } = await import("../src/integrations/video/textCheck.js");
    expect(parseVerdict('{"text": false, "garbled": false, "what": ""}')).toEqual({ ok: true, note: "" });
    expect(parseVerdict('```json\n{"text": true, "garbled": true, "what": "chữ giả trên bảng"}\n```')).toEqual({ ok: false, note: "Chữ/số bị méo hoặc chữ giả: chữ giả trên bảng" });
    expect(() => parseVerdict("không rõ")).toThrow();
  });

  it("writes title variants with over-the-top wording flagged, three key points and follow-ups; regenerates one part", async () => {
    const { clickbaitIssues } = await import("../src/integrations/video/seo.js");
    expect(clickbaitIssues("SỐC: sự thật KINH HOÀNG về bầu trời!!")).toEqual(expect.arrayContaining(["viết hoa toàn bộ", "nhiều dấu ! hoặc ?"]));
    expect(clickbaitIssues("Vì sao bầu trời màu xanh?")).toEqual([]);
    let round = 0;
    const pack = () => ({
      titles: ["SỐC: bầu trời không hề xanh!!", "450 nm: vì sao trời xanh", "Vì sao bầu trời màu xanh"],
      description: "Mô tả.",
      keyPoints: [`Ý ${++round}a`, "Ý b", "Ý c"],
      followUps: ["Vì sao hoàng hôn màu đỏ", "Vì sao mây màu trắng"],
      hashtags: ["#KhoaHoc"],
      tags: ["bầu trời"],
      thumbnailText: "Trời xanh",
    });
    let sent: any;
    const publisher = { ...fakePublisher(), youtube: async (_v: string, _t: string | undefined, meta: any) => ((sent = meta.script), { id: "y", url: "https://youtu.be/y" }) };
    const { svc } = await collabService({ publisher }, { answer: (who, p) => (who === "gemini" && p.startsWith("SEO:") ? JSON.stringify(pack()) : undefined) });
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab", audience: "general", hook: "question", format: "square", duration: "30s" });
    await approveToFinal(svc, job);
    expect(job.seo.title).toBe("450 nm: vì sao trời xanh"); // the first variant without issues
    expect(job.seo.titleOptions[0].issues.length).toBeGreaterThan(0);
    await svc.updateSeo(job.id, { title: "Tiêu đề của tôi" });
    await svc.updateSeo(job.id, { action: "regen", part: "points" });
    await until(() => job.stage === "final_review" && job.seo.keyPoints[0] === "Ý 2a");
    expect(job.seo.title).toBe("Tiêu đề của tôi"); // the other parts kept the CEO's edit
    await svc.publish(job.id, { youtube: true });
    await until(() => job.stage === "published");
    expect(sent.description).toBe("Mô tả.\n\nÝ chính:\n• Ý 2a\n• Ý b\n• Ý c\n\n#KhoaHoc");
    await svc.updateSeo(job.id, { action: "regen", part: "followups" });
    await until(() => job.stage === "published" && job.seo.keyPoints[0] === "Ý 2a" && !svc.snapshot().running);
    await expect(svc.updateSeo(job.id, { action: "regen", part: "all" })).rejects.toThrow(/đã đăng/);
    const next: any = await svc.createFollowUp(job.id, 1);
    expect(next).toMatchObject({ topic: "Vì sao mây màu trắng", format: "square", duration: "30s", audience: "general", hook: "question", engine: "collab" });
    expect(next.notes).toContain("Video tiếp theo sau");
  });
});

describe("Auto Video: less AI-looking, more gripping", () => {
  it("strips glossy words from AI-written prompts but keeps them after a negation", async () => {
    const { sanitizePrompt } = await import("../src/integrations/video/realism.js");
    expect(sanitizePrompt("A cinematic, ultra-detailed 8k shot of a market, dramatic lighting.")).toEqual({ text: "A shot of a market.", removed: ["dramatic lighting", "ultra-detailed", "cinematic", "8k"] });
    expect(sanitizePrompt("Phố cổ, không bóng bẩy, no bokeh").removed).toEqual([]);
    expect(sanitizePrompt("Ảnh hoành tráng của chợ").text).toBe("Ảnh của chợ");
  });

  it("flags a slow opening, filler and long sentences", async () => {
    const { scriptLint } = await import("../src/integrations/video/script.js");
    const issues = scriptLint({
      ...goodScript,
      scenes: [
        { lines: [{ speaker: "narrator", text: "Xin chào các bạn, trong video này chúng ta sẽ cùng nhau tìm hiểu vì sao bầu trời lại có màu xanh như vậy." }], visual: "x" },
        { lines: [{ speaker: "narrator", text: "Đây là một hiện tượng vô cùng quan trọng mà ai cũng nên biết để hiểu rõ hơn về thế giới xung quanh chúng ta mỗi ngày." }], visual: "y" },
      ],
    });
    const text = issues.map((i) => `${i.scene}:${i.text}`).join("\n");
    expect(text).toContain("1:Câu mở đầu dài");
    expect(text).toContain("1:Cảnh 1 chào hỏi");
    expect(text).not.toContain("chưa có chữ nhấn"); // a text card is optional, also on scene 1
    expect(text).toContain('2:Cụm sáo rỗng: "vô cùng quan trọng"');
    expect(text).toContain("2:Câu dài");
  });

  it("flags what a synthetic voice would rush: a long run without punctuation, a list in one sentence", async () => {
    const { scriptLint } = await import("../src/integrations/video/script.js");
    const scene = (text: string) => ({ lines: [{ speaker: "narrator", text }], visual: "x", onScreenText: "x" });
    const lint = (text: string) => scriptLint({ ...goodScript, scenes: [scene("Vì sao phanh lại trôi?"), scene(text)] }).map((i) => i.text).join("\n");
    expect(lint("Rà phanh suốt dốc, phanh không lúc nghỉ, quá nóng, má phanh kém bám bóp mạnh vẫn trôi.")).toContain("Câu liệt kê nhiều vế");
    expect(lint("Khi bạn rà phanh liên tục xuống một con dốc dài thì má phanh nóng lên rất nhanh.")).toContain("từ liền không có dấu câu");
    // Eleven single-syllable words in one breath is how people talk.
    expect(lint("Khi bạn rà phanh liên tục xuống một con dốc dài, phanh nóng lên.")).toBe("");
  });

  it("has Claude edit the script as a scrolling viewer, keeping what it could not fix for the CEO to see", async () => {
    const prompts: string[] = [];
    const draft = { ...goodScript, scenes: [{ lines: [{ speaker: "narrator", text: "Xin chào các bạn." }], visual: "sky" }] };
    const fixed = { ...goodScript, scenes: [{ lines: [{ speaker: "narrator", text: "Bầu trời thật ra không xanh?" }], visual: "sky", onScreenText: "Không xanh?" }] };
    const claude: Agent = {
      role: "claude",
      send: async (p) => (prompts.push(p), { role: "claude", content: p.startsWith("SCRIPT POLISH:") ? "NOTES:\n- Giây 0–2: chào hỏi, người xem lướt đi → mở bằng câu hỏi.\n```json\n" + JSON.stringify(fixed) + "\n```" : JSON.stringify(draft) }),
    };
    const gemini: Agent = { role: "gemini", send: async () => ({ role: "gemini", content: "brief" }) };
    const { svc } = await service({ claude, gemini, lumreels: fakeLumreels().client });
    const job: any = await lumreelsExplainer(svc, { topic: "Trời xanh" });
    await until(() => job.stage === "script_review");
    const polish = prompts.find((p) => p.startsWith("SCRIPT POLISH:"))!;
    expect(polish).toContain("Cảnh 1 chào hỏi");
    expect(polish).toContain("Scene 1: 0–");
    expect(job.script.scenes[0].lines[0].text).toBe("Bầu trời thật ra không xanh?");
    expect(job.scriptNotes).toContain("Giây 0–2");
    // The opening is fixed; only the length is left (a one-line test script is far below a minute).
    expect(job.scriptIssues).toEqual([{ scene: 0, text: expect.stringContaining("mục tiêu 180–200 từ") }]);
  });

  it("cuts an unplanned scene into short shots: clip windows at natural speed between crops", async () => {
    const { autoShots } = await import("../src/integrations/video/shots.js");
    const shots = autoShots({ audio: "", image: "a.png", durationSec: 15, captions: [], clips: [{ file: "c.mp4", sec: 10 }] }, "short");
    expect(shots.reduce((n, x) => n + x.sec, 0)).toBeCloseTo(15, 2);
    expect(shots.every((x) => x.sec >= 2.5 && x.sec <= 4.55)).toBe(true);
    expect(shots.some((x) => x.source === "clip") && shots.some((x) => x.source === "still" && (x.zoom ?? 1) > 1)).toBe(true);
    expect(shots.filter((x) => x.source === "clip").every((x) => x.rate === 1 && x.from! + x.sec <= 10)).toBe(true);
    expect(shots[0].cut).toBeUndefined();
    const long = autoShots({ audio: "", image: "a.png", durationSec: 9, captions: [] }, "long");
    expect(long.every((x) => x.sec >= 3 && x.sec <= 6)).toBe(true);
  });

  it("plays licensed music from the music folder and says so in the rights checks; whoosh is our own sound", async () => {
    const { parseWav, wavDurationSec, whooshWav } = await import("../src/integrations/video/media.js");
    expect(wavDurationSec(parseWav(whooshWav()))).toBeCloseTo(0.42, 2);
    const musicDir = await mkdtemp(path.join(os.tmpdir(), "music-"));
    await writeFile(path.join(musicDir, "nhe-nhang.mp3"), "mp3");
    await writeFile(path.join(musicDir, "nhe-nhang.mp3.license.txt"), "YouTube Audio Library — không cần ghi nguồn\n");
    let input: any;
    const renderer = { ...fakeRenderer(), render: async (dir: string, i: any) => ((input = i), await writeFile(path.join(dir, "final.mp4"), "mp4"), { video: path.join(dir, "final.mp4"), thumbnail: path.join(dir, "final.mp4") }) };
    const { svc } = await collabService({ musicDir, renderer });
    expect(svc.snapshot().config.music).toEqual([{ name: "nhe-nhang.mp3", license: "YouTube Audio Library — không cần ghi nguồn" }]);
    await expect(svc.createExplainer({ topic: "Trời xanh", engine: "collab", music: "khong-co.mp3" })).rejects.toThrow(/Không có bài/);
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    expect(input.music).toMatchObject({ volume: 0.1 });
    expect(input.music.file).toMatch(/^music-.*\.mp3$/);
    expect(input.scenes[0].shots.length).toBeGreaterThanOrEqual(1);
    expect(job.musicUsed).toBe("nhe-nhang.mp3");
    expect(job.seo.checks.find((c: any) => c.text.startsWith("Nhạc nền"))).toMatchObject({ ok: true });
    const quiet: any = await svc.createExplainer({ topic: "Trời xanh không nhạc", engine: "collab", music: "none" });
    await approveToFinal(svc, quiet);
    expect(input.music).toBeUndefined();
  });
});

describe("Auto Video: background music sources", () => {
  const fakeProvider = (kind: "acestep" | "openverse", fail = false) => {
    const p = {
      kind,
      calls: 0,
      async make(input: { mood: string; seconds: number; outBase: string }) {
        p.calls++;
        if (fail) throw new Error("hết bộ nhớ");
        await writeFile(`${input.outBase}.mp3`, "mp3");
        return { file: `${input.outBase}.mp3`, credit: kind === "acestep" ? { source: kind, license: "Sáng tác mới bằng ACE-Step 1.5 (MIT)" } : { source: kind, title: "Sóng nhẹ", creator: "Lan", license: "CC0 (miền công cộng)", url: "https://x/1" } };
      },
    };
    return p;
  };

  it("composes with ACE-Step by default, once per video, falling back to Openverse with credit", async () => {
    const ai = fakeProvider("acestep");
    const stock = fakeProvider("openverse");
    let input: any;
    const renderer = { ...fakeRenderer(), render: async (dir: string, i: any) => ((input = i), await writeFile(path.join(dir, "final.mp4"), "mp4"), { video: path.join(dir, "final.mp4"), thumbnail: path.join(dir, "final.mp4") }) };
    const { svc } = await collabService({ music: { ai, stock }, renderer });
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    expect(input.music.file).toMatch(/^music-acestep-.*\.mp3$/);
    expect(job.musicCredit.source).toBe("acestep");
    expect(job.seo.checks.find((c: any) => c.text.startsWith("Nhạc nền")).text).toContain("ACE-Step");
    // A rewrite re-renders: the piece is kept, not composed again.
    await svc.decideFinal(job.id, "revise", "Đổi giọng kể");
    await approveToFinal(svc, job);
    expect(ai.calls).toBe(1);

    const broken = fakeProvider("acestep", true);
    const { svc: svc2 } = await collabService({ music: { ai: broken, stock }, renderer });
    const job2: any = await svc2.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc2, job2);
    expect(input.music.file).toMatch(/^music-openverse-/);
    expect(job2.progress.some((p: any) => p.text.includes("ACE-Step không cho được nhạc"))).toBe(true);
    const { publishText } = await import("../src/integrations/video/seo.js");
    expect(publishText(job2.script, job2.seo, job2.musicCredit).description).toContain('Nhạc nền: "Sóng nhẹ" — Lan (CC0 (miền công cộng), https://x/1)');
    await expect(svc2.createExplainer({ topic: "Trời xanh", engine: "collab", music: "ai" })).resolves.toBeTruthy();
    const { svc: svc3 } = await service();
    await expect(svc3.createExplainer({ topic: "Trời xanh", music: "ai" })).rejects.toThrow(/ACE-Step chưa cấu hình/);
  });

  it("follows the owner's music wish, and composes from the line the owner edits at the script review", async () => {
    const moods: string[] = [];
    const ai = { kind: "acestep" as const, make: async (i: { mood: string; outBase: string }) => (moods.push(i.mood), await writeFile(`${i.outBase}.mp3`, "mp3"), { file: `${i.outBase}.mp3`, credit: { source: "acestep" as const, license: "MIT" } }) };
    const { svc, a } = await collabService({ music: { ai } }, { script: { music: "calm, solo piano, light rain" } });
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab", musicMood: "trầm, chỉ piano và tiếng mưa nhẹ" });
    await until(() => job.stage === "script_review");
    expect(a.prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))).toContain('The owner wants this music: "trầm, chỉ piano và tiếng mưa nhẹ"');
    expect(job.script.music).toBe("calm, solo piano, light rain");
    await expect(svc.setMusicMood(job.id, "  ")).rejects.toThrow(/không được trống/);
    await svc.setMusicMood(job.id, "warm acoustic guitar, slow");
    await approveToFinal(svc, job);
    expect(moods).toEqual(["warm acoustic guitar, slow"]);
    await expect(svc.setMusicMood(job.id, "x")).rejects.toThrow(/trước khi dựng/);
  });
  it("runs heavy local jobs one at a time, whichever provider they belong to", async () => {
    const { createHeavyLock, heavy } = await import("../src/integrations/video/heavy.js");
    const lock = createHeavyLock();
    let running = 0;
    let most = 0;
    const work = (ms: number, fail = false) => async (label: string) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      if (fail) throw new Error(label);
      return label;
    };
    const a = heavy(lock, { kind: "a", render: work(30), light: work(30) }, "render");
    const b = heavy(lock, { decompose: work(10, true), inpaint: work(5) }, "decompose", "inpaint");
    const done = await Promise.allSettled([a.render("render"), b.decompose("rea"), b.inpaint("fix")]);
    expect(done.map((d) => (d.status === "fulfilled" ? d.value : `x ${d.reason.message}`))).toEqual(["render", "x rea", "fix"]);
    expect(most).toBe(1);
    expect(a.kind).toBe("a");
    // Methods that were not named stay outside the lock.
    await Promise.all([a.render("r"), a.light("l")]);
    expect(most).toBe(2);
  });
  it("stops the ACE-Step server it started once no piece is waiting, and starts it again for the next", async () => {
    const { createAcestepMusic } = await import("../src/integrations/video/music.js");
    const { createServer } = await import("node:net");
    const { chmod } = await import("node:fs/promises");
    const dir = await mkdtemp(path.join(os.tmpdir(), "ace-"));
    const port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => resolve(p));
      });
    });
    // A stand-in for `uv run acestep-api`: answers the task API and records each start.
    await writeFile(
      path.join(dir, "server.mjs"),
      `import http from "node:http"; import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(path.join(dir, "pids"))}, process.pid + "\\n");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const send = (res, data) => res.end(JSON.stringify({ data, code: 200, error: null }));
http.createServer((req, res) => {
  if (req.url === "/health") return send(res, {});
  if (req.url === "/release_task") return send(res, { task_id: "t" });
  if (req.url === "/query_result") return send(res, [{ task_id: "t", status: 1, result: JSON.stringify([{ file: "/a.mp3" }]) }]);
  res.end("MP3");
}).listen(port, "127.0.0.1");`,
    );
    await writeFile(path.join(dir, "uv"), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(dir, "server.mjs"))} "$@"\n`);
    await chmod(path.join(dir, "uv"), 0o755);
    const oldPath = process.env.PATH;
    process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
    const alive = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const pids = async () => (await readFile(path.join(dir, "pids"), "utf8")).trim().split("\n").map(Number);
    try {
      const ace = createAcestepMusic({ baseUrl: `http://127.0.0.1:${port}`, dir });
      // Two pieces asked for together share one server; it goes only after the second.
      const both = await Promise.all([ace.make({ mood: "a", seconds: 10, outBase: path.join(dir, "m1") }), ace.make({ mood: "b", seconds: 10, outBase: path.join(dir, "m2") })]);
      expect(await readFile(both[1].file, "utf8")).toBe("MP3");
      await ace.make({ mood: "c", seconds: 10, outBase: path.join(dir, "m3") });
      const started = await pids();
      expect(started).toHaveLength(2);
      expect(alive(started[0])).toBe(false);
      await expect.poll(() => alive(started[1]), { timeout: 5000 }).toBe(false);
    } finally {
      process.env.PATH = oldPath;
    }
  }, 30_000);
  it("stops the VieNeu server it started after a while unused, and starts it again when asked", async () => {
    const { createServer } = await import("node:net");
    const { chmod } = await import("node:fs/promises");
    const dir = await mkdtemp(path.join(os.tmpdir(), "vieneu-idle-"));
    const port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => resolve(p));
      });
    });
    // A stand-in for `uv run python -m apps.openai_speech`: lists no voices and records each start.
    await writeFile(
      path.join(dir, "server.mjs"),
      `import http from "node:http"; import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(path.join(dir, "pids"))}, process.pid + "\\n");
http.createServer((req, res) => res.end(JSON.stringify({ data: [] }))).listen(Number(process.env.PORT), "127.0.0.1");`,
    );
    await writeFile(path.join(dir, "uv"), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(dir, "server.mjs"))}\n`);
    await chmod(path.join(dir, "uv"), 0o755);
    const oldPath = process.env.PATH;
    process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
    const alive = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const pids = async () => (await readFile(path.join(dir, "pids"), "utf8")).trim().split("\n").map(Number);
    const tts = createVieneuTts({ baseUrl: `http://127.0.0.1:${port}`, dir, voicesDir: path.join(dir, "voices"), idleSec: 0.3 });
    try {
      expect(await tts.voices()).toEqual([]);
      const [first] = await pids();
      expect(alive(first)).toBe(true);
      await expect.poll(() => alive(first), { timeout: 5000 }).toBe(false);
      expect(await tts.voices()).toEqual([]);
      expect(await pids()).toHaveLength(2);
    } finally {
      tts.close?.();
      process.env.PATH = oldPath;
    }
  }, 30_000);
  it("talks to ACE-Step's task API and to Openverse audio", async () => {
    const { createAcestepMusic, createOpenverseMusic } = await import("../src/integrations/video/music.js");
    const dir = await mkdtemp(path.join(os.tmpdir(), "music-"));
    const sent: any[] = [];
    let polls = 0;
    const json = (data: unknown) => new Response(JSON.stringify({ data, code: 200, error: null }), { headers: { "content-type": "application/json" } });
    const ace = createAcestepMusic({
      fetchImpl: (async (url: string, init?: any) => {
        if (url.endsWith("/health")) return json({ status: "ok" });
        if (url.endsWith("/release_task")) return (sent.push(JSON.parse(init.body)), json({ task_id: "t1" }));
        if (url.endsWith("/query_result")) return json([{ task_id: "t1", status: ++polls < 2 ? 0 : 1, result: JSON.stringify([{ file: "/v1/audio?path=a.mp3" }]) }]);
        if (url.includes("/v1/audio")) return new Response("MP3DATA");
        throw new Error(url);
      }) as typeof fetch,
    });
    const track = await ace.make({ mood: "calm piano", seconds: 7, outBase: path.join(dir, "m1"), seed: "job" });
    expect(sent[0]).toMatchObject({ lyrics: "[Instrumental]", audio_duration: 10, thinking: false, use_random_seed: false });
    expect(sent[0].prompt).toContain("calm piano");
    expect(await readFile(track.file, "utf8")).toBe("MP3DATA");

    const ov = createOpenverseMusic({
      fetchImpl: (async (url: string) => {
        if (url.includes("api.openverse.org")) {
          expect(url).toContain("license=cc0");
          return new Response(JSON.stringify({ results: [{ id: "a", url: "https://cdn/short.mp3", license: "cc0", duration: 5000 }, { id: "b", title: "Mưa", creator: "Hà", url: "https://cdn/long.mp3", foreign_landing_url: "https://land/b", license: "cc0", duration: 90000, filetype: "mp3" }] }));
        }
        return new Response("AUDIO");
      }) as typeof fetch,
    });
    const t2 = await ov.make({ mood: "calm rain piano", seconds: 30, outBase: path.join(dir, "m2") });
    expect(t2.credit).toMatchObject({ source: "openverse", title: "Mưa", creator: "Hà", url: "https://land/b" });
    expect(t2.file.endsWith("m2.mp3")).toBe(true);
  });
});

describe("Auto Video: word-by-word captions and a less flat voice", () => {
  it("times each word inside its caption chunk, longer words and pauses taking longer", async () => {
    const { captionChunks } = await import("../src/integrations/video/media.js");
    const chunks = captionChunks("Bầu trời xanh, vì ánh sáng tán xạ.", 1, 3, 5);
    expect(chunks.map((c) => c.text)).toEqual(["Bầu trời xanh,", "vì ánh sáng tán xạ."]);
    for (const c of chunks) {
      expect(c.words![0].start).toBeCloseTo(c.start, 3);
      expect(c.words!.at(-1)!.end).toBeCloseTo(c.end, 3);
    }
    expect(chunks[1].end).toBeCloseTo(4, 3);
    const [bau, , xanh] = chunks[0].words!;
    expect(xanh.end - xanh.start).toBeGreaterThan(bau.end - bau.start); // "xanh," carries the comma's pause
  });

  it("finds where the voice is in a clip with silence around it", async () => {
    const { voicedRange } = await import("../src/integrations/video/media.js");
    const rate = 24000;
    const data = Buffer.alloc(rate * 2 * 2); // 2 s
    for (let i = Math.round(rate * 0.4); i < Math.round(rate * 1.5); i++) data.writeInt16LE(Math.round(Math.sin(i / 8) * 12000), i * 2);
    const r = voicedRange({ sampleRate: rate, channels: 1, bitsPerSample: 16, data });
    expect(r.start).toBeCloseTo(0.4, 1);
    expect(r.end).toBeCloseTo(1.5, 1);
  });

  it("breathes before a key line and after a question, reads the key line slower, and passes expressiveness to the voice", async () => {
    const { createMockTts } = await import("../src/integrations/video/providers.js");
    const base = createMockTts();
    const temps: (number | undefined)[] = [];
    const tts = { ...base, synthesize: async (text: string, voice: string, out: string, o?: { temperature?: number }) => (temps.push(o?.temperature), base.synthesize(text, voice, out)) };
    const script = {
      ...goodScript,
      scenes: [
        {
          lines: [
            { speaker: "narrator", text: "Vì sao trời xanh?" },
            { speaker: "narrator", text: "Vì ánh sáng bị tán xạ." },
            { speaker: "narrator", text: "Bước sóng xanh chỉ khoảng 450 nm." },
          ],
          visual: "sky",
          onScreenText: "450 nm",
        },
      ],
    };
    const { svc } = await collabService({ tts }, { script });
    await svc.setVoiceFx("mock-female", { expr: 1.0 });
    await expect(svc.setVoiceFx("mock-female", { expr: 2 })).rejects.toThrow(/Biểu cảm/);
    const job: any = await svc.createExplainer({ topic: "Trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    expect(temps.every((t) => t === 1)).toBe(true);
    const caps = job.scenes[0].captions;
    const lineStart = (text: string) => caps.find((c: any) => c.text.startsWith(text)).start;
    const say = (t: string) => Math.max(1.2, t.length / 14); // the mock voice's length
    // After the question: a 0.55 s beat.
    expect(lineStart("Vì ánh")).toBeCloseTo(say("Vì sao trời xanh?") + 0.55, 2);
    // Before the key line (the number, the takeaway): a 0.55 s breath, and the line itself 5 % slower.
    const keyStart = lineStart("Bước sóng");
    expect(keyStart).toBeCloseTo(say("Vì sao trời xanh?") + 0.55 + say("Vì ánh sáng bị tán xạ.") + 0.55, 2);
    const keyEnd = caps.at(-1).end;
    expect(keyEnd - keyStart).toBeCloseTo(say("Bước sóng xanh chỉ khoảng 450 nm.") / 0.95, 1);
  });
});

describe("video publishing", () => {
  it("declares synthetic media and the right category", () => {
    const meta = youtubeMetadata({ script: { ...goodScript, scenes: [] } as any, niche: "series", privacy: "private" });
    expect(meta.status.containsSyntheticMedia).toBe(true);
    expect(meta.status.privacyStatus).toBe("private");
    expect(meta.snippet.categoryId).toBe("1");
  });

  it("refreshes the token, starts a resumable upload and sends the file", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "yt-"));
    const tokenFile = path.join(dir, "token.json");
    await saveYoutubeToken(tokenFile, "refresh-1");
    const video = path.join(dir, "v.mp4");
    await writeFile(video, "VIDEO");
    const calls: { url: string; method?: string; body?: unknown }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method, body: init?.body });
      if (url.startsWith("https://oauth2")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }));
      if (url.includes("uploadType=resumable")) return new Response("", { status: 200, headers: { location: "https://upload.example/session" } });
      if (url === "https://upload.example/session") return new Response(JSON.stringify({ id: "abc" }));
      return new Response("", { status: 403 }); // thumbnail
    }) as typeof fetch;
    const pub = createPublisher({ youtube: { clientId: "c", clientSecret: "s", tokenFile }, fetchImpl });
    const post = await pub.youtube(video, video, { script: goodScript as any, niche: "explainer", privacy: "unlisted" });
    expect(post).toMatchObject({ id: "abc", url: "https://www.youtube.com/watch?v=abc" });
    expect(post.error).toMatch(/thumbnail/);
    expect(String(calls[0].body)).toContain("refresh_token=refresh-1");
    expect(JSON.parse(String(calls[1].body)).status.privacyStatus).toBe("unlisted");
    expect(Buffer.from(calls[2].body as Buffer).toString()).toBe("VIDEO");
    expect(JSON.parse(await readFile(tokenFile, "utf8")).refresh_token).toBe("refresh-1");
  });

  it("explains how to log in when there is no token yet", async () => {
    const pub = createPublisher({ youtube: { clientId: "c", clientSecret: "s", tokenFile: "/nonexistent/token.json" } });
    await expect(pub.youtubeViews("x")).rejects.toThrow(/video:youtube-auth/);
  });
});

describe("VieNeu TTS provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A fake VieNeu server: streams WAV with an unknown-length header, forgets enrolled voices on "restart". */
  function fakeServer() {
    const known = new Set<string>();
    const calls: string[] = [];
    const streamedWav = () => {
      const wav = encodeWav(pcm(0.5));
      wav.writeUInt32LE(0xffffffff, 4);
      wav.writeUInt32LE(0xffffffff, 40);
      return wav;
    };
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      calls.push(`${init?.method ?? "GET"} ${u.pathname}`);
      if (u.pathname === "/health") return new Response("{}");
      if (u.pathname === "/v1/voices" && init?.method === "POST") {
        known.add(String((init.body as FormData).get("name")));
        return new Response("{}");
      }
      if (u.pathname === "/v1/voices") return new Response(JSON.stringify({ data: [{ id: "Hải Đăng", gender: "male", description: "Nam · Bắc" }] }));
      if (u.pathname === "/v1/audio/speech") {
        const voice = JSON.parse(String(init?.body)).voice;
        if (voice && voice !== "Hải Đăng" && !known.has(voice)) return new Response("unknown voice", { status: 400 });
        return new Response(new Uint8Array(streamedWav()));
      }
      return new Response("", { status: 404 });
    });
    return { known, calls };
  }

  it("rewrites the streamed WAV header with the real length", async () => {
    fakeServer();
    const dir = await mkdtemp(path.join(os.tmpdir(), "vieneu-"));
    const tts = createVieneuTts({ voicesDir: path.join(dir, "voices") });
    await tts.synthesize("Xin chào", "Hải Đăng", path.join(dir, "a.wav"));
    const out = await readFile(path.join(dir, "a.wav"));
    expect(out.readUInt32LE(40)).toBe(0.5 * 24000 * 2);
    expect(wavDurationSec(parseWav(out))).toBeCloseTo(0.5, 5);
  });

  it("keeps cloned voices across a server restart by enrolling them again", async () => {
    const server = fakeServer();
    const dir = await mkdtemp(path.join(os.tmpdir(), "vieneu-"));
    const tts = createVieneuTts({ voicesDir: path.join(dir, "voices") });
    await tts.addVoice!("Giọng của tôi", encodeWav(pcm(4)), "wav");
    expect((await tts.voices()).map((v) => v.name)).toEqual(["Giọng của tôi", "Hải Đăng"]);
    server.known.clear(); // the server restarted
    await tts.synthesize("Một câu", "Giọng của tôi", path.join(dir, "b.wav"));
    expect(server.calls.filter((c) => c === "POST /v1/voices").length).toBe(2);
  });

  it("hands VieNeu a WAV when the recording is m4a, which its reader cannot open", async () => {
    const server = fakeServer();
    const dir = await mkdtemp(path.join(os.tmpdir(), "vieneu-"));
    const wavIn = path.join(dir, "in.wav");
    const m4a = path.join(dir, "in.m4a");
    await writeFile(wavIn, encodeWav(pcm(4)));
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wavIn, "-c:a", "aac", m4a]);
    const tts = createVieneuTts({ voicesDir: path.join(dir, "voices") });
    await tts.addVoice!("Ghi âm", await readFile(m4a), "m4a");
    expect(server.calls.filter((c) => c === "POST /v1/voices").length).toBe(1);
    const saved = await readFile(path.join(dir, "voices", "Ghi âm.wav"));
    expect(saved.subarray(0, 4).toString()).toBe("RIFF");
    await expect(tts.addVoice!("Hỏng", Buffer.alloc(30_000), "m4a")).rejects.toThrow(/Không đọc được file ghi âm/);
  });

  it("rejects clone names that are not plain labels", async () => {
    fakeServer();
    const dir = await mkdtemp(path.join(os.tmpdir(), "vieneu-"));
    const tts = createVieneuTts({ voicesDir: path.join(dir, "voices") });
    const { svc } = await service({ tts });
    await expect(svc.addVoice("../evil", encodeWav(pcm(4)), "wav")).rejects.toThrow(/Tên giọng/);
    await expect(svc.addVoice("Hải Đăng", encodeWav(pcm(4)), "wav")).rejects.toThrow(/trùng tên/);
    await svc.addVoice("Giọng của tôi", encodeWav(pcm(4)), "wav");
  });
});

describe("LumReels", async () => {
  const { lumreelsContent, lumreelsDuration, narrationMatch } = await import("../src/integrations/video/lumreels.js");
  const script = {
    ...goodScript,
    scenes: [
      { lines: [{ speaker: "narrator", text: "Ánh nắng trông màu trắng." }], visual: "x", onScreenText: "Ánh sáng trắng" },
      { lines: [{ speaker: "narrator", text: "Ánh sáng xanh bị tán xạ mạnh hơn." }], visual: "y" },
    ],
  };

  it("sends the approved lines numbered, to be read verbatim", () => {
    const c = lumreelsContent(script);
    expect(c).toContain("NGUYÊN VĂN");
    expect(c).toContain("1. Ánh nắng trông màu trắng.");
    expect(c).toContain("2. Ánh sáng xanh bị tán xạ mạnh hơn.");
    expect(c).toContain("Ánh sáng trắng");
    expect(lumreelsDuration(script)).toBeGreaterThanOrEqual(10);
  });

  it("measures how much of the script was read word for word", () => {
    expect(narrationMatch(script, ["ánh nắng trông màu trắng", "Ánh sáng xanh bị tán xạ mạnh hơn!"])).toBe(1);
    expect(narrationMatch(script, ["Ánh nắng trông màu trắng."])).toBe(0.5);
  });

  it("builds the approved script with LumReels, skipping pictures and Remotion", async () => {
    const lr = fakeLumreels();
    const renderer = fakeRenderer();
    const { svc } = await service({ lumreels: lr.client, renderer, ffmpeg: "/nonexistent/ffmpeg", defaultVoice: "Hải Đăng" });
    const job = await svc.createExplainer({ topic: "Trời xanh", engine: "lumreels", templateId: "11", voice: "Mai Anh", format: "long" });
    expect(job.format).toBe("short");
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(job.output).toBe("lumreels-lr1.mp4");
    expect(renderer.calls).toBe(0);
    expect(lr.created[0]).toMatchObject({ voice: "Mai Anh", model: "auto" });
    // The fake read back one line the mock script does not have: the CEO is warned before approving.
    expect(job.progress.some((p) => p.text.includes("Lời đọc chỉ khớp 0%"))).toBe(true);
    // The mock writer returns the same script after a revision: same content, so the finished LumReels video is reused.
    await svc.decideFinal(job.id, "revise", "Ngắn hơn");
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(lr.created.length).toBe(1);
  });

  it("a LumReels error fails the stage, and a retry starts a fresh LumReels job", async () => {
    const lr = fakeLumreels({ failFirst: true });
    const { svc } = await service({ lumreels: lr.client, ffmpeg: "/nonexistent/ffmpeg", defaultVoice: "Hải Đăng" });
    const job = await svc.createExplainer({ topic: "Trời xanh", engine: "lumreels", templateId: "011" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "failed");
    expect(job.error).toMatch(/shader lỗi/);
    await svc.retry(job.id);
    await until(() => job.stage === "final_review");
    expect(lr.created.length).toBe(2);
  });

  it("refuses a cloned voice, an unknown template, or no LumReels at all", async () => {
    const lr = fakeLumreels();
    const { svc } = await service({ lumreels: lr.client, defaultVoice: "Hải Đăng" });
    await expect(svc.createExplainer({ topic: "Trời xanh", engine: "lumreels", templateId: "011", voice: "Giọng của tôi" })).rejects.toThrow(/giọng nhái/);
    await expect(svc.createExplainer({ topic: "Trời xanh", engine: "lumreels", templateId: "999" })).rejects.toThrow(/Chọn một mẫu/);
    const { svc: plain } = await service();
    await expect(plain.createExplainer({ topic: "Trời xanh", engine: "lumreels", templateId: "011" })).rejects.toThrow(/LUMREELS_DIR/);
  });
});

describe("collab engine (Claude · Gemini · Muse)", async () => {
  const { agreed, approved, parseEditPlan, splitRevision } = await import("../src/integrations/video/collab.js");
  const { sniffMedia } = await import("../src/agents/muse.js");

  it("reads agreement only from the last marker", () => {
    expect(agreed("Ổn.\nAGREE: YES")).toBe(true);
    expect(agreed("Trước: AGREE: YES\nSau khi đọc lại: AGREE: NO")).toBe(false);
    expect(agreed("Tôi đồng ý phần lớn")).toBe(false);
    expect(approved("1. Sửa\n**VERDICT: REJECT**")).toBe(false);
    expect(approved("VERDICT: APPROVE")).toBe(true);
    expect(splitRevision("PHẢN HỒI: 1. Nhận\n=== BẢN NGHIÊN CỨU ===\nbản mới")).toEqual({ answer: "PHẢN HỒI: 1. Nhận", brief: "bản mới" });
  });

  it("asks Gemini and Muse for candid photos, not posters", async () => {
    const { imageRequestsPrompt, museImagePrompt } = await import("../src/integrations/video/collab.js");
    const job = { topic: "Trà đá vỉa hè", format: "short", feedback: [] } as any;
    const script = { scenes: [{ lines: [{ speaker: "narrator", text: "Một ly trà đá." }], visual: "street tea stall" }] } as any;
    const ask = imageRequestsPrompt(job, "brief", script, [{ scene: 1 }]);
    expect(ask).toContain("Realism guide");
    expect(ask).toContain("5. Real photographic qualities");
    expect(ask).toContain("Never an illustration");
    expect(ask).toContain("natural Vietnamese");
    expect(imageRequestsPrompt(job, "brief", script, [{ scene: 1 }], "kept look")).not.toContain('Also give "style"');
    const muse = museImagePrompt("a tea stall", "phone snapshot", "short");
    expect(muse).toContain("Phong cách ảnh: phone snapshot");
    expect(muse).toContain("Một ảnh chụp duy nhất phủ kín khung hình");
    expect(muse).not.toMatch(/không (vết xước|chia|ánh sáng studio)/); // positive terms only: an image model draws the words it reads
    // The fixed tail leaves light, cleanliness and gaze to the request: it used to overrule a night scene or a worn part.
    expect(muse).not.toMatch(/ban ngày|sạch sẽ|lệch khỏi ống kính|lệch tâm/);
    expect(muse.replace("Không hỏi lại", "")).not.toMatch(/(^|[\s.])không\s/i);
  });

  it("sends Muse a clip request in positive terms and lets the writer choose the camera", async () => {
    const { motionRequestsPrompt, museClipPrompt } = await import("../src/integrations/video/collab.js");
    const clip = museClipPrompt("máy đặt cố định, hơi nước bốc lên", "short");
    expect(clip).toContain("giữ nguyên hình dạng");
    expect(clip.replace("Không hỏi lại", "")).not.toMatch(/(^|[\s.,;—])không\s/i);
    expect(clip).not.toContain("rung tay");
    const job = { topic: "Trà đá", format: "short", feedback: [] } as any;
    const script = { scenes: [{ lines: [{ speaker: "narrator", text: "Một ly trà đá." }], visual: "tea" }] } as any;
    const ask = motionRequestsPrompt(job, "brief", script, [{ scene: 1, image: "ly trà", seconds: 5 }]);
    expect(ask).toContain("locked off");
    expect(ask).toContain("Do not ask for an orbit");
    // Every clip request fills its 10 seconds with timed beats and locks what must stay: empty seconds are where a clip drifts.
    expect(ask).toContain("three timed beats");
    expect(ask).toContain("the lock line");
    expect(ask).toContain("stated resting state");
    expect(ask).toContain("A person on a moving vehicle");
    expect(ask).toContain("shots of 2.5–4.5 seconds");
  });

  it("checks a clip request for timed beats and literal wording, and asks Gemini once more", async () => {
    const { motionIssues, lockedOff } = await import("../src/integrations/video/realism.js");
    const good = "Máy đặt cố định. Bàn tay trên tay lái. 0–4 giây: các ngón tay siết cần phanh. 4–7 giây: bàn tay giữ yên. 7–10 giây: các ngón tay nhả ra rồi dừng lại. Giữ đúng bàn tay; không rời tay lái.";
    expect(motionIssues(good)).toEqual([]);
    expect(motionIssues("Máy đẩy chậm vào bầu trời")).toHaveLength(1); // no beats
    expect(motionIssues(`${good} Lá rung như thể đang thở.`)[0]).toContain("như thể");
    expect(lockedOff(good)).toBe(true);
    expect(lockedOff("Máy cầm tay, rung rất nhẹ, đi ngang cùng xe.")).toBe(false);

    const { motionRequests } = await import("../src/integrations/video/collab.js");
    const prompts: string[] = [];
    const answers = [JSON.stringify({ scenes: [{ scene: 1, clips: ["Máy đẩy chậm vào ly trà"] }] }), JSON.stringify({ scenes: [{ scene: 1, clips: [good] }] })];
    const ctx: any = {
      gemini: { send: async (p: string) => (prompts.push(p), { content: "```json\n" + answers[prompts.length - 1] + "\n```" }) },
      log: () => {},
      record: () => {},
    };
    const job = { topic: "Trà đá", format: "short", feedback: [] } as any;
    const script = { scenes: [{ lines: [{ speaker: "narrator", text: "Một ly trà đá." }], visual: "tea" }] } as any;
    const plans = await motionRequests(job, "brief", script, [{ scene: 1, image: "ly trà", seconds: 5 }], ctx);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("no timed beats");
    expect(plans[0].motions).toEqual([good]);
  });

  it("does not call a locked-off clip a still for moving little", async () => {
    const { STILL_SCORE, STILL_SCORE_LOCKED } = await import("../src/integrations/video/clipTools.js");
    expect(STILL_SCORE_LOCKED).toBeLessThan(0.0007); // heat haze over a parked bike measured 0.0007–0.0010
    expect(STILL_SCORE_LOCKED).toBeLessThan(STILL_SCORE);
  });

  it("keeps a glossy word that is the video's subject, and gives a mark to only some faces", async () => {
    const { sanitizePrompt, videoLooks, REALISM_EXAMPLES } = await import("../src/integrations/video/realism.js");
    expect(sanitizePrompt("Ảnh cinematic một chiếc TV 4K HDR trong phòng khách", "Vì sao TV 4K HDR đắt hơn?").text).toBe("Ảnh một chiếc TV 4K HDR trong phòng khách");
    expect(sanitizePrompt("Một chiếc TV 4K trong phòng khách", "Vì sao trời xanh").text).toBe("Một chiếc TV trong phòng khách");
    const marks = /lúm đồng tiền|nốt ruồi|tàn nhang|răng khểnh|sống mũi cao|môi dày/;
    const women = Array.from({ length: 40 }, (_, i) => videoLooks(`vid-${i}`).women[0]);
    const marked = women.filter((w) => marks.test(w)).length;
    expect(marked).toBeGreaterThan(8);
    expect(marked).toBeLessThan(32);
    // The samples no longer carry the motif the guide warns against.
    expect(REALISM_EXAMPLES.join(" ")).not.toMatch(/người đi (xe máy|bộ)|trà đá/);
  });

  it("asks for two tiers from every script critic, and lets a compare scene hold two things", async () => {
    const { scriptCritiquePrompt, scriptReviewPrompt } = await import("../src/integrations/video/collab.js");
    const { polishPrompt, scriptPrompt } = await import("../src/integrations/video/script.js");
    const job: any = { topic: "t", format: "short", duration: "60s", feedback: [] };
    const script: any = { title: "t", scenes: [] };
    const critique = scriptCritiquePrompt(job, "b", script);
    expect(critique.indexOf("PHẢI SỬA")).toBeGreaterThan(-1);
    expect(critique.indexOf("GỢI Ý")).toBeGreaterThan(critique.indexOf("PHẢI SỬA"));
    expect(critique).not.toContain("3–5 giây");
    expect(polishPrompt(job, script, "b", [])).toContain("goals, not a checklist");
    expect(scriptReviewPrompt(job, "b", script)).toContain('except a scene of kind "compare"');
    const write = scriptPrompt({ job, brief: "b" });
    expect(write).toContain("6–12 scenes");
    expect(write).toContain("20–40 words");
    expect(write).not.toContain("moderate depth of field"); // the look is the art director's job, not the writer's
  });

  it("lets the editor hold a few clip shots past the usual length", async () => {
    const { parseEditPlan: parse } = await import("../src/integrations/video/collab.js");
    const held = (key?: boolean) => ({ key, onScreenText: key ? "Ý chính" : "", shots: [{ sec: 6.5, source: "clip", clip: 0, from: 0, rate: 0.7, hold: true }, { sec: 3, source: "still", zoom: 1.3 }] });
    const plan = parse(
      JSON.stringify({ scenes: [{ scene: 1, ...held() }, { scene: 2, ...held(true) }, { scene: 3, ...held() }], thumbnail: { scene: 1, text: "x" } }),
      [1, 2, 3].map(() => ({ seconds: 9.5, clips: [10] })),
      "x",
    );
    // Scene 1: held whole, but slow motion is for the key scene only.
    expect(plan.scenes[0].shots[0]).toMatchObject({ source: "clip", hold: true, rate: 0.9 });
    expect(plan.scenes[0].shots[0].sec).toBeGreaterThan(6);
    expect(plan.scenes[1].shots[0]).toMatchObject({ hold: true, rate: 0.7 });
    // The third hold is over the limit: cut to the usual length again.
    expect(plan.scenes[2].shots.every((s) => !s.hold && s.sec <= 4.55)).toBe(true);
  });

  it("makes the editor's shots playable: lengths add up, windows stay inside their clip, no slow motion", () => {
    const plan = parseEditPlan(
      JSON.stringify({
        scenes: [
          { scene: 1, transition: "fade", onScreenText: "Bầu trời không xanh", shots: [{ sec: 3, source: "clip", clip: 0, from: 9, rate: 0.5 }, { sec: 0.4, source: "still", zoom: 3 }, { sec: 2, source: "still", zoom: 1.4, cut: "punch" }] },
          { scene: 2, shots: [{ sec: 10, source: "clip", clip: 5 }] },
        ],
        thumbnail: { scene: 9, text: "" },
      }),
      [
        { seconds: 6, clips: [10] },
        { seconds: 4, clips: [10] },
      ],
      "Chữ dự phòng",
    );
    const [a, b] = plan.scenes;
    expect(a).toMatchObject({ transition: "cut", textAt: 0 }); // scene 1 opens on a picture, its text from second 0
    expect(a.shots.reduce((n, x) => n + x.sec, 0)).toBeCloseTo(6, 2);
    // The 0.4 s flash was folded into the shot before.
    expect(a.shots).toHaveLength(2);
    expect(a.shots.every((x) => x.sec <= 4.55)).toBe(true);
    expect(a.shots[0]).toMatchObject({ source: "clip", rate: 0.9 });
    expect(a.shots[0].from! + a.shots[0].sec * 0.9).toBeLessThanOrEqual(10);
    // No clip #5: a still, held whole (4 s is within the 4.5 s cap).
    expect(b.shots.map((x) => [x.source, x.sec, x.cut ?? null])).toEqual([["still", 4, null]]);
    expect(plan.thumbnail).toEqual({ scene: 2, text: "Chữ dự phòng" });
  });

  it("only highlights words the narration says, and sizes clips by narration", async () => {
    const { parseEditPlan: parse, clipsNeeded, parseMotions } = await import("../src/integrations/video/collab.js");
    const plan = parse(
      JSON.stringify({ scenes: [{ scene: 1 }, { scene: 2, transition: "slide", onScreenText: "450 nm", textAt: 9, emphasis: ["450 nm", "không có"] }], thumbnail: { scene: 2, text: "Xanh" } }),
      [
        { seconds: 3, clips: [10], words: "Mở đầu." },
        { seconds: 16, clips: [10, 10], words: "Bước sóng 450 nm tán xạ mạnh." },
      ],
      "x",
    );
    expect(plan.scenes[1]).toMatchObject({ transition: "cut", textAt: 9, emphasis: ["450 nm"] }); // no blended transitions: a "slide" becomes a cut
    expect(plan.scenes[1].shots.length).toBeGreaterThan(3); // no shots planned: cut automatically, ~3 s each
    expect([clipsNeeded(8), clipsNeeded(12), clipsNeeded(16), clipsNeeded(60)]).toEqual([1, 1, 2, 3]);
    expect(() => parseMotions('{"scenes":[{"scene":1,"clips":["a"]}]}', [{ scene: 1, seconds: 18 }])).toThrow(/needs 2 clips/);
    // A clip of three timed beats gives three windows: one clip carries up to 14 s, each further one ~12 s more.
    expect([clipsNeeded(14), clipsNeeded(15), clipsNeeded(24), clipsNeeded(25)]).toEqual([1, 2, 2, 3]);
  });

  it("plans a second camera for a later clip, never for the first, and attaches a portrait only when a face turns", async () => {
    const { parseMotions, motionRequestsPrompt, museClipPrompt, turnsFace, anglePicturePrompt } = await import("../src/integrations/video/collab.js");
    const answer = JSON.stringify({ scenes: [{ scene: 1, clips: ["a", "b"], angles: ["Máy ở đâu đó rất gần tay lái", "Máy đứng sát bên trái xe, cận hai bàn tay trên tay lái"] }] });
    expect(parseMotions(answer, [{ scene: 1, seconds: 18 }])[0].angles).toEqual([undefined, "Máy đứng sát bên trái xe, cận hai bàn tay trên tay lái"]);
    expect(parseMotions('{"scenes":[{"scene":1,"clips":["a","b"]}]}', [{ scene: 1, seconds: 18 }])[0].angles).toBeUndefined();
    const job = { topic: "Phanh", format: "short", feedback: [] } as any;
    const script = { scenes: [{ lines: [{ speaker: "narrator", text: "Bóp phanh." }], visual: "brake" }] } as any;
    const want = [{ scene: 1, image: "tay lái", seconds: 18 }];
    // Angles are only asked for when a drawer can redraw the approved picture.
    expect(motionRequestsPrompt(job, "brief", script, want, true)).toContain('"angles": [null]');
    expect(motionRequestsPrompt(job, "brief", script, want)).not.toContain('"angles"');
    expect(anglePicturePrompt("Máy đứng sát bên trái xe.", "ảnh đời thường", "short")).toContain("cùng người, cùng quần áo");
    expect(turnsFace("0–4 giây: người lái quay đầu sang trái")).toBe(true);
    expect(turnsFace("0–4 giây: các ngón tay siết cần phanh")).toBe(false);
    expect(museClipPrompt("x", "short", "Bé Na")).toContain("ảnh tham chiếu gương mặt của Bé Na");
    expect(museClipPrompt("x", "short")).toContain("từ ảnh đính kèm");
  });

  it("draws the second camera's picture from the approved one and starts that clip from it; a picture that cannot be drawn drops the clip", async () => {
    const motions = (prompt: string) =>
      prompt.startsWith("MOTION REQUESTS:")
        ? JSON.stringify({ scenes: [1, 2, 3].map((n) => ({ scene: n, clips: n === 3 ? ["0–4 giây: mây trôi. 4–7 giây: nắng lên. 7–10 giây: dừng.", "0–4 giây: lá rung. 4–7 giây: lá lặng. 7–10 giây: dừng."] : ["0–4 giây: mây trôi. 4–7 giây: nắng lên. 7–10 giây: dừng."], angles: n === 3 ? [null, "Máy đứng dưới tán cây nhìn lên, cận chùm lá trên nền trời xanh"] : [null] })) })
        : undefined;
    const renderer: Renderer = { async render(jobDir) { return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") }; } };
    for (const failAngle of [false, true]) {
      const a = collabAgents({ long: true, answer: (who, prompt) => (who === "gemini" ? motions(prompt) : undefined) });
      const drawn: { prompt: string; refs: string[] }[] = [];
      const geminiWeb = {
        name: "Gemini web",
        mode: "Neon Cao",
        async draw(prompt: string, dir: string, baseName: string, refs: string[]) {
          drawn.push({ prompt, refs });
          if (failAngle && prompt.includes("vị trí máy khác")) throw new Error("từ chối");
          await writeFile(path.join(dir, `${baseName}.png`), "png");
          return `${baseName}.png`;
        },
        async close() {},
      };
      const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, geminiWeb, geminiWebRetrySec: 0, geminiWebAttempts: 1, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
      const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short", clips: "all" });
      await until(() => job.stage === "script_review");
      await svc.decideScript(job.id, "approve");
      await until(() => job.stage === "image_review");
      await svc.decideImages(job.id, "approve");
      await until(() => job.stage === "final_review");
      const sc = job.collab.scenes[2];
      const angle = drawn.find((d) => d.prompt.includes("vị trí máy khác"))!;
      expect(angle.refs).toEqual([path.join(svc.jobDir(job.id), sc.image)]); // drawn from the approved picture
      expect(a.prompts.find((p) => p.startsWith("MOTION REQUESTS:"))).toContain('"angles"');
      const clips = a.mediaCalls.filter((c) => c.prompt.startsWith("Tạo 1 video"));
      if (failAngle) {
        expect(clips).toHaveLength(3); // the second-camera clip is left out
        expect(sc.motions).toHaveLength(1);
        expect(sc.parts).toHaveLength(1);
      } else {
        expect(clips).toHaveLength(4);
        expect(clips.find((c) => c.prompt.includes("lá rung"))!.files).toEqual([path.join(svc.jobDir(job.id), sc.angleImages[1])]);
        expect(a.prompts.find((p) => p.startsWith("EDIT PLAN:"))).toContain("SECOND CAMERA");
      }
    }
  });

  it("gives a long scene clips from different angles, cuts shots from their real length, then lets Claude fix the render from its frames", async () => {
    const revised = JSON.stringify({
      scenes: [1, 2, 3].map((n) => ({ scene: n, transition: n === 3 ? "zoom" : "cut", captionPosition: n === 2 ? "top" : "bottom", shots: [{ sec: 1, source: "still", zoom: 1.2 }] })),
      thumbnail: { scene: 3, text: "Bầu trời" },
    });
    const a = collabAgents({ long: true, review: "```json\n" + revised + "\n```\n- Cảnh 2: phụ đề che mặt trời, chuyển lên trên.\nVERDICT: REVISE" });
    const renders: any[] = [];
    const renderer: Renderer = {
      async render(jobDir, input) {
        renders.push(structuredClone(input));
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    const tools = {
      calls: [] as string[],
      async duration() {
        return 9.8;
      },
      async frames(_v: string, times: number[], dir: string, prefix: string) {
        tools.calls.push(`frames ${times.length}`);
        return times.map((_, i) => path.join(dir, `${prefix}-${i + 1}.png`));
      },
    };
    const { svc } = await service({
      claude: a.claude,
      gemini: a.gemini,
      muse: a.muse,
      renderer,
      clipTools: tools,
      collab: { claudeModel: "claude-opus-5-5", geminiModel: "gemini-3.5-flash-lite", rounds: 1, reviewRounds: 1 },
    });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short", clips: "all" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    await svc.decideImages(job.id, "approve");
    await until(() => job.stage === "final_review");
    const clips = a.mediaCalls.filter((c) => c.prompt.startsWith("Tạo 1 video"));
    expect(clips).toHaveLength(4); // 1 + 1 + 2 angles
    const second = clips.find((c) => c.prompt.includes("tiếp tục đẩy lên đỉnh trời"))!;
    expect(second.files?.[0]).toBe(path.join(svc.jobDir(job.id), job.collab.scenes[2].image)); // every angle starts from the approved picture
    expect(second.prompt).toContain("tốc độ thật");
    expect(job.collab.scenes[2]).toMatchObject({ clipLens: [9.8, 9.8], motions: ["đẩy chậm vào bầu trời", "tiếp tục đẩy lên đỉnh trời"] });
    expect(a.prompts.find((p) => p.startsWith("EDIT PLAN:"))).toContain("clip #1: 9.8 s — tiếp tục đẩy lên đỉnh trời");
    expect(tools.calls.some((c) => /^frames \d+$/.test(c) && Number(c.split(" ")[1]) >= 6)).toBe(true);
    expect(a.claudeOpts[0]).toMatchObject({ tools: "Read" });
    expect(a.claudeOpts[0].maxTurns).toBeGreaterThan(6);
    expect(renders).toHaveLength(2); // Claude's fixes were rendered again
    expect(renders[0].scenes[2].clips).toHaveLength(2);
    expect(renders[1].scenes[1].captionPosition).toBe("top");
    expect(renders[1].scenes[2]).toMatchObject({ transition: "zoom" });
    expect(renders[1].scenes[2].shots.reduce((n: number, x: any) => n + x.sec, 0)).toBeCloseTo(renders[1].scenes[2].durationSec, 2);
    expect(job.collab.reviewRound).toBe(1);
  });

  it("hands Claude's unmet required changes to the retention edit when the review cap runs out", async () => {
    const a = collabAgents({ rejectAll: true });
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    expect(job.collab.claudeApproved).toBe(false);
    const polish = a.prompts.find((p) => p.startsWith("SCRIPT POLISH:"))!;
    expect(polish).toContain("final reviewer's notes, not yet done");
    expect(polish).toContain("Cảnh 3: thêm chữ 'hiện đại'");
    expect(job.scriptNotes).toContain("hiện đại");
  });

  it("keeps takeaways whole: symbols do not count as words, no dangling arrow after a cut", async () => {
    const { takeawayText } = await import("../src/integrations/video/collab.js");
    expect(takeawayText("Góc tấn = góc nghiêng với gió")).toBe("Góc tấn = góc nghiêng với gió");
    expect(takeawayText("To · Đúng góc · Đủ nhanh")).toBe("To · Đúng góc · Đủ nhanh");
    expect(takeawayText("Nhanh gấp 2 → nâng gấp khoảng bốn lần so với lúc đầu")).toBe("Nhanh gấp 2 → nâng gấp khoảng");
    expect(takeawayText("Một hai ba bốn năm sáu bảy → tám")).toBe("Một hai ba bốn năm sáu");
  });

  it("never shows a clip stretch where the text check saw a logo, and a later frame review knows what the earlier one changed", async () => {
    const plan = (zoom: number) =>
      JSON.stringify({ scenes: [1, 2, 3].map((n) => ({ scene: n, shots: [{ sec: 1, source: "clip", clip: 0, from: 0, rate: 1 }, { sec: 1, source: "still", zoom }] })), thumbnail: { scene: 1, text: "x" } });
    const a = collabAgents({ review: "```json\n" + plan(1.3) + "\n```\n- Cảnh 2: bỏ đoạn có chữ NORWEGIAN, thay bằng khung cận.\nVERDICT: REVISE" });
    const renders: any[] = [];
    const renderer: Renderer = {
      async render(jobDir, input) {
        renders.push(structuredClone(input));
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png"), loudness: { before: -19.7, after: -14 } };
      },
    };
    const tools = {
      duration: async () => 10,
      frames: async (_v: string, times: number[], dir: string, prefix: string) => times.map((_, i) => path.join(dir, `${prefix}-${String(i + 1).padStart(2, "0")}.png`)),
    };
    // Every clip has a logo at its start (the first checked frame); pictures are clean.
    const textCheck = async (file: string) => (/chk-.*-01\.png$/.test(file) ? { ok: false, note: "Ảnh có chữ/số: NORWEGIAN trên thân máy bay" } : { ok: true, note: "" });
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, clipTools: tools, textCheck, collab: { claudeModel: "m", geminiModel: "g", rounds: 1, reviewRounds: 2 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    await svc.decideImages(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(job.collab.scenes[0].clipFlags[0][0]).toMatchObject({ from: 0, note: "Ảnh có chữ/số: NORWEGIAN trên thân máy bay" });
    expect(a.prompts.find((p) => p.startsWith("EDIT PLAN:"))).toContain("NEVER USE 0.0–");
    for (const r of renders) {
      for (const sc of r.scenes) {
        for (const sh of sc.shots.filter((x: any) => x.source === "clip")) expect(sh.from).toBeGreaterThanOrEqual(sc.clips[sh.clip].bad[0].to);
      }
    }
    expect(renders[1].scenes[0].shots[0].source).toBe("still"); // Claude asked for the logo stretch again; the code said no
    const reviews = a.prompts.filter((p) => p.startsWith("EDIT REVIEW:"));
    expect(reviews).toHaveLength(2);
    expect(reviews[0]).not.toContain("What you changed in earlier rounds");
    expect(reviews[1]).toContain("Vòng 1:\n- Cảnh 2: bỏ đoạn có chữ NORWEGIAN");
    expect(job.progress.some((p: any) => p.text.includes("Chuẩn hoá âm lượng: -19.7 → -14 LUFS"))).toBe(true);
  });

  it("keeps recurring subjects the same: the first picture of each is the reference for the later ones", async () => {
    const a = collabAgents();
    const gemini = a.gemini;
    a.gemini = {
      role: "gemini",
      send: async (p, c, o) =>
        p.startsWith("IMAGE REQUESTS:")
          ? (a.prompts.push(p), {
              role: "gemini",
              content: JSON.stringify({
                style: "ảnh chụp đời thường",
                cast: [{ id: "quat", what: "quạt sắt cũ màu kem, lồng gỉ" }],
                scenes: [
                  { scene: 1, uses: [], request: "bầu trời" },
                  { scene: 2, uses: ["quat"], request: "tay trước quạt sắt cũ màu kem, lồng gỉ" },
                  { scene: 3, uses: ["quat", "khong-co"], request: "tay nâng lên trước quạt sắt cũ màu kem, lồng gỉ" },
                ],
              }),
            })
          : gemini.send(p, c, o),
    };
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    expect(a.prompts.find((p) => p.startsWith("IMAGE REQUESTS:"))).toContain("Continuity:");
    expect(job.collab.cast).toEqual([{ id: "quat", what: "quạt sắt cũ màu kem, lồng gỉ" }]);
    expect(job.collab.scenes[2].uses).toEqual(["quat"]); // an id not in the cast is dropped
    const images = a.mediaCalls.filter((m) => m.prompt.startsWith("Tạo đúng 1 ảnh"));
    const s2 = images.findIndex((m) => m.prompt.includes("tay trước quạt"));
    const s3 = images.findIndex((m) => m.prompt.includes("tay nâng lên"));
    expect(s2).toBeLessThan(s3); // the anchor is drawn first
    expect(images[s3].files?.[0]).toBe(path.join(svc.jobDir(job.id), job.collab.scenes[1].image));
    expect(images[s3].prompt).toContain("Ảnh đính kèm là ảnh tham chiếu của: quạt sắt cũ màu kem, lồng gỉ");
    expect(images[s2].files).toBeUndefined();
  });

  it("a revision note that points at Claude carries Claude's last notes to the writer", async () => {
    const a = collabAgents({ rejectAll: true });
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "revise", "sửa lại theo yêu cầu của Claude");
    await until(() => job.stage === "script_review" && a.prompts.filter((p) => p.startsWith("VIDEO SCRIPT:")).length >= 2);
    const rewrite = a.prompts.filter((p) => p.startsWith("VIDEO SCRIPT:")).at(-1)!;
    expect(rewrite).toContain("sửa lại theo yêu cầu của Claude");
    expect(rewrite).toContain("Cảnh 3: thêm chữ 'hiện đại'");
    await svc.decideScript(job.id, "revise", "Mở đầu bằng con số");
    expect(job.feedback.at(-1)).toBe("Mở đầu bằng con số"); // no mention of Claude: nothing attached
  });

  it("asks for a word count that fills the target length, and flags a script that misses it", async () => {
    const { lengthOf, scriptLint } = await import("../src/integrations/video/script.js");
    expect(lengthOf({ format: "short", duration: "60s" })).toContain("180–200 spoken words");
    const short = scriptLint({ ...goodScript, scenes: [{ lines: [{ speaker: "narrator", text: "Một câu." }], visual: "x", onScreenText: "x" }] }, { format: "short", duration: "30s" });
    expect(short[0]).toMatchObject({ scene: 0, text: expect.stringContaining("Kịch bản 2 từ, mục tiêu 85–100 từ") });
  });

  it("cuts on the voice's pauses and never holds a vertical shot past 4.5 s", async () => {
    const { normalizeShots, speechBreaks } = await import("../src/integrations/video/shots.js");
    const { captionChunks } = await import("../src/integrations/video/media.js");
    const captions = captionChunks("Tay bị đẩy lên. Vì gió hắt xuống, nên tay bổng lên ngay.", 0, 6, 5);
    expect(speechBreaks(captions)).toEqual(captions.slice(1).map((c) => c.start).concat(captions.flatMap((c) => c.words!.filter((w) => /[.,]$/.test(w.text)).map((w) => w.end))).map((t) => Math.round(t * 100) / 100).filter((t, i, a) => a.indexOf(t) === i).sort((x, y) => x - y));
    const two = () => [{ sec: 3, source: "still", zoom: 1 }, { sec: 3, source: "still", zoom: 1.3 }];
    // A pause 0.4 s away: the cut moves onto it. One 0.8 s away: the cut stays.
    expect(normalizeShots(two(), 6, [], { format: "short", breaks: [2.6, 4.9] })[0].sec).toBe(2.6);
    expect(normalizeShots(two(), 6, [], { format: "short", breaks: [3.8] })[0].sec).toBe(3);
    const long = normalizeShots([{ sec: 8, source: "clip", clip: 0, from: 0, rate: 1 }], 8, [{ sec: 10 }], { format: "short" });
    expect(long.map((x) => x.sec)).toEqual([4, 4]);
    expect(long.map((x) => x.from)).toEqual([0, 4]); // the clip goes on where the last piece left it
    // A held clip shot whose stretch has text in it becomes a still — and a 7 s still is cut like any other.
    const flagged = normalizeShots([{ sec: 7, source: "clip", clip: 0, from: 0, rate: 1, hold: true }], 7, [{ sec: 10, bad: [{ from: 2, to: 3, note: "chữ" }] }], { format: "short" });
    expect(flagged.every((x) => x.source === "still" && x.sec <= 4.55)).toBe(true);
    expect(flagged.reduce((n, x) => n + x.sec, 0)).toBeCloseTo(7, 2);
  });

  it("gives each video's people their own looks, and no longer bans every logo", async () => {
    const { videoLooks } = await import("../src/integrations/video/realism.js");
    const a = videoLooks("vid-1");
    expect(videoLooks("vid-1")).toEqual(a);
    expect(a.women[0]).not.toBe(a.women[1]);
    const faces = new Set(Array.from({ length: 30 }, (_, i) => videoLooks(`vid-${i}`).women[0]));
    expect(faces.size).toBeGreaterThan(20);
    const { imageRequestsPrompt } = await import("../src/integrations/video/collab.js");
    const prompt = imageRequestsPrompt({ id: "vid-1", topic: "t", format: "short" } as any, "b", { scenes: [{ lines: [{ speaker: "narrator", text: "x" }], visual: "v" }] } as any, [{ scene: 1 }]);
    expect(prompt).toContain(a.women[0]);
    expect(prompt).not.toContain("No brand names or logos");
  });

  it("splits captions into even, whole phrases without a lone word or a broken compound", async () => {
    const { captionGroups } = await import("../src/integrations/video/media.js");
    const g = (t: string) => captionGroups(t.split(" "), 5).map((x) => x.join(" "));
    expect(g("Bước sóng xanh chỉ khoảng 450 nm")).toEqual(["Bước sóng xanh", "chỉ khoảng 450 nm"]);
    expect(g("Còn động cơ? Nó chỉ đẩy máy bay tới trước.")).toEqual(["Còn động cơ?", "Nó chỉ đẩy máy bay", "tới trước."]);
    expect(g("Đúng. Không")).toEqual(["Đúng.", "Không"]); // the lone word does not join a finished sentence
    expect(g("Vậy thôi, bạn")).toEqual(["Vậy thôi, bạn"]);
  });

  it("shows Claude both sides of each cut, and the middle of scenes without one", async () => {
    const { reviewPicks } = await import("../src/integrations/video/service.js");
    const scene = (sec: number, shots: number[], transition?: "fade") => ({ audio: "", image: "", durationSec: sec, captions: [], transition, shots: shots.map((x) => ({ sec: x, source: "still" as const })) });
    const picks = reviewPicks([scene(4, [2, 2]), scene(3, [3], "fade"), scene(5, [5])]);
    const labels = picks.map((p) => p.label);
    expect(labels).toContain("Cảnh 1, đoạn 1 → 2 (cut) — ngay trước");
    expect(labels).toContain("Cắt cảnh 1 → cảnh 2 (fade) — ngay sau");
    expect(picks.find((p) => p.label === "Cảnh 1, đoạn 1 → 2 (cut) — ngay trước")!.t).toBeCloseTo(1.93, 2);
    expect(picks.find((p) => p.label === "Cắt cảnh 2 → cảnh 3 (cut) — ngay sau")!.t).toBeCloseTo(7.25, 2);
    expect(picks.every((p, k) => k === 0 || p.t >= picks[k - 1].t)).toBe(true);
  });

  it("tells Muse Claude's decisions and the no-text rule, and has Claude look again at the script the retention edit fixed", async () => {
    // Claude rejects all three rounds, then approves the version the retention edit made from its notes.
    const a = collabAgents({ approveAfter: 3 });
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    const critiques = a.prompts.filter((p) => p.startsWith("SCRIPT CRITIQUE:"));
    expect(critiques[0]).toContain("Luật hình ảnh");
    expect(critiques[0]).not.toContain("Quyết định của Claude");
    expect(critiques.at(-1)).toContain("Quyết định của Claude, người duyệt cuối");
    expect(critiques.at(-1)).toContain("Cảnh 3: thêm chữ 'hiện đại'");
    expect(a.prompts.filter((p) => p.startsWith("SCRIPT REVIEW:"))).toHaveLength(4);
    expect(job.collab).toMatchObject({ claudeApproved: true, claudeNotes: undefined });
    expect(job.progress.some((p: any) => p.text === "Claude duyệt bản đã sửa.")).toBe(true);
    expect(job.progress.at(-1).text).toContain("Claude đã duyệt");
  });

  it("a rewrite the owner asks for starts from Claude's last notes, so Muse does not undo them", async () => {
    const a = collabAgents({ rejectAll: true });
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    const before = a.prompts.length;
    await svc.decideScript(job.id, "revise", "Mở đầu bằng con số");
    await until(() => job.stage === "script_review" && a.prompts.length > before + 3);
    const firstCritique = a.prompts.slice(before).find((p) => p.startsWith("SCRIPT CRITIQUE:"))!;
    expect(firstCritique).toContain("Quyết định của Claude, người duyệt cuối");
  });

  it("stops the video when the frame review fails, and offers the stages to run again from", async () => {
    const a = collabAgents({ review: "Tôi chưa xem được ảnh." });
    const renderer: Renderer = {
      async render(jobDir) {
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    const tools = {
      duration: async () => 10,
      lastFrame: async () => {},
      concat: async () => {},
      frames: async (_v: string, times: number[], dir: string, prefix: string) => times.map((_, i) => path.join(dir, `${prefix}-${i}.png`)),
    };
    const finished: string[] = [];
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, clipTools: tools, collab: { claudeModel: "m", geminiModel: "g", rounds: 1, reviewRounds: 2 } });
    svc.on("finished", (j) => finished.push(j.stage));
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    await svc.decideImages(job.id, "approve");
    await until(() => job.stage === "failed");
    expect(job.failedStage).toBe("polishing");
    expect(job.error).toMatch(/Claude xem bản dựng lỗi khi Claude xem khung hình \(vòng 1\)/);
    expect(job.retryFrom.map((r: any) => r.stage)).toEqual(["polishing", "editing", "skip"]);
    expect(job.progress.some((p: any) => p.text.startsWith("Cách xử lý:"))).toBe(true);
    expect(finished).toContain("failed"); // the dashboard notifies on it
    await expect(svc.retry(job.id, undefined, "rendering")).rejects.toThrow(/Không chạy lại được/);
    await svc.retry(job.id, undefined, "skip");
    await until(() => job.stage === "final_review");
    expect(job.retryFrom).toBeUndefined();
  });

  it("asks Muse again when it answers in words, and remakes a clip where nothing moves", async () => {
    const a = collabAgents();
    const media = a.muse.media.bind(a.muse);
    let videos = 0;
    a.muse.media = async (prompt: string, o: { dir: string; files?: string[] }) => {
      // The first video request gets words back, as Muse sometimes does.
      if (prompt.includes("video") && ++videos === 1) return { reply: "Giữ nguyên bố cục, màu và các vật trong ảnh gốc.", threadUrl: "t", files: [] };
      return media(prompt, o);
    };
    const renderer: Renderer = {
      async render(jobDir) {
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    let measured = 0;
    const tools = {
      duration: async () => 10,
      // The first clip measured is a still with a drift; everything after moves.
      motion: async () => (++measured === 1 ? 0.001 : 0.006),
      frames: async (_v: string, times: number[], dir: string, prefix: string) => times.map((_, i) => path.join(dir, `${prefix}-${i}.png`)),
    };
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, clipTools: tools, collab: { claudeModel: "m", geminiModel: "g", rounds: 1, reviewRounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    await svc.decideImages(job.id, "approve");
    await until(() => ["rendering", "polishing", "final_review", "failed"].includes(job.stage));
    expect(job.progress.some((p: any) => p.text.startsWith("Muse trả lời bằng chữ thay vì video"))).toBe(true);
    expect(a.mediaCalls.some((c) => c.prompt.includes("không trả lời bằng chữ"))).toBe(true);
    const remake = a.mediaCalls.filter((c) => c.prompt.includes("Lần trước clip gần như đứng yên"));
    expect(remake).toHaveLength(1);
    expect(job.collab.scenes.flatMap((s: any) => s.clipStill ?? [])).not.toContain(true);
  });

  it("marks one main takeaway, and every script prompt asks for an ending that closes the loop", async () => {
    const { parseEditPlan, scriptCritiquePrompt, scriptReviewPrompt } = await import("../src/integrations/video/collab.js");
    const { SPOKEN_RULES } = await import("../src/integrations/video/script.js");
    const scenes = [{ seconds: 4 }, { seconds: 4 }, { seconds: 4 }];
    const plan = parseEditPlan(
      JSON.stringify({ scenes: [{ scene: 1, onScreenText: "Mở", key: true }, { scene: 2, onScreenText: "Ý chính", key: true }, { scene: 3, key: true }], thumbnail: { scene: 1, text: "x" } }),
      scenes,
      "x",
    );
    expect(plan.scenes.map((s) => s.key)).toEqual([true, undefined, undefined]);
    expect(SPOKEN_RULES).toContain("closes the loop");
    const job: any = { topic: "t", format: "short", duration: "60s" };
    const script: any = { title: "t", scenes: [] };
    expect(scriptCritiquePrompt(job, "b", script)).toContain("khép lại câu hỏi mở đầu");
    expect(scriptReviewPrompt(job, "b", script)).toContain("closes the loop");
  });

  it("turns a Muse-Chat-MCP tool error into one readable line", async () => {
    const { toolError } = await import("../src/agents/muse.js");
    const raw = "Muse error: locator.click: Timeout 60000ms exceeded.\nCall log:\n\u001b[2m  - waiting for locator\u001b[22m\n      - element is not stable";
    expect(toolError(raw)).toBe("Muse error: locator.click: Timeout 60000ms exceeded. (ô nhập tin nhắn của Muse không ổn định — trang Muse chưa tải xong hoặc bị treo)");
  });

  it("recognises Muse downloads by their bytes", () => {
    expect(sniffMedia(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toEqual({ kind: "image", ext: "webp" });
    expect(sniffMedia(Buffer.from("\0\0\0\x20ftypisom\0\0"))).toEqual({ kind: "video", ext: "mp4" });
    expect(sniffMedia(Buffer.from("<html>not media</html>"))).toBeUndefined();
  });

  it("takes the full pictures Muse posted after this request, not earlier ones or the live preview", async () => {
    const { collectMedia } = await import("../src/agents/muse.js");
    const dir = await mkdtemp(path.join(os.tmpdir(), "muse-media-"));
    const webp = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8 "), Buffer.alloc(20_000)]);
    const prompt = "Tạo đúng 1 ảnh, tỉ lệ 9:16.\nA red apple";
    let reads = 0;
    let reloaded = false;
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const call = async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "muse_open_chat") {
        reloaded = true;
        reads = 0;
        return { ok: true };
      }
      const ours = reloaded ? "blob:full" : "blob:preview";
      if (name === "muse_read_chat") {
        reads++;
        const msgs = [
          { role: "user", text: "Tạo đúng 1 ảnh, tỉ lệ 9:16.\nA blue car" },
          { role: "assistant", text: "", media: ["blob:old"] },
          { role: "user", text: `${prompt}\n\n[muse-request:x]`, media: ["blob:attached"] },
          { role: "assistant", text: "Một quả táo đỏ." },
        ];
        if (reads >= 2) msgs.push({ role: "assistant", text: "", media: [ours] });
        return { messages: msgs };
      }
      const urls = ["blob:old", "blob:attached", ours];
      const saved = await Promise.all(urls.map(async (u, i) => {
        const file = path.join(dir, `${i}-${u.slice(5)}.webp`);
        await writeFile(file, webp);
        return { url: "blob", file, bytes: webp.length };
      }));
      return { urls, downloads: { saved } };
    };
    const files = await collectMedia(call, prompt, "https://muse.ai/", dir, undefined, { pollMs: 1 });
    expect(files.map((f) => path.basename(f.path))).toEqual(["2-full.webp"]);
    expect(calls.map((c) => c.name)).toEqual(["muse_read_chat", "muse_read_chat", "muse_open_chat", "muse_read_chat", "muse_read_chat", "muse_media"]);
    expect(calls.find((c) => c.name === "muse_open_chat")?.args.target).toBe("https://muse.ai/");
  });

  it("keeps watching for the clip when Muse first shows a picture in its place", async () => {
    const { collectMedia } = await import("../src/agents/muse.js");
    const dir = await mkdtemp(path.join(os.tmpdir(), "muse-clip-"));
    const webp = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8 "), Buffer.alloc(20_000)]);
    const mp4 = Buffer.concat([Buffer.from("\0\0\0\x20ftypisom\0\0"), Buffer.alloc(20_000)]);
    const prompt = "Tạo 1 video 10 giây";
    let downloads = 0;
    const call = async (name: string) => {
      if (name === "muse_open_chat") return { ok: true };
      if (name === "muse_read_chat") return { messages: [{ role: "user", text: prompt }, { role: "assistant", text: "", media: ["blob:x"] }] };
      downloads++;
      const file = path.join(dir, `${downloads}.bin`);
      await writeFile(file, downloads < 3 ? webp : mp4);
      return { urls: ["blob:x"], downloads: { saved: [{ url: "blob", file, bytes: 20_016 }] } };
    };
    const files = await collectMedia(call, prompt, "", dir, undefined, { pollMs: 1, want: "video", wantMs: 60_000, retryMs: 1 });
    expect(downloads).toBe(3);
    expect(files.map((f) => f.kind)).toEqual(["video"]);
    const left = await import("node:fs/promises").then((fs) => fs.readdir(dir));
    expect(left).toEqual(["3.bin"]);
  });

  it("finds its own message by the bridge's tag, not by the words every clip request opens with", async () => {
    const { collectMedia } = await import("../src/agents/muse.js");
    const { museClipPrompt } = await import("../src/integrations/video/collab.js");
    const dir = await mkdtemp(path.join(os.tmpdir(), "muse-tag-"));
    const mine = museClipPrompt("Máy đặt cố định. 0–4 giây: lá rung.", "short");
    const other = museClipPrompt("Máy đặt cố định. 0–4 giây: tay siết phanh.", "short");
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(20_000)]);
    // Our message never arrived: the thread only holds another clip's request, which opens with the same 120 characters.
    const thread = (withMine: boolean) => [
      { role: "user", text: `${other}\n\n[muse-request:other]` },
      { role: "assistant", text: "", media: ["blob:other"] },
      ...(withMine ? [{ role: "user", text: `${mine}\n\n[muse-request:mine]` }, { role: "assistant", text: "", media: ["blob:mine"] }] : []),
    ];
    const run = async (withMine: boolean) => {
      const call = async (name: string) => {
        if (name === "muse_open_chat") return { ok: true };
        if (name === "muse_read_chat") return { messages: thread(withMine) };
        const urls = thread(withMine).flatMap((m: any) => m.media ?? []);
        const saved = [];
        for (const [i, url] of urls.entries()) {
          const file = path.join(dir, `${withMine}-${i}.bin`);
          await writeFile(file, mp4);
          saved.push({ url, file, bytes: mp4.length });
        }
        return { urls, downloads: { saved } };
      };
      return collectMedia(call, mine, "", dir, undefined, { pollMs: 1, totalMs: 5, marker: "[muse-request:mine]" });
    };
    expect(await run(false)).toEqual([]); // not another clip's video
    expect((await run(true)).map((f) => path.basename(f.path))).toEqual(["true-1.bin"]);
  });

  it("debates, waits for the CEO at the script and the pictures, then animates and cuts", async () => {
    const a = collabAgents();
    let rendered: any;
    const renderer: Renderer = {
      async render(jobDir, input) {
        rendered = input;
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    const { svc } = await service({
      claude: a.claude,
      gemini: a.gemini,
      muse: a.muse,
      renderer,
      collab: { claudeModel: "claude-opus-5-5", geminiModel: "gemini-3.5-flash-lite", rounds: 3 },
    });
    expect(svc.snapshot().config.collab).toBe(true);
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short", clips: "all" });
    await until(() => job.stage === "script_review");
    expect(job.research).toBe("bản nghiên cứu v2");
    expect(job.collab).toMatchObject({ researchAgreed: true, researchRounds: 2, scriptAgreed: true, claudeApproved: true });
    // Claude's rejection went back to Gemini as notes.
    expect(a.prompts.some((p) => p.startsWith("VIDEO SCRIPT:") && p.includes("Câu mở chưa đủ mạnh"))).toBe(true);
    expect([...a.models.claude]).toEqual(["claude-opus-5-5"]);
    expect([...a.models.gemini]).toEqual(["gemini-3.5-flash-lite"]);

    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    expect(a.mediaCalls.length).toBe(3);
    expect(a.mediaCalls[0].prompt).toContain("flat illustration");
    expect(a.muse.peak).toBe(2); // two accounts: two scenes drawn at once, never more
    const before = job.scenes.map((s: any) => s.image);

    await expect(svc.decideImages(job.id, "redo", [{ scene: 2, note: "" }])).rejects.toThrow(/Ghi rõ/);
    await svc.decideImages(job.id, "redo", [{ scene: 2, note: "Sáng hơn" }]);
    await until(() => job.stage === "image_review");
    expect(a.mediaCalls.length).toBe(4);
    expect(a.mediaCalls[3].prompt).toContain("brighter");
    expect(job.scenes[0].image).toBe(before[0]);
    expect(job.scenes[1].image).not.toBe(before[1]);

    await svc.decideImages(job.id, "approve");
    await until(() => job.stage === "final_review");
    const clips = a.mediaCalls.slice(4);
    expect(clips.length).toBe(3);
    expect(clips.find((c) => c.prompt.includes("slow push-in 2"))?.files?.[0]).toContain(job.scenes[1].image);
    expect(rendered.thumbnailScene).toBe(1);
    expect(rendered.thumbnailText).toBe("Ánh sáng tán xạ");
    // The old-style plan (no shots) still renders: each scene is cut automatically into short shots.
    expect(rendered.scenes.every((s: any) => s.clip?.endsWith(".mp4") && s.shots.length >= 1 && s.shots.every((x: any) => x.sec <= 4.5))).toBe(true);
    expect(rendered.scenes[1]).toMatchObject({ transition: "cut" });
    expect(rendered.sfx).toBe("sfx-whoosh.wav");
    expect(job.collab.debate.map((e: any) => e.who)).toContain("muse");
  });

  it("draws AI-collab pictures on Gemini web, retries a failure, and fails the scene (no Muse) after 5 failures in a row", async () => {
    const a = collabAgents();
    const renderer: Renderer = { async render(jobDir) { return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") }; } };
    let calls = 0;
    let broken = true;
    // The first picture fails twice then works; from the 4th call on every try fails, until the drawer is "fixed".
    const geminiWeb = {
      name: "Gemini web",
      mode: "Neon Trung bình",
      async draw(_prompt: string, dir: string, baseName: string) {
        calls++;
        if (broken && (calls <= 2 || calls >= 4)) throw new Error(`hết lượt (${calls})`);
        await writeFile(path.join(dir, `${baseName}.png`), "png");
        return `${baseName}.png`;
      },
      async close() {},
    };
    const { svc } = await service({
      claude: a.claude,
      gemini: a.gemini,
      muse: a.muse,
      renderer,
      geminiWeb,
      geminiWebRetrySec: 0,
      collab: { claudeModel: "m", geminiModel: "g", rounds: 1 },
    });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "failed");
    const log = job.progress.map((l: any) => l.text).join("\n");
    expect(log).toContain("Gemini web lỗi lần 1/5: hết lượt (1)");
    expect(log).toContain("Gemini web lỗi 5 lần liên tiếp");
    // One picture after its retries; the other two scenes failed on their own, and Muse drew nothing.
    expect(job.sceneErrors.map((e: any) => e.scene)).toHaveLength(2);
    expect(a.mediaCalls).toHaveLength(0);
    // Two scenes went through all 5 tries each (scenes are drawn side by side, so the third's share varies).
    expect(calls).toBeGreaterThanOrEqual(1 + 5 + 5);
    const before = calls;
    const kept = job.collab.scenes.find((sc: any) => sc.image)?.image;
    expect(kept).toMatch(/^gw-img-/);

    // Run again: only the missing pictures are drawn.
    broken = false;
    await svc.retry(job.id);
    await until(() => job.stage === "image_review");
    expect(calls).toBe(before + 2);
    expect(job.scenes.every((sc: any) => sc.image.startsWith("gw-img-"))).toBe(true);
    expect(job.scenes.some((sc: any) => sc.image === kept)).toBe(true);
    expect(a.mediaCalls).toHaveLength(0);
  });

  it("stops the video when Gemini web is signed out: says how to sign in, no retry, Muse does not draw", async () => {
    const a = collabAgents();
    const renderer: Renderer = { async render(jobDir) { return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") }; } };
    const { GeminiWebSignedOut } = await import("../src/integrations/video/geminiWeb.js");
    let calls = 0;
    const geminiWeb = { name: "Gemini web", mode: "Neon Cao", async draw(): Promise<string> { calls++; throw new GeminiWebSignedOut(); }, async close() {} };
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, geminiWeb, geminiWebRetrySec: 0, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "failed");
    expect(job.error).toContain("npm run gemini-web:login");
    expect(job.error).toContain("Muse không vẽ thay");
    expect(job.progress.map((l: any) => l.text).join("\n")).not.toContain("lỗi lần 1/5");
    expect(calls).toBeLessThanOrEqual(2); // only the scenes already being drawn side by side learn it
    expect(a.mediaCalls).toHaveLength(0);
  });

  it("stops the video before the first picture when the iPhone can't draw, and draws once it is back", async () => {
    const a = collabAgents();
    const renderer: Renderer = { async render(jobDir) { return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") }; } };
    const { DrawerUnavailable } = await import("../src/integrations/video/iphoneGemini.js");
    let calls = 0;
    let plugged = false;
    const geminiWeb = {
      name: "Gemini iPhone",
      mode: "Neon Cao",
      async check() { if (!plugged) throw new DrawerUnavailable("Không thấy iPhone qua cáp USB"); },
      async draw(_prompt: string, dir: string, baseName: string): Promise<string> {
        calls++;
        // The cable comes out in the middle of the second run.
        if (calls === 2) throw new DrawerUnavailable("WebDriverAgent không chạy");
        await writeFile(path.join(dir, `${baseName}.png`), "png");
        return `${baseName}.png`;
      },
      async close() {},
    };
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, geminiWeb, geminiWebRetrySec: 0, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "failed");
    expect(job.error).toContain("Gemini iPhone không dùng được: Không thấy iPhone qua cáp USB");
    expect(calls).toBe(0);

    plugged = true;
    await svc.retry(job.id);
    await until(() => job.stage === "failed");
    expect(job.error).toContain("WebDriverAgent không chạy");
    expect(job.progress.map((l: any) => l.text).join("\n")).not.toContain("lỗi lần 1/5");

    await svc.retry(job.id);
    await until(() => job.stage === "image_review");
    expect(job.scenes.every((sc: any) => sc.image.startsWith("gw-img-"))).toBe(true);
    expect(a.mediaCalls).toHaveLength(0);
  });

  it("a Muse account that refuses videos for its region is passed over; when all refuse, the clip stage stops for the CEO", async () => {
    const { createMusePoolAgent, MuseVideoBlocked } = await import("../src/agents/muse.js");
    const send = async () => ({ role: "muse" as const, content: "" });
    const asked: string[] = [];
    const account = (label: string, blocked: () => boolean) => ({
      role: "muse" as const,
      label,
      send,
      media: async (_p: string, o: any) => {
        asked.push(`${label}:${o.want}`);
        if (o.want === "video" && blocked()) throw new MuseVideoBlocked("tính năng tạo video hiện không khả dụng cho tài khoản ở khu vực của bạn");
        return { reply: "", files: [], threadUrl: "" };
      },
    });
    let bBlocked = false;
    const pool = createMusePoolAgent([account("a", () => true), account("b", () => bBlocked)], { warn: () => {} });
    await pool.media!("clip", { dir: "/tmp", want: "video" });
    await pool.media!("clip", { dir: "/tmp", want: "video" });
    // "a" is asked once, then only "b" makes clips; pictures still go to either.
    expect(asked.filter((x) => x === "a:video")).toHaveLength(1);
    expect(asked.filter((x) => x === "b:video")).toHaveLength(2);
    bBlocked = true;
    await expect(pool.media!("clip", { dir: "/tmp", want: "video" })).rejects.toMatchObject({ name: "MuseVideoBlocked" });
    // Everyone is asked afresh on the next run.
    asked.length = 0;
    await expect(pool.media!("clip", { dir: "/tmp", want: "video" })).rejects.toMatchObject({ name: "MuseVideoBlocked" });
    expect(asked.sort()).toEqual(["a:video", "b:video"]);

    // An account listed as never making videos is not asked for a clip at all, and does not count as a clip account.
    asked.length = 0;
    bBlocked = false;
    const listed = createMusePoolAgent([account("a", () => true), account("b", () => bBlocked)], { warn: () => {}, noVideo: [0] });
    await listed.media!("clip", { dir: "/tmp", want: "video" });
    await listed.media!("clip", { dir: "/tmp", want: "video" });
    expect(asked).toEqual(["b:video", "b:video"]);
    expect([listed.parallel, listed.clipParallel]).toEqual([1, 1]);
    // The work is split: that account talks, the others make pictures and clips — and only the browsers of the side asked are opened.
    const opened: string[] = [];
    const talked: string[] = [];
    const split = createMusePoolAgent(
      ["talk", "clip1", "clip2"].map((label) => ({
        ...account(label, () => false),
        identity: async () => (opened.push(label), { loggedIn: true, viewerId: label }),
        send: async () => (talked.push(label), { role: "muse" as const, content: "" }),
      })),
      { warn: () => {}, noVideo: [0] },
    );
    asked.length = 0;
    await split.send("hi", {} as any, { talkOnly: true });
    await split.send("hi", {} as any, { talkOnly: true });
    expect(talked).toEqual(["talk", "talk"]);
    expect(opened).toEqual(["talk"]);
    await Promise.all([split.media!("clip", { dir: "/tmp", want: "video" }), split.media!("clip", { dir: "/tmp", want: "video" }), split.media!("pic", { dir: "/tmp", want: "image" })]);
    expect(asked).toHaveLength(3);
    expect(asked.every((x) => !x.startsWith("talk"))).toBe(true);
    expect(opened.sort()).toEqual(["clip1", "clip2", "talk"]);
    // Chat that is not a video's script discussion (the company's code) may use any account.
    talked.length = 0;
    await Promise.all([1, 2, 3].map(() => split.send("code", {} as any)));
    expect(talked.sort()).toEqual(["clip1", "clip2", "talk"]);
    // Listing every account would leave none for clips: the list is ignored.
    expect(createMusePoolAgent([account("a", () => false)], { warn: () => {}, noVideo: [0] }).clipParallel).toBe(1);

    const a = collabAgents();
    const media = a.muse.media!;
    let waited: number | undefined;
    a.muse.media = async (prompt, o) => {
      if (o.want !== "video") return media(prompt, o);
      waited = o.timeoutSec;
      throw new MuseVideoBlocked("tính năng tạo video hiện không khả dụng cho tài khoản ở khu vực của bạn");
    };
    const renderer: Renderer = { async render(jobDir) { return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") }; } };
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: a.muse, renderer, collab: { claudeModel: "m", geminiModel: "g", rounds: 1 } });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", format: "short" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    await svc.decideImages(job.id, "approve");
    await until(() => job.stage === "failed");
    expect(job.failedStage).toBe("animating");
    expect(job.error).toContain("Muse không làm được video");
    expect(job.error).toContain("khu vực của bạn");
    expect(job.progress.map((l: any) => l.text).join("\n")).not.toContain("gửi lại một lần");
    expect(waited).toBe(300);
  });

  it("the Muse pool makes media on one account at a time, and only when every account can", async () => {
    const { createMusePoolAgent } = await import("../src/agents/muse.js");
    const send = async () => ({ role: "muse" as const, content: "" });
    expect(createMusePoolAgent([{ role: "muse", send }, { role: "muse", send, media: async () => ({ reply: "", files: [], threadUrl: "" }) }], { warn: () => {} }).media).toBeUndefined();
    let running = 0;
    let peak = 0;
    const media = async () => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return { reply: "", files: [], threadUrl: "" };
    };
    const pool = createMusePoolAgent([{ role: "muse", send, media }], { warn: () => {} });
    await Promise.all([pool.media!("a", { dir: "/tmp" }), pool.media!("b", { dir: "/tmp" })]);
    expect(peak).toBe(1);
  });

  it("paints out the text Gemini located and sharpens the pictures the render uses", async () => {
    let rendered: any;
    const renderer: Renderer = {
      async render(jobDir, input) {
        rendered = input;
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    const inpainted: number[][][] = [];
    const sharpened: string[] = [];
    const { copyFile } = await import("node:fs/promises");
    const imageFix = {
      inpaint: async (src: string, out: string, boxes: number[][]) => (inpainted.push(boxes), copyFile(src, out)),
      upscale: async () => ({ upscaled: true, size: [1, 1] as [number, number] }),
      upscaleMany: async (pairs: [string, string][]) => {
        for (const [src, out] of pairs) (sharpened.push(path.basename(src)), await copyFile(src, out));
        return pairs.length;
      },
    };
    const textCheck = async (file: string) => (path.basename(file).startsWith("muse-img-") ? { ok: false, note: "Ảnh có chữ", boxes: [[100, 100, 200, 400]] } : { ok: true, note: "" });
    const { svc } = await collabService({ imageFix, textCheck, renderer });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab" });
    await approveToFinal(svc, job);
    expect(inpainted.length).toBe(job.scenes.length);
    expect(job.scenes.every((a: any) => a.image.startsWith("clean-"))).toBe(true);
    expect(job.imageChecks.every((c: any) => c.ok)).toBe(true);
    expect(sharpened.every((f) => f.startsWith("clean-"))).toBe(true);
    expect(rendered.scenes.every((s: any) => s.image.startsWith("hd-clean-"))).toBe(true);
    expect(job.progress.some((p: any) => p.text.includes("đã tự xoá chữ"))).toBe(true);
  });

  it("checks the finished render for AI tells beside the queue, and follows a reference video's form", async () => {
    const decomposed: string[] = [];
    const reaVideo = {
      async decompose(video: string, out: string) {
        decomposed.push(path.basename(video));
        await mkdir(out, { recursive: true });
        await writeFile(path.join(out, "VIDEO.md"), "Hook in 1.5 s, 2.1 s shots, captions word by word.");
        await writeFile(path.join(out, "report.html"), "<html></html>");
        await writeFile(path.join(out, "breakdown.json"), JSON.stringify({ summary: { verdict: "AI 80%", confidence: 0.5 }, shots: [{ start: 0, end: 2, base: { label: "ai_video", probs: { ai_video: 0.86 } }, deterministic: { evidence: ["Warped lid"] } }] }));
      },
    };
    const { svc, a } = await collabService({ reaVideo });
    const { id } = await svc.addReference(Buffer.alloc(20_000, 1), "mp4");
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", reference: id });
    await until(() => job.stage === "script_review");
    expect(job.referenceBrief).toContain("Hook in 1.5 s");
    expect(a.prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))).toContain("=== Reference video ===");
    await approveToFinal(svc, job);
    await until(() => Boolean(job.aiLook));
    expect(decomposed).toEqual([id, "final.mp4"]);
    expect(job.aiLook.shots[0]).toMatchObject({ scene: 1, ai: 0.86, evidence: ["Warped lid"] });
    expect(svc.aiLookFile(job.id, "report.html")).toMatch(/ai-look\/report\.html$/);
    expect(svc.aiLookFile(job.id, "../jobs.json")).toBeUndefined();
  });

  it("reads rea-video's report with Gemini, applies the fixes the CEO picks, shows edited pictures again and rechecks the fixed scenes once", async () => {
    let video: any;
    const reaVideo = {
      async decompose(_v: string, out: string) {
        await mkdir(path.join(out, "shots"), { recursive: true });
        let t = 0;
        const shots = (video?.scenes ?? []).map((a: any) => ((t += a.durationSec), { start: t - a.durationSec, end: t, base: { label: "ai_video", probs: { ai_video: 0.8 } } }));
        for (const k of shots.keys()) for (const end of ["first", "last"]) await writeFile(path.join(out, "shots", `shot_${String(k + 1).padStart(3, "0")}_${end}.jpg`), "jpg");
        await writeFile(path.join(out, "breakdown.json"), JSON.stringify({ summary: { verdict: "AI" }, shots }));
      },
    };
    const calls: { kind: string; model?: string; files?: string[]; prompt: string }[] = [];
    const strong = {
      model: "neon-medium",
      async ask(prompt: string, _s?: AbortSignal, _session?: string, extra?: { model?: string; files?: string[] }) {
        if (prompt.startsWith("AI-LOOK REVIEW:")) {
          calls.push({ kind: "review", model: extra?.model, files: extra?.files, prompt });
          const nums = [...prompt.matchAll(/^Shot (\d+)/gm)].map((m) => Number(m[1]));
          // After the fix, scene 1 looks right.
          const fixed = calls.filter((c) => c.kind === "review").length > 1;
          return { text: JSON.stringify({ shots: nums.map((n) => ({ shot: n, verdict: n === 1 && !fixed ? "major" : "ok", tells: n === 1 && !fixed ? ["ngón tay méo"] : [] })) }) };
        }
        if (prompt.startsWith("AI-LOOK FIX PLAN:")) {
          calls.push({ kind: "propose", model: extra?.model, prompt });
          const items = [
            { scene: 1, kind: "image_edit", severity: "major", problem: "ngón tay méo", fix: "Sửa bàn tay cầm phanh cho đủ năm ngón" },
            { scene: 2, kind: "clip", severity: "major", problem: "clip méo", fix: "Bàn tay giữ nguyên hình dạng, chỉ xe chạy" },
            { scene: 3, kind: "cut", severity: "minor", problem: "nháy hình", fix: "Bỏ đoạn nháy" },
            { scene: 3, kind: "edit", severity: "minor", problem: "chữ dày", fix: "Bớt nhãn chữ trên màn hình" },
          ];
          return { text: "```json\n" + JSON.stringify({ summary: "Cảnh 1 lộ rõ.", items }) + "\n```" };
        }
        throw new Error("unexpected strong prompt");
      },
      async end() {},
    };
    const { svc, a } = await collabService({ reaVideo, strong, aiFixModels: { review: "hydrogen", propose: "neon-high" } });
    expect(svc.snapshot().config.aiFix).toEqual({ review: "hydrogen", propose: "neon-high" });
    video = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", clips: "all" });
    await approveToFinal(svc, video);
    await until(() => Boolean(video.aiLook));
    await svc.analyzeAiLook(video.id);
    await until(() => video.aiFix?.status === "ready");
    // The light model looked at every shot's frames; the strong one planned from its findings.
    expect(calls[0]).toMatchObject({ kind: "review", model: "hydrogen" });
    expect(calls[0].files!.map((f) => path.basename(f))).toEqual(["shot_001_first.jpg", "shot_001_last.jpg", "shot_002_first.jpg", "shot_002_last.jpg", "shot_003_first.jpg", "shot_003_last.jpg"]);
    expect(calls[1]).toMatchObject({ kind: "propose", model: "neon-high" });
    expect(calls[1].prompt).toContain("shot 1 major: ngón tay méo");
    expect(video.aiFix.items.map((i: any) => i.id)).toEqual(["1-image_edit", "2-clip", "3-cut", "3-edit"]);
    const oldPicture = video.collab.scenes[0].image;
    const media = a.mediaCalls.length;

    await expect(svc.applyAiFix(video.id, [])).rejects.toThrow(/Chọn ít nhất/);
    await svc.applyAiFix(video.id, ["1-image_edit", "2-clip", "3-cut", "3-edit"]);
    // An edited picture comes back for approval first; the edit is sent with the old picture attached.
    await until(() => video.stage === "image_review");
    const edit = a.mediaCalls[media];
    expect(edit.prompt).toContain("Sửa bàn tay cầm phanh cho đủ năm ngón");
    expect(edit.files?.[0]).toContain(oldPicture);
    expect(a.mediaCalls.length).toBe(media + 1);
    expect(video.collab.scenes[0].fixNote).toContain("Sửa ảnh");
    expect(video.collab.scenes[2].clipFlags.flat().some((f: any) => f.note.startsWith("Lộ AI"))).toBe(true);
    await svc.decideImages(video.id, "approve");
    await until(() => video.stage === "final_review" && video.aiFix.status === "done");
    // New clips for scene 1 (new picture) and scene 2 (the note), the cut note to Claude, and one recheck of the fixed scenes.
    const motion = a.prompts.filter((p) => p.startsWith("MOTION REQUESTS:")).at(-1)!;
    expect(motion).toContain("Bàn tay giữ nguyên hình dạng, chỉ xe chạy");
    expect(a.prompts.filter((p) => p.startsWith("EDIT PLAN:")).at(-1)).toContain("Cảnh 3: Bớt nhãn chữ trên màn hình");
    expect(a.mediaCalls.slice(media + 1).filter((c) => c.prompt.includes("video")).length).toBe(2);
    expect(calls.filter((c) => c.kind === "review")).toHaveLength(2);
    expect(video.aiFix.before["1"]).toMatchObject({ image: oldPicture, verdict: "major" });
    expect(video.aiFix.after["1"]).toMatchObject({ verdict: "ok" });
    expect(video.aiFix.after["1"].image).not.toBe(oldPicture);
    expect(Object.keys(video.aiFix.after)).toEqual(["1", "2", "3"]);
    // Applying again needs a new analysis; a cut outside every clip is refused rather than reported as applied.
    await expect(svc.applyAiFix(video.id, ["3-cut"])).rejects.toThrow(/Chưa có đề xuất/);
    video.aiFix = { status: "ready", at: "", items: [{ id: "3-cut", scene: 3, kind: "cut", severity: "major", problem: "", fix: "x", from: 9999, to: 10000 }] };
    await expect(svc.applyAiFix(video.id, ["3-cut"])).rejects.toThrow(/Không đề xuất nào áp dụng được/);
    // A rewritten script makes the old analysis and the notes on the cut meaningless.
    await svc.decideFinal(video.id, "revise", "Ngắn hơn");
    await until(() => video.stage === "script_review");
    expect(video.collab.editNotes).toBeUndefined();
    await svc.decideScript(video.id, "approve");
    await until(() => video.stage === "image_review");
    await svc.decideImages(video.id, "approve");
    await until(() => video.stage === "final_review");
    expect(video.aiFix).toBeUndefined();
  });

  it("does not leave an AI-look analysis or recheck running after a restart", async () => {
    const { dataDir } = await service();
    const job = { id: "vid-2", niche: "explainer", format: "short", topic: "x", stage: "final_review", engine: "collab", feedback: [], publish: {}, progress: [], createdAt: "", updatedAt: "", aiLookRunning: true, aiFix: { status: "analyzing", at: "" } };
    const other = { ...job, id: "vid-3", aiFix: { status: "rechecking", at: "" } };
    await writeFile(path.join(dataDir, "jobs.json"), JSON.stringify([job, other]));
    const svc = new VideoService({ dataDir, gemini: null, claude: null, tts: createMockTts(), renderer: fakeRenderer(), publisher: fakePublisher(), defaultVoice: "x" });
    await svc.init();
    const [a, b] = svc.snapshot().jobs as any[];
    expect(a.aiLookRunning).toBe(false);
    expect(a.aiFix).toMatchObject({ status: "failed", error: expect.stringContaining("Dashboard đã dừng") });
    expect(b.aiFix).toMatchObject({ status: "done", error: expect.stringContaining("Dashboard đã dừng") });
  });

  it("is refused without a real Muse that can make media", async () => {
    const a = collabAgents();
    const { svc } = await service({ claude: a.claude, gemini: a.gemini, muse: { role: "muse", send: a.muse.send } as any, collab: { claudeModel: "x", geminiModel: "y", rounds: 2 } });
    expect(svc.snapshot().config.collab).toBe(false);
    await expect(svc.createExplainer({ topic: "Trời xanh", engine: "collab" })).rejects.toThrow(/Muse thật/);
  });
});

describe("explainers that stay clear: still scenes, marks, the clip watch, research on the web", async () => {
  const { markOf, normalizeShots, timeMarks } = await import("../src/integrations/video/shots.js");
  const { parseLocated } = await import("../src/integrations/video/locate.js");
  const { parseWatched } = await import("../src/integrations/video/clipWatch.js");

  it("keeps a mark on a still shot, frames the shot on the marked thing and never marks a clip", () => {
    const box = { x: 60, y: 20, w: 10, h: 10 };
    const shots = normalizeShots(
      [
        { sec: 3, source: "still", zoom: 1.6, cut: "punch", mark: { what: "van xả", kind: "arrow", label: "Van xả trên nắp nồi áp suất", box } },
        { sec: 3, source: "clip", clip: 0, from: 0, mark: { what: "nắp nồi", kind: "ring", box } },
        { sec: 3, source: "still", mark: { what: "kính lúp", kind: "loupe", box } },
      ],
      9,
      [{ sec: 10 }],
    );
    expect(shots[0].mark).toMatchObject({ what: "van xả", kind: "arrow", box });
    expect(shots[0].mark!.label!.split(" ").length).toBeLessThanOrEqual(4);
    expect(shots[0].focus).toEqual({ x: 65, y: 25 });
    expect(shots[1].mark).toBeUndefined();
    // A magnifier is shown over a wide frame.
    expect(shots[2].zoom).toBeLessThanOrEqual(1.15);
    expect(shots[2].cut).not.toBe("punch");
    expect(markOf({ what: "  ", kind: "ring" })).toBeUndefined();
    expect(markOf({ what: "đáy nồi", kind: "sparkle" })!.kind).toBe("ring");
  });

  it("shows a mark when its words are said, drops one that was never located or would share the screen with the card", () => {
    const captions = captionChunks("Nắp nồi đậy kín, có vòng cao su viền quanh.", 0, 5);
    const box = { x: 10, y: 50, w: 30, h: 10 };
    const said = captions.flatMap((c) => c.words!).find((w) => w.text === "vòng")!.start;
    const [a, b] = timeMarks(
      [
        { sec: 5, source: "still", mark: { what: "vòng cao su", kind: "ring", say: "vòng cao su", box } },
        { sec: 3, source: "still", mark: { what: "không thấy", kind: "ring" } },
      ],
      captions,
    );
    expect(a.mark!.at).toBeCloseTo(said, 1);
    expect(b.mark).toBeUndefined();
    const [c] = timeMarks([{ sec: 5, source: "still", mark: { what: "vòng cao su", kind: "ring", box } }], captions, { from: 1, to: 4 });
    expect(c.mark).toBeUndefined();
    // A shot that outlasts the card keeps its mark: it comes up once the card is gone.
    const [d] = timeMarks([{ sec: 7, source: "still", mark: { what: "vòng cao su", kind: "ring", say: "vòng cao su", box } }], captions, { from: 0, to: 3.5 });
    expect(d.mark!.at).toBeCloseTo(3.6, 1);
  });

  it("reads the locator's boxes as percent and refuses a box that is a speck or the whole picture", () => {
    const got = parseLocated('{"found":[{"n":1,"box":[492,452,563,532]},{"n":2,"box":null},{"n":3,"box":[0,0,1000,1000]},{"n":4,"box":[10,10,15,400]}]}', 4);
    expect(got[0]).toEqual({ x: 45.2, y: 49.2, w: 8, h: 7.1 });
    expect(got.slice(1)).toEqual([undefined, undefined, undefined]);
  });

  it("turns what the video watch saw into stretches no shot may use", () => {
    const flags = parseWatched('{"problems":[{"from":7.6,"to":9.8,"what":"Người ngồi ghế tách thành hai người"},{"from":12,"to":13,"what":"ngoài clip"},{"from":3,"to":2,"what":"ngược"}]}', 10);
    expect(flags).toEqual([{ from: 7.3, to: 10, note: "Chuyển động lộ AI: Người ngồi ghế tách thành hai người" }]);
    expect(parseWatched('{"problems":[]}', 10)).toEqual([]);
    expect(() => parseWatched("{}", 10)).toThrow(/problems/);
  });

  const stillScript = {
    scenes: [
      { kind: "example", lines: [{ speaker: "narrator", text: "Câu đọc của cảnh 1." }], visual: "sky picture 1" },
      { kind: "example", lines: [{ speaker: "narrator", text: "Nắp nồi đậy thật kín, và có một vòng cao su viền quanh mép nắp, nên hơi gần như không thoát ra." }], visual: "pot lid" },
      { kind: "motion", lines: [{ speaker: "narrator", text: "Câu đọc của cảnh 3." }], visual: "steam rising" },
    ],
  };
  const markPlan = JSON.stringify({
    scenes: [
      { scene: 1, shots: [{ sec: 1.4, source: "clip", clip: 0, from: 0 }] },
      { scene: 2, shots: [{ sec: 3.4, source: "still", zoom: 1.4, mark: { what: "vòng cao su quanh nắp", kind: "ring", label: "Vòng cao su", say: "vòng cao su" } }, { sec: 3.4, source: "still", mark: { what: "tay cầm bằng vàng", kind: "arrow", label: "Tay cầm" } }] },
      { scene: 3, shots: [{ sec: 1.4, source: "clip", clip: 0, from: 0 }] },
    ],
    thumbnail: { scene: 2, text: "Vòng cao su" },
  });

  it("makes clips only for the opening and the scenes that move, marks what the locator finds and avoids what the watch flagged", async () => {
    let rendered: any;
    const renderer: Renderer = {
      async render(jobDir, input) {
        rendered = input;
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    const located: string[][] = [];
    const watched: string[] = [];
    const { svc, a } = await collabService(
      {
        renderer,
        locate: async (_image, things) => (located.push(things), things.map((t) => (t.includes("cao su") ? { x: 0, y: 50, w: 100, h: 10 } : undefined))),
        clipWatch: async (file, request) => (watched.push(file), request?.includes("push-in 3") ? [{ from: 0, to: 10, note: "Chuyển động lộ AI: hơi nước chảy ngược" }] : []),
      },
      { script: stillScript, answer: (who, p) => (who === "claude" && p.startsWith("EDIT PLAN:") ? markPlan : undefined) },
    );
    const job: any = await svc.createExplainer({ topic: "Vì sao nồi áp suất nấu nhanh", engine: "collab", format: "short" });
    expect(job.clipScenes).toBe("motion");
    await approveToFinal(svc, job);
    // Three pictures, then a clip for scene 1 (the opening) and scene 3 (motion) — and scene 3 once more, after the watch found no clean stretch.
    expect(a.mediaCalls.filter((c) => c.prompt.includes("video")).length).toBe(3);
    expect(job.collab.scenes[1].clip).toBeUndefined();
    expect(a.prompts.find((p) => p.startsWith("EDIT PLAN:"))).toContain("NO CLIP");
    expect(located).toEqual([["vòng cao su quanh nắp", "tay cầm bằng vàng"]]);
    const [ring, missed] = rendered.scenes[1].shots;
    expect(ring.mark).toMatchObject({ kind: "ring", label: "Vòng cao su", box: { x: 0, y: 50, w: 100, h: 10 } });
    expect(ring.mark.at).toBeGreaterThan(0.3);
    expect(ring.focus).toEqual({ x: 50, y: 55 });
    expect(ring.zoom).toBe(1);
    expect(missed.mark).toBeUndefined();
    expect(job.collab.unfound[1]).toEqual(["tay cầm bằng vàng"]);
    // Both clips of scene 3 gave the AI away: the scene falls back to its picture.
    expect(watched.length).toBe(3);
    expect(job.collab.scenes[2].degraded).toContain("hơi nước chảy ngược");
    expect(rendered.scenes[2].clips).toEqual([]);
    expect(rendered.scenes[2].shots.every((s: any) => s.source === "still")).toBe(true);
    expect(rendered.scenes[0].shots[0].source).toBe("clip");
  });

  it("reads how each scene is made from the script: shotType routes it, the trigger word is timed, a still's callout reaches the cut", async () => {
    const parsed = parseScript(
      JSON.stringify({
        title: "t",
        scenes: [
          { lines: [{ speaker: "narrator", text: "Nước sôi bùng lên trong nồi." }], visual: "boiling water", kind: "motion", shot_type: "[VIDEO_AI]", trigger_word: "sôi bùng lên", reality_anchor: { physical_truth: "Bọt khí nổi đều", setting_locale: "bếp nhà" }, callout: { what: "bọt khí", kind: "ring" } },
          { lines: [{ speaker: "narrator", text: "Van xả nằm trên nắp." }], visual: "lid", kind: "example", shotType: "ANH_TINH", triggerWord: "tay cầm", callout: { what: "van xả trên nắp", kind: "zoom", label: "Van xả của nồi áp suất" } },
          { lines: [{ speaker: "narrator", text: "Hơi dồn lại." }], visual: "steam", kind: "concept", shotType: "SO_DO" },
        ],
      }),
    );
    expect(parsed.scenes[0]).toMatchObject({ shotType: "video_ai", triggerWord: "sôi bùng lên", realityAnchor: { truth: "Bọt khí nổi đều", setting: "bếp nhà" } });
    // A callout belongs to a still; a trigger word the lines do not say is dropped; a diagram is a process.
    expect(parsed.scenes[0].callout).toBeUndefined();
    expect(parsed.scenes[1]).toMatchObject({ shotType: "still", callout: { what: "van xả trên nắp", kind: "ring", label: "Van xả của nồi" } });
    expect(parsed.scenes[1].triggerWord).toBeUndefined();
    expect(parsed.scenes[2]).toMatchObject({ shotType: "diagram", kind: "process" });

    let rendered: any;
    const renderer: Renderer = {
      async render(jobDir, input) {
        rendered = input;
        await writeFile(path.join(jobDir, "final.mp4"), "mp4");
        await writeFile(path.join(jobDir, "thumbnail.png"), "png");
        return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
      },
    };
    const typed = {
      scenes: [
        { kind: "example", shotType: "still", lines: [{ speaker: "narrator", text: "Câu đọc của cảnh 1." }], visual: "pot" },
        { kind: "example", shotType: "still", triggerWord: "vòng cao su", realityAnchor: { truth: "Vòng cao su đen nằm trong rãnh mép nắp", setting: "bếp nhà ở Việt Nam" }, callout: { what: "vòng cao su quanh nắp", kind: "ring", label: "Vòng cao su" }, lines: [{ speaker: "narrator", text: "Nắp nồi đậy thật kín, và có một vòng cao su viền quanh mép nắp, nên hơi gần như không thoát ra." }], visual: "pot lid" },
        { kind: "motion", shotType: "video_ai", triggerWord: "cảnh 3", lines: [{ speaker: "narrator", text: "Câu đọc của cảnh 3." }], visual: "steam rising" },
      ],
    };
    const { svc, a } = await collabService({ renderer, locate: async (_i, things) => things.map(() => ({ x: 0, y: 50, w: 100, h: 10 })) }, { script: typed });
    const job: any = await svc.createExplainer({ topic: "Vì sao nồi áp suất nấu nhanh", engine: "collab", format: "short" });
    await approveToFinal(svc, job);
    const script = a.prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))!;
    expect(script).toContain('"shotType"');
    expect(script).toContain("realityAnchor");
    // Scene 1 is the opening, but the script made it a still: only scene 3 gets a clip.
    expect(a.mediaCalls.filter((c) => c.prompt.includes("video")).length).toBe(1);
    const requests = a.prompts.find((p) => p.startsWith("IMAGE REQUESTS:"))!;
    expect(requests).toContain("the real thing (draw it as it is): Vòng cao su đen nằm trong rãnh mép nắp");
    expect(requests).toContain('with a pointer on "vòng cao su quanh nắp"');
    const plan = a.prompts.find((p) => p.startsWith("EDIT PLAN:"))!;
    expect(plan).toMatch(/trigger word "vòng cao su" said at \d/);
    expect(plan).toContain("the script's pointer: ring on");
    // The fake editor planned no mark: the code put the script's callout on the cut, timed to the trigger word.
    expect(job.scenes[1].triggerMs).toBeGreaterThan(1000);
    const marked = rendered.scenes[1].shots.find((s: any) => s.mark);
    expect(marked.mark).toMatchObject({ what: "vòng cao su quanh nắp", kind: "ring", label: "Vòng cao su", say: "vòng cao su" });
    expect(marked.source).toBe("still");
    expect(rendered.scenes[2].shots.some((s: any) => s.mark)).toBe(false);
  });

  it("lets the visual researcher search first, gives Claude its notes to judge, and has it write the picture requests", async () => {
    const asked: { prompt: string; model?: string }[] = [];
    let down = false;
    const strong: any = {
      model: "gemini-4-neon-medium",
      async ask(prompt: string, _s: unknown, _session: unknown, extra: any) {
        asked.push({ prompt, model: extra?.model });
        if (down) throw new Error("agy failed");
        if (prompt.startsWith("FIELD RESEARCH:")) return { text: prompt.includes("\nNGOÀI ĐỜI TRÔNG RA SAO\n") ? "NGOÀI ĐỜI TRÔNG RA SAO\n- Nồi áp suất: nắp có van xả ở giữa" : "ĐÃ TRA CỨU\n- Nước sôi ở 100 độ (sgk)" };
        return { text: JSON.stringify({ style: "ảnh chụp đời thường", scenes: [1, 2, 3].map((n) => ({ scene: n, request: `field draw ${n}` })) }) };
      },
      end: async () => {},
    };
    const { svc, a } = await collabService({ strong, collab: { claudeModel: "claude-opus-5-5", geminiModel: "gemini-3.5-flash-lite", rounds: 3, visualModel: "gemini-4-hydrogen-high" } });
    const job: any = await svc.createExplainer({ topic: "Vì sao nồi áp suất nấu nhanh", engine: "collab" });
    await until(() => job.stage === "script_review");
    // The lookup is two turns at once, one per half; both halves reach Claude.
    expect(asked.slice(0, 2).map((x) => x.model)).toEqual(["gemini-4-hydrogen-high", "gemini-4-hydrogen-high"]);
    expect(asked.slice(0, 2).every((x) => x.prompt.startsWith("FIELD RESEARCH:"))).toBe(true);
    const research = a.prompts.find((p) => p.startsWith("RESEARCH:"))!;
    expect(research).toContain("nắp có van xả ở giữa");
    expect(research).toContain("Nước sôi ở 100 độ");
    expect(research).toContain("Claude sửa");
    expect(job.collab.debate[0]).toMatchObject({ stage: "research", who: "gemini" });
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "image_review");
    expect(asked[2].prompt.startsWith("IMAGE REQUESTS:")).toBe(true);
    expect(a.mediaCalls[0].prompt).toContain("field draw");
    expect(a.prompts.some((p) => p.startsWith("IMAGE REQUESTS:"))).toBe(false);

    // The researcher is down: Claude writes from recall and Gemini's own conversation writes the requests.
    down = true;
    const second: any = await svc.createExplainer({ topic: "Vì sao biển mặn", engine: "collab" });
    await until(() => second.stage === "script_review");
    expect(a.prompts.filter((p) => p.startsWith("RESEARCH:")).pop()).not.toContain("Field research");
    await svc.decideScript(second.id, "approve");
    await until(() => second.stage === "image_review");
    expect(a.prompts.some((p) => p.startsWith("IMAGE REQUESTS:"))).toBe(true);
  });
});
