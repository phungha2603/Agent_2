import { describe, expect, it } from "vitest";
import { VideoService } from "../src/integrations/video/service.js";
import { CLOSE_PAUSE_SEC, OUTRO_SEC, endingProblem, filmReviewPrompt, filmWatchPrompt, parseRmsSeries, sceneSheet, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { CLOSE_RULE, CLOSE_RULE_VI, SOURCE_FIELD_RULE, SOURCE_RULE, SOURCE_RULE_VI, VAGUE_SOURCE, parseScript, polishPrompt, scriptLint, scriptPrompt } from "../src/integrations/video/script.js";

const base = { id: "v", niche: "explainer", format: "short", duration: "60s", topic: "Man City", stage: "writing", feedback: [], publish: {} };
const styled = (docs?: { url: string; text?: string }[]) => ({ ...base, engine: "styled", styled: { name: "Marker on Paper", slug: "marker-on-paper", idea: "a page" }, ...(docs ? { sourceDocs: docs } : {}) }) as any;
const collab = { ...base, engine: "collab" } as any;
const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Man City thua." }], visual: "a badge", onScreenText: "", triggerWord: "thua" }] } as any;

describe("closing and source rules in the four script prompts", () => {
  const prompts = (job: any) => [scriptPrompt({ job, brief: "b" }), polishPrompt(job, script, "b", []), scriptCritiquePrompt(job, "b", script), scriptReviewPrompt(job, "b", script)];

  it("a styled film carries the close and the source rules in all four", () => {
    const [write, polish, critique, review] = prompts(styled());
    expect(write).toContain(CLOSE_RULE);
    expect(write).toContain(SOURCE_RULE);
    expect(polish).toContain(CLOSE_RULE);
    expect(polish).toContain(SOURCE_RULE);
    expect(critique).toContain(CLOSE_RULE_VI);
    expect(critique).toContain(SOURCE_RULE_VI);
    expect(review).toContain(CLOSE_RULE.slice(2));
    expect(review).toContain(SOURCE_RULE);
    expect(write).toMatch(/^VIDEO SCRIPT:/);
    expect(polish).toMatch(/^SCRIPT POLISH:/);
    expect(critique).toMatch(/^SCRIPT CRITIQUE:/);
    expect(review).toMatch(/^SCRIPT REVIEW:/);
  });

  it("another engine does not", () => {
    for (const p of prompts(collab)) {
      expect(p).not.toContain("The close: the story peaks");
      expect(p).not.toContain("Sources aloud");
      expect(p).not.toContain("Cái kết: câu chuyện lên đỉnh");
    }
  });

  it("asks for the source field only when a source was read", () => {
    const read = styled([{ url: "https://a.example", text: "bài" }]);
    expect(scriptPrompt({ job: read, brief: "b" })).toContain(SOURCE_FIELD_RULE);
    expect(scriptPrompt({ job: read, brief: "b" })).toContain('"source": ["S1"]');
    expect(polishPrompt(read, script, "b", [])).toContain(SOURCE_FIELD_RULE);
    for (const job of [styled(), styled([{ url: "https://a.example" }])]) {
      expect(scriptPrompt({ job, brief: "b" })).not.toContain(SOURCE_FIELD_RULE);
      expect(scriptPrompt({ job, brief: "b" })).not.toContain('"source"');
    }
  });
});

describe("parseScript source ids", () => {
  const raw = (source: unknown) => JSON.stringify({ title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Man City thua." }], visual: "a badge", source }] });

  it("keeps S1–S5, drops duplicates and anything else, at most two", () => {
    expect(parseScript("```json\n" + raw(["S2", "S2", "S9", "x", "S1", "S3"]) + "\n```").scenes[0].source).toEqual(["S2", "S1"]);
    expect(parseScript("```json\n" + raw("S4") + "\n```").scenes[0].source).toEqual(["S4"]);
    expect(parseScript("```json\n" + raw(["S9"]) + "\n```").scenes[0]).not.toHaveProperty("source");
  });
});

describe("scriptLint on the ending and the sources of a styled film", () => {
  const scene = (text: string, beat?: string) => ({ lines: [{ speaker: "narrator", text }], visual: "v", triggerWord: text.split(" ")[0], ...(beat ? { beat } : {}) });
  const film = (n: number, peakAt: number, last = "Tối thứ Tư, Man City đá lại.") => ({
    title: "t", description: "d", tags: [], thumbnailText: "x",
    scenes: Array.from({ length: n }, (_, i) => scene(i === n - 1 ? last : `Cảnh${i + 1} nói một ý ngắn thôi.`, i + 1 === peakAt ? "peak" : undefined)),
  }) as any;
  const texts = (s: any) => scriptLint(s).map((x) => x.text);

  it("flags a peak with two scenes after it, not one with a single scene after", () => {
    expect(texts(film(12, 10)).some((t) => t.includes('Cảnh "peak" ở cảnh 10/12'))).toBe(true);
    expect(texts(film(12, 11)).some((t) => t.includes('"peak"'))).toBe(false);
    expect(texts(film(12, 12)).some((t) => t.includes('"peak"'))).toBe(false);
  });

  it("flags a close of three sentences and thirty words", () => {
    const long = "Một hai ba bốn năm sáu bảy tám chín mười. " + "Một hai ba bốn năm sáu bảy tám chín mười. " + "Một hai ba bốn năm sáu bảy tám chín mười.";
    expect(texts(film(5, 5, long)).some((t) => t.startsWith("Cảnh cuối 3 câu, 30 từ"))).toBe(true);
    expect(texts(film(5, 5)).some((t) => t.startsWith("Cảnh cuối"))).toBe(false);
  });

  it("flags vague attributions but not named ones", () => {
    for (const bad of ["Theo báo Anh, Haaland ghi bàn.", "Theo chuyên gia, trận này khó.", "Theo một nghiên cứu, bạn ngủ ít.", "Theo truyền thông quốc tế, giá tăng."]) expect(VAGUE_SOURCE.test(bad), bad).toBe(true);
    for (const ok of ["Theo Dân trí, Haaland ghi bàn.", "Theo chuyên gia Nguyễn Trí Hiếu, giá tăng.", "Ông nói theo báo Thanh Niên rằng giá tăng.", "Theo nghiên cứu của Đại học Harvard, bạn ngủ ít.", "Theo Bộ Tài chính, thuế tăng."]) expect(VAGUE_SOURCE.test(ok), ok).toBe(false);
    const s = film(5, 5);
    s.scenes[1].lines[0].text = "Theo báo Anh, Haaland ghi bàn.";
    expect(texts(s).some((t) => t.startsWith('Dẫn nguồn mơ hồ: "Theo báo Anh"'))).toBe(true);
  });
});

describe("the pause before the last scene and the outro", () => {
  const job = (ending: boolean, engine = "styled") => ({ engine, styled: ending ? { ending: 1 } : {}, scenes: [{}, {}, {}, {}], script: { scenes: [{}, { beat: "turn" }, {}, {}] } }) as any;
  const pauses = (j: any) => VideoService.prototype.beatPauses.call({}, j);

  it("a film made under the ending rules pauses a second before its close, and 0.8 s before a turn", () => {
    expect(pauses(job(true))).toEqual([0, 0.8, 0, CLOSE_PAUSE_SEC]);
  });

  it("an older film and another engine keep what they had", () => {
    expect(pauses(job(false))).toEqual([0, 0.8, 0, 0]);
    expect(pauses(job(true, "collab"))).toEqual([0, 0, 0, 0]);
  });

  it("the scene sheet has an Outro section only when given one", () => {
    const script = { scenes: [{ lines: [{ text: "a" }], visual: "v" }, { lines: [{ text: "b" }], visual: "w" }] } as any;
    const spans = [{ scene: 1, start: 0, end: 2 }, { scene: 2, start: 3, end: 5 }];
    const withOutro = sceneSheet(script, spans, 5, { start: 5, end: 5 + OUTRO_SEC });
    expect(withOutro).toContain("## Scene 2 · 3.00–5.00 s · close");
    expect(withOutro).toContain("## Outro · 5.00–8.00 s");
    expect(sceneSheet(script, spans, 5)).not.toContain("Outro");
  });
});

describe("the build brief of a film with an outro and sources", () => {
  const style = { slug: "marker-on-paper", name: "Marker on Paper", category: "2D", line: "", uses: [] };
  const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Man City thua." }], visual: "a badge", triggerWord: "thua", source: ["S1"] }, { lines: [{ speaker: "narrator", text: "Hết." }], visual: "v" }] } as any;
  const refs = [{ id: "S1", site: "Dân trí", date: "09/12/2026", day: "2026-12-09", url: "https://dantri.com.vn/a" }];
  const brief = (extra: object = {}) => styledFilmPrompt({ lib: "/lib", style, project: "/p", script, format: "short", seconds: 60, ...extra } as any);

  it("tells the builder about the outro: its length, the ending and the source line", () => {
    const p = brief({ outro: 3, sourceLine: "Nguồn: Dân trí · 09/12/2026" });
    expect(p).toMatch(/^STYLED FILM:/);
    expect(p).toContain("The film lasts the narration plus the outro: 3 s after the last word");
    expect(p).toContain("it ends at about 63.0 s");
    expect(p).not.toContain("plus about one second");
    expect(p).toContain("The ending (the last scene and the outro)");
    expect(p).toContain('reads exactly "Nguồn: Dân trí · 09/12/2026"');
    expect(p).toContain('resolve over the outro (see "The ending")');
  });

  it("keeps the old wording when there is no outro", () => {
    const p = brief();
    expect(p).toContain("plus about one second");
    expect(p).not.toContain("The ending (the last scene and the outro)");
    expect(p).toContain("tail off at the end");
  });

  it("puts the credit of a scene's source into the script and asks for source tags", () => {
    const p = brief({ sources: refs });
    expect(p).toContain("Source tags:");
    expect(p).toContain('"sourceTag":"Nguồn: Dân trí, 09/12/2026"');
    expect(brief()).not.toContain("Source tags:");
  });
});

describe("the ending meter", () => {
  it("reads one level per window and counts -inf as silence", () => {
    const text = ["frame:0 pts:0", "lavfi.astats.Overall.RMS_level=-31.5", "lavfi.astats.Overall.RMS_level=-inf", "lavfi.astats.Overall.RMS_level=-48.25", "lavfi.astats.Overall.RMS_level=-70", "lavfi.astats.Overall.RMS_level=-82.1"].join("\n");
    expect(parseRmsSeries(text)).toEqual([-31.5, -120, -48.25, -70, -82.1]);
    expect(parseRmsSeries("nothing here")).toEqual([]);
  });

  const fade = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

  it("reports a film that ends 1.6 s after its last word", () => {
    expect(endingProblem({ duration: 61.6, voiceEnd: 60, outro: 3, rms: fade(16, -31, -50) })).toContain("Phim hết 1.6 giây sau chữ cuối");
  });

  it("accepts an outro that holds and decays to silence", () => {
    expect(endingProblem({ duration: 63.1, voiceEnd: 60, outro: 3, rms: fade(31, -35, -60) })).toBeUndefined();
  });

  it("reports a cut-off, and an outro that was silent from the start", () => {
    expect(endingProblem({ duration: 63, voiceEnd: 60, outro: 3, rms: fade(30, -30, -20) })).toContain("Tiếng bị cắt ở khung cuối (-20 dBFS)");
    expect(endingProblem({ duration: 63, voiceEnd: 60, outro: 3, rms: Array(30).fill(-70) })).toContain("Đuôi phim gần như im lặng");
  });
});

describe("the viewers of a film with an outro", () => {
  const style = { slug: "marker-on-paper", name: "Marker on Paper", category: "2D", line: "", uses: [] };
  const watch = (extra: object = {}) => filmWatchPrompt({ title: "t", style, format: "short", seconds: 63, scenes: [{ scene: 1, start: 0, end: 60, said: "Man City thua.", picture: "a badge" }], ...extra } as any);

  it("the whole-film viewer is told about the outro and asked about the ending", () => {
    const p = watch({ outro: { start: 60, end: 63, sourceLine: "Nguồn: Dân trí · 09/12/2026" } });
    expect(p).toMatch(/^FILM REVIEW:/);
    expect(p).toContain("outro (60.0–63.0 s)");
    expect(p).toContain('a small line reads "Nguồn: Dân trí · 09/12/2026"');
    expect(p).toContain("- The ending: the last line should land and the film then hold and resolve for about 3 seconds");
    const plain = watch();
    expect(plain).not.toContain("outro (");
    expect(plain).not.toContain("- The ending:");
  });

  it("a scene's source tag is part of what it should show, and a missing tag is a fault to report", () => {
    const p = watch({ scenes: [{ scene: 1, start: 0, end: 60, said: "x", picture: "a badge", sourceTag: "Nguồn: Dân trí, 09/12/2026" }] });
    expect(p).toContain('source tag "Nguồn: Dân trí, 09/12/2026"');
    expect(p).toContain("A source tag or photo credit that is missing or unreadable");
    expect(watch()).not.toContain("A source tag or photo credit");
  });

  it("the frame reviewer sees the outro frame as the outro", () => {
    const frames = [{ file: "/o/frame-01.jpg", scene: 1, at: 5, said: "Man City thua.", picture: "a badge" }, { file: "/o/frame-02.jpg", scene: 1, at: 62.1, said: "", outro: true, picture: "the outro: the closing picture" }];
    const p = filmReviewPrompt({ title: "t", style, format: "short", frames } as any);
    expect(p).toMatch(/^FILM REVIEW:/);
    expect(p).toContain("frame-02.jpg — outro, 62.1 s (the narration has ended)");
    expect(p).toContain('frame-01.jpg — scene 1, 5.0 s');
    expect(p).toContain('heard and subtitled now: "Man City thua."');
  });
});
