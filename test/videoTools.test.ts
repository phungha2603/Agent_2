import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Agent } from "../src/types.js";
import { VideoService, type VideoDeps } from "../src/integrations/video/service.js";
import { createMockImages, createMockTts } from "../src/integrations/video/providers.js";
import { parseVerdict } from "../src/integrations/video/textCheck.js";
import { parseBreakdown } from "../src/integrations/video/aiLook.js";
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
  return { dataDir, gemini: null, claude: null, tts: createMockTts(), images: { ai: createMockImages(), stock: createMockImages() }, renderer, publisher, defaultVoice: "mock-female", ...over };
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

  it("tells Claude how to build a HyperFrames scene: exact Vietnamese text, the caption band kept clear, no clipboard", () => {
    const p = hyperframesScenePrompt(
      { scene: 2, seconds: 5.4, format: "short", kind: "compare", narration: "Xanh mạnh hơn đỏ.", onScreenText: "Xanh > Đỏ", graphic: { title: "Tán xạ", items: ["Xanh: mạnh", "Đỏ: yếu"] }, videoTitle: "Trời xanh" },
      { repo: "/hf", bin: "/bin/hyperframes", outFile: "/job/hf.mp4" },
    );
    expect(p.startsWith("HYPERFRAMES SCENE:")).toBe(true);
    expect(p).toContain('"Tán xạ", "Xanh: mạnh", "Đỏ: yếu"');
    expect(p).toContain('already shows "Xanh > Đỏ" as a label');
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
  it("paints out the text Gemini located and sharpens the pictures the render uses", async () => {
    const rendered: { input?: any } = {};
    const inpainted: number[][][] = [];
    const sharpened: string[] = [];
    const imageFix = {
      inpaint: async (src: string, out: string, boxes: number[][]) => (inpainted.push(boxes), copyFile(src, out)),
      upscale: async () => ({ upscaled: true, size: [1, 1] as [number, number] }),
      upscaleMany: async (pairs: [string, string][]) => {
        for (const [src, out] of pairs) (sharpened.push(path.basename(src)), await copyFile(src, out));
        return pairs.length;
      },
    };
    const textCheck = async (file: string) => (path.basename(file).startsWith("img-") ? { ok: false, note: "Ảnh có chữ", boxes: [[100, 100, 200, 400]] } : { ok: true, note: "" });
    const svc = new VideoService(deps({ imageFix, textCheck }, await tmp(), rendered));
    await svc.init();
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", imageSource: "ai" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(inpainted.length).toBe(job.scenes.length);
    expect(job.scenes.every((a: any) => a.image.startsWith("clean-"))).toBe(true);
    expect(job.imageChecks.every((c: any) => c.ok)).toBe(true);
    expect(sharpened.every((f) => f.startsWith("clean-"))).toBe(true);
    expect(rendered.input.scenes.every((s: any) => s.image.startsWith("hd-clean-"))).toBe(true);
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
    const prompts: string[] = [];
    const svc = new VideoService(deps({ reaVideo, claude: writer(prompts) }, await tmp()));
    await svc.init();
    const { id } = await svc.addReference(Buffer.alloc(20_000, 1), "mp4");
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", imageSource: "ai", reference: id });
    await until(() => job.stage === "script_review");
    expect(job.referenceBrief).toContain("Hook in 1.5 s");
    expect(prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))).toContain("=== Reference video ===");
    await svc.decideScript(job.id, "approve");
    await until(() => Boolean(job.aiLook));
    expect(decomposed).toEqual([id, "final.mp4"]);
    expect(job.aiLook.shots[0]).toMatchObject({ scene: 1, ai: 0.86, evidence: ["Warped lid"] });
    expect(svc.aiLookFile(job.id, "report.html")).toMatch(/ai-look\/report\.html$/);
    expect(svc.aiLookFile(job.id, "../jobs.json")).toBeUndefined();
  });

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
