import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VideoService } from "../src/integrations/video/service.js";
import { VideoStore } from "../src/integrations/video/store.js";
import { createMockTts } from "../src/integrations/video/providers.js";
import { OWN_MAX, cleanOwnInput, mergeOwn, nextOwnFile, ownAsSource, ownNote } from "../src/integrations/video/ownPhotos.js";
import { downloadSourcePhotos } from "../src/integrations/video/sourcePhotos.js";
import type { OwnPhoto, SourcePhoto } from "../src/integrations/video/types.js";

const exists = (p: string) => access(p).then(() => true, () => false);

const png = (w: number, h: number, salt = "") => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return Buffer.concat([b, Buffer.alloc(300, salt || "x")]);
};

const ID = "0123456789abcdef.png";
const CAP = "Sân Old Trafford chiều 12/12, khán giả đứng dậy ăn mừng";

describe("ownPhotos pure functions", () => {
  it("cleanOwnInput trims captions and drops use unless allowed", () => {
    const out = cleanOwnInput([{ id: ID, caption: `  ${CAP}  \n `, credit: " Ảnh: Minh ", use: "thay cảnh 3" }], { use: false });
    expect(out).toEqual([{ id: ID, caption: CAP, credit: "Ảnh: Minh" }]);
    expect(cleanOwnInput([{ id: ID, caption: CAP, use: "thay cảnh 3" }], { use: true })[0].use).toBe("thay cảnh 3");
  });

  it("rejects a 9-character caption, 9 photos and a path in the id", () => {
    expect(() => cleanOwnInput([{ id: ID, caption: "chín ký t" }], { use: false })).toThrow(/Ảnh 1/);
    expect(() => cleanOwnInput(Array.from({ length: OWN_MAX + 1 }, () => ({ id: ID, caption: CAP })), { use: false })).toThrow(/tối đa 8/);
    expect(() => cleanOwnInput([{ id: "../x/0123456789abcdef.png", caption: CAP }], { use: false })).toThrow(/mã ảnh/);
    expect(() => cleanOwnInput([{ id: ID, caption: "x".repeat(301) }], { use: false })).toThrow(/300/);
    expect(() => cleanOwnInput([{ id: ID, caption: CAP, credit: "x".repeat(81) }], { use: false })).toThrow(/80/);
  });

  it("nextOwnFile never reuses a number", () => {
    const have: OwnPhoto[] = [{ file: "own-1.jpg", caption: CAP }, { file: "own-4.png", caption: CAP }];
    expect(nextOwnFile(have, ".webp")).toBe("own-5.webp");
    expect(nextOwnFile([], ".jpg")).toBe("own-1.jpg");
  });

  it("ownAsSource and mergeOwn put own photographs first and leave the rest", () => {
    const own: OwnPhoto = { file: "own-1.png", caption: CAP, width: 800, height: 600 };
    const s = ownAsSource(own);
    expect(s).toMatchObject({ kind: "own", file: "own-1.png", caption: CAP, width: 800 });
    expect("credit" in s).toBe(false);
    const news: SourcePhoto = { file: "src-1-1.jpg", url: "u", page: "p", site: "s", kind: "og" };
    const old: SourcePhoto = { ...s, caption: "old" };
    const merged = mergeOwn([news, old], [own]);
    expect(merged.map((p) => p.file)).toEqual(["own-1.png", "src-1-1.jpg"]);
    expect(merged[0].caption).toBe(CAP);
  });

  it("ownNote names the files, captions and use, and stays under 2000 characters", () => {
    const n = ownNote([{ file: "own-3.jpg", caption: CAP, use: "thay cảnh vẽ sân" }], "Làm nhanh");
    expect(n).toContain("own-3.jpg");
    expect(n).toContain("dùng cho: thay cảnh vẽ sân");
    expect(n).toContain("Làm nhanh");
    expect(ownNote([{ file: "own-3.jpg", caption: CAP }], "y".repeat(5000)).length).toBe(2000);
  });
});

async function service(jobs: unknown[] = []) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vid-own-"));
  await writeFile(path.join(dir, "jobs.json"), JSON.stringify(jobs));
  const svc = new VideoService({ dataDir: dir, gemini: null, claude: null, tts: createMockTts(), renderer: { render: async () => ({ video: "", thumbnail: "" }) }, publisher: { youtubeReady: false, facebookReady: false, youtube: async () => ({ id: "", url: "" }), facebook: async () => ({ id: "", url: "" }), youtubeViews: async () => 0, facebookViews: async () => 0 }, defaultVoice: "mock-female" });
  await svc.init();
  return { svc, dir };
}

const job = (over: Record<string, unknown> = {}) => ({
  id: "vid-own", niche: "explainer", engine: "styled", topic: "Chủ đề thử", format: "short", stage: "script_review",
  styled: { slug: "brick", name: "Brick", by: "ceo" }, collab: { scenes: [], debate: [] }, feedback: [], publish: {}, progress: [],
  createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", stageLog: [{ stage: "script_review", at: "2026-12-01T00:00:00.000Z" }], ...over,
});

describe("addPhotoUpload", () => {
  it("accepts a PNG, returns its id and size, and gives the same id for the same bytes", async () => {
    const { svc, dir } = await service();
    const a = await svc.addPhotoUpload(png(800, 600), "PNG");
    expect(a).toMatchObject({ width: 800, height: 600 });
    expect(a.id).toMatch(/^[0-9a-f]{16}\.png$/);
    expect(await exists(path.join(dir, "photos", a.id))).toBe(true);
    expect((await svc.addPhotoUpload(png(800, 600), "png")).id).toBe(a.id);
    await svc.close();
  });

  it("refuses text renamed .png, tiny images, HEIC and other types", async () => {
    const { svc, dir } = await service();
    await expect(svc.addPhotoUpload(Buffer.from("đây không phải ảnh ".repeat(40)), "png")).rejects.toThrow(/không phải ảnh/);
    await expect(svc.addPhotoUpload(png(40, 400), "png")).rejects.toThrow(/quá nhỏ/);
    await expect(svc.addPhotoUpload(png(800, 600), "heic")).rejects.toThrow(/HEIC/);
    await expect(svc.addPhotoUpload(png(800, 600), "gif")).rejects.toThrow(/JPG, PNG hoặc WebP/);
    await expect(svc.addPhotoUpload(Buffer.alloc(9 * 1024 * 1024, 1), "png")).rejects.toThrow(/8 MB/);
    await svc.close();
    expect(await exists(path.join(dir, "photos"))).toBe(true);
  });

  it("pruneOldUploads removes only files older than the limit", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "vid-prune-"));
    await mkdir(path.join(dir, "photos"));
    await writeFile(path.join(dir, "photos", "old.png"), "x");
    await writeFile(path.join(dir, "photos", "new.png"), "x");
    const { utimes } = await import("node:fs/promises");
    const past = new Date(Date.now() - 8 * 24 * 3600_000);
    await utimes(path.join(dir, "photos", "old.png"), past, past);
    expect(await new VideoStore(dir).pruneOldUploads("photos")).toBe(1);
    expect(await exists(path.join(dir, "photos", "old.png"))).toBe(false);
    expect(await exists(path.join(dir, "photos", "new.png"))).toBe(true);
  });
});

describe("downloadSourcePhotos keeps own photographs", () => {
  it("leaves the own entries of photos.json alone", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "own-keep-"));
    const own = ownAsSource({ file: "own-1.png", caption: CAP });
    await writeFile(path.join(dir, "photos.json"), JSON.stringify([own]));
    await downloadSourcePhotos([], dir, {});
    expect(JSON.parse(await readFile(path.join(dir, "photos.json"), "utf8"))).toEqual([own]);
  });
});

describe("addOwnPhotos", () => {
  it("refuses the wrong stage, a non-styled film and too many photographs", async () => {
    const { svc } = await service([job({ id: "vid-a", stage: "producing" }), job({ id: "vid-b", engine: "collab" }), job({ id: "vid-c" })]);
    const up = await svc.addPhotoUpload(png(800, 600), "png");
    await expect(svc.addOwnPhotos("vid-a", [{ id: up.id, caption: CAP }])).rejects.toThrow(/duyệt kịch bản hoặc duyệt video/);
    await expect(svc.addOwnPhotos("vid-b", [{ id: up.id, caption: CAP }])).rejects.toThrow(/phim phong cách/);
    await expect(svc.addOwnPhotos("vid-c", [])).rejects.toThrow(/Chưa có ảnh/);
    await expect(svc.addOwnPhotos("vid-c", [{ id: "ffffffffffffffff.png", caption: CAP }])).rejects.toThrow(/hết hạn/);
    await svc.close();
  });

  it("copies the file, numbers on from the last, writes photos.json, sends the film back to writing", async () => {
    const { svc, dir } = await service([job()]);
    const a = await svc.addPhotoUpload(png(800, 600, "a"), "png");
    const b = await svc.addPhotoUpload(png(900, 700, "b"), "png");
    await svc.addOwnPhotos("vid-own", [{ id: a.id, caption: CAP, use: "thay cảnh vẽ sân" }]);
    let j = svc.snapshot().jobs.find((x) => x.id === "vid-own") as any;
    expect(j.stage).toBe("writing");
    expect(j.feedback.join(" ")).toContain("own-1.png");
    expect(j.sourcePhotos).toMatchObject({ on: true, fetched: true });
    expect(j.sourcePhotos.items[0]).toMatchObject({ kind: "own", file: "own-1.png", use: "thay cảnh vẽ sân" });
    expect(await exists(path.join(dir, "jobs", "vid-own", "own", "own-1.png"))).toBe(true);
    expect(await exists(path.join(dir, "jobs", "vid-own", "film", "sources", "own-1.png"))).toBe(true);

    await svc.close();
  });

  it("numbers a new photograph after the highest one given and keeps the credit in photos.json", async () => {
    const own = [{ file: "own-1.png", caption: CAP }, { file: "own-4.png", caption: CAP }];
    const { svc, dir } = await service([job({ sourcePhotos: { on: true, fetched: true, own } })]);
    await mkdir(path.join(dir, "jobs", "vid-own", "own"), { recursive: true });
    await writeFile(path.join(dir, "jobs", "vid-own", "own", "own-1.png"), png(800, 600, "1"));
    await writeFile(path.join(dir, "jobs", "vid-own", "own", "own-4.png"), png(800, 600, "4"));
    const b = await svc.addPhotoUpload(png(900, 700, "b"), "png");
    await svc.addOwnPhotos("vid-own", [{ id: b.id, caption: CAP, credit: "Ảnh: Minh" }]);
    const j = svc.snapshot().jobs.find((x) => x.id === "vid-own") as any;
    expect(j.sourcePhotos.own.map((p: OwnPhoto) => p.file)).toEqual(["own-1.png", "own-4.png", "own-5.png"]);
    const list = JSON.parse(await readFile(path.join(dir, "jobs", "vid-own", "film", "sources", "photos.json"), "utf8"));
    expect(list.map((p: SourcePhoto) => p.file)).toEqual(["own-1.png", "own-4.png", "own-5.png"]);
    expect(list[2].credit).toBe("Ảnh: Minh");
    await svc.close();
  });

  it("does not turn on the news-link download of a film that had photographs off", async () => {
    const { svc } = await service([job({ sourcePhotos: undefined })]);
    const a = await svc.addPhotoUpload(png(800, 600), "png");
    await svc.addOwnPhotos("vid-own", [{ id: a.id, caption: CAP }]);
    const j = svc.snapshot().jobs.find((x) => x.id === "vid-own") as any;
    expect(j.sourcePhotos.fetched).toBe(true);
    await svc.close();
  });

  it("refuses more than 8 photographs in all", async () => {
    const own = Array.from({ length: 7 }, (_, i) => ({ file: `own-${i + 1}.png`, caption: CAP }));
    const { svc } = await service([job({ sourcePhotos: { on: true, fetched: true, own } })]);
    const a = await svc.addPhotoUpload(png(800, 600, "a"), "png");
    const b = await svc.addPhotoUpload(png(800, 600, "b"), "png");
    await expect(svc.addOwnPhotos("vid-own", [{ id: a.id, caption: CAP }, { id: b.id, caption: CAP }])).rejects.toThrow(/tối đa 8 ảnh đính kèm \(đang có 7\)/);
    await svc.close();
  });

  it("serves only own-N files of a known job", async () => {
    const { svc } = await service([job()]);
    expect(svc.ownFilePath("vid-own", "own-1.png")).toContain(path.join("vid-own", "own", "own-1.png"));
    expect(svc.ownFilePath("vid-own", "../jobs.json")).toBeUndefined();
    expect(svc.ownFilePath("..", "own-1.png")).toBeUndefined();
    expect(svc.ownFilePath("vid-none", "own-1.png")).toBeUndefined();
    await svc.close();
  });
});

import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { polishPrompt, researchPrompt, scriptPrompt } from "../src/integrations/video/script.js";
import { photoCreditLines, photoCredits, rightsChecks } from "../src/integrations/video/seo.js";
import { filmFixPrompt, filmReviewPrompt, filmWatchPrompt, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";
import { ownUsed } from "../src/integrations/video/ownPhotos.js";

const LONG = `${"Cảnh sân Old Trafford chiều 12/12 ".repeat(8)}`.slice(0, 300);
const news: SourcePhoto = { file: "src-1-1.jpg", url: "https://cdn.example/a.jpg", page: "https://news.example/a", site: "news.example", kind: "og", caption: "Man Utd ăn mừng" };
const ownItem = (extra: Partial<SourcePhoto> = {}): SourcePhoto => ({ file: "own-1.jpg", url: "", page: "", site: "", kind: "own", caption: LONG, ...extra });
const pjob = (items: SourcePhoto[], lang?: string) => ({ id: "v", niche: "explainer", engine: "styled", format: "short", duration: "60s", topic: "Man Utd", stage: "writing", feedback: [], publish: {}, ...(lang ? { language: lang } : {}), styled: { name: "Marker on Paper", slug: "marker-on-paper", idea: "a page" }, sourcePhotos: { on: true, fetched: true, items } }) as any;
const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Man Utd thắng." }], visual: "a badge", onScreenText: "" }] } as any;
const four = (j: any) => [scriptPrompt({ job: j, brief: "b" }), polishPrompt(j, script, "b", []), scriptCritiquePrompt(j, "b", script), scriptReviewPrompt(j, "b", script)];

describe("script prompts with an attached photograph", () => {
  it("carry the file name and the whole 300-character caption in all four prompts", () => {
    const j = pjob([ownItem(), news]);
    for (const p of four(j)) {
      expect(p).toContain("own-1.jpg");
      expect(p).toContain(LONG);
    }
    expect(four(j)[0]).toContain("Photographs the owner attached");
    expect(four(j)[2]).toContain("Ảnh chủ kênh đính kèm (ưu tiên cao)");
    expect(four(j)[2]).toContain("câu nói trái với chú thích");
    expect(four(j)[3]).toContain("matches the brief by definition");
  });

  it("print Dùng cho / Use for and the credit only when given, and never the news site's line for the photograph", () => {
    const withBoth = four(pjob([ownItem({ use: "thay cảnh vẽ sân", credit: "Ảnh: Minh", site: "Ảnh: Minh" })]));
    expect(withBoth[0]).toContain("Use for: thay cảnh vẽ sân");
    expect(withBoth[0]).toContain("credit: Ảnh: Minh");
    expect(withBoth[2]).toContain("Dùng cho: thay cảnh vẽ sân");
    expect(withBoth[2]).toContain("nguồn: Ảnh: Minh");
    const bare = four(pjob([ownItem()]))[0];
    expect(bare).not.toContain("Use for:");
    expect(bare).not.toMatch(/own-1\.jpg[^\n]*credit:/);
  });

  it("leave a film with only news photographs untouched", () => {
    for (const p of four(pjob([news]))) {
      expect(p).not.toMatch(/owner attached|chủ kênh đính kèm|matches the brief by definition/);
    }
  });

  it("keep both attached photographs when 30 news photographs come first", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...news, file: `src-${i}.jpg` }));
    const p = four(pjob([ownItem(), ownItem({ file: "own-2.jpg" }), ...many]))[0];
    expect(p).toContain("own-1.jpg");
    expect(p).toContain("own-2.jpg");
  });

  it("tell the research desk the captions are confirmed facts, and say nothing without attached photographs", () => {
    expect(researchPrompt(pjob([ownItem(), news]))).toContain("chủ kênh xác nhận");
    expect(researchPrompt(pjob([ownItem(), news]))).toContain(LONG);
    expect(researchPrompt(pjob([news]))).not.toContain("owner attached");
  });
});

describe("film prompts with an attached photograph", () => {
  const style = { slug: "marker-on-paper", name: "Marker on Paper", category: "2D", line: "", uses: [] } as any;
  const brief = (items: SourcePhoto[]) => ({ lib: "/lib", style, project: "/p", script, format: "short", seconds: 60, photos: { items, commons: true } }) as any;

  it("tells the builder the photographs come first, with the full caption and the CREDITS line", () => {
    const p = styledFilmPrompt(brief([ownItem({ use: "thay cảnh 3", credit: "Ảnh: Minh" }), news]));
    expect(p).toContain("The owner attached 1 photograph of their own");
    expect(p).toContain(`sources/own-1.jpg · ${LONG}`);
    expect(p).toContain("use for: thay cảnh 3");
    expect(p).toContain("credit: Ảnh: Minh");
    expect(p).toContain("photo: sources/<file> | owner | attached by the owner | -");
    expect(p).toContain("sources/src-1-1.jpg");
  });

  it("does not say no photograph could be downloaded when only attached ones exist", () => {
    expect(styledFilmPrompt(brief([ownItem()]))).not.toContain("None could be downloaded");
    expect(styledFilmPrompt(brief([]))).toContain("None could be downloaded");
  });

  it("is unchanged without attached photographs", () => {
    const p = styledFilmPrompt(brief([news]));
    expect(p).not.toContain("owner attached");
    expect(p).toContain("1 were downloaded from the news pages");
  });

  it("gives the film and watch reviewers the credit exception only for attached photographs", () => {
    const w = { title: "t", style, format: "short" as const, frames: [], photos: true, seconds: 60, scenes: [] } as any;
    expect(filmReviewPrompt({ ...w, bigPhotos: true, ownPhotos: true })).toContain("may carry no credit line");
    expect(filmReviewPrompt({ ...w, bigPhotos: true })).not.toContain("may carry no credit line");
    expect(filmWatchPrompt({ ...w, ownPhotos: true })).toContain("may carry no credit line");
    expect(filmWatchPrompt(w)).not.toContain("may carry no credit line");
  });

  it("tells the fixer that attached photographs carry a credit only where given", () => {
    const f = (items: SourcePhoto[]) => filmFixPrompt({ ...brief(items), issues: [{ scene: 1, at: 0, problem: "x", fix: "" }] });
    expect(f([ownItem(), news])).toContain("carry a credit only where one was given");
    expect(f([news])).not.toContain("carry a credit only where one was given");
  });
});

describe("rights, credit lines and the used count", () => {
  const credits = "photo: sources/own-1.jpg | owner | attached by the owner | -\nphoto: sources/src-1-1.jpg | news.example | © news.example, news quotation | https://news.example/a\n";

  it("splits the owner's lines from the news ones", () => {
    const c = photoCredits(credits);
    expect(c.own).toHaveLength(1);
    expect(c.news).toHaveLength(1);
  });

  it("does not warn about a copyright the owner answers for", () => {
    const checks = rightsChecks({ engine: "styled" } as any, { clonedVoices: [], voicesUsed: [], filmCredits: "photo: sources/own-1.jpg | owner | attached by the owner | -\n" });
    expect(checks.filter((c) => /^Hình|^Ảnh/.test(c.text)).every((c) => c.ok)).toBe(true);
    expect(checks.map((c) => c.text).join("\n")).toContain("Claude dựng bằng code, có chèn ảnh bạn đính kèm.");
    expect(checks.map((c) => c.text).join("\n")).toContain("Ảnh bạn đính kèm: 1 ảnh. Quyền dùng ảnh do bạn chịu trách nhiệm.");
  });

  it("still warns about the news photograph next to an attached one", () => {
    const checks = rightsChecks({ engine: "styled" } as any, { clonedVoices: [], voicesUsed: [], filmCredits: credits });
    expect(checks.some((c) => !c.ok && c.text.startsWith("Ảnh thật: 1 ảnh của báo"))).toBe(true);
  });

  it("prints an attached photograph's credit only when the owner wrote one and the film used it", () => {
    const own = [{ file: "own-1.jpg", caption: LONG }];
    expect(photoCreditLines(credits, own)).toEqual(["news.example — © news.example, news quotation — https://news.example/a"]);
    expect(photoCreditLines(credits, [{ file: "own-1.jpg", caption: LONG, credit: "Ảnh: Minh" }])).toContain("Ảnh: Minh");
    expect(photoCreditLines(credits, [{ file: "own-2.jpg", caption: LONG, credit: "Ảnh: Lan" }])).not.toContain("Ảnh: Lan");
  });

  it("ownUsed lists the attached files that have a CREDITS line", () => {
    const own = [{ file: "own-1.jpg", caption: LONG }, { file: "own-2.png", caption: LONG }];
    expect(ownUsed(credits, own)).toEqual(["own-1.jpg"]);
    expect(ownUsed("", own)).toEqual([]);
  });

  it("jobDetail reports ownUsed for a built film", async () => {
    const own = [{ file: "own-1.jpg", caption: LONG }, { file: "own-2.png", caption: LONG }];
    const { svc, dir } = await service([job({ stage: "final_review", styled: { slug: "brick", name: "Brick", by: "ceo", builtKey: "k" }, sourcePhotos: { on: true, fetched: true, own } })]);
    await mkdir(path.join(dir, "jobs", "vid-own", "film"), { recursive: true });
    await writeFile(path.join(dir, "jobs", "vid-own", "film", "CREDITS"), credits);
    expect(svc.jobDetail("vid-own").ownUsed).toEqual(["own-1.jpg"]);
    await svc.close();
    const { svc: s2 } = await service([job()]);
    expect(s2.jobDetail("vid-own").ownUsed).toBeUndefined();
    await s2.close();
  });
});
