import { describe, expect, it } from "vitest";
import { filmReviewPrompt, filmWatchPrompt, newViewerRules, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { SAY, acronymSay, applySay } from "../src/integrations/video/pronounce.js";
import { FILM_TEXT_RULE, filmPhotoRule, viewerRuleText, polishPrompt, scriptPrompt, lengthOf, scriptLint } from "../src/integrations/video/script.js";

const base = { id: "v", niche: "explainer", format: "short", duration: "1-2m", topic: "Man City", stage: "writing", feedback: [], publish: {} };
const old = { ...base, engine: "styled", styled: { name: "Chalk", slug: "chalk", idea: "a page" } } as any;
const flagged = { ...old, styled: { ...old.styled, viewer: { words: [230, 300], sight: 1 } } } as any;
const wordsOnly = { ...old, styled: { ...old.styled, viewer: { words: [230, 300] } } } as any;

const scene = (text: string) => ({ lines: [{ speaker: "narrator", text }], visual: "a badge", onScreenText: "", triggerWord: "x" });
const wordsOf = (n: number) => Array.from({ length: n }, () => "chữ").join(" ") + ".";
const scriptOf = (total: number, scenes = 10) => ({ title: "t", description: "d", tags: [], thumbnailText: "x", scenes: Array.from({ length: scenes }, () => scene(wordsOf(total / scenes))) }) as any;

describe("viewer rules, words (1B)", () => {
  it("gives Vietnamese films of 1–2 minutes the word target, and no other film", () => {
    expect(newViewerRules({ format: "short", duration: "1-2m" })).toMatchObject({ words: [230, 300], sight: 1 });
    expect(newViewerRules({ format: "short", duration: "60s" })).toMatchObject({ sight: 1 });
    expect(newViewerRules({ format: "short", duration: "60s" })!.words).toBeUndefined();
    expect(newViewerRules({ format: "short", duration: "1-2m", language: "en" })).toBeUndefined();
  });

  it("states the narrower target only for a flagged film", () => {
    expect(lengthOf(flagged)).toContain("230–300");
    expect(lengthOf(old)).toContain("220–390");
  });

  it("warns about length outside 207–330 words for a flagged film, and by the older slack for an old one", () => {
    const lengthIssue = (job: any, n: number) => scriptLint(scriptOf(n), job).some((x) => x.text.startsWith("Kịch bản"));
    expect(lengthIssue(flagged, 320)).toBe(false);
    expect(lengthIssue(flagged, 340)).toBe(true);
    expect(lengthIssue(flagged, 200)).toBe(true);
    expect(lengthIssue(old, 340)).toBe(false);
  });

  it("warns about a scene of more than two sentences and a sentence with two numbers, only for a flagged film", () => {
    const script = { ...scriptOf(100), scenes: [scene("Một. Hai. Ba câu."), scene("Tỉ số 2-1, đội hình 4-3-3."), scene("Giá 1.250.000 đồng.")] } as any;
    const texts = scriptLint(script, flagged).map((x) => x.text);
    expect(texts.some((t) => t.startsWith("Cảnh có 3 câu"))).toBe(true);
    expect(texts.some((t) => t.startsWith("Câu có 2 con số"))).toBe(true);
    expect(texts.filter((t) => t.startsWith("Câu có"))).toHaveLength(1);
    expect(scriptLint(script, old).some((x) => /^(Cảnh có \d+ câu|Câu có \d+ con số)/.test(x.text))).toBe(false);
  });

  it("names the range in the two review prompts of a flagged film, and keeps the old wording otherwise", () => {
    expect(scriptCritiquePrompt(flagged, "b", scriptOf(100))).toContain("độ dài ngoài khoảng 207–330 từ");
    expect(scriptReviewPrompt(flagged, "b", scriptOf(100))).toContain("a length outside 207–330 words");
    expect(scriptCritiquePrompt(old, "b", scriptOf(100))).toContain("độ dài lệch xa mục tiêu");
    expect(scriptReviewPrompt(old, "b", scriptOf(100))).toContain("a length far from the target");
  });
});

describe("viewer rules, sight (1C)", () => {
  const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [scene("Man City thua.")] } as any;

  it("puts the sound-off rule in the three English script prompts and the Vietnamese critique of a flagged film", () => {
    for (const p of [scriptPrompt({ job: flagged, brief: "b" }), polishPrompt(flagged, script, "b", []), scriptReviewPrompt(flagged, "b", script)]) expect(p).toContain("Sound off");
    expect(scriptCritiquePrompt(flagged, "b", script)).toContain("Tắt tiếng");
    expect(polishPrompt(flagged, script, "b", [])).toContain('keep its "onScreenText", as a label on the thing drawn');
  });

  it("leaves an older film and a film with only the word target as they were", () => {
    for (const job of [old, wordsOnly]) {
      expect(scriptPrompt({ job, brief: "b" })).toContain(FILM_TEXT_RULE);
      expect(scriptPrompt({ job, brief: "b" })).not.toContain("Sound off");
      expect(polishPrompt(job, script, "b", [])).toContain('drop or change its "onScreenText"');
      expect(scriptCritiquePrompt(job, "b", script)).not.toContain("Tắt tiếng");
    }
    expect(scriptPrompt({ job: old, brief: "b" })).toContain('"" on most scenes');
  });

  it("warns about three scenes without a key text on a flagged film, and keeps the 60% warning for an older one", () => {
    const bare = (n: number, withText: number) => ({ ...scriptOf(100, n), scenes: Array.from({ length: n }, (_, i) => ({ ...scene("Một câu."), onScreenText: i < withText ? "40%" : "" })) }) as any;
    const issues = (job: any, sc: any) => scriptLint(sc, job).map((x) => x.text);
    expect(issues(flagged, bare(8, 5)).some((t) => t.startsWith("3 cảnh thiếu chữ khoá"))).toBe(true);
    expect(issues(flagged, bare(8, 6)).some((t) => t.includes("thiếu chữ khoá"))).toBe(false);
    expect(issues(flagged, bare(8, 7)).some((t) => t.includes("phim thiên về chữ"))).toBe(false);
    expect(issues(old, bare(8, 7)).some((t) => t.includes("phim thiên về chữ"))).toBe(true);
    expect(issues(old, bare(8, 5)).some((t) => t.includes("thiếu chữ khoá"))).toBe(false);
  });

  it("tells the builder and both viewers about key texts and the sound-off look only when the film has the sight rule", () => {
    const style = { slug: "marker-on-paper", name: "Marker on Paper", category: "2D", line: "", uses: [] };
    const build = (sight: boolean) => styledFilmPrompt({ lib: "/lib", style, project: "/p", script, format: "short", seconds: 60, ...(sight ? { sight: true } : {}) } as any);
    const watch = (sight: boolean) => filmWatchPrompt({ title: "t", style, format: "short", seconds: 63, scenes: [{ scene: 1, start: 0, end: 60, said: "Man City thua.", picture: "a badge" }], ...(sight ? { sight: true } : {}) } as any);
    const review = (sight: boolean) => filmReviewPrompt({ title: "t", style, format: "short", frames: [{ file: "/p/frame-01.jpg", scene: 1, at: 1, said: "x", picture: "a badge" }], ...(sight ? { sight: true } : {}) } as any);
    expect(build(true)).toContain("label fixed to the thing it names");
    expect(build(false)).not.toContain("label fixed to the thing it names");
    for (const f of [watch, review]) {
      expect(f(true)).toContain("With the sound off");
      expect(f(false)).not.toContain("With the sound off");
    }
  });
});

describe("viewer rules, photographs (1D)", () => {
  const rules = (format: "short" | "long") => newViewerRules({ format, duration: "1-2m" })!.photos!;
  const photo = (file: string, width?: number, kind = "img") => ({ file, url: "u", page: "p", site: "Znews", kind, width }) as any;
  const withPhotos = { ...flagged, sourcePhotos: { on: true, items: [photo("src-1-2.jpg", 1200), photo("src-2-2.jpg", 400), photo("headline-1.png", 1500, "headline")] }, styled: { ...flagged.styled, viewer: { ...flagged.styled.viewer, photos: rules("short") } } } as any;
  const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [scene("Man City thua.")] } as any;

  it("sets the numbers of T6, with the narrowest download that can fill the safe width", () => {
    expect(rules("short")).toEqual({ max: 12, main: 0.85, check: 0.7, pair: 0.4, minWidth: 659 });
    expect(rules("long").minWidth).toBe(1176);
  });

  it("marks the large photographs [main] and states the new limits in the script prompts of a film with the photo rules", () => {
    const write = scriptPrompt({ job: withPhotos, brief: "b" });
    expect(write).toContain("src-1-2.jpg [main]");
    expect(write).not.toContain("src-2-2.jpg [main]");
    expect(write).toContain("12 in the whole film");
    expect(write).not.toContain("six");
    expect(write).toContain("before and the after at the same time");
    expect(filmPhotoRule(withPhotos.sourcePhotos.items, "vi", rules("short"))).toContain("cả phim nhiều nhất 12 ảnh");
    expect(scriptCritiquePrompt(withPhotos, "b", script)).toContain("Khi cảnh kể một thay đổi, cho thấy cùng lúc trước và sau");
    expect(scriptReviewPrompt(withPhotos, "b", script)).toContain("craft, not a reason to reject");
    for (const p of [write, polishPrompt(withPhotos, script, "b", []), scriptCritiquePrompt(withPhotos, "b", script), scriptReviewPrompt(withPhotos, "b", script)]) expect(p).toMatch(/Minh hoạ/);
  });

  it("leaves a film without the photo rules as it was", () => {
    const oldPhotos = { ...old, sourcePhotos: withPhotos.sourcePhotos } as any;
    const write = scriptPrompt({ job: oldPhotos, brief: "b" });
    expect(write).toContain("six in the whole film");
    expect(write).not.toContain("[main]");
    expect(viewerRuleText(oldPhotos, "write")).toBe("");
    expect(viewerRuleText(flagged, "write")).toBe("");
    expect(scriptPrompt({ job: flagged, brief: "b" })).not.toContain("before and the after");
  });

  it("tells the builder the size rule in pixels and the declaration, and keeps the old rule for an older film", () => {
    const style = { slug: "marker-on-paper", name: "Marker on Paper", category: "2D", line: "", uses: [] };
    const brief = (extra: object) => styledFilmPrompt({ lib: "/lib", style, project: "/p", script, format: "short", seconds: 60, photos: { items: withPhotos.sourcePhotos.items, commons: true }, ...extra } as any);
    const bigPrompt = brief({ photoRules: rules("short"), check: true });
    expect(bigPrompt).toContain("src-1-2.jpg [main]");
    expect(bigPrompt).toContain("at least 85% of the safe width wide (823 px of 968)");
    expect(bigPrompt).toContain("photo: true");
    expect(bigPrompt).toContain("12 in the whole film");
    expect(bigPrompt).not.toContain("six");
    expect(bigPrompt).toContain("--photos 0.7,0.4 --main /p/main-photos.txt");
    const oldPrompt = brief({});
    expect(oldPrompt).toContain("never filling the frame");
    expect(oldPrompt).toContain("six in the whole film");
    expect(oldPrompt).not.toContain("[main]");
    const watch = (big: boolean) => filmWatchPrompt({ title: "t", style, format: "short", seconds: 63, photos: true, scenes: [{ scene: 1, start: 0, end: 60, said: "x", picture: "a badge" }], ...(big ? { bigPhotos: true } : {}) } as any);
    expect(watch(true)).toContain("left small");
    expect(watch(true)).not.toContain("covering the whole frame");
    expect(watch(false)).toContain("covering the whole frame");
  });
});

describe("how the voice says names (C1)", () => {
  it("respells the names CEO chose in the trial and leaves the rest as written", () => {
    expect(applySay("Barca thắng Man City trước Arsenal và Tottenham.", SAY)).toBe("Barsa thắng Man City trước Arsenal và Tottenham.");
    expect(applySay("Điểm check-in này nổi tiếng, theo Znews.", SAY)).toBe("Điểm chếch-in này nổi tiếng, theo Dét niu.");
    expect(applySay("Nhập OTP rồi quét QR, tin của CNBC và SJC.", SAY)).toBe("Nhập ô tê pê rồi quét kiu a, tin của xi en bi xi và ét di xi.");
  });

  it("matches whole words only, longest term first", () => {
    expect(applySay("Barcelona không đổi, còn Barca đổi.", SAY)).toBe("Barcelona không đổi, còn Barsa đổi.");
    expect(applySay("Ai biết đâu. AI là gì?", SAY)).toBe("Ai biết đâu. AI là gì?");
    expect(applySay("QRX", [{ term: "QR", say: "kiu a" }, { term: "QRX", say: "x" }])).toBe("x");
  });

  it("spells out other abbreviations of 2-5 capitals the Vietnamese way, except those said as words", () => {
    expect(acronymSay("VFF")).toBe("vi ép ép");
    expect(acronymSay("CAHN")).toBe("xi a hát en");
    expect(acronymSay("AI")).toBeUndefined();
    expect(acronymSay("UEFA")).toBeUndefined();
    expect(acronymSay("ABCDEF")).toBeUndefined();
    expect(applySay("VFF và UEFA, V-League, 3G, TV.", SAY)).toBe("vi ép ép và UEFA, V-League, 3G, tê vi.");
  });

  it("is taken into the viewer rules of a Vietnamese film only", () => {
    expect(newViewerRules({ format: "short", duration: "1-2m" })!.say).toEqual(SAY);
    expect(newViewerRules({ format: "short", duration: "1-2m", language: "en" })).toBeUndefined();
  });
});
