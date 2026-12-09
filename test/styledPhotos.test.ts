import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { polishPrompt, scriptPrompt } from "../src/integrations/video/script.js";
import { photoCreditLines, photoCredits, publishText, rightsChecks } from "../src/integrations/video/seo.js";
import { downloadSourcePhotos, photoCandidates } from "../src/integrations/video/sourcePhotos.js";
import { filmReviewPrompt, filmWatchPrompt, styledFilmPrompt, stylePickPrompt } from "../src/integrations/video/styledFilm.js";

const PAGE = "https://baobongda.example/tin/man-utd-thang";
const HTML = `<html><head>
<meta property="og:image" content="https://cdn.example/og.jpg?a=1&amp;b=2">
<meta name="twitter:image" content="https://cdn.example/og.jpg?a=1&b=2">
</head><body>
<img src="/static/logo.png" alt="Logo báo">
<figure><img data-src="/img/trận.jpg" src="data:image/gif;base64,AAAA" alt="trận đấu"><figcaption><span>Man Utd ăn mừng</span></figcaption></figure>
<img srcset="/s/small.jpg 480w, /s/big.jpg 1200w" alt="to">
<img src="https://cdn.example/pixel.png" width="1" height="1">
<img src="data:image/png;base64,AAAA">
<img src="/anim.GIF">
<img src="https://googleads.g.doubleclick.net/pagead/x.jpg">
<img src="/author.jpg" alt="Tác giả">
</body></html>`;

describe("photoCandidates", () => {
  const c = photoCandidates(HTML, PAGE);
  const urls = c.map((x) => x.url);

  it("takes og/twitter image, figure with caption, lazy and srcset images — logos and authors included", () => {
    expect(c[0]).toMatchObject({ kind: "og", url: "https://cdn.example/og.jpg?a=1&b=2" });
    expect(c.find((x) => x.kind === "figure")).toMatchObject({ url: "https://baobongda.example/img/tr%E1%BA%ADn.jpg", caption: "Man Utd ăn mừng", alt: "trận đấu" });
    expect(urls).toContain("https://baobongda.example/s/big.jpg");
    expect(urls).not.toContain("https://baobongda.example/s/small.jpg");
    expect(urls).toContain("https://baobongda.example/static/logo.png");
    expect(urls).toContain("https://baobongda.example/author.jpg");
  });

  it("leaves out tracking pixels, inline data, GIFs, ads and duplicates", () => {
    expect(urls.filter((u) => u.includes("og.jpg"))).toHaveLength(1);
    expect(urls.some((u) => /pixel|doubleclick|anim|^data:/i.test(u))).toBe(false);
  });
});

const png = (w: number, h: number) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return Buffer.concat([b, Buffer.from(String(w * h))]);
};

describe("downloadSourcePhotos", () => {
  it("keeps images only, refuses private hosts and oversize, caps a page at 8, writes photos.json", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "photos-"));
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      if (url.includes("page.html")) return new Response("<html>", { headers: { "content-type": "text/html" } });
      if (url.includes("huge")) return new Response(new Uint8Array(10), { headers: { "content-type": "image/png", "content-length": String(9 * 1024 * 1024) } });
      if (url.includes("tiny")) return new Response(png(10, 10), { headers: { "content-type": "image/png" } });
      return new Response(png(800, 600 + Number(/p(\d+)\.png/.exec(url)?.[1] ?? 0)), { headers: { "content-type": "image/png" } });
    }) as typeof fetch;
    const photos = Array.from({ length: 12 }, (_, i) => ({ url: `https://cdn.example/p${i}.png`, kind: "img" as const }));
    const out = await downloadSourcePhotos(
      [{ url: "https://news.example/a", photos: [{ url: "http://127.0.0.1/secret.png", kind: "og" }, { url: "https://cdn.example/page.html", kind: "img" }, { url: "https://cdn.example/huge.png", kind: "img" }, { url: "https://cdn.example/tiny.png", kind: "img" }, ...photos] }],
      dir,
      { fetchImpl },
    );
    expect(calls.some((u) => u.includes("127.0.0.1"))).toBe(false);
    expect(out).toHaveLength(8);
    expect(out[0]).toMatchObject({ file: "src-1-1.png", site: "news.example", page: "https://news.example/a", width: 800 });
    const json = JSON.parse(await readFile(path.join(dir, "photos.json"), "utf8"));
    expect(json).toHaveLength(8);
    expect((await readdir(dir)).filter((f) => f.startsWith(".part"))).toEqual([]);
  });
});

describe("downloadSourcePhotos and headline screenshots", () => {
  it("keeps a headline screenshot already in photos.json, next to Commons pictures", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "photos-"));
    const head = { file: "headline-1.png", url: "https://dantri.com.vn/a", page: "https://dantri.com.vn/a", site: "Dân trí", kind: "headline", caption: "Haaland ghi bàn" };
    const commons = { file: "commons-1.jpg", url: "https://upload.example/c.jpg", page: "https://commons.example/c", site: "Wikimedia Commons", kind: "commons" };
    await writeFile(path.join(dir, "photos.json"), JSON.stringify([head, { file: "src-1-1.jpg", url: "u", page: "p", site: "s", kind: "og" }, commons]));
    const fetchImpl = (async () => new Response(png(800, 600), { headers: { "content-type": "image/png" } })) as typeof fetch;
    const out = await downloadSourcePhotos([{ url: "https://news.example/a", photos: [{ url: "https://cdn.example/p.png", kind: "og" }] }], dir, { fetchImpl });
    expect(out).toHaveLength(1);
    const json = JSON.parse(await readFile(path.join(dir, "photos.json"), "utf8"));
    expect(json.map((p: { kind: string }) => p.kind)).toEqual(["og", "headline", "commons"]);
    expect(json[1]).toMatchObject(head);
  });
});

describe("commons-photo.mjs", () => {
  it("takes CC0, public domain, CC BY and CC BY-SA only", async () => {
    const { allowedLicense } = await import("../src/integrations/video/commonsPhoto.mjs");
    expect(allowedLicense("CC BY-SA 4.0")).toBe(true);
    expect(allowedLicense("CC BY 2.0")).toBe(true);
    expect(allowedLicense("CC0")).toBe(true);
    expect(allowedLicense("Public domain")).toBe(true);
    expect(allowedLicense("CC BY-NC 2.0")).toBe(false);
    expect(allowedLicense("CC BY-ND 4.0")).toBe(false);
    expect(allowedLicense("GFDL")).toBe(false);
    expect(allowedLicense("Fair use")).toBe(false);
    expect(allowedLicense("")).toBe(false);
  });

  it("picks by rank, drops bad licences and small pictures, and strips HTML from the author", async () => {
    const { pickPhotos } = await import("../src/integrations/video/commonsPhoto.mjs");
    const page = (index: number, license: string, w = 2000) => ({ index, title: `File:A${index}.jpg`, imageinfo: [{ mime: "image/jpeg", width: w, height: 1500, thumburl: `https://upload.example/${index}.jpg`, thumbwidth: 1600, thumbheight: 1200, descriptionurl: `https://commons.example/A${index}`, extmetadata: { LicenseShortName: { value: license }, Artist: { value: '<a href="x">Jane &amp; Co</a>' } } }] });
    const answer = { query: { pages: { a: page(3, "CC BY-SA 4.0"), b: page(1, "CC BY-NC 2.0"), c: page(2, "CC0", 400), d: page(4, "Public domain") } } };
    const got = pickPhotos(answer, 5);
    expect(got.map((g: { page: string }) => g.page)).toEqual(["https://commons.example/A3", "https://commons.example/A4"]);
    expect(got[0].author).toBe("Jane & Co");
  });
});

describe("prompts of a styled film with real photographs", () => {
  const item = { file: "src-1-1.jpg", url: "https://cdn.example/a.jpg", page: "https://news.example/a", site: "news.example", kind: "og" as const, caption: "Man Utd ăn mừng" };
  const job = (photos: boolean) => ({ id: "v", niche: "explainer", engine: "styled", format: "short", duration: "60s", topic: "Man Utd", stage: "writing", feedback: [], publish: {}, styled: { name: "Marker on Paper", slug: "marker-on-paper", idea: "a page" }, ...(photos ? { sourcePhotos: { on: true, fetched: true, items: [item] } } : {}) }) as any;
  const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Man Utd thắng." }], visual: "a badge", onScreenText: "" }] } as any;
  const style = { slug: "marker-on-paper", name: "Marker on Paper", category: "2D", line: "", uses: [] };
  const film = (photos: boolean) => styledFilmPrompt({ lib: "/lib", style, project: "/p", script, format: "short", seconds: 60, ...(photos ? { photos: { items: [item], commons: true } } : {}) } as any);

  it("tells the four script prompts about the photographs and drops the ban", () => {
    const on = job(true);
    const prompts = [scriptPrompt({ job: on, brief: "b" }), polishPrompt(on, script, "b", []), scriptCritiquePrompt(on, "b", script), scriptReviewPrompt(on, "b", script)];
    for (const p of prompts) {
      expect(p).toContain("src-1-1.jpg");
      expect(p).not.toContain("no photographs");
    }
    expect(prompts[0]).toMatch(/^VIDEO SCRIPT:/);
    expect(prompts[3]).toMatch(/^SCRIPT REVIEW:/);
    expect(prompts[2]).toMatch(/^SCRIPT CRITIQUE:/);
  });

  it("keeps the old wording when the video has no photographs", () => {
    const off = job(false);
    expect(scriptPrompt({ job: off, brief: "b" })).toContain("no photographs");
    expect(polishPrompt(off, script, "b", [])).toContain("no photographs");
    expect(scriptReviewPrompt(off, "b", script)).toContain("no photographs");
    expect(scriptCritiquePrompt(off, "b", script)).toContain("không có ảnh chụp");
    expect(film(false)).not.toContain("Real photographs");
    expect(film(false)).toContain("no logos, brands or real people.");
  });

  it("gives the builder the photograph brief, the Commons tool and the credit rules", () => {
    const p = film(true);
    expect(p).toMatch(/^STYLED FILM:/);
    expect(p).toContain("sources/src-1-1.jpg");
    expect(p).toContain("commons-photo.mjs");
    expect(p).toContain("photo: sources/<file>");
    expect(p).toContain("except in the photographs below");
  });

  it("headline screenshots: the four script prompts and the builder hear about them, and only when there are some", () => {
    const head = { file: "headline-1.png", url: "https://dantri.com.vn/a", page: "https://dantri.com.vn/a", site: "Dân trí", kind: "headline" as const, caption: "Haaland ghi bàn", published: "2026-12-09 05:46" };
    const on = { ...job(true), sourcePhotos: { on: true, fetched: true, items: [item, head] } };
    for (const p of [scriptPrompt({ job: on, brief: "b" }), polishPrompt(on, script, "b", []), scriptCritiquePrompt(on, "b", script), scriptReviewPrompt(on, "b", script)]) {
      expect(p).toContain(p.startsWith("SCRIPT CRITIQUE") ? "Ảnh chụp tiêu đề các bài báo nguồn" : "Headline screenshots of the source articles");
      expect(p).toContain('headline-1.png · Dân trí · "Haaland ghi bàn" · ');
    }
    expect(scriptPrompt({ job: job(true), brief: "b" })).not.toContain("Headline screenshots");
    const p = styledFilmPrompt({ lib: "/lib", style, project: "/p", script, format: "short", seconds: 60, photos: { items: [item, head], commons: true } } as any);
    expect(p).toContain("Headline screenshots (sources/headline-*.png");
    expect(p).toContain("ảnh chụp tiêu đề, trích dẫn tin tức");
    expect(film(true)).not.toContain("Headline screenshots");
  });

  it("tells the picker and the reviewers that a photograph is not a fault", () => {
    expect(stylePickPrompt({ job: job(true), brief: "b", styles: [style], who: "claude" })).not.toContain("— no photographs");
    expect(stylePickPrompt({ job: job(false), brief: "b", styles: [style], who: "claude" })).toContain("— no photographs");
    const w = { title: "t", style, format: "short", seconds: 60, scenes: [] } as any;
    expect(filmWatchPrompt({ ...w, photos: true })).toContain("a photograph is not a fault");
    expect(filmReviewPrompt({ ...w, frames: [], photos: true })).toContain("a photograph is not a fault");
    expect(filmReviewPrompt({ ...w, frames: [] })).not.toContain("a photograph is not a fault");
  });
});

describe("credits of the photographs", () => {
  const credits = [
    "- Be Vietnam Pro — OFL-1.1",
    "photo: sources/src-1-1.jpg | thanhnien.vn | © thanhnien.vn, news quotation | https://thanhnien.vn/a",
    "photo: sources/commons/gold-bars-1.jpg | Ibex73 / Wikimedia Commons | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:Gold.jpg",
  ].join("\n");

  it("splits the photo lines of CREDITS into news photographs and openly licensed ones", () => {
    const c = photoCredits(credits);
    expect(c.news).toHaveLength(1);
    expect(c.open).toHaveLength(1);
    expect(photoCreditLines(credits)[0]).toBe("Ibex73 / Wikimedia Commons — CC BY 4.0 — https://commons.wikimedia.org/wiki/File:Gold.jpg");
  });

  it("warns about news photographs, and does not take a CC BY photo line for a font that asks for credit", () => {
    const job = { engine: "styled" } as any;
    const checks = rightsChecks(job, { clonedVoices: [], voicesUsed: [], filmCredits: credits });
    expect(checks.some((c) => !c.ok && /Ảnh thật: 1 ảnh của báo/.test(c.text))).toBe(true);
    expect(checks.find((c) => /^Âm nhạc và font/.test(c.text))?.ok).toBe(true);
    const free = rightsChecks(job, { clonedVoices: [], voicesUsed: [], filmCredits: credits.split("\n").filter((l) => !l.includes("thanhnien")).join("\n") });
    expect(free.find((c) => /^Ảnh thật/.test(c.text))?.ok).toBe(true);
  });

  it("puts a photo credit block in the description, ahead of the music credit and inside the limit", () => {
    const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [] } as any;
    const out = publishText(script, undefined, undefined, "vi", photoCreditLines(credits));
    expect(out.description).toContain("Nguồn ảnh:\n• Ibex73 / Wikimedia Commons — CC BY 4.0");
    expect(publishText(script, undefined, undefined, "en", photoCreditLines(credits)).description).toContain("Photo credits:");
    expect(publishText(script).description).toBe("d");
  });

  const headCredit = "photo: sources/headline-1.png | Dân trí | © Dân trí, ảnh chụp tiêu đề, trích dẫn tin tức | https://dantri.com.vn/a";

  it("keeps screenshots of headlines apart from the news photographs", () => {
    const c = photoCredits(`${credits}\n${headCredit}`);
    expect(c.headlines).toEqual([headCredit]);
    expect(c.news).toHaveLength(1);
    expect(c.open).toHaveLength(1);
    const lines = photoCreditLines(`${credits}\n${headCredit}`);
    expect(lines[lines.length - 1]).toContain("Dân trí");
  });

  it("a film with only headline screenshots passes the rights check; a news photograph still does not", () => {
    const job = { engine: "styled" } as any;
    const only = rightsChecks(job, { clonedVoices: [], voicesUsed: [], filmCredits: `- Be Vietnam Pro — OFL-1.1\n${headCredit}` });
    expect(only.find((c) => /^Ảnh chụp tiêu đề: 1 bài báo/.test(c.text))?.ok).toBe(true);
    expect(only.some((c) => /^Ảnh thật/.test(c.text))).toBe(false);
    expect(only.some((c) => !c.ok && /Ảnh/.test(c.text))).toBe(false);
    expect(only.some((c) => /có ảnh chụp tiêu đề bài báo làm nguồn/.test(c.text))).toBe(true);
    const both = rightsChecks(job, { clonedVoices: [], voicesUsed: [], filmCredits: `${credits}\n${headCredit}` });
    expect(both.some((c) => !c.ok && /Ảnh thật: 1 ảnh của báo/.test(c.text))).toBe(true);
    expect(both.find((c) => /^Ảnh chụp tiêu đề/.test(c.text))?.ok).toBe(true);
  });

  it("lists the articles as 'Nguồn tin' ahead of 'Nguồn ảnh'", () => {
    const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [] } as any;
    const sources = ["Dân trí — Haaland ghi bàn (09/12/2026) — https://dantri.com.vn/a"];
    const out = publishText(script, undefined, undefined, "vi", photoCreditLines(credits), sources).description;
    expect(out).toContain("Nguồn tin:\n• Dân trí — Haaland ghi bàn (09/12/2026)");
    expect(out.indexOf("Nguồn tin:")).toBeLessThan(out.indexOf("Nguồn ảnh:"));
    expect(publishText(script, undefined, undefined, "en", [], sources).description).toContain("Sources:\n• Dân trí");
    expect(publishText(script, undefined, undefined, "vi", [], []).description).toBe("d");
  });
});
