import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Agent } from "../src/types.js";
import { VideoService, type VideoDeps } from "../src/integrations/video/service.js";
import { createMockTts } from "../src/integrations/video/providers.js";
import { LESSON_LIMITS, VideoLessons, lessonProposalPrompt, parseLessonProposal } from "../src/integrations/video/lessons.js";
import { LESSON_SEEDS } from "../src/integrations/video/lessonSeeds.js";
import { lessonBlock } from "../src/integrations/video/lessonBlock.js";
import { declinedNotes, filmFixPrompt, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { polishPrompt, scriptPrompt } from "../src/integrations/video/script.js";

const tmp = () => mkdtemp(path.join(os.tmpdir(), "vlessons-"));
const store = async () => {
  const file = path.join(await tmp(), "lessons.json");
  const l = new VideoLessons(file);
  await l.init();
  return { file, l };
};
const text = (n: number, c = "a") => `Khi dựng phim ${c.repeat(n)}`;

describe("video lessons store", () => {
  it("sends only accepted lessons, newest decision first, within the caps", async () => {
    const { l } = await store();
    const p = await l.add({ stage: "build", text: text(20), by: "ai" });
    expect(l.forPrompt("build")).toEqual([]);
    await l.decide(p.id, "accept");
    expect(l.forPrompt("build").map((x) => x.id)).toEqual([p.id]);
    for (let i = 0; i < 9; i++) await l.add({ stage: "script", text: text(20, String(i)), status: "accepted", by: "ceo" });
    expect(l.forPrompt("script")).toHaveLength(LESSON_LIMITS.perStage);
  });

  it("skips a lesson that overflows the total and still sends the shorter ones after it", async () => {
    let t = 1_000_000;
    const l = new VideoLessons(path.join(await tmp(), "lessons.json"), () => (t += 1000));
    await l.init();
    const add = (n: number, c: string) => l.add({ stage: "build", text: text(n, c), status: "accepted", by: "ceo" });
    const later = await add(50, "l");
    const short = await add(50, "s");
    const huge = await add(286, "h");
    const medium = await add(106, "m");
    for (const c of ["1", "2", "3", "4"]) await add(286, c); // newest: 4 × 300 = 1200
    const ids = l.forPrompt("build").map((x) => x.id);
    const total = ids.reduce((n, id) => n + l.list().find((x) => x.id === id)!.text.length, 0);
    expect(total).toBeLessThanOrEqual(LESSON_LIMITS.stageChars);
    expect(ids).toContain(medium.id); // 1320
    expect(ids).not.toContain(huge.id); // would be 1620
    expect(ids).toContain(short.id); // 1384
    expect(ids).toContain(later.id); // 1448
  });

  it("edits on accept, keeps the decision time of an accepted lesson, removes, and merges a source once", async () => {
    const { l } = await store();
    const a = await l.add({ stage: "build", text: text(20), by: "ai" });
    await l.decide(a.id, "accept", { text: "Khi chuyển cảnh, cho nhãn cũ rời đi hết trước.", stage: "script" });
    const accepted = l.list()[0];
    expect(accepted).toMatchObject({ stage: "script", status: "accepted", text: "Khi chuyển cảnh, cho nhãn cũ rời đi hết trước." });
    await new Promise((r) => setTimeout(r, 5));
    await l.decide(a.id, "accept", { text: "Khi chuyển cảnh, cho nhãn cũ rời đi hết rồi mới hiện nhãn mới." });
    expect(l.list()[0].decidedAt).toBe(accepted.decidedAt);
    expect(await l.merge(a.id, { jobId: "j1", title: "T" })).toBe(true);
    await l.merge(a.id, { jobId: "j1", title: "T" });
    expect(l.list()[0].sources).toHaveLength(1);
    const d = await l.add({ stage: "build", text: text(21), by: "ai" });
    await l.decide(d.id, "dismiss");
    expect(await l.merge(d.id, { jobId: "j2", title: "U" })).toBe(false);
    await l.decide(a.id, "remove");
    expect(l.list().map((x) => x.id)).toEqual([d.id]);
    await expect(l.decide("nope", "remove")).rejects.toThrow("Không tìm thấy bài học.");
  });

  it("refuses a stage that does not exist and text that is too short", async () => {
    const { l } = await store();
    await expect(l.add({ stage: "review" as any, text: text(20), by: "ceo" })).rejects.toThrow();
    await expect(l.add({ stage: "build", text: "ngắn", by: "ceo" })).rejects.toThrow("Bài học quá ngắn.");
    expect((await l.add({ stage: "build", text: text(500), by: "ceo" })).text).toHaveLength(LESSON_LIMITS.textChars);
  });

  it("keeps a copy of a damaged file before writing anything", async () => {
    const dir = await tmp();
    const file = path.join(dir, "lessons.json");
    await writeFile(file, "{ not json");
    const l = new VideoLessons(file, () => 42);
    await l.init();
    expect(l.list()).toEqual([]);
    expect(await readFile(`${file}.corrupt-42`, "utf8")).toBe("{ not json");
    expect(await readFile(file, "utf8")).toBe("{ not json");
    await l.add({ stage: "build", text: text(20), by: "ceo" });
    expect((await readdir(dir)).some((f) => f.startsWith("lessons.json.corrupt-"))).toBe(true);
  });

  it("loads the first batch once, as pending, and all seven pass once accepted", async () => {
    const { file, l } = await store();
    const items = LESSON_SEEDS.map((s) => ({ stage: s.stage, text: s.text, evidence: s.evidence, sources: [] }));
    expect(await l.seed(items)).toBe(7);
    expect(await l.seed(items)).toBe(0);
    for (const x of l.list()) expect(x.status).toBe("pending");
    for (const x of l.list()) await l.decide(x.id, "accept");
    expect(l.forPrompt("build")).toHaveLength(7);
    const again = new VideoLessons(file);
    await again.init();
    expect(await again.seed(items)).toBe(0);
  });
});

describe("lessons in prompts", () => {
  const base = { id: "v", niche: "explainer", format: "short", duration: "60s", topic: "Man City", stage: "writing", feedback: [], publish: {} };
  const job = (lessons?: any) => ({ ...base, engine: "styled", styled: { name: "Marker on Paper", slug: "marker-on-paper", idea: "a page", ...(lessons ? { lessons } : {}) } }) as any;
  const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Man City thua." }], visual: "a badge", onScreenText: "", triggerWord: "thua" }] } as any;
  const scriptPrompts = (j: any) => [scriptPrompt({ job: j, brief: "b" }), polishPrompt(j, script, "b", []), scriptCritiquePrompt(j, "b", script), scriptReviewPrompt(j, "b", script)];
  const style = { slug: "blueprint", name: "Blueprint", category: "Lines", line: "A plan draws itself.", uses: [] };
  const film = (lessons?: string[]) => ({ lib: "/lib", style, project: "/job/film", script, format: "short" as const, seconds: 12, ...(lessons ? { lessons } : {}) }) as any;

  it("are not there, byte for byte, when there is none", () => {
    expect(scriptPrompts(job({ script: [] }))).toEqual(scriptPrompts(job()));
    expect(styledFilmPrompt(film([]))).toBe(styledFilmPrompt(film()));
    const issues = [{ scene: 1, at: 1, problem: "x", fix: "y" }];
    expect(filmFixPrompt({ ...film([]), issues })).toBe(filmFixPrompt({ ...film(), issues }));
    expect(lessonBlock([], "build")).toBe("");
  });

  it("reach all four script prompts, the builder and the fixer, and leave the first words alone", () => {
    const L = "Khi viết, nêu một ý mỗi câu.";
    const [write, polish, critique, review] = scriptPrompts(job({ script: [{ id: "a", text: L }] }));
    for (const p of [write, polish, critique, review]) expect(p).toContain(L);
    expect(critique).toContain("GỢI Ý, không là mục PHẢI SỬA");
    expect(review).toContain("never a reason to reject");
    expect(write).toMatch(/^VIDEO SCRIPT:/);
    expect(critique).toMatch(/^SCRIPT CRITIQUE:/);
    expect(review).toMatch(/^SCRIPT REVIEW:/);
    const B = "Khi dựng, chừa khoảng hở quanh chữ.";
    const build = styledFilmPrompt(film([B]));
    expect(build).toContain(B);
    expect(build.indexOf(B)).toBeLessThan(build.indexOf("Script (JSON):"));
    expect(build).toMatch(/^STYLED FILM:/);
    const fix = filmFixPrompt({ ...film([B]), issues: [{ scene: 1, at: 1, problem: "x", fix: "y" }] });
    expect(fix).toContain(B);
    expect(fix).toMatch(/^STYLED FILM FIX:/);
  });

  it("do not reach another engine's script prompts", () => {
    const j = { ...job({ script: [{ id: "a", text: "Khi viết, nêu một ý mỗi câu." }] }), engine: "collab" };
    for (const p of scriptPrompts(j)) expect(p).not.toContain("Khi viết, nêu một ý mỗi câu.");
  });
});

describe("proposals", () => {
  it("finds the notes the builder declined and nothing else", () => {
    expect(declinedNotes("1. Đã sửa — x\n2. Không sửa — y\n3. Đã sửa một phần — z\n4. Nhãn được dời")).toEqual([2]);
  });

  it("asks in a fixed shape and reads the answer strictly", () => {
    const existing = [{ id: "vl-1", stage: "build", text: "Khi dựng, chừa khoảng hở.", status: "accepted", by: "ceo", createdAt: "", sources: [] }] as any;
    const p = lessonProposalPrompt({ title: "T", styleName: "S", rounds: [{ issues: [{ scene: 2, at: 3, problem: "đè chữ", fix: "dời", source: "check" }], answer: "1. Đã sửa" }], ownerNotes: ["to hơn"], scriptIssues: [], scriptNotApproved: false, existing });
    expect(p.startsWith("VIDEO LESSON:")).toBe(true);
    for (const t of ["vl-1", "[máy đo]", "to hơn"]) expect(p).toContain(t);
    const ids = new Set(["vl-1"]);
    const ok = (s: string, extra = "") => `\`\`\`json\n{"lessons": [{"stage": "${s}", "text": "**Khi dựng phim, chừa khoảng hở quanh chữ.**", "evidence": "e", "same_as": "${extra}"}]}\n\`\`\``;
    expect(parseLessonProposal(ok("build"), ids)[0]).toMatchObject({ stage: "build", text: "Khi dựng phim, chừa khoảng hở quanh chữ.", same_as: null });
    expect(parseLessonProposal(ok("build", "vl-1"), ids)[0].same_as).toBe("vl-1");
    expect(parseLessonProposal(ok("review"), ids)).toEqual([]);
    const four = `\`\`\`json\n{"lessons": [${Array.from({ length: 5 }, () => '{"stage": "script", "text": "Khi viết, nêu một ý mỗi câu."}').join(",")}]}\n\`\`\``;
    expect(parseLessonProposal(four, ids)).toHaveLength(3);
    expect(parseLessonProposal(`\`\`\`json\n{"lessons": [{"stage": "build", "text": "${"x".repeat(400)}"}]}\n\`\`\``, ids)[0].text).toHaveLength(300);
    expect(() => parseLessonProposal('```json\n{"lessons": "no"}\n```', ids)).toThrow();
  });
});

describe("proposeLessons", () => {
  const issue = (n: number) => ({ scene: n, at: n, problem: `lỗi ${n}`, fix: "sửa" });
  async function setup(answer: string, over: any = {}) {
    const dataDir = await tmp();
    const prompts: string[] = [];
    let reply = '```json\n{"lessons": [{"stage": "build", "text": "Khi dựng, chừa khoảng hở quanh chữ.", "evidence": "e", "same_as": null}]}\n```';
    const claude: Agent = { role: "claude", async send(p) { prompts.push(p); await new Promise((r) => setTimeout(r, 20)); return { role: "claude", content: reply }; } };
    const deps = { dataDir, gemini: null, claude, tts: createMockTts(), renderer: {} as any, publisher: {} as any, defaultVoice: "mock-female" } as VideoDeps;
    const svc = new VideoService(deps);
    await svc.init();
    const job: any = { id: "vid-1-abcd", engine: "styled", stage: "approved", topic: "Chủ đề", niche: "explainer", format: "short", duration: "60s", feedback: [], publish: {}, progress: [], styled: { slug: "s", name: "S", review: { key: "k", at: "", clean: true, done: true, rounds: [{ issues: [issue(1), issue(2)], answer }] } }, ...over };
    (svc as any).jobs.push(job);
    return { svc, job, prompts, setReply: (r: string) => (reply = r) };
  }

  it("proposes pending lessons once, and again only when forced", async () => {
    const { svc, job, prompts } = await setup("1. Đã sửa — x\n2. Đã sửa — y");
    expect(await svc.proposeLessons(job.id)).toEqual({ added: 1, merged: 0, declined: 0 });
    expect(svc.lessons.list()[0]).toMatchObject({ status: "pending", by: "ai", stage: "build" });
    expect(job.styled.lessonsAt).toBeTruthy();
    await svc.proposeLessons(job.id);
    expect(prompts).toHaveLength(1);
    await svc.proposeLessons(job.id, { force: true });
    expect(prompts).toHaveLength(2);
  });

  it("keeps what the builder declined away from Claude", async () => {
    const { svc, job, prompts } = await setup("1. Đã sửa — x\n2. Không sửa — ảnh chụp lúc đang vẽ");
    const r = await svc.proposeLessons(job.id);
    expect(r.declined).toBe(1);
    expect(prompts[0]).toContain("lỗi 1");
    expect(prompts[0]).not.toContain("lỗi 2");
    expect(prompts[0]).not.toContain("Không sửa");
  });

  it("does not call Claude when every note was declined and the owner wrote nothing", async () => {
    const { svc, job, prompts } = await setup("1. Không sửa — a\n2. Không sửa — b");
    expect(await svc.proposeLessons(job.id)).toEqual({ added: 0, merged: 0, declined: 2 });
    expect(prompts).toHaveLength(0);
  });

  it("refuses two runs at once, and a film that is not a styled one", async () => {
    const { svc, job, prompts } = await setup("1. Đã sửa");
    const first = svc.proposeLessons(job.id);
    await expect(svc.proposeLessons(job.id, { force: true })).rejects.toThrow("Đang rút bài học");
    await first;
    expect(prompts).toHaveLength(1);
    (svc as any).jobs.push({ ...job, id: "other", engine: "collab" });
    await expect(svc.proposeLessons("other")).rejects.toThrow("phim phong cách");
  });

  it("adds the film as a source of a lesson it repeats", async () => {
    const { svc, job, setReply } = await setup("1. Đã sửa");
    const have = await svc.lessons.add({ stage: "build", text: "Khi dựng, chừa khoảng hở quanh chữ.", by: "ceo", status: "accepted" });
    setReply(`\`\`\`json\n{"lessons": [{"stage": "build", "text": "Khi dựng, chừa khoảng hở quanh chữ nhé.", "evidence": "e", "same_as": "${have.id}"}]}\n\`\`\``);
    expect(await svc.proposeLessons(job.id)).toMatchObject({ added: 0, merged: 1 });
    expect(svc.lessons.list()).toHaveLength(1);
    expect(svc.lessons.list()[0].sources.map((s) => s.jobId)).toEqual([job.id]);
  });
});
