import { describe, expect, it } from "vitest";
import { briefControls } from "../src/integrations/video/brief.js";
import { mergeBrowsed } from "../src/integrations/video/newsShots.js";
import { articleMeta, formatDate, newsSourceLines, outletName, outroSourceLine, sourceRefs, sourceTag } from "../src/integrations/video/newsSources.js";
import { researchPrompt } from "../src/integrations/video/script.js";

const job = (docs: any[], engine = "styled", extra: object = {}) => ({ id: "v", niche: "explainer", engine, format: "short", duration: "60s", topic: "Man City", stage: "writing", feedback: [], publish: {}, sources: "https://dantri.com.vn/a\nhttps://znews.vn/b", sourceDocs: docs, ...(engine === "styled" ? { styled: { name: "Marker on Paper", slug: "m" } } : {}), ...extra }) as any;

const OG = `<html><head><title>Tab title | Dân trí</title>
<meta property="og:site_name" content="Báo điện tử Dân trí">
<meta property="og:title" content="Haaland ghi bàn, Man City vẫn gục ngã &amp; thua">
<meta property="article:published_time" content="2026-12-09 05:46">
<meta name="author" content="Kim Anh">
</head><body><h1>Haaland ghi bàn</h1></body></html>`;

describe("articleMeta", () => {
  it("reads the outlet from the table, the headline from og:title, the time and the author", () => {
    expect(articleMeta(OG, "https://dantri.com.vn/the-thao/x.htm")).toEqual({ site: "Dân trí", title: "Haaland ghi bàn, Man City vẫn gục ngã & thua", published: "2026-12-09 05:46", author: "Kim Anh" });
  });

  it("falls back to the first h1 and a <time datetime>", () => {
    const m = articleMeta(`<html><body><h1 class="t">Giá vàng <b>tăng</b></h1><time datetime="2026-12-08T07:06:00+07:00">8/12</time></body></html>`, "https://tuoitre.vn/a");
    expect(m).toMatchObject({ site: "Tuổi Trẻ", title: "Giá vàng tăng", published: "2026-12-08T07:06:00+07:00" });
    expect(m).not.toHaveProperty("author");
  });

  it("reads itemprop datePublished and ignores an author that is a link", () => {
    const m = articleMeta(`<head><title>Tin</title><meta name="author" content="https://facebook.com/x"><meta itemprop="datePublished" content="2026-12-06T16:08:00+07:00"></head>`, "https://laodong.vn/a");
    expect(m.published).toBe("2026-12-06T16:08:00+07:00");
    expect(m.title).toBe("Tin");
    expect(m.author).toBeUndefined();
  });
});

describe("outletName", () => {
  it("uses the table, also for subdomains", () => {
    expect(outletName("https://dantri.com.vn/a")).toBe("Dân trí");
    expect(outletName("https://m.dantri.com.vn/a")).toBe("Dân trí");
    expect(outletName("https://www.24h.com.vn/a", "Tin tức 24h")).toBe("24h");
  });

  it("then og:site_name without 'Báo điện tử', then the domain", () => {
    expect(outletName("https://baoxe.example/a", "Báo điện tử Xe Việt")).toBe("Xe Việt");
    expect(outletName("https://baoxe.example/a")).toBe("baoxe.example");
    expect(outletName("https://www.baoxe.example/a", "x".repeat(60))).toBe("baoxe.example");
  });
});

describe("formatDate", () => {
  it("shows the day in Vietnam", () => {
    expect(formatDate("2026-12-08T18:36:34+07:00", "vi")).toBe("08/12/2026");
    expect(formatDate("2026-12-08T20:00:00Z", "vi")).toBe("09/12/2026");
    expect(formatDate("2026-12-09 05:46", "vi")).toBe("09/12/2026");
    expect(formatDate("2026-12-09", "vi")).toBe("09/12/2026");
    expect(formatDate("2026-12-09 12:00 + 07:00", "vi")).toBe("09/12/2026");
  });

  it("English and rubbish", () => {
    expect(formatDate("2026-12-09T01:00:00+07:00", "en")).toBe("Dec 9, 2026");
    expect(formatDate("hôm qua", "vi")).toBeUndefined();
    expect(formatDate(undefined, "vi")).toBeUndefined();
  });
});

const docs = [
  { url: "https://dantri.com.vn/a", text: "bài một", meta: { site: "Dân trí", title: "Haaland ghi bàn", published: "2026-12-09 05:46" } },
  { url: "https://news.google.com/x", error: "HTTP 400" },
  { url: "https://znews.vn/b", text: "bài ba", meta: { site: "Znews.vn", title: "Man City trả giá", published: "2026-12-09T09:20:27.000+07:00" } },
];

describe("sourceRefs and what is built from them", () => {
  const refs = sourceRefs(job(docs));

  it("numbers by position: an unreadable link keeps its number, so S3 stays S3", () => {
    expect(refs.map((r) => [r.id, r.site, r.date])).toEqual([["S1", "Dân trí", "09/12/2026"], ["S3", "Znews.vn", "09/12/2026"]]);
  });

  it("a tag names the outlets and the date", () => {
    expect(sourceTag(["S1"], refs, "vi")).toBe("Nguồn: Dân trí, 09/12/2026");
    expect(sourceTag(["S1", "S3"], refs, "vi")).toBe("Nguồn: Dân trí, Znews.vn, 09/12/2026");
    const en = sourceRefs(job(docs, "styled", { language: "en" }));
    expect(sourceTag(["S1"], en, "en")).toBe("Source: Dân trí, Dec 9, 2026");
    expect(sourceTag(["S2", "S9"], refs, "vi")).toBeUndefined();
    expect(sourceTag(undefined, refs, "vi")).toBeUndefined();
  });

  it("two sources on different days drop the date from a tag", () => {
    const other = [...refs, { id: "S4", site: "VOV", date: "08/12/2026", day: "2026-12-08", url: "https://vov.vn/x" }];
    expect(sourceTag(["S1", "S4"], other, "vi")).toBe("Nguồn: Dân trí, VOV");
  });

  it("the outro line: one source, two on a day, a range of days, six sources", () => {
    expect(outroSourceLine([refs[0]], "vi")).toBe("Nguồn: Dân trí · 09/12/2026");
    expect(outroSourceLine(refs, "vi")).toBe("Nguồn: Dân trí, Znews.vn · 09/12/2026");
    const at = (id: string, site: string, day: string) => ({ id, site, day, url: "https://x.example" });
    expect(outroSourceLine([at("S1", "A", "2026-12-08"), at("S2", "B", "2026-12-09")], "vi")).toBe("Nguồn: A, B · 08–09/12/2026");
    expect(outroSourceLine([at("S1", "A", "2026-11-30"), at("S2", "B", "2026-12-02")], "vi")).toBe("Nguồn: A, B · 30/11–02/12/2026");
    expect(outroSourceLine(["A", "B", "C", "D", "E", "F"].map((n, i) => at(`S${i + 1}`, n, "2026-12-09")), "vi")).toBe("Nguồn: A, B, C, D và 2 nguồn khác · 09/12/2026");
    expect(outroSourceLine([], "vi")).toBeUndefined();
  });

  it("one line per article for the description", () => {
    expect(newsSourceLines(job(docs))).toEqual(["Dân trí — Haaland ghi bàn (09/12/2026) — https://dantri.com.vn/a", "Znews.vn — Man City trả giá (09/12/2026) — https://znews.vn/b"]);
  });
});

describe("what the writers are given", () => {
  it("a styled film labels the pages S1…; an unreadable page keeps its number", () => {
    const text = briefControls(job(docs), "script");
    expect(text).toContain('[S1 · Dân trí · "Haaland ghi bàn" · 09/12/2026 · https://dantri.com.vn/a]');
    expect(text).toContain("[S2 https://news.google.com/x could not be read: HTTP 400.");
    expect(text).toContain('[S3 · Znews.vn · "Man City trả giá"');
    expect(text).not.toContain("[Linked page");
  });

  it("another engine keeps the old labels", () => {
    expect(briefControls(job(docs, "collab"), "script")).toContain("[Linked page https://dantri.com.vn/a]");
  });

  it("the research brief asks for source ids only on a styled film that read a page", () => {
    expect(researchPrompt(job(docs))).toContain("[S2]");
    expect(researchPrompt(job(docs, "collab"))).not.toContain("[S2]");
    expect(researchPrompt(job([{ url: "https://x.example", error: "HTTP 500" }]))).not.toContain("[S2]");
  });
});

describe("mergeBrowsed", () => {
  const html = `<html><head><meta property="og:image" content="https://cdn.example/lead.jpg"></head><body><p>bài</p></body></html>`;
  const given = [
    { url: "https://dantri.com.vn/a", text: "bài một" },
    { url: "https://news.google.com/rss/articles/x", error: "HTTP 400" },
    { url: "https://vov.vn/b", error: "trang gần như không có chữ" },
  ];
  const browsed = [
    { index: 0, finalUrl: "https://dantri.com.vn/a", meta: { site: "Dân trí", title: "Haaland" } },
    { index: 1, finalUrl: "https://znews.vn/bai-goc-post1.html", meta: { site: "Znews", title: "Gốc" }, text: "x".repeat(300), html },
    { index: 2, finalUrl: "https://vov.vn/b", error: "trang vẫn gần như không có chữ" },
  ];
  const merged = mergeBrowsed(given, browsed);

  it("a link that failed and was read takes the article, its pictures and its address; the given link is kept in via", () => {
    expect(merged[1]).toMatchObject({ url: "https://znews.vn/bai-goc-post1.html", via: "https://news.google.com/rss/articles/x", text: "x".repeat(300), meta: { site: "Znews" } });
    expect(merged[1]).not.toHaveProperty("error");
    expect(merged[1].photos?.[0]).toMatchObject({ kind: "og", url: "https://cdn.example/lead.jpg" });
  });

  it("a document that was read only gets its meta; one still unreadable stays as it was", () => {
    expect(merged[0]).toEqual({ url: "https://dantri.com.vn/a", text: "bài một", meta: { site: "Dân trí", title: "Haaland" } });
    expect(merged[2]).toEqual(given[2]);
  });

  it("does not change what it was given", () => {
    expect(given[1]).toEqual({ url: "https://news.google.com/rss/articles/x", error: "HTTP 400" });
  });
});
