import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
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
import { FILM_REVIEW_ROUNDS, STYLE_TURNS, filmFixPrompt, filmReviewPrompt, filmWatchPrompt, listStyles, mixProblem, parseFilmReview, parseFilmWatch, parseProposal, reviewTimes, styleDebate, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { polishPrompt, scriptLint, scriptPrompt } from "../src/integrations/video/script.js";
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
    const cued = styledFilmPrompt({ lib, style: styles[0], project: "/job/film", script: { ...script, scenes: [{ ...script.scenes[0], triggerWord: "Bầu trời" }] } as any, format: "short", seconds: 4, idea: "Mọi thứ vẽ trên giấy kẻ ô." });
    expect(cued).toContain('"showsWhenSaid":"Bầu trời"');
    expect(cued).toContain("Visual direction, settled with the art director");
    expect(cued).toContain("Mọi thứ vẽ trên giấy kẻ ô.");
    expect(cued).toContain("never more than half a second late");
    expect(p).not.toContain("3D notes");
    expect(p).toContain("Motion craft");
    expect(p).toContain("Sound craft");
    expect(p).toContain("True peak never above −1.5 dBTP");
    expect(p).toContain("arrives exactly at the trigger second");
    const solid = styledFilmPrompt({ lib, style: { ...styles[0], category: "3D & Miniature" }, project: "/job/film", script: script as any, format: "short", seconds: 12.5 });
    expect(solid).toContain("3D notes (three.js r170");
    expect(solid).toContain("mixer.setTime(t)");
    expect(solid).toContain("Motion craft");
    expect(solid).toContain("Finish with one line: FILM:");
  });

  it("writes and judges the script of a styled film without the photograph rules", () => {
    const job: any = { topic: "Vì sao trời xanh", format: "short", duration: "60s", feedback: [], engine: "styled", styled: { slug: "blueprint", name: "Blueprint", idea: "Bản vẽ kỹ thuật tự hiện nét." } };
    const write = scriptPrompt({ job, brief: "bản nghiên cứu" });
    expect(write).toContain('animation draws in the "Blueprint" style');
    expect(write).toContain("Visual direction agreed for it: Bản vẽ kỹ thuật tự hiện nét.");
    expect(write).toContain("- triggerWord:");
    expect(write).toContain("One beat per scene");
    for (const photo of ["One subject per scene", "realityAnchor", "shotType", "one real photograph", "no readable text"]) expect(write).not.toContain(photo);
    const muse = scriptCritiquePrompt(job, "bản nghiên cứu", script as any);
    expect(muse.startsWith("SCRIPT CRITIQUE:")).toBe(true);
    expect(muse).toContain('phong cách "Blueprint"');
    expect(muse).toContain("được có chữ và số tiếng Việt");
    expect(muse).not.toContain("ảnh AI vẽ sai chữ");
    const claude = scriptReviewPrompt(job, "bản nghiên cứu", script as any);
    expect(claude.startsWith("SCRIPT REVIEW:")).toBe(true);
    expect(claude).toContain("Words and numbers drawn in the picture are fine");
    for (const photo of ["realityAnchor", "video_ai", "needs text in it"]) expect(claude).not.toContain(photo);
    expect(polishPrompt(job, script as any, "bản nghiên cứu", [])).not.toContain("One subject per scene");
    // The same prompts of an AI-collab explainer keep their rules.
    expect(scriptPrompt({ job: { ...job, engine: "collab", styled: undefined }, brief: "b" })).toContain("One subject per scene");
    const some = { ...script, scenes: [{ ...script.scenes[0], triggerWord: "Bầu trời" }, script.scenes[1]] };
    expect(scriptLint(some as any).map((x) => x.text).join("\n")).toMatch(/Thiếu "triggerWord"/);
    expect(scriptLint(some as any).map((x) => x.text).join("\n")).not.toMatch(/shotType|realityAnchor/);
  });

  it("flags a styled script that looks like slides, and a mix off the target", () => {
    const sc = (visual: string, text = "") => ({ lines: [{ speaker: "narrator", text: "Một câu." }], visual, triggerWord: "Một", onScreenText: text });
    const same = { scenes: [sc("A grid of boxes appears"), sc("A grid of boxes fills"), sc("A grid of boxes glows")] };
    expect(scriptLint(same as any).map((x) => x.text).join("\n")).toMatch(/Ba cảnh liền nhau/);
    const varied = { scenes: [sc("A grid of boxes appears"), sc("Two bars compare"), sc("A grid of boxes glows")] };
    expect(scriptLint(varied as any).map((x) => x.text).join("\n")).not.toMatch(/Ba cảnh liền nhau/);
    const texty = { scenes: ["a", "b c", "d e f", "g h i j", "k l m n o"].map((v) => sc(v, "Nhãn")) };
    expect(scriptLint(texty as any).map((x) => x.text).join("\n")).toMatch(/cảnh có chữ trên màn hình/);
    expect(mixProblem({ lufs: -14.5, truePeak: -2 })).toBeUndefined();
    expect(mixProblem({ lufs: -22, truePeak: -2 })).toMatch(/-22.0 LUFS/);
    expect(mixProblem({ lufs: -14, truePeak: 0.3 })).toMatch(/dBTP/);
    expect(mixProblem(undefined)).toBeUndefined();
  });

  it("reads a style proposal: only listed styles, and a yes only to the style on the table", () => {
    const styles = [{ slug: "blueprint" }, { slug: "chalkboard" }] as any;
    const idea = "Mọi thứ hiện ra như nét phấn trên bảng đen, con số viết tay ở góc.";
    const theirs = { style: "blueprint", why: "", idea, alternates: [], agree: false };
    expect(() => parseProposal('{"style": "oil-paint", "idea": "' + idea + '"}', styles)).toThrow(/listed slugs/);
    expect(() => parseProposal('{"style": "chalkboard", "idea": "ngắn"}', styles)).toThrow(/idea/);
    expect(parseProposal('{"agree": true, "style": "blueprint", "idea": ""}', styles, theirs).agree).toBe(true);
    expect(parseProposal('{"agree": true, "style": "chalkboard", "idea": "' + idea + '"}', styles, theirs).agree).toBe(false);
    expect(parseProposal('{"style": "chalkboard", "alternates": ["blueprint", "nope", "chalkboard"], "idea": "' + idea + '"}', styles).alternates).toEqual(["blueprint"]);
    // Claude, 03/12/2026: a first block without "idea", then the complete one.
    const twice = '```json\n{"style": "chalkboard", "why": "x"}\n```\n\nBản đầy đủ:\n\n```json\n{"style": "chalkboard", "why": "x", "idea": "' + idea + '"}\n```';
    expect(parseProposal(twice, styles).idea).toBe(idea);
    expect(() => parseProposal('```json\n{"style": "chalkboard"}\n```\n```json\n{"style": "chalkboard", "idea": "ngắn"}\n```', styles)).toThrow(/idea/);
  });

  it("lets Claude and Gemini settle the style: blind first, then in turn, five turns each at most", async () => {
    const lib = await tmp();
    const styles = [
      { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: ["Tech"] },
      { slug: "chalkboard", name: "Chalkboard", category: "Lines", line: "Chalk on a board.", uses: ["School"] },
    ];
    await mkdir(path.join(lib, "styles", "chalkboard"), { recursive: true });
    await writeFile(path.join(lib, "styles", "chalkboard", "STYLE.md"), "CHALK GUIDE");
    const idea = (who: string, n: number) => `Hướng hình của ${who}, lượt ${n}: mọi thứ hiện ra bằng nét vẽ tay, con số viết lớn ở giữa.`;
    const run = async (geminiAgreesAt?: number, fixed?: any, ruling = "B") => {
      const seen: { who: string; prompt: string; model?: string }[] = [];
      const turns = { claude: 0, gemini: 0 };
      const agent = (who: "claude" | "gemini"): Agent => ({
        role: who,
        async send(prompt, _c, o: any) {
          seen.push({ who, prompt, model: o?.model });
          if (prompt.startsWith("STYLE RULING:")) return { role: who, content: JSON.stringify({ choice: ruling, why: "dễ hiểu hơn trên điện thoại" }) };
          const n = ++turns[who];
          const agree = who === "gemini" && n === geminiAgreesAt;
          return { role: who, content: JSON.stringify(agree ? { agree: true, style: fixed?.slug ?? "blueprint", idea: "" } : { agree: false, style: fixed?.slug ?? (who === "claude" ? "blueprint" : "chalkboard"), why: `lý do của ${who}`, idea: idea(who, n) }) };
        },
      });
      const log: string[] = [];
      const record: any[] = [];
      const ctx: any = { claude: agent("claude"), gemini: agent("gemini"), muse: agent("gemini"), claudeModel: "c", geminiModel: "g", rounds: 5, log: (t: string) => log.push(t), record: (e: any) => record.push(e) };
      const pick = await styleDebate({ job: { topic: "Vì sao trời xanh", format: "short", feedback: [] } as any, brief: "bản nghiên cứu", styles, lib, fixed, model: "opus", ctx });
      return { pick, seen, turns, log, record };
    };

    const quick = await run(2);
    expect(quick.pick).toMatchObject({ slug: "blueprint", name: "Blueprint", agreed: true, rounds: 2, idea: idea("claude", 1), runnerUp: { slug: "chalkboard", name: "Chalkboard" } });
    expect(quick.turns).toEqual({ claude: 1, gemini: 2 });
    expect(quick.seen.filter((x) => x.prompt.startsWith("STYLE PICK:")).length).toBe(2);
    expect(quick.seen.find((x) => x.who === "claude")!.model).toBe("opus");
    const answer = quick.seen.find((x) => x.prompt.startsWith("STYLE DEBATE:"))!;
    expect(answer.who).toBe("gemini");
    expect(answer.prompt).toContain(idea("claude", 1)); // the other side's proposal
    expect(answer.prompt).toContain("CHALK GUIDE"); // the guide of a style in question
    expect(quick.record.every((e) => e.stage === "style")).toBe(true);

    const never = await run();
    expect(never.turns).toEqual({ claude: STYLE_TURNS, gemini: STYLE_TURNS });
    // No agreement: Gemini rules between the two last proposals — for its own, or for Claude's.
    expect(never.pick).toMatchObject({ slug: "chalkboard", agreed: false, ruledBy: "gemini", rounds: STYLE_TURNS, idea: idea("gemini", STYLE_TURNS), runnerUp: { slug: "blueprint", why: "lý do của claude" } });
    const ruling = never.seen.at(-1)!;
    expect(ruling.who).toBe("gemini");
    expect(ruling.prompt).toContain(idea("claude", STYLE_TURNS));
    expect(ruling.prompt).toContain(idea("gemini", STYLE_TURNS));
    expect(never.record.at(-1).text).toContain("QUYẾT ĐỊNH: dùng đề xuất của Gemini");
    expect((await run(undefined, undefined, "A")).pick).toMatchObject({ slug: "blueprint", agreed: false, ruledBy: "gemini", idea: idea("claude", STYLE_TURNS) });

    const owner = await run(3, styles[1]);
    expect(owner.seen[0].prompt).toContain("chosen by the owner");
    expect(owner.seen[0].prompt).not.toContain("blueprint ·");
  });

  it("looks at a built film where its words are said, and turns what the reviewer saw into notes for the builder", () => {
    expect(reviewTimes([{ start: 0, end: 6, triggerAt: 1 }, { start: 6, end: 8 }])).toEqual([
      { scene: 1, at: 1.6, trigger: true },
      { scene: 1, at: 5.1, trigger: false },
      { scene: 2, at: 6.7, trigger: false },
    ]);
    expect(reviewTimes(Array.from({ length: 20 }, (_, i) => ({ start: i * 6, end: i * 6 + 6 }))).length).toBe(20); // a long film: one frame a scene
    const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
    const frames = [{ file: "/x/frame-01.jpg", scene: 1, at: 1.6, said: "Bầu trời thật ra không xanh?", trigger: "Bầu trời", picture: "sky" }];
    const p = filmReviewPrompt({ title: "Trời xanh", style, format: "short", frames });
    expect(p.startsWith("FILM REVIEW:")).toBe(true);
    expect(p).toContain("frame-01.jpg — scene 1, 1.6 s");
    expect(p).toContain('the words "Bầu trời" have just been said');
    const issues = parseFilmReview('```json\n{"issues": [{"file": "frame-01.jpg", "problem": "Chữ \\"Bau troi\\" thiếu dấu", "fix": "Bầu trời"}, {"file": "frame-09.jpg", "problem": "x"}]}\n```', frames);
    expect(issues).toEqual([{ scene: 1, at: 1.6, problem: 'Chữ "Bau troi" thiếu dấu', fix: "Bầu trời" }]);
    expect(() => parseFilmReview("ổn cả", frames)).toThrow();
    const fix = filmFixPrompt({ lib: "/lib", style, project: "/job/film", script: script as any, format: "short", seconds: 12, issues });
    expect(fix.startsWith("STYLED FILM FIX:")).toBe(true);
    expect(fix).toContain('1. Scene 1, at 1.6 s — Chữ "Bau troi" thiếu dấu → Bầu trời');
    expect(fix).toContain("a note can be wrong");
    const again = filmReviewPrompt({ title: "Trời xanh", style, format: "short", frames, earlier: [{ issues, answer: "1. Không sửa — khung hình bắt giữa hai dòng phụ đề" }] });
    expect(again).toContain("Builder: 1. Không sửa — khung hình bắt giữa hai dòng phụ đề");
    expect(again).toContain("do not raise it again");
    expect(filmFixPrompt({ lib: "/lib", style, project: "/job/film", script: script as any, format: "short", seconds: 12, issues, earlier: ["1. Đã sửa — đổi font"] })).toContain("Round 1: 1. Đã sửa — đổi font");
  });

  it("asks for the same mistakes when the whole film is watched, and places each second in its scene", () => {
    const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
    const scenes = [
      { scene: 1, start: 0, end: 6, said: "Bầu trời thật ra không xanh?", picture: "sky", trigger: { words: "Bầu trời", at: 1 } },
      { scene: 2, start: 6, end: 9, said: "Vì ánh sáng tán xạ.", picture: "rays" },
    ];
    const p = filmWatchPrompt({ title: "Trời xanh", style, format: "short", seconds: 9, scenes });
    expect(p.startsWith("FILM REVIEW:")).toBe(true);
    expect(p).toContain("scene 1 (0.0–6.0 s)");
    expect(p).toContain('the words "Bầu trời" are said at 1.0 s');
    expect(p).toContain("a missing or misplaced diacritic");
    expect(p).toContain("The style is deliberate");
    const issues = parseFilmWatch('```json\n{"issues": [{"at": 7.25, "problem": "Chữ \\"anh sang\\" thiếu dấu", "fix": "ánh sáng"}, {"at": "x", "problem": "bỏ"}, {"at": 99, "problem": "hết phim"}]}\n```', scenes, 9);
    expect(issues).toEqual([
      { scene: 2, at: 7.3, problem: 'Chữ "anh sang" thiếu dấu', fix: "ánh sáng" },
      { scene: 2, at: 9, problem: "hết phim", fix: "" },
    ]);
    expect(parseFilmWatch('{"issues": []}', scenes, 9)).toEqual([]);
    expect(() => parseFilmWatch("ổn cả", scenes, 9)).toThrow();
    const again = filmWatchPrompt({ title: "Trời xanh", style, format: "short", seconds: 9, scenes, earlier: [{ issues, answer: "1. Đã sửa — đổi font" }] });
    expect(again).toContain("Builder: 1. Đã sửa — đổi font");
    expect(again).toContain("do not raise it again");
  });
});

describe("video tools in the pipeline", () => {
  it("makes a styled film: the AIs settle research, style and script, Claude builds on our narration, Gemini looks and Claude fixes", async () => {
    const lib = await tmp();
    for (const [slug, en] of [["blueprint", "Blueprint"], ["chalkboard", "Chalkboard"]]) {
      await mkdir(path.join(lib, "styles", slug), { recursive: true });
      await writeFile(path.join(lib, "styles", slug, "style.json"), JSON.stringify({ slug, en, category_en: "Lines" }));
    }
    // The film in this test is not a real video: frame grabs get a stand-in file, everything else goes to the real ffmpeg.
    const bin = path.join(await tmp(), "ffmpeg");
    await writeFile(bin, '#!/bin/sh\ncase "$*" in *-frames:v*) for a; do out=$a; done; echo frame > "$out";; *) exec ffmpeg "$@";; esac\n');
    await chmod(bin, 0o755);
    const cued = { ...script, scenes: [script.scenes[0], { ...script.scenes[1], triggerWord: "Ánh sáng xanh" }] };
    const idea = "Bản vẽ kỹ thuật tự hiện nét trên giấy xanh, tia sáng là các đường kẻ có mũi tên.";
    const prompts: string[] = [];
    let brief: any;
    let builds = 0;
    let fixed: any;
    let fixes = 0;
    let rejectReview = false;
    const museOpts: any[] = [];
    const claude: Agent = {
      role: "claude",
      async send(p, _c, o: any) {
        prompts.push(p);
        const say = (content: string) => ({ role: "claude" as const, content, ...(o?.wantUsage ? { usage: { input: 10, output: 20, cacheRead: 100, cacheWrite: 5, turns: 2 } } : {}) });
        if (p.startsWith("RESEARCH:")) return say("bản nghiên cứu");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: p.includes("chosen by the owner") ? "chalkboard" : "blueprint", alternates: ["chalkboard"], why: "hợp cơ chế", idea }));
        if (p.startsWith("SCRIPT REVIEW:")) return say(rejectReview ? "- sai sự thật\nVERDICT: REJECT" : "VERDICT: APPROVE");
        if (p.startsWith("STYLED FILM FIX:")) {
          fixes++;
          fixed = { opts: o, prompt: p };
          return say("1. Đã sửa — đổi font có dấu\nFILM: ok");
        }
        if (p.startsWith("STYLED FILM:")) {
          builds++;
          brief = { opts: o, timings: JSON.parse(await readFile(path.join(o.cwd, "narration.json"), "utf8")), voice: await readFile(path.join(o.cwd, "narration.wav")).then((b) => b.length) };
          await writeFile(path.join(o.cwd, "film.mp4"), "film");
          return say("FILM: done");
        }
        return say("NOTES:\n- ổn\n```json\n" + JSON.stringify(cued) + "\n```");
      },
    };
    const gemini: Agent = {
      role: "gemini",
      async send(p) {
        prompts.push(p);
        const say = (content: string) => ({ role: "gemini" as const, content });
        if (p.startsWith("RESEARCH CRITIQUE:")) return say("Ổn.\nAGREE: YES");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: "chalkboard", why: "hợp học sinh", idea: "Phấn trắng trên bảng đen, mọi thứ viết tay như giờ học vật lý." }));
        if (p.startsWith("STYLE DEBATE:")) return say(JSON.stringify({ agree: true, style: p.includes("chosen by the owner") ? "chalkboard" : "blueprint", idea: "" }));
        return say("```json\n" + JSON.stringify(cued) + "\n```");
      },
    };
    const muse: any = { role: "muse", media: async () => [], send: async (p: string, _c: unknown, o: any) => (prompts.push(p), museOpts.push(o), { role: "muse", content: "Kịch bản ổn.\nAGREE: YES" }) };
    const looked: any[] = [];
    const strong: any = {
      model: "strong",
      end: async () => undefined,
      async ask(p: string, _s: unknown, _session: unknown, extra: any) {
        looked.push({ p, extra });
        // Wrong on the first look, clean once Claude has fixed it.
        return { text: JSON.stringify({ issues: fixes ? [] : [{ file: path.basename(extra.files[0]), problem: 'Phụ đề "Bau troi" thiếu dấu', fix: "Bầu trời" }] }) };
      },
    };
    const svc = new VideoService(
      deps({ claude, gemini, muse, strong, ffmpeg: bin, aiFixModels: { review: "hydrogen-medium", propose: "x" }, collab: { claudeModel: "c", geminiModel: "g", rounds: 2, reviewRounds: 1 }, styledFilm: { lib, model: "m" } }, await tmp()),
    );
    await svc.init();
    await expect(svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "nope" })).rejects.toThrow(/phong cách/);
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled" });
    expect(job.styled).toMatchObject({ slug: "", name: "", by: "ai" });
    await until(() => job.stage === "script_review");
    expect(job.styled).toMatchObject({ slug: "blueprint", name: "Blueprint", by: "ai", agreed: true, rounds: 2, idea, runnerUp: { slug: "chalkboard" } });
    expect(job.collab).toMatchObject({ researchAgreed: true, scriptAgreed: true, claudeApproved: true });
    // The order: research, then the style, then a script written for it.
    const order = ["RESEARCH CRITIQUE:", "STYLE PICK:", "STYLE DEBATE:", "VIDEO SCRIPT:", "SCRIPT CRITIQUE:", "SCRIPT REVIEW:"].map((h) => prompts.findIndex((p) => p.startsWith(h)));
    expect(order.every((n, k) => n >= 0 && (k === 0 || n > order[k - 1]))).toBe(true);
    expect(prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))).toContain(idea);
    expect(job.collab.debate.some((e: any) => e.stage === "style")).toBe(true);
    // The script talk goes to the Muse accounts set aside as unable to make videos.
    expect(museOpts.length).toBeGreaterThan(0);
    expect(museOpts.every((o) => o?.talkOnly === true)).toBe(true);

    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(brief.opts).toMatchObject({ permitTools: true, model: "m", tools: "Read,Write,Edit,Bash,Glob,Grep" });
    expect(brief.voice).toBeGreaterThan(44);
    expect([...new Set(brief.timings.lines.map((l: any) => l.scene))]).toEqual([1, 2]);
    expect(brief.timings.words.length).toBeGreaterThan(5);
    expect(brief.timings.scenes.map((s: any) => s.scene)).toEqual([1, 2]);
    expect(brief.timings.scenes[0].trigger).toBeUndefined();
    expect(brief.timings.scenes[1].trigger.words).toBe("Ánh sáng xanh");
    expect(brief.timings.scenes[1].trigger.at).toBeGreaterThanOrEqual(brief.timings.scenes[1].start);
    expect(prompts.find((p) => p.startsWith("STYLED FILM:"))).toContain(idea);
    // Gemini looked at frames of the build and Claude fixed what it found, in the film's folder.
    expect(looked[0].extra.model).toBe("hydrogen-medium");
    expect(looked[0].p.startsWith("FILM REVIEW:")).toBe(true);
    expect(looked.flatMap((l) => l.extra.files).length).toBeGreaterThanOrEqual(2);
    expect(fixed.prompt).toContain('Phụ đề "Bau troi" thiếu dấu → Bầu trời');
    expect(fixed.opts).toMatchObject({ permitTools: true, model: "m", cwd: brief.opts.cwd });
    // …then looked again, and stopped at the first look that found nothing.
    expect(fixes).toBe(1);
    expect(looked.length).toBe(2);
    expect(looked[1].p).toContain("Builder: 1. Đã sửa — đổi font có dấu");
    expect(job.styled.review).toMatchObject({ clean: true, done: true, rounds: [{ issues: [{ scene: 1, fix: "Bầu trời" }], answer: expect.stringContaining("Đã sửa") }] });
    expect(job.output).toMatch(/^film-.*\.mp4$/);
    expect(job.aiLookRunning).toBeFalsy(); // drawn in code: no AI-look pass
    expect(builds).toBe(1);

    // A retry of a film that is built and looked at repeats neither.
    job.stage = "failed";
    job.failedStage = "producing";
    await svc.retry(job.id);
    await until(() => job.stage === "final_review");
    expect(builds).toBe(1);
    expect(looked.length).toBe(2);
    // The owner's note after watching reaches the builder, and the film is built again.
    await svc.decideFinal(job.id, "revise", "phụ đề to hơn");
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(builds).toBe(2);
    expect(prompts.filter((p) => p.startsWith("STYLED FILM:")).at(-1)).toContain("· phụ đề to hơn");
    // Claude's tokens are counted per step, the build and its fix apart from the talk before them.
    const used = job.styled.usage;
    expect(used.unmeasured).toBe(0);
    expect(used.byStep.film.calls).toBe(2);
    expect(used.byStep.fix.calls).toBeGreaterThanOrEqual(1);
    expect(used.byStep.researching.calls).toBeGreaterThanOrEqual(1);
    expect(used.byStep.writing.calls).toBeGreaterThanOrEqual(3);
    expect(used.total.output).toBe(20 * used.calls);
    expect(used.total.cacheRead).toBe(100 * used.calls);

    // Auto-approve: no stop at the script review, the video runs on to the final review.
    const auto: any = await svc.createExplainer({ topic: "Vì sao biển mặn", engine: "styled", autoApprove: true });
    expect(auto.styled.autoApprove).toBe(true);
    await until(() => auto.stage === "final_review");
    expect(auto.styled.autoApprove).toBe(true);
    expect(auto.progress.some((x: any) => x.text.includes("tự duyệt"))).toBe(true);
    expect(auto.styled.usage.byStep.film.calls).toBeGreaterThanOrEqual(1);

    // …but a script Claude does not approve stops it with an error until the owner looks: Retry brings back the script review.
    rejectReview = true;
    const doubt: any = await svc.createExplainer({ topic: "Vì sao cầu vồng", engine: "styled", autoApprove: true });
    await until(() => doubt.stage === "failed");
    expect(doubt.failedStage).toBe("script_review");
    expect(doubt.error).toMatch(/Claude chưa duyệt/);
    expect(doubt.progress.some((x: any) => x.text.startsWith("⚠ LỖI"))).toBe(true);
    expect(doubt.output).toBeUndefined();
    await svc.retry(doubt.id);
    expect(doubt.stage).toBe("script_review");
  });

  it("watches the whole styled film as a video on Gemini web, and falls back to frames when that fails", async () => {
    const lib = await tmp();
    for (const [slug, en] of [["blueprint", "Blueprint"], ["chalkboard", "Chalkboard"]]) {
      await mkdir(path.join(lib, "styles", slug), { recursive: true });
      await writeFile(path.join(lib, "styles", slug, "style.json"), JSON.stringify({ slug, en, category_en: "Lines" }));
    }
    // The film in this test is not a real video: frame grabs get a stand-in file, everything else goes to the real ffmpeg.
    const bin = path.join(await tmp(), "ffmpeg");
    await writeFile(bin, '#!/bin/sh\ncase "$*" in *-frames:v*|*libx264*) for a; do out=$a; done; echo frame > "$out";; *) exec ffmpeg "$@";; esac\n');
    await chmod(bin, 0o755);
    const cued = { ...script, scenes: [script.scenes[0], { ...script.scenes[1], triggerWord: "Ánh sáng xanh" }] };
    const idea = "Bản vẽ kỹ thuật tự hiện nét trên giấy xanh, tia sáng là các đường kẻ có mũi tên.";
    const prompts: string[] = [];
    let brief: any;
    let builds = 0;
    let fixed: any;
    let fixes = 0;
    let rejectReview = false;
    const museOpts: any[] = [];
    const claude: Agent = {
      role: "claude",
      async send(p, _c, o: any) {
        prompts.push(p);
        const say = (content: string) => ({ role: "claude" as const, content, ...(o?.wantUsage ? { usage: { input: 10, output: 20, cacheRead: 100, cacheWrite: 5, turns: 2 } } : {}) });
        if (p.startsWith("RESEARCH:")) return say("bản nghiên cứu");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: p.includes("chosen by the owner") ? "chalkboard" : "blueprint", alternates: ["chalkboard"], why: "hợp cơ chế", idea }));
        if (p.startsWith("SCRIPT REVIEW:")) return say(rejectReview ? "- sai sự thật\nVERDICT: REJECT" : "VERDICT: APPROVE");
        if (p.startsWith("STYLED FILM FIX:")) {
          fixes++;
          fixed = { opts: o, prompt: p };
          return say("1. Đã sửa — đổi font có dấu\nFILM: ok");
        }
        if (p.startsWith("STYLED FILM:")) {
          builds++;
          brief = { opts: o, timings: JSON.parse(await readFile(path.join(o.cwd, "narration.json"), "utf8")), voice: await readFile(path.join(o.cwd, "narration.wav")).then((b) => b.length) };
          await writeFile(path.join(o.cwd, "film.mp4"), "film");
          return say("FILM: done");
        }
        return say("NOTES:\n- ổn\n```json\n" + JSON.stringify(cued) + "\n```");
      },
    };
    const gemini: Agent = {
      role: "gemini",
      async send(p) {
        prompts.push(p);
        const say = (content: string) => ({ role: "gemini" as const, content });
        if (p.startsWith("RESEARCH CRITIQUE:")) return say("Ổn.\nAGREE: YES");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: "chalkboard", why: "hợp học sinh", idea: "Phấn trắng trên bảng đen, mọi thứ viết tay như giờ học vật lý." }));
        if (p.startsWith("STYLE DEBATE:")) return say(JSON.stringify({ agree: true, style: p.includes("chosen by the owner") ? "chalkboard" : "blueprint", idea: "" }));
        return say("```json\n" + JSON.stringify(cued) + "\n```");
      },
    };
    const muse: any = { role: "muse", media: async () => [], send: async (p: string, _c: unknown, o: any) => (prompts.push(p), museOpts.push(o), { role: "muse", content: "Kịch bản ổn.\nAGREE: YES" }) };
    const watched: { p: string; files: string[] }[] = [];
    let webDown = false;
    const filmWatch = {
      model: "gemini-4-hydrogen-high",
      async watch(p: string, files: string[]) {
        if (webDown) throw new Error("Chưa đăng nhập gemini.google.com");
        watched.push({ p, files });
        // Wrong on the first look, clean once Claude has fixed it.
        return "Gemini đã nói\n```json\n" + JSON.stringify({ issues: fixes ? [] : [{ at: 1.5, problem: 'Phụ đề "Bau troi" thiếu dấu', fix: "Bầu trời" }] }) + "\n```";
      },
    };
    const framed: any[] = [];
    const strong: any = { model: "strong", end: async () => undefined, async ask(p: string, _s: unknown, _x: unknown, extra: any) { framed.push({ p, extra }); return { text: '{"issues": []}' }; } };
    const svc = new VideoService(
      deps({ claude, gemini, muse, strong, filmWatch, ffmpeg: bin, aiFixModels: { review: "hydrogen-medium", propose: "x" }, collab: { claudeModel: "c", geminiModel: "g", rounds: 2, reviewRounds: 1 }, styledFilm: { lib, model: "m" } }, await tmp()),
    );
    await svc.init();
    await expect(svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "nope" })).rejects.toThrow(/phong cách/);
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled" });
    expect(job.styled).toMatchObject({ slug: "", name: "", by: "ai" });
    await until(() => job.stage === "script_review");
    expect(job.styled).toMatchObject({ slug: "blueprint", name: "Blueprint", by: "ai", agreed: true, rounds: 2, idea, runnerUp: { slug: "chalkboard" } });
    expect(job.collab).toMatchObject({ researchAgreed: true, scriptAgreed: true, claudeApproved: true });
    // The order: research, then the style, then a script written for it.
    const order = ["RESEARCH CRITIQUE:", "STYLE PICK:", "STYLE DEBATE:", "VIDEO SCRIPT:", "SCRIPT CRITIQUE:", "SCRIPT REVIEW:"].map((h) => prompts.findIndex((p) => p.startsWith(h)));
    expect(order.every((n, k) => n >= 0 && (k === 0 || n > order[k - 1]))).toBe(true);
    expect(prompts.find((p) => p.startsWith("VIDEO SCRIPT:"))).toContain(idea);
    expect(job.collab.debate.some((e: any) => e.stage === "style")).toBe(true);
    // The script talk goes to the Muse accounts set aside as unable to make videos.
    expect(museOpts.length).toBeGreaterThan(0);
    expect(museOpts.every((o) => o?.talkOnly === true)).toBe(true);

    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(brief.opts).toMatchObject({ permitTools: true, model: "m", tools: "Read,Write,Edit,Bash,Glob,Grep" });
    expect(brief.voice).toBeGreaterThan(44);
    expect([...new Set(brief.timings.lines.map((l: any) => l.scene))]).toEqual([1, 2]);
    expect(brief.timings.words.length).toBeGreaterThan(5);
    expect(brief.timings.scenes.map((s: any) => s.scene)).toEqual([1, 2]);
    expect(brief.timings.scenes[0].trigger).toBeUndefined();
    expect(brief.timings.scenes[1].trigger.words).toBe("Ánh sáng xanh");
    expect(brief.timings.scenes[1].trigger.at).toBeGreaterThanOrEqual(brief.timings.scenes[1].start);
    expect(prompts.find((p) => p.startsWith("STYLED FILM:"))).toContain(idea);
    // Gemini watched the whole film as one small video file, with the same mistakes to look for.
    expect(watched[0].p.startsWith("FILM REVIEW:")).toBe(true);
    expect(watched[0].p).toContain("scene 1 (");
    expect(watched[0].files).toHaveLength(1);
    expect(path.basename(watched[0].files[0])).toBe("film-watch.mp4");
    expect(framed).toHaveLength(0);
    expect(fixed.prompt).toContain('Phụ đề "Bau troi" thiếu dấu → Bầu trời');
    expect(fixes).toBe(1);
    expect(watched).toHaveLength(2);
    expect(watched[1].p).toContain("Builder: 1. Đã sửa — đổi font có dấu");
    expect(job.styled.review).toMatchObject({ clean: true, done: true, rounds: [{ issues: [{ scene: 1, at: 1.5, fix: "Bầu trời" }] }] });
    expect(job.output).toMatch(/^film-.*\.mp4$/);
    expect(job.aiLookRunning).toBeFalsy(); // drawn in code: no AI-look pass
    expect(builds).toBe(1);
    // Gemini web cannot be reached: the next film is looked at in frames through agy instead of being used unseen.
    webDown = true;
    const second: any = await svc.createExplainer({ topic: "Vì sao biển mặn", engine: "styled", autoApprove: true });
    await until(() => second.stage === "final_review");
    expect(framed.length).toBeGreaterThan(0);
    expect(framed[0].extra.model).toBe("hydrogen-medium");
    expect(second.progress.some((x: any) => x.text.includes("Gemini web không xem được cả phim"))).toBe(true);
  });


  it("lets the owner change the style at the script review: the look is settled again and the pictures rewritten", async () => {
    const lib = await tmp();
    for (const [slug, en] of [["blueprint", "Blueprint"], ["chalkboard", "Chalkboard"]]) {
      await mkdir(path.join(lib, "styles", slug), { recursive: true });
      await writeFile(path.join(lib, "styles", slug, "style.json"), JSON.stringify({ slug, en, category_en: "Lines" }));
    }
    const idea = "Phấn trắng trên bảng đen, mọi thứ viết tay như một giờ học vật lý.";
    const prompts: string[] = [];
    const agent = (who: "claude" | "gemini"): Agent => ({
      role: who,
      async send(p) {
        prompts.push(p);
        const say = (content: string) => ({ role: who, content });
        if (p.startsWith("RESEARCH:")) return say("bản nghiên cứu");
        if (p.startsWith("RESEARCH CRITIQUE:")) return say("AGREE: YES");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: p.includes("chalkboard ·") && p.includes("chosen by the owner") ? "chalkboard" : "blueprint", why: "x", idea }));
        if (p.startsWith("STYLE DEBATE:")) return say(JSON.stringify({ agree: true, style: p.includes("chosen by the owner") && p.includes("chalkboard ·") ? "chalkboard" : "blueprint", idea: "" }));
        if (p.startsWith("SCRIPT REVIEW:")) return say("VERDICT: APPROVE");
        return say("NOTES:\n- ổn\n```json\n" + JSON.stringify(script) + "\n```");
      },
    });
    const muse: any = { role: "muse", media: async () => [], send: async () => ({ role: "muse", content: "AGREE: YES" }) };
    const svc = new VideoService(deps({ claude: agent("claude"), gemini: agent("gemini"), muse, collab: { claudeModel: "c", geminiModel: "g", rounds: 2 }, styledFilm: { lib } }, await tmp()));
    await svc.init();
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "blueprint" });
    await until(() => job.stage === "script_review");
    expect(job.styled).toMatchObject({ slug: "blueprint", by: "ceo", agreed: true });
    expect(prompts.find((p) => p.startsWith("STYLE PICK:"))).toContain("chosen by the owner");
    await expect(svc.setFilmStyle(job.id, "blueprint")).rejects.toThrow(/đang dùng/);
    await expect(svc.setFilmStyle(job.id, "nope")).rejects.toThrow(/phong cách/);
    const before = prompts.length;
    await svc.setFilmStyle(job.id, "chalkboard");
    await until(() => job.stage === "script_review");
    expect(job.styled).toMatchObject({ slug: "chalkboard", name: "Chalkboard", by: "ceo", idea });
    const rewrite = prompts.slice(before).find((p) => p.startsWith("VIDEO SCRIPT:"))!;
    expect(rewrite).toContain('animation draws in the "Chalkboard" style');
    expect(rewrite).toContain("Đổi phong cách phim sang");
  });

  it("stops looking at a styled film after four rounds of fixes, and says the last one was not looked at", async () => {
    const lib = await tmp();
    await mkdir(path.join(lib, "styles", "blueprint"), { recursive: true });
    await writeFile(path.join(lib, "styles", "blueprint", "style.json"), JSON.stringify({ slug: "blueprint", en: "Blueprint", category_en: "Lines" }));
    const bin = path.join(await tmp(), "ffmpeg");
    await writeFile(bin, '#!/bin/sh\ncase "$*" in *-frames:v*) for a; do out=$a; done; echo frame > "$out";; *) exec ffmpeg "$@";; esac\n');
    await chmod(bin, 0o755);
    let fixes = 0;
    let looks = 0;
    const agent = (who: "claude" | "gemini"): Agent => ({
      role: who,
      async send(p, _c, o: any) {
        const say = (content: string) => ({ role: who, content });
        if (p.startsWith("RESEARCH:")) return say("bản nghiên cứu");
        if (p.startsWith("RESEARCH CRITIQUE:")) return say("AGREE: YES");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: "blueprint", why: "x", idea: "Bản vẽ kỹ thuật tự hiện nét trên giấy xanh, số viết lớn ở giữa." }));
        if (p.startsWith("STYLE DEBATE:")) return say(JSON.stringify({ agree: true, style: "blueprint", idea: "" }));
        if (p.startsWith("SCRIPT REVIEW:")) return say("VERDICT: APPROVE");
        if (p.startsWith("STYLED FILM FIX:")) return say(`1. Đã sửa — lần ${++fixes}\nFILM: ok`);
        if (p.startsWith("STYLED FILM:")) return (await writeFile(path.join(o.cwd, "film.mp4"), "film"), say("FILM: done"));
        return say("NOTES:\n- ổn\n```json\n" + JSON.stringify(script) + "\n```");
      },
    });
    const muse: any = { role: "muse", media: async () => [], send: async () => ({ role: "muse", content: "AGREE: YES" }) };
    const strong: any = { model: "s", end: async () => undefined, ask: async (_p: string, _s: unknown, _x: unknown, extra: any) => (looks++, { text: JSON.stringify({ issues: [{ file: path.basename(extra.files[0]), problem: "chữ tràn khung", fix: "thu nhỏ" }] }) }) };
    const svc = new VideoService(deps({ claude: agent("claude"), gemini: agent("gemini"), muse, strong, ffmpeg: bin, aiFixModels: { review: "r", propose: "x" }, collab: { claudeModel: "c", geminiModel: "g", rounds: 2, reviewRounds: 1 }, styledFilm: { lib } }, await tmp()));
    await svc.init();
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "blueprint" });
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect(fixes).toBe(FILM_REVIEW_ROUNDS);
    expect(looks).toBe(FILM_REVIEW_ROUNDS); // the scenes' frames fit one group a look
    expect(job.styled.review).toMatchObject({ clean: false, done: true });
    expect(job.styled.review.rounds.length).toBe(FILM_REVIEW_ROUNDS);
    expect(job.progress.map((x: any) => x.text).join("\n")).toContain("lần sửa cuối chưa được Gemini xem lại");
  });
});
