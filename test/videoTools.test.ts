import { execFile } from "node:child_process";
import { promisify } from "node:util";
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
import { CLOSE_PAUSE_SEC, FILM_REVIEW_ROUNDS, FOOTAGE_CATEGORY, FREEZE_NOTE, OUTRO_SEC, SMALL_PHOTO_NOTE, SAME_STYLE_TURNS, STYLE_TURNS, autoStyles, checkIssues, cuesSrt, filmCues, filmFixPrompt, filmReviewPrompt, freezeIssues, parseFreeze, filmWatchPrompt, guideExcerpt, isStyleChange, listStyles, mixProblem, parseBlack, parseFilmCheck, parseFilmReview, parseFilmWatch, parseProposal, realitySection, reviewTimes, safeArg, safeZone, styleDebate, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import { rightsChecks } from "../src/integrations/video/seo.js";
import { numbersIn, sentencesOf } from "../src/integrations/video/script.js";
import { filmMetrics, formatFilmMetrics, isGeometry } from "../src/integrations/video/filmMetrics.js";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { parseScript, polishPrompt, researchPrompt, scriptLint, scriptPrompt } from "../src/integrations/video/script.js";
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

/** A 16-bit mono PCM wav of a sine, for the stems a fake builder leaves in out/stems. */
const sineWav = (amp: number, sec = 6, rate = 48_000) => {
  const n = rate * sec;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * amp * 32767), 44 + i * 2);
  return b;
};
/** Stems that meet the rules: foley about 30 LU and music about 18 LU under the voice. */
const writeStems = async (cwd: string) => {
  const dir = path.join(cwd, "out", "stems");
  await mkdir(dir, { recursive: true });
  await Promise.all([["voice", 0.3], ["foley", 0.01], ["music", 0.04], ["accents", 0.02]].map(([n, a]) => writeFile(path.join(dir, `${n}.wav`), sineWav(a as number))));
};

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
    expect(cued).toContain("0.25–0.45 s BEFORE the trigger second");
    expect(cued).toContain("complete and readable 0.4 s after it at the latest");
    expect(p).not.toContain("3D notes");
    expect(p).toContain("Motion craft");
    expect(p).toContain("Sound craft");
    expect(p).toContain("the music bed 14–18 LU under the voice");
    expect(p).toContain("20–24 LU under, and in no 3-second window closer than 12 LU");
    expect(p).toContain("out/stems/voice.wav");
    expect(p).toContain("No loudness pass of your own");
    // The owner's rulings stand above the library's guides: maps, frame rate, where the subtitle goes.
    expect(p).toContain("this brief, then the style's STYLE.md, then DIRECTOR.md and TECHNIQUE.md");
    expect(p).toContain("nothing of DIRECTOR.md section 13 applies");
    expect(p).toContain("Hoàng Sa");
    expect(p).toContain("Frame rate: 24 fps for every style");
    expect(p).toContain("at least 56 px from the left and right edges, 150 px from the top, 280 px from the bottom");
    expect(p).toContain("between 74 % and 84 % of the height");
    expect(p).toContain("poster.jpg");
    expect(styledFilmPrompt({ lib, style: styles[0], project: "/job/film", script: script as any, format: "long", seconds: 12.5 })).toContain("between 88 % and 95 %");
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

  it("keeps footage styles out of the AIs' own choice, and ends the talk early when both chose one style", async () => {
    const lib = await tmp();
    const styles: any[] = [
      { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [], engine: "2d" },
      { slug: "brick", name: "Brick Toy", category: "Toys", line: "Bricks snap together.", uses: [], engine: "3d" },
      { slug: "archive", name: "Archive", category: FOOTAGE_CATEGORY, line: "Cut from old footage.", uses: [] },
    ];
    expect(autoStyles(styles).map((s) => s.slug)).toEqual(["blueprint", "brick"]);
    const idea = (who: string, n: number) => `Hướng hình của ${who}, lượt ${n}: mọi thứ hiện ra bằng nét vẽ tay, con số viết lớn ở giữa.`;
    const run = async (fixed?: any, second = "blueprint") => {
      const seen: { who: string; prompt: string }[] = [];
      const turns = { claude: 0, gemini: 0 };
      const agent = (who: "claude" | "gemini"): Agent => ({
        role: who,
        async send(prompt) {
          seen.push({ who, prompt });
          if (prompt.startsWith("STYLE RULING:")) return { role: who, content: JSON.stringify({ choice: "A", why: "rõ hơn" }) };
          const n = ++turns[who];
          return { role: who, content: JSON.stringify({ agree: false, style: fixed?.slug ?? (n > 1 && who === "claude" ? second : "blueprint"), why: "lý do", idea: idea(who, n) }) };
        },
      });
      const log: string[] = [];
      const ctx: any = { claude: agent("claude"), gemini: agent("gemini"), muse: agent("gemini"), claudeModel: "c", geminiModel: "g", rounds: 5, log: (t: string) => log.push(t), record: () => undefined };
      const pick = await styleDebate({ job: { topic: "Vì sao trời xanh", format: "short", feedback: [], audience: "student" } as any, brief: "bản nghiên cứu", styles, lib, fixed, ctx });
      return { pick, seen, turns, log };
    };
    // Both picked Blueprint blind: two turns each, and the last answer — the two looks merged — is the film's.
    const same = await run();
    expect(same.turns).toEqual({ claude: SAME_STYLE_TURNS, gemini: SAME_STYLE_TURNS });
    expect(same.pick).toMatchObject({ slug: "blueprint", agreed: true, rounds: SAME_STYLE_TURNS, idea: idea("claude", 2) });
    expect(same.seen.some((x) => x.prompt.startsWith("STYLE RULING:"))).toBe(false);
    expect(same.seen.at(-1)!.prompt).toContain("with no further turn");
    const pickPrompt = same.seen.find((x) => x.prompt.startsWith("STYLE PICK:"))!.prompt;
    expect(pickPrompt).not.toContain("archive ·");
    expect(pickPrompt).toContain("brick · Brick Toy [Toys] [3D, three.js: heavier to build and render]");
    expect(pickPrompt).toContain("Audience:");
    // From the second turn the list is short: the styles in question in full, the others by name.
    const later = same.seen.find((x) => x.prompt.startsWith("STYLE DEBATE:"))!.prompt;
    expect(later).toContain("- blueprint · Blueprint [Lines] [2D canvas]");
    expect(later).toContain("[Toys] brick · Brick Toy");
    expect(later).not.toContain("Bricks snap together.");
    // One side leaves the shared style on the last turn: no merged look to take, Gemini rules.
    const split = await run(undefined, "brick");
    expect(split.pick).toMatchObject({ agreed: false, ruledBy: "gemini", rounds: SAME_STYLE_TURNS });
    // The owner may still choose a footage style by hand.
    expect((await run(styles[2])).seen[0].prompt).toContain("archive · Archive");

    // A guide is read by the sections a choice turns on, not by its first characters.
    const guide = ["# Style", ...Array.from({ length: 11 }, (_, i) => `## ${i + 1}. Section ${i + 1}\n${`body${i + 1} `.repeat(40)}`)].join("\n");
    const cut = guideExcerpt(guide, 4000);
    for (const n of [1, 4, 5, 8, 9]) expect(cut).toContain(`## ${n}. Section`);
    for (const n of [2, 3, 6, 7, 10]) expect(cut).not.toContain(`## ${n}. Section`);
    expect(guideExcerpt("no sections here", 5)).toBe("no se");
    const brief = "## 1. Tóm tắt\nabc\n## 6. Ngoài đời trông thế nào\nLăng kính thuỷ tinh hình tam giác.\n";
    expect(realitySection(brief)).toBe("## 6. Ngoài đời trông thế nào\nLăng kính thuỷ tinh hình tam giác.");
    expect(realitySection("không có mục nào")).toBe("");
  });

  it("gives the builder everything the owner set, grouped subtitles and the safe zone of its frame", () => {
    const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
    const beat = { ...script, music: "trầm, piano", scenes: [script.scenes[0], { ...script.scenes[1], beat: "turn" }] };
    const p = styledFilmPrompt({
      lib: "/lib", style, project: "/job/film", script: beat as any, format: "short", seconds: 12,
      notes: ["phụ đề to hơn"], ownerNotes: "dành cho học sinh cấp 2", audience: "student", referenceBrief: "Nhịp nhanh, cắt theo câu.", musicMood: "trầm, chỉ piano",
      reality: "6. Lăng kính thuỷ tinh hình tam giác.", fontsDir: "/data/video/fonts", check: true, existing: ["index.html", "audio"],
    });
    for (const text of ["dành cho học sinh cấp 2", "Lăng kính thuỷ tinh hình tam giác.", "Nhịp nhanh, cắt theo câu.", "trầm, chỉ piano", "/data/video/fonts", "· phụ đề to hơn", '"beat":"turn"', "window.TEXTS", "node /job/film/film-check.mjs /job/film --lib /lib --size 1080x1920 --safe 56,150,56,280,0.55,130`"]) expect(p).toContain(text);
    expect(p).toContain("the work of an earlier version of this film (index.html, audio)");
    expect(styledFilmPrompt({ lib: "/lib", style, project: "/job/film", script: beat as any, format: "short", seconds: 12, existing: ["index.html"], resumed: true })).toContain("an earlier run of this same brief that did not finish (index.html)");
    expect(safeZone("short")).toMatchObject({ left: 56, top: 150, bottom: 280, lowerRight: { from: 0.55, right: 130 }, subtitle: [0.74, 0.84] });
    expect(safeArg("long")).toBe("96,54,96,54");
    // Short caption phrases become cues: joined up to a pause, wrapped to two lines, held at least 1.8 s and never over the next.
    const lines = [
      { scene: 1, text: "Bầu trời thật ra", start: 0.2, end: 1.0 },
      { scene: 1, text: "không hề có màu xanh.", start: 1.0, end: 2.0 },
      { scene: 1, text: "Vậy màu đó", start: 2.6, end: 3.1 },
      { scene: 2, text: "đến từ đâu?", start: 5.0, end: 5.6 },
    ];
    const cues = filmCues(lines, 9, "short");
    expect(cues.map((c) => c.text)).toEqual(["Bầu trời thật ra không hề có màu xanh.", "Vậy màu đó", "đến từ đâu?"]);
    expect(cues[0].lines.length).toBe(2);
    expect(cues[0].lines.every((l) => l.length <= 34)).toBe(true);
    for (const [i, c] of cues.entries()) {
      expect(c.end - c.start).toBeGreaterThanOrEqual(1.8 - 1e-6);
      if (i) expect(c.start).toBeGreaterThan(cues[i - 1].end);
    }
    expect(cues[1].scene).toBe(1);
    expect(cuesSrt(cues)).toMatch(/^1\n00:00:00,\d{3} --> 00:00:0\d,\d{3}\nBầu trời/);
  });

  it("turns what code measured on a film into notes, and words the fix by who found the problems", () => {
    const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
    const report = parseFilmCheck('noise\n{"checked": true, "subtitleSeen": true, "defects": [{"kind": "outside", "at": 7.25, "seconds": 2.5, "text": "40%", "edge": "right"}, {"kind": "subtitle", "at": 1, "seconds": 1, "text": "Nhãn"}, {"kind": "overlap", "at": 2, "seconds": 0.75, "text": "A", "other": "B"}, {"kind": "outside", "at": 3, "seconds": 4, "text": "__subtitle__", "edge": "bottom"}, {"kind": "nope", "at": 1}]}')!;
    expect(report.subtitleSeen).toBe(true);
    expect(report.defects.length).toBe(4);
    expect(parseFilmCheck('{"checked": false, "why": "no TEXTS"}')).toBeUndefined();
    expect(parseFilmCheck("")).toBeUndefined();
    const spans = [{ start: 0, end: 6 }, { start: 6, end: 9 }];
    const issues = checkIssues(report.defects, spans);
    expect(issues.map((x) => [x.scene, x.at, x.source])).toEqual([[1, 1, "check"], [1, 2, "check"], [1, 3, "check"], [2, 7.3, "check"]]);
    expect(issues[0].problem).toBe('Chữ "Nhãn" bị hộp phụ đề đè lên trong 1.0 giây');
    expect(issues[2].problem).toContain("Hộp phụ đề nằm ngoài vùng an toàn (mép dưới)");
    expect(issues[3].problem).toBe('Chữ "40%" nằm ngoài vùng an toàn (mép phải) trong 2.5 giây');
    // The longest-lasting stay when there are too many for one round.
    expect(checkIssues(report.defects, spans, 2).map((x) => x.at)).toEqual([3, 7.3]);
    expect(parseBlack("[blackdetect @ 0x1] black_start:3.5 black_end:5 black_duration:1.5\nx black_start:0 black_end:0.4")).toEqual([{ start: 3.5, end: 5 }, { start: 0, end: 0.4 }]);

    const base = { lib: "/lib", style, project: "/job/film", script: script as any, format: "short" as const, seconds: 12, check: true };
    const frames = filmFixPrompt({ ...base, issues });
    expect(frames).toContain("1. Scene 1, at 1.0 s [measured by code] — ");
    expect(frames).toContain("was not seen by an eye");
    expect(frames).toContain("a note can be wrong");
    expect(frames).toContain("film-check.mjs");
    // The whole film was watched: a note about timing is not answered with "caught mid-animation".
    const video = filmFixPrompt({ ...base, issues: [{ scene: 1, at: 2, problem: "Nhãn hiện trễ", fix: "" }], mode: "video" });
    expect(video).toContain("watched the entire rendered video");
    expect(video).toContain('"Caught mid-animation" is no answer');
    expect(video).not.toContain("a note can be wrong");
    expect(video).not.toContain("measured by code");
    const owner = filmFixPrompt({ ...base, issues: [{ scene: 1, at: 0, problem: "nhạc nhỏ lại", fix: "" }], mode: "ceo" });
    expect(owner.startsWith("STYLED FILM FIX:")).toBe(true);
    expect(owner).toContain("The channel owner has watched it");
    expect(owner).toContain("1. nhạc nhỏ lại");
    expect(owner).toContain("the owner's word decides");
    expect(owner).toContain("poster.jpg");

    const watch = filmWatchPrompt({ title: "Trời xanh", style, format: "short", seconds: 9, scenes: [{ scene: 1, start: 0, end: 9, said: "x", picture: "sky" }] });
    for (const head of ["Motion", "Sound"]) expect(watch).toContain(head);

    // Rights: a styled film answers for the sample libraries and fonts its builder listed.
    const rights = (filmCredits?: string) => rightsChecks({ engine: "styled" } as any, { clonedVoices: [], voicesUsed: ["x"], filmCredits }).find((c) => c.text.startsWith("Âm nhạc"))!;
    expect(rights("Salamander Grand Piano — CC0\nBe Vietnam Pro — SIL Open Font License 1.1")).toMatchObject({ ok: true });
    expect(rights("Salamander Grand Piano — CC BY 3.0, Alexander Holm")).toMatchObject({ ok: false, text: expect.stringContaining("Alexander Holm") });
    expect(rights("")).toMatchObject({ ok: false, text: expect.stringContaining("film/CREDITS") });
  });

  it("reads the still stretches ffmpeg's freezedetect printed, and keeps those where the voice speaks", () => {
    const log = "[Parsed_freezedetect_1 @ 0x7a] lavfi.freezedetect.freeze_start: 1.958333\n[Parsed_freezedetect_1 @ 0x7a] lavfi.freezedetect.freeze_duration: 3.041667\n[Parsed_freezedetect_1 @ 0x7a] lavfi.freezedetect.freeze_end: 5";
    expect(parseFreeze(log, 9)).toEqual([{ start: 1.958333, end: 5 }]);
    expect(parseFreeze(`${log}\nlavfi.freezedetect.freeze_start: 40`, 45)).toEqual([{ start: 1.958333, end: 5 }, { start: 40, end: 45 }]);
    const spans = [{ scene: 1, start: 0, end: 10 }, { scene: 2, start: 10, end: 20, pauseBefore: 1 }];
    const one = freezeIssues([{ start: 3, end: 6.2 }], spans, []);
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ scene: 1, at: 3, source: "check" });
    expect(one[0].problem.startsWith(FREEZE_NOTE)).toBe(true);
    expect(one[0].problem).toContain("3.2 giây");
    expect(freezeIssues([{ start: 8.5, end: 11.4 }], spans, [])).toEqual([]); // 9–10 is the silence before the beat
    expect(freezeIssues([{ start: 19, end: 24 }], spans, [])).toEqual([]); // the outro
    expect(freezeIssues([{ start: 12, end: 15 }], spans, [{ start: 11.5, end: 15 }])).toEqual([]);
    expect(freezeIssues([{ start: 12, end: 14.4 }], spans, [])).toEqual([]);
    const long = [{ scene: 1, start: 0, end: 40 }];
    const many = Array.from({ length: 8 }, (_, k) => ({ start: k * 4 + 0.5, end: k * 4 + 3.5 }));
    const six = freezeIssues(many, long, []);
    expect(six).toHaveLength(6);
    expect(six.map((x) => x.at)).toEqual([...six.map((x) => x.at)].sort((a, b) => a - b));
  });

  it("holds a credit line (credit: true) to the safe zone even though it is not timed for reading", async () => {
    const lib = await tmp();
    await mkdir(path.join(lib, "core", "render"), { recursive: true });
    await writeFile(
      path.join(lib, "core", "render", "page.mjs"),
      `export async function openDemo() {
  globalThis.window = { DUR: 3, render() {}, TEXTS: () => [
    { id: "src", text: "Nguồn: X", x0: 60, y0: 20, x1: 500, y1: 60, pass: true, credit: true },
    { id: "deco", text: "trang trí", x0: 600, y0: 20, x1: 900, y1: 60, pass: true },
    { id: "__subtitle__", text: "x", x0: 100, y0: 1440, x1: 900, y1: 1600, pass: true },
  ] };
  return { browser: { close: async () => {} }, page: { evaluate: async (fn, arg) => fn(arg) } };
}
export function closeServer() {}
`,
    );
    const project = await tmp();
    const out = await promisify(execFile)(process.execPath, ["src/integrations/video/filmCheck.mjs", project, "--lib", lib, "--size", "1080x1920", "--safe", safeArg("short"), "--json"]).then((r) => r.stdout, (e) => e.stdout as string);
    const report = parseFilmCheck(out)!;
    expect(report.defects.some((d) => d.kind === "outside" && d.text === "Nguồn: X" && d.edge === "top")).toBe(true);
    expect(report.defects.some((d) => d.text === "trang trí")).toBe(false);
  });

  it("measures how wide a main photograph is shown: one alone, a before/after pair, a logo, and no measuring without --photos", async () => {
    const run = async (boxes: object[], extra: string[]) => {
      const lib = await tmp();
      await mkdir(path.join(lib, "core", "render"), { recursive: true });
      await writeFile(path.join(lib, "core", "render", "page.mjs"), `export async function openDemo() {
  globalThis.window = { DUR: 3, render() {}, TEXTS: () => ${JSON.stringify([{ id: "__subtitle__", text: "x", x0: 100, y0: 1440, x1: 900, y1: 1600, pass: true }, ...boxes])} };
  return { browser: { close: async () => {} }, page: { evaluate: async (fn, arg) => fn(arg) } };
}
export function closeServer() {}
`);
      const project = await tmp();
      const main = path.join(project, "main-photos.txt");
      await writeFile(main, "src-1-2.jpg\nsrc-2-2.jpg\n");
      const out = await promisify(execFile)(process.execPath, ["src/integrations/video/filmCheck.mjs", project, "--lib", lib, "--size", "1080x1920", "--safe", safeArg("short"), ...extra.map((x) => (x === "MAIN" ? main : x)), "--json"]).then((r) => r.stdout, (e) => e.stdout as string);
      return parseFilmCheck(out)!;
    };
    const photo = (file: string, width: number, more: object = {}) => ({ id: `photo:${file}`, text: "", x0: 56, y0: 400, x1: 56 + width, y1: 900, pass: true, photo: true, ...more });
    const flags = ["--photos", "0.70,0.40", "--main", "MAIN"];
    // 400 px of a 968 px safe width is 41%: too small alone, enough as one of a pair.
    const alone = await run([photo("src-1-2.jpg", 400)], flags);
    expect(alone.defects).toMatchObject([{ kind: "small", text: "photo:src-1-2.jpg", share: 0.41 }]);
    expect(alone.photos).toEqual([{ id: "photo:src-1-2.jpg", share: 0.41 }]);
    expect((await run([photo("src-1-2.jpg", 900)], flags)).defects).toEqual([]);
    expect((await run([photo("src-1-2.jpg", 440), photo("src-2-2.jpg", 440, { x0: 56 })], flags)).defects).toEqual([]);
    expect((await run([photo("src-1-2.jpg", 440), photo("src-2-2.jpg", 300)], flags)).defects.map((d) => d.text)).toEqual(["photo:src-2-2.jpg"]);
    expect((await run([photo("src-1-2.jpg", 200, { logo: true }), photo("headline-1.png", 200, { headline: true }), photo("other.jpg", 200)], flags)).defects).toEqual([]);
    expect((await run([photo("src-1-2.jpg", 400)], [])).defects).toEqual([]);
    const note = checkIssues(alone.defects, [{ start: 0, end: 10 }])[0];
    expect(note.problem.startsWith(SMALL_PHOTO_NOTE)).toBe(true);
    expect(note.problem).toContain("41%");
    expect(note.fix).toContain("85%");
    expect(isGeometry(note)).toBe(false);
  });

  it("asks for credit: true on credit lines and for a moving frame while the voice speaks", () => {
    const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
    const base = { lib: "/lib", style, project: "/job/film", script: script as any, format: "short" as const, seconds: 12, check: true };
    const p = styledFilmPrompt({ ...base, outro: OUTRO_SEC, sourceLine: "Nguồn: Dân trí, 09/12/2026" } as any);
    expect(p).toContain("pass: true and credit: true");
    expect(p).toContain("Never let the whole frame stand still for 2.5 s");
    expect(styledFilmPrompt(base as any)).not.toContain("Nguồn: Dân trí");
  });

  it("writes a film script with its one hero text and its two silences, and polishes it as a film", () => {
    const job: any = { topic: "Vì sao trời xanh", format: "short", duration: "60s", feedback: [], engine: "styled", styled: { slug: "blueprint", name: "Blueprint", idea: "Bản vẽ kỹ thuật tự hiện nét." } };
    const write = scriptPrompt({ job, brief: "bản nghiên cứu" });
    expect(write).toContain("the scene's one hero number or key term");
    expect(write).toContain('"beat": "turn"');
    expect(write).not.toContain("a small one-line card at the top of the frame");
    expect(scriptPrompt({ job: { ...job, engine: "collab", styled: undefined }, brief: "x" })).toContain("a small one-line card at the top of the frame");
    const polish = polishPrompt(job, script as any, "bản nghiên cứu", []);
    expect(polish.startsWith("SCRIPT POLISH:")).toBe(true);
    expect(polish).toContain("Style: Blueprint");
    expect(polish).toContain("Visual direction agreed for it: Bản vẽ kỹ thuật tự hiện nét.");
    expect(polish).toContain('rewrite that scene\'s "visual"');
    expect(polishPrompt({ ...job, engine: "collab", styled: undefined }, script as any, "x", [])).not.toContain("drawn entirely in code");
    expect(researchPrompt(job)).toContain("cross-section");
    expect(researchPrompt({ ...job, engine: "collab", styled: undefined })).not.toContain("cross-section");
    // A silence before the turn and before the peak: two at most, never before scene 1.
    const sc = (beat?: string, kind = "concept") => ({ lines: [{ speaker: "narrator", text: "Một câu." }], visual: "v", triggerWord: "Một", kind, ...(beat ? { beat } : {}) });
    const parsed = parseScript(JSON.stringify({ ...script, scenes: [sc("turn"), sc("turn"), sc("nope"), sc("peak"), sc("peak")] }));
    expect(parsed.scenes.map((x) => x.beat)).toEqual([undefined, "turn", undefined, "peak", undefined]);
    // Four pictures in a row doing the same thing read as slides.
    const run = (kinds: string[]) => scriptLint({ scenes: kinds.map((k, i) => ({ ...sc(undefined, k), visual: `${"abcdefgh"[i]} thing ${i}` })) } as any).map((x) => x.text).join("\n");
    expect(run(["concept", "concept", "concept", "concept", "compare"])).toMatch(/Cảnh 1–4 \(4 cảnh liền nhau\) cùng loại "concept"/);
    expect(run(["concept", "concept", "concept", "compare", "concept"])).not.toMatch(/cùng loại/);
  });

  it("reads the seven indicators of a built film from what the job stores", () => {
    const at = (min: number) => new Date(Date.UTC(2026, 11, 8, 10, min)).toISOString();
    const use = (turns: number) => ({ input: 1, output: 2000, cacheRead: 3_000_000, cacheWrite: 0, turns, calls: 1 });
    const job: any = {
      id: "vid-1-abcd",
      script: { title: "Vì sao trời xanh" },
      stageLog: [{ stage: "producing", at: at(0) }, { stage: "final_review", at: at(40) }, { stage: "producing", at: at(50) }, { stage: "final_review", at: at(57) }],
      styled: {
        name: "Blueprint",
        builtKey: "k",
        spans: [{ scene: 1, start: 0, end: 61.2 }],
        mix: { lufs: -14.6, truePeak: -1.4 },
        usage: { byStep: { film: use(40), fix: use(5), ceofix: use(6) } },
        review: {
          clean: true,
          done: true,
          rounds: [{ issues: [{ scene: 1, at: 1, problem: 'Chữ "40%" nằm ngoài vùng an toàn', fix: "", source: "check" }, { scene: 1, at: 2, problem: "Nhãn bị cắt ở mép trái", fix: "" }, { scene: 2, at: 9, problem: "Chữ sai dấu", fix: "" }], answer: "1. Đã sửa — dời số\n2. Không sửa — khung bắt giữa hai nét, chữ đang viết dở\n3. Không sửa — đúng chính tả" }],
        },
      },
    };
    const m = filmMetrics(job)!;
    expect(m).toMatchObject({ seconds: 61, round1: { issues: 3, measured: 1, geometry: 2, real: 0 }, declined: { notes: 2, of: 3, midDraw: 1 }, rounds: { fixes: 1, clean: true }, mix: { ok: true }, build: { turns: 40 }, producingMin: 47, ownerFix: { calls: 1, turns: 6, minutes: 7 } });
    const text = formatFilmMetrics(m);
    expect(text).toContain("abcd · Blueprint · 61 giây · Vì sao trời xanh");
    expect(text).toContain("3 lỗi, trong đó 2 về vị trí chữ (máy đo 1)");
    expect(text).toContain("thật 0");
    expect(text).toContain("7. Bài học đã dùng: chưa dùng");
    const taught = filmMetrics({ ...job, styled: { ...job.styled, lessons: { script: [], build: [{ id: "a", text: "x" }, { id: "b", text: "y" }] } } })!;
    expect(taught.lessons).toEqual({ script: 0, build: 2 });
    expect(formatFilmMetrics(taught)).toContain("kịch bản 0, dựng 2");
    expect(text).toContain("-14,6 LUFS, đỉnh -1,4 dBTP — đạt");
    expect(text).toContain("1 lần, 6 lượt, 7 phút");
    expect(filmMetrics({ ...job, styled: { ...job.styled, mix: { lufs: -17, truePeak: -1.4 } } })!.mix!.ok).toBe(false);
    expect(filmMetrics({ id: "x", styled: { name: "B" } } as any)).toBeUndefined();
  });

  it("counts the numbers a listener hears and the sentences of a scene, and reads the narration and the photographs into the metrics", () => {
    expect(numbersIn("Tỉ số 2-1, đội hình 4-3-3, giá 1.250.000 đồng từ 12/2026")).toBe(4);
    expect(sentencesOf("Giá 1.250.000 đồng. Rẻ hơn hẳn! Vì sao?")).toEqual(["Giá 1.250.000 đồng.", "Rẻ hơn hẳn!", "Vì sao?"]);
    const job = {
      id: "vid-1-wxyz",
      script: {
        scenes: [
          { lines: [{ text: "Một. Hai. Ba câu." }], onScreenText: "3" },
          { lines: [{ text: "Tỉ số 2-1, đội hình 4-3-3." }, { text: "Hết." }] },
        ],
      },
      styled: { name: "B", builtKey: "k", spans: [{ scene: 1, start: 0, end: 10 }] },
    } as any;
    const credits = "VOICE\nphoto: sources/headline-1.png | A\nphoto: sources/src-1-2.jpg | B\nphoto: sources/src-2-2.jpg | C\n";
    const m = filmMetrics(job, Date.now(), { credits })!;
    expect(m.script).toEqual({ words: 11, scenes: 2, withText: 1, longScenes: 1, manyNumbers: 1 });
    expect(m.filmRate).toBe(1.1);
    expect(m.photos).toEqual({ used: 2, headlines: 1 });
    const text = formatFilmMetrics(m);
    expect(text).toContain("8. Lời đọc: 11 tiếng, 1,1 tiếng/giây; chữ khoá 1/2 cảnh; 1 cảnh quá 2 câu; 1 câu nhiều số");
    expect(text).toContain("9. Ảnh: 2 ảnh (+1 ảnh tiêu đề)");
    const bare = formatFilmMetrics(filmMetrics({ id: "vid-1-wxyz", styled: { name: "B", builtKey: "k" } } as any)!);
    expect(bare).toContain("8. Lời đọc: chưa có");
    expect(bare).toContain("9. Ảnh: chưa có");
  });

  it("looks at a built film where its words are said, and turns what the reviewer saw into notes for the builder", () => {
    expect(reviewTimes([{ start: 0, end: 6, triggerAt: 1 }, { start: 6, end: 8 }])).toEqual([
      { scene: 1, at: 1.85, trigger: true },
      { scene: 1, at: 5.1, trigger: false },
      { scene: 2, at: 6.7, trigger: false },
    ]);
    expect(reviewTimes(Array.from({ length: 20 }, (_, i) => ({ start: i * 6, end: i * 6 + 6 }))).length).toBe(20); // a long film: one frame a scene
    const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
    const frames = [{ file: "/x/frame-01.jpg", scene: 1, at: 1.6, said: "Bầu trời thật ra không xanh?", trigger: "Bầu trời", picture: "sky" }];
    const p = filmReviewPrompt({ title: "Trời xanh", style, format: "short", frames });
    expect(p.startsWith("FILM REVIEW:")).toBe(true);
    expect(p).toContain("frame-01.jpg — scene 1, 1.6 s");
    expect(p).toContain('the words "Bầu trời" were said 0.85 s before this frame');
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
          brief = { opts: o, timings: JSON.parse(await readFile(path.join(o.cwd, "narration.json"), "utf8")), voice: await readFile(path.join(o.cwd, "narration.wav")).then((b) => b.length), sheet: await readFile(path.join(o.cwd, "SCENES.md"), "utf8"), kit: await readFile(path.join(o.cwd, "mixkit.py"), "utf8") };
          await writeFile(path.join(o.cwd, "film.mp4"), "film");
          await writeStems(o.cwd);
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

    const phases = new Set<string>();
    svc.on("change", () => job.phase && phases.add(job.phase.text));
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");
    expect([...phases]).toEqual(expect.arrayContaining(["Giọng đọc", "Claude dựng phim"]));
    expect([...phases].some((x) => x.startsWith("Gemini xem · vòng 1/"))).toBe(true);
    expect(job.phase).toBeUndefined();
    expect((await svc.subtitlesFile(job.id)).path).toMatch(/subtitles_vi\.srt$/);
    expect(brief.opts).toMatchObject({ permitTools: true, model: "m", tools: "Read,Write,Edit,Bash,Glob,Grep" });
    expect(brief.voice).toBeGreaterThan(44);
    // The builder is handed the scenes as one page and the mixing helpers, and told so.
    expect(brief.sheet).toContain("## Scene 1 ·");
    expect(brief.sheet).toContain('"Ánh sáng xanh" is said at');
    expect(brief.kit).toContain("def write_stems");
    expect(prompts.find((p) => p.startsWith("STYLED FILM:"))).toContain("SCENES.md");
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
          await writeStems(o.cwd);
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
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "blueprint", duration: "1-2m" });
    await until(() => job.stage === "script_review");
    expect(job.styled).toMatchObject({ slug: "blueprint", by: "ceo", agreed: true, viewer: { words: [230, 300] } });
    expect(prompts.find((p) => p.startsWith("STYLE PICK:"))).toContain("chosen by the owner");
    await expect(svc.setFilmStyle(job.id, "blueprint")).rejects.toThrow(/đang dùng/);
    await expect(svc.setFilmStyle(job.id, "nope")).rejects.toThrow(/phong cách/);
    const before = prompts.length;
    job.styled.viewer = { words: [230, 300] };
    await svc.setFilmStyle(job.id, "chalkboard");
    await until(() => job.stage === "script_review");
    expect(job.styled).toMatchObject({ slug: "chalkboard", name: "Chalkboard", by: "ceo", idea, viewer: { words: [230, 300] } });
    const rewrite = prompts.slice(before).find((p) => p.startsWith("VIDEO SCRIPT:"))!;
    expect(rewrite).toContain('animation draws in the "Chalkboard" style');
    expect(rewrite).toContain("Đổi phong cách phim sang");
    // Back again: only the last change of style is still asked of the writers.
    await svc.setFilmStyle(job.id, "blueprint");
    await until(() => job.stage === "script_review");
    expect(job.feedback.filter(isStyleChange)).toEqual([expect.stringContaining('"Blueprint"')]);
    expect(prompts.filter((p) => p.startsWith("VIDEO SCRIPT:")).at(-1)).not.toContain('sang "Chalkboard"');
  });

  it("measures a built film by code, uses the builder's poster, and fixes the cut to the owner's note without a new script or build", async () => {
    const lib = await tmp();
    await mkdir(path.join(lib, "styles", "blueprint"), { recursive: true });
    await writeFile(path.join(lib, "styles", "blueprint", "style.json"), JSON.stringify({ slug: "blueprint", en: "Blueprint", category_en: "Lines" }));
    // A stand-in for the library's headless page: a number in the column of buttons until the builder's fix leaves a "fixed" file.
    await mkdir(path.join(lib, "core", "render"), { recursive: true });
    await writeFile(
      path.join(lib, "core", "render", "page.mjs"),
      `import { existsSync } from "node:fs";
import path from "node:path";
export async function openDemo(dir) {
  const x1 = existsSync(path.join(dir, "fixed")) ? 900 : 1070;
  globalThis.window = { DUR: 3, render() {}, TEXTS: () => [{ id: "num", text: "40%", x0: 700, y0: 1300, x1, y1: 1400 }, { id: "__subtitle__", text: "x", x0: 100, y0: 1440, x1: 900, y1: 1600, pass: true }] };
  return { browser: { close: async () => {} }, page: { evaluate: async (fn, arg) => fn(arg) } };
}
export function closeServer() {}
`,
    );
    const bin = path.join(await tmp(), "ffmpeg");
    await writeFile(bin, '#!/bin/sh\ncase "$*" in *-frames:v*) for a; do out=$a; done; echo frame > "$out";; *) exec ffmpeg "$@";; esac\n');
    await chmod(bin, 0o755);
    const beat = { ...script, music: "trầm, piano", scenes: [script.scenes[0], { ...script.scenes[1], triggerWord: "Ánh sáng xanh", beat: "turn" }] };
    const prompts: string[] = [];
    let builds = 0;
    let built: any;
    const fixes: string[] = [];
    const agent = (who: "claude" | "gemini"): Agent => ({
      role: who,
      async send(p, _c, o: any) {
        prompts.push(p);
        const say = (content: string) => ({ role: who, content, ...(o?.wantUsage ? { usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, turns: 1 } } : {}) });
        if (p.startsWith("RESEARCH:")) return say("## 1. Tóm tắt\nÁnh sáng tán xạ.\n## 6. Ngoài đời trông thế nào\nLăng kính thuỷ tinh hình tam giác.");
        if (p.startsWith("RESEARCH CRITIQUE:")) return say("AGREE: YES");
        if (p.startsWith("STYLE PICK:")) return say(JSON.stringify({ style: "blueprint", why: "x", idea: "Bản vẽ kỹ thuật tự hiện nét trên giấy xanh, số viết lớn ở giữa." }));
        if (p.startsWith("STYLE DEBATE:")) return say(JSON.stringify({ agree: true, style: "blueprint", idea: "" }));
        if (p.startsWith("SCRIPT REVIEW:")) return say("VERDICT: APPROVE");
        if (p.startsWith("STYLED FILM FIX:")) {
          fixes.push(p);
          await writeFile(path.join(o.cwd, "fixed"), "1");
          return say("1. Đã sửa — dời số vào trong\nFILM: ok");
        }
        if (p.startsWith("STYLED FILM:")) {
          builds++;
          built = { timings: JSON.parse(await readFile(path.join(o.cwd, "narration.json"), "utf8")), srt: await readFile(path.join(o.cwd, "subtitles_vi.srt"), "utf8"), check: await readFile(path.join(o.cwd, "film-check.mjs"), "utf8") };
          await writeFile(path.join(o.cwd, "film.mp4"), "film");
          await writeStems(o.cwd);
          await writeFile(path.join(o.cwd, "index.html"), "<html></html>");
          await writeFile(path.join(o.cwd, "poster.jpg"), Buffer.alloc(9000, 7));
          return say("FILM: done");
        }
        return say("NOTES:\n- ổn\n```json\n" + JSON.stringify(beat) + "\n```");
      },
    });
    const muse: any = { role: "muse", media: async () => [], send: async () => ({ role: "muse", content: "AGREE: YES" }) };
    let looks = 0;
    const strong: any = { model: "s", end: async () => undefined, ask: async () => (looks++, { text: JSON.stringify({ issues: [] }) }) };
    const dataDir = await tmp();
    await mkdir(path.join(dataDir, "fonts"), { recursive: true });
    await writeFile(path.join(dataDir, "fonts", "BeVietnamPro-Regular.ttf"), "font");
    const svc = new VideoService(deps({ claude: agent("claude"), gemini: agent("gemini"), muse, strong, ffmpeg: bin, aiFixModels: { review: "r", propose: "x" }, collab: { claudeModel: "c", geminiModel: "g", rounds: 2, reviewRounds: 1 }, styledFilm: { lib } }, dataDir));
    await svc.init();
    await svc.lessons.add({ stage: "build", text: "Khi dựng, chừa khoảng hở quanh chữ.", status: "accepted", by: "ceo" });
    const job: any = await svc.createExplainer({ topic: "Vì sao trời xanh", engine: "styled", style: "blueprint", notes: "dành cho học sinh cấp 2" });
    await until(() => job.stage === "script_review");
    expect(job.script.scenes[1].beat).toBe("turn");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review");

    // The narration pauses before the turn: the silence closes scene 1, and scene 2 says how long it was.
    const [one, two] = built.timings.scenes;
    expect(two.pauseBefore).toBe(CLOSE_PAUSE_SEC);
    expect(one.pauseBefore).toBeUndefined();
    expect(one.end).toBe(two.start);
    expect(built.timings.lines.find((l: any) => l.scene === 2).start).toBeGreaterThanOrEqual(two.start);
    expect(built.timings.seconds).toBeCloseTo(job.scenes.reduce((n: number, a: any) => n + a.durationSec, 0) + CLOSE_PAUSE_SEC, 1);
    // The film holds its closing picture after the last word.
    expect(built.timings.outro.end - built.timings.outro.start).toBeCloseTo(OUTRO_SEC, 2);
    expect(built.timings.outro.start).toBeCloseTo(built.timings.seconds, 2);
    expect(job.styled.spans[1].start).toBe(two.start);
    // Its subtitles come grouped, as cues and as a file to start from.
    expect([...new Set(built.timings.cues.map((c: any) => c.scene))]).toEqual([1, 2]);
    expect(built.srt).toContain(" --> ");
    expect(built.check).toContain("window.TEXTS");
    // The builder is told what the owner set and what the thing looks like.
    const brief = prompts.find((p) => p.startsWith("STYLED FILM:"))!;
    expect(brief).toContain("Khi dựng, chừa khoảng hở quanh chữ.");
    expect(job.styled.lessons.build.map((l: any) => l.text)).toEqual(["Khi dựng, chừa khoảng hở quanh chữ."]);
    for (const text of ["dành cho học sinh cấp 2", "Lăng kính thuỷ tinh hình tam giác.", "trầm, piano", path.join(dataDir, "fonts"), '"beat":"turn"']) expect(brief).toContain(text);

    // Gemini saw nothing wrong; code read the page's text boxes and found the number under the buttons: one fix, then a clean look.
    expect(fixes.length).toBe(1);
    expect(fixes[0]).toContain('[measured by code] — Chữ "40%" nằm ngoài vùng an toàn (mép phải)');
    expect(job.styled.review).toMatchObject({ clean: true, done: true, rounds: [{ issues: [{ source: "check", scene: 1 }] }] });
    expect(looks).toBe(2);
    // The thumbnail is the builder's poster, a frame without the burned-in subtitle.
    expect(job.thumbnail).toMatch(/^thumb-film-.*\.jpg$/);
    expect((await readFile(path.join(dataDir, "jobs", job.id, job.thumbnail))).length).toBe(9000);

    // The owner's note at the final review: fixed in the built film — no script round, no new build, one look after it.
    await expect(svc.decideFinal(job.id, "revise_film", " ")).rejects.toThrow(/Ghi rõ/);
    const scriptPrompts = prompts.filter((p) => p.startsWith("VIDEO SCRIPT:")).length;
    const first = job.output;
    // A lesson approved now is not part of this film: it neither rebuilds it nor reaches the fix.
    await svc.lessons.add({ stage: "build", text: "Khi vẽ mũi tên, tránh đi qua chữ.", status: "accepted", by: "ceo" });
    await svc.decideFinal(job.id, "revise_film", "số 40% to hơn\nnhạc nhỏ lại");
    await until(() => job.stage === "final_review" && job.output !== first);
    expect(builds).toBe(1);
    expect(prompts.filter((p) => p.startsWith("VIDEO SCRIPT:")).length).toBe(scriptPrompts);
    expect(fixes.length).toBe(2);
    expect(fixes[1]).toContain("The channel owner has watched it");
    expect(fixes[1]).toContain("Khi dựng, chừa khoảng hở quanh chữ.");
    expect(fixes[1]).not.toContain("Khi vẽ mũi tên, tránh đi qua chữ.");
    expect(job.styled.lessons.build).toHaveLength(1);
    expect(fixes[1]).toContain("1. số 40% to hơn\n2. nhạc nhỏ lại");
    expect(job.feedback).toEqual([]);
    expect(job.styled.ceoFix).toBeUndefined();
    expect(job.styled.filmNotes).toEqual(["số 40% to hơn\nnhạc nhỏ lại"]);
    expect(job.styled.review).toMatchObject({ clean: true, done: true, maxRounds: 1, rounds: [] });
    expect(looks).toBe(3);
    expect(job.styled.usage.byStep.ceofix.calls).toBe(1);
    expect(job.styled.usage.byStep.film.calls).toBe(1);

    // A later rewrite of the script builds the film again, and that build still knows what the owner asked of the cut.
    await svc.decideFinal(job.id, "revise", "mở đầu gắt hơn");
    await until(() => job.stage === "script_review");
    await svc.decideScript(job.id, "approve");
    await until(() => job.stage === "final_review" && builds === 2);
    const again = prompts.filter((p) => p.startsWith("STYLED FILM:")).at(-1)!;
    expect(again).toContain("· mở đầu gắt hơn");
    expect(again).toContain("số 40% to hơn");
    expect(again).toContain("the work of an earlier version of this film (");
    expect(again).toContain("index.html");

    // Only a built styled film can be fixed in place.
    const plain: any = await svc.createExplainer({ topic: "Vì sao biển mặn", engine: "styled", style: "blueprint" });
    await until(() => plain.stage === "script_review");
    await expect(svc.decideFinal(plain.id, "revise_film", "x")).rejects.toThrow(/duyệt video/);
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
        if (p.startsWith("STYLED FILM:")) return (await writeFile(path.join(o.cwd, "film.mp4"), "film"), await writeStems(o.cwd), say("FILM: done"));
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

  it("reopens the links that could not be read in a headless Chrome and keeps the headline screenshots beside the photographs", async () => {
    const dataDir = await tmp();
    const calls: any[] = [];
    const newsBrowser: NonNullable<VideoDeps["newsBrowser"]> = async (docs, opts) => {
      calls.push({ n: docs.length, shotsDir: opts.shotsDir });
      return [
        { index: 0, finalUrl: "https://dantri.com.vn/a", meta: { site: "Dân trí", title: "Haaland ghi bàn", published: "2026-12-09 05:46" }, shot: { file: "headline-1.png", width: 1290, height: 429 } },
        { index: 1, finalUrl: "https://znews.vn/goc-post1.html", meta: { site: "Znews", title: "Gốc" }, text: "x".repeat(300), html: '<meta property="og:image" content="https://cdn.example/lead.jpg">' },
      ];
    };
    const svc: any = new VideoService(deps({ newsBrowser }, dataDir));
    await svc.init();
    const job: any = { id: "vid-news", engine: "styled", styled: { slug: "s", name: "S" }, sourcePhotos: { on: true }, sourceDocs: [{ url: "https://dantri.com.vn/a", text: "bài một" }, { url: "https://news.google.com/rss/articles/x", error: "HTTP 400" }], progress: [] };
    svc.jobs.push(job);
    await svc.browseNews(job, new AbortController().signal);
    expect(calls).toEqual([{ n: 2, shotsDir: path.join(svc.jobDir("vid-news"), "film", "sources") }]);
    expect(job.sourcesBrowsed).toBe(true);
    expect(job.progress.map((p: any) => p.text)).toContain("Mở lại bằng Chrome: đọc được 1/1 link lỗi (https://znews.vn/goc-post1.html), chụp 1 tiêu đề bài báo.");
    expect(job.sourceDocs[1]).toMatchObject({ url: "https://znews.vn/goc-post1.html", via: "https://news.google.com/rss/articles/x" });
    expect(job.sourceDocs[1]).not.toHaveProperty("error");
    expect(job.sourceDocs[1].photos[0].url).toBe("https://cdn.example/lead.jpg");
    const photos = JSON.parse(await readFile(path.join(svc.jobDir("vid-news"), "film", "sources", "photos.json"), "utf8"));
    expect(photos).toEqual([{ file: "headline-1.png", url: "https://dantri.com.vn/a", page: "https://dantri.com.vn/a", site: "Dân trí", caption: "Haaland ghi bàn", kind: "headline", published: "2026-12-09 05:46", width: 1290, height: 429 }]);
    // The headline screenshot joins the photographs the film may use, once.
    await svc.addHeadlineShots(job);
    await svc.addHeadlineShots(job);
    expect(job.sourcePhotos.items.map((p: any) => p.file)).toEqual(["headline-1.png"]);
  });

  it("rereads a Google News link in Chrome for a collab video too, without screenshots and without a warning first", async () => {
    const calls: any[] = [];
    const newsBrowser: NonNullable<VideoDeps["newsBrowser"]> = async (docs, opts) => {
      calls.push({ errors: docs.map((d) => !!d.error), shotsDir: opts.shotsDir });
      return [{ index: 0, finalUrl: "https://tuoitre.vn/bai-goc.htm", meta: { site: "Tuổi Trẻ", title: "Bài gốc" }, text: "y".repeat(300) }];
    };
    const fetchImpl = (async () => new Response(`<p>${"chữ ".repeat(100)}</p>`, { headers: { "content-type": "text/html" } })) as typeof fetch;
    const gn = "https://news.google.com/rss/articles/CBMiabc?oc=5";
    const say = (role: "claude" | "gemini"): Agent => ({ role, send: async () => ({ role, content: "AGREE: YES" }) });
    const muse: any = { role: "muse", media: async () => [], send: async () => ({ role: "muse", content: "AGREE: YES" }) };
    const svc = new VideoService(deps({ newsBrowser, fetch: fetchImpl, claude: say("claude"), gemini: say("gemini"), muse, collab: { claudeModel: "c", geminiModel: "g", rounds: 1, reviewRounds: 1 } }, await tmp()));
    await svc.init();
    const job: any = await svc.createExplainer({ topic: "Tin bóng đá", engine: "collab", sources: `- [google_news] Bài — ${gn}\n- https://example.com/bai` });
    await until(() => job.sourcesBrowsed === true || job.stage === "error");
    expect(calls).toEqual([{ errors: [true, false], shotsDir: undefined }]);
    const log = job.progress.map((x: any) => x.text);
    expect(log).toContain(`Link Google News ${gn}: mở bằng Chrome để tới bài gốc.`);
    expect(log.some((t: string) => t.startsWith("⚠"))).toBe(false);
    expect(job.sourceDocs[0]).toMatchObject({ url: "https://tuoitre.vn/bai-goc.htm", via: gn });
  });
});
