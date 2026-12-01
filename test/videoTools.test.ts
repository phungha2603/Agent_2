import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Agent } from "../src/types.js";
import { VideoService, type VideoDeps } from "../src/integrations/video/service.js";
import { createMockTts } from "../src/integrations/video/providers.js";
import { parseVerdict } from "../src/integrations/video/textCheck.js";
import { parseBreakdown } from "../src/integrations/video/aiLook.js";
import { BED_LUFS, createSfxLibrary, gainUnder, pickSound, voiceDb } from "../src/integrations/video/sfx.js";
import { parseEditPlan } from "../src/integrations/video/collab.js";
import { loadPromptLibrary } from "../src/integrations/video/promptLibrary.js";
import { hyperframesScenePrompt } from "../src/integrations/video/hyperframes.js";
import { listStyles, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import type { Renderer } from "../src/integrations/video/render.js";
import type { Publisher } from "../src/integrations/video/publish.js";

const tmp = () => mkdtemp(path.join(os.tmpdir(), "vtools-"));

const script = {
  title: "Vì sao trời xanh",
  description: "Mô tả.\n#khoahoc",
  tags: ["khoa học"],
  thumbnailText: "Trời xanh",
  scenes: [
    { lines: [{ speaker: "narrator", text: "Bầu trời thật ra không xanh?" }], visual: "sky", onScreenText: "Không xanh?", kind: "concept" },
    { lines: [{ speaker: "narrator", text: "Ánh sáng xanh bị tán xạ mạnh hơn ánh sáng đỏ." }], visual: "light", kind: "compare" },
  ],
};

function deps(over: Partial<VideoDeps>, dataDir: string, rendered?: { input?: any }): VideoDeps {
  const renderer: Renderer = {
    async render(jobDir, input) {
      if (rendered) rendered.input = input;
      await writeFile(path.join(jobDir, "final.mp4"), "mp4");
      await writeFile(path.join(jobDir, "thumbnail.png"), "png");
      return { video: path.join(jobDir, "final.mp4"), thumbnail: path.join(jobDir, "thumbnail.png") };
    },
  };
  const publisher = { youtubeReady: false, facebookReady: false } as unknown as Publisher;
  return { dataDir, gemini: null, claude: null, tts: createMockTts(), renderer, publisher, defaultVoice: "mock-female", ...over };
}

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 500 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(cond()).toBe(true);
};

/** Claude writing the script (and its polish); `extra` answers the other prompts. */
const writer = (prompts: string[], extra?: (p: string, o: any) => Promise<string | undefined>): Agent => ({
  role: "claude",
  async send(p, _c, o) {
    prompts.push(p);
    const other = await extra?.(p, o);
    return { role: "claude", content: other ?? "NOTES:\n- ổn\n```json\n" + JSON.stringify(script) + "\n```" };
  },
});

describe("video tools: parsing and prompts", () => {
  it("keeps the boxes Gemini gives around text, dropping malformed ones", () => {
    const v = parseVerdict('{"text": true, "garbled": false, "what": "biển hiệu", "boxes": [[10, 20, 80, 300], [5, 5, 2, 9], "x", [0, 0, 1200, 10]]}');
    expect(v).toEqual({ ok: false, note: "Ảnh có chữ/số: biển hiệu", boxes: [[10, 20, 80, 300]] });
    expect(parseVerdict('{"text": false}')).toEqual({ ok: true, note: "" });
  });

  it("flags a picture that shows another thing than the narration names", () => {
    expect(parseVerdict('{"text": false, "match": false, "mismatch": "Lời nói ô tô số tự động, hình là xe tay ga"}')).toEqual({ ok: true, note: "", mismatch: "Lời nói ô tô số tự động, hình là xe tay ga" });
    expect(parseVerdict('{"text": false, "match": true, "mismatch": ""}')).toEqual({ ok: true, note: "" });
    expect(parseVerdict('{"text": false, "split": true}')).toEqual({ ok: true, note: "", split: true });
  });

  it("picks a real sound from Openverse's noisy answers: CC0, the right length, the words in the title, no music", () => {
    const r = (title: string, duration: number, license = "cc0") => ({ title, duration, license, url: `https://x/${title}.mp3` });
    const found = [r("Wind chimes 1", 3000), r("winter wind 01c", 392_000), r("Wind Gust", 3200, "by"), r("Soft Wind Blowing", 4200)];
    expect(pickSound(found, "wind", "spot")?.title).toBe("Soft Wind Blowing");
    expect(pickSound([r("winter wind 01c", 392_000), r("wind in the trees", 120_000)], "wind", "bed")?.title).toBe("wind in the trees");
    expect(pickSound([r("Nissan skyline Gtr Brakes", 5900)], "brake squeal", "spot")?.title).toBe("Nissan skyline Gtr Brakes"); // plural, slightly long: cut to length later
    expect(pickSound([r("Car Crash Edit Two", 3000)], "brake squeal", "spot")).toBeUndefined();
  });

  it("puts sounds under the voice, keeps what the cut asks for to plain English keywords, and finds nothing offline", async () => {
    const tone = Buffer.alloc(44100 * 2);
    for (let i = 0; i < 44100; i++) tone.writeInt16LE(Math.round(Math.sin(i / 20) * 0.2 * 32767), i * 2);
    const voice = voiceDb([{ sampleRate: 44100, channels: 1, bitsPerSample: 16, data: tone }])!;
    expect(voice).toBeGreaterThan(-18);
    expect(voice).toBeLessThan(-16); // a 0.2 sine is about -17 dBFS RMS
    expect(20 * Math.log10(gainUnder(voice, BED_LUFS, 22))).toBeCloseTo(voice - 22 - BED_LUFS, 0);
    const plan = parseEditPlan(
      JSON.stringify({ scenes: [{ scene: 1, ambience: "Street Traffic!", sounds: [{ at: 99, sound: "brake squeal" }, { at: 1, sound: "tiếng gió" }, { at: 2, sound: "pop" }, { at: 2.5, sound: "whoosh" }] }], thumbnail: { scene: 1, text: "x" } }),
      [{ seconds: 4, clips: [10] }],
      "x",
    );
    expect(plan.scenes[0].ambience).toBe("street traffic");
    expect(plan.scenes[0].sounds).toEqual([{ at: 3.7, sound: "brake squeal" }, { at: 2, sound: "pop" }]); // a Vietnamese keyword finds nothing: dropped
    const lib = createSfxLibrary({ dir: await tmp(), online: false });
    expect(await lib.find("jet engine", "spot")).toBeUndefined();
    expect((await lib.names()).bed).toContain("wind");
  });

  it("reads rea-video's breakdown into the shots that give the AI away, mapped to our scenes", () => {
    const shot = (start: number, end: number, label: string, ai: number, evidence: string[]) => ({ start, end, base: { label, probs: { ai_video: ai } }, deterministic: { evidence } });
    const dup = (n: number) => `Duplicate frames follow a 24→30 pattern (${n}%, period 5)`;
    const r = parseBreakdown(
      {
        summary: { verdict: "AI video 90%", confidence: 0.6, vlm: "No VLM; pixels only" },
        shots: [shot(0, 3, "ai_video", 0.9, [dup(13), "Warped hands"]), shot(3, 5, "still_motion", 0.2, [dup(14)]), shot(5, 9, "ai_video", 0.7, [dup(12)])],
      },
      [0, 4],
    );
    expect(r.aiShare).toBeCloseTo(7 / 9, 2);
    expect(r.vlm).toBe(false);
    expect(r.common).toEqual([dup(13)]);
    expect(r.shots.map((s) => [s.scene, s.label, s.evidence])).toEqual([
      [1, "ai_video", ["Warped hands"]],
      [1, "still_motion", []],
      [2, "ai_video", []],
    ]);
  });

  it("writes the whole prompt library to one file and picks explainer ideas first", async () => {
    const repo = await tmp();
    await mkdir(path.join(repo, "data"), { recursive: true });
    await writeFile(
      path.join(repo, "data", "videos.json"),
      JSON.stringify([
        { slug: "a", category: "3d", tech_tags: ["three.js"], prompt: "A spinning planet with rings" },
        { slug: "b", category: "explainer", tech_tags: ["canvas"], prompt: "Explain a recipe step by step with a chart of measurements" },
        { slug: "c", category: "motion", tech_tags: [], prompt: "" },
      ]),
    );
    const lib = await loadPromptLibrary(repo, await tmp());
    expect(lib.count).toBe(2);
    expect(await readFile(lib.file, "utf8")).toContain("## explainer (1)");
    expect(lib.pick("process steps chart", 1)[0].slug).toBe("b");
  });

  it("tells Claude how to build a HyperFrames scene: short Vietnamese labels, the caption band kept clear, no clipboard", () => {
    const p = hyperframesScenePrompt(
      { scene: 2, seconds: 5.4, format: "short", kind: "compare", narration: "Xanh mạnh hơn đỏ.", onScreenText: "Xanh > Đỏ", videoTitle: "Trời xanh" },
      { repo: "/hf", bin: "/bin/hyperframes", outFile: "/job/hf.mp4" },
    );
    expect(p.startsWith("HYPERFRAMES SCENE:")).toBe(true);
    expect(p).toContain("short Vietnamese label of at most 3 words");
    expect(p).toContain('one-line title "Xanh > Đỏ"');
    expect(p).toContain("1080×1920, exactly 5.4 s");
    expect(p).toContain("58% to 74%");
    expect(p).toContain("do not run `hyperframes add`");
    expect(p).toContain("/bin/hyperframes render --quality looks -o /job/hf.mp4");
  });

  it("lists the film styles that need no outside image generator, and briefs Claude completely", async () => {
    const lib = await tmp();
    for (const [slug, extra] of [["blueprint", {}], ["manga", { needs: ["image-generation"] }], ["_template", {}]] as const) {
      await mkdir(path.join(lib, "styles", slug), { recursive: true });
      await writeFile(path.join(lib, "styles", slug, "style.json"), JSON.stringify({ slug, en: slug.toUpperCase(), category_en: "Lines", line: "A plan draws itself.", uses: ["Tech"], ...extra }));
    }
    const styles = await listStyles(lib);
    expect(styles.map((s) => s.slug)).toEqual(["blueprint"]);
    const p = styledFilmPrompt({ lib, style: styles[0], project: "/job/film", script: script as any, format: "short", seconds: 12.5 });
    expect(p.startsWith("STYLED FILM:")).toBe(true);
    expect(p).toContain("never ask");
    expect(p).toContain("/job/film/narration.wav (12.5 s)");
    expect(p).toContain("Vietnamese with full diacritics");
    expect(p).toContain("1080x1920");
    expect(p).toContain("Bầu trời thật ra không xanh?");
  });
});

describe("video tools in the pipeline", () => {
  it("makes a styled film: our narration and its timings handed to Claude, the film it builds becomes the video", async () => {
    const lib = await tmp();
    await mkdir(path.join(lib, "styles", "blueprint"), { recursive: true });
    await writeFile(path.join(lib, "styles", "blueprint", "style.json"), JSON.stringify({ slug: "blueprint", en: "Blueprint", category_en: "Lines" }));
    const prompts: string[] = [];
    let brief: any;
    const claude = writer(prompts, async (p, o) => {
      if (!p.startsWith("STYLED FILM:")) return undefined;
      brief = { opts: o, timings: JSON.parse(await readFile(path.join(o.cwd, "narration.json"), "utf8")), voice: await readFile(path.join(o.cwd, "narration.wav")).then((b) => b.length) };
      await writeFile(path.join(o.cwd, "film.mp4"), "film");
      return "FILM: done";
    });
    const svc = new VideoService(deps({ claude, styledFilm: { lib, model: "m" } }, await tmp()));
    await svc.init();
    await expect(svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "nope" })).rejects.toThrow(/phong cách/);
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "blueprint" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(brief.opts).toMatchObject({ permitTools: true, model: "m", tools: "Read,Write,Edit,Bash,Glob,Grep" });
    expect(brief.voice).toBeGreaterThan(44);
    expect([...new Set(brief.timings.lines.map((l: any) => l.scene))]).toEqual([1, 2]);
    expect(brief.timings.words.length).toBeGreaterThan(5);
    expect(job.output).toMatch(/^film-.*\.mp4$/);
    expect(job.styled).toEqual({ slug: "blueprint", name: "Blueprint" });
  });
});
