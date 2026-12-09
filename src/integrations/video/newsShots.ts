import { mkdir } from "node:fs/promises";
import path from "node:path";
import { assertPublicUrl } from "./brief.js";
import { articleMeta } from "./newsSources.js";
import { photoCandidates } from "./sourcePhotos.js";
import type { ArticleMeta, PhotoCandidate, VideoJob } from "./types.js";

/**
 * A headless Chrome that opens the news pages a styled film was made from: it reads again the links
 * the plain fetch could not read (a Google News link that redirects, a page that needs JavaScript)
 * and screenshots each article's headline block (section, headline, author and date), which the
 * film may show as a clipping. Chrome is the machine's own (`executablePath`: the browser build that
 * Playwright wants is often a different version), started with a fresh temporary profile each time —
 * never a profile of the user's, and no sign-in anywhere. See docs/plan-video-ending-sources-trial.md
 * for the numbers behind the frame and the cutting rules.
 */

export interface BrowsedDoc {
  /** Position in the documents given. */
  index: number;
  finalUrl: string;
  meta?: ArticleMeta;
  /** The article's text, only for a document that had failed before. */
  text?: string;
  html?: string;
  shot?: { file: string; width: number; height: number };
  error?: string;
}

type Doc = { url: string; text?: string; error?: string };

const MAX_PAGES = 5;
const PAGE_MS = 25_000;
const SCALE = 3;
/** The frame the trial chose: a phone (430×932 at 3×) with an iPhone Safari user agent. */
const PHONE = {
  viewport: { width: 430, height: 932 },
  deviceScaleFactor: SCALE,
  isMobile: true,
  hasTouch: true,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
};

/**
 * Run in the page: hides what sticks to the screen or plays (but never what holds the headline),
 * finds the headline, the date line and the section label, and answers with the rectangle to cut.
 * Rules and numbers are those of the trial (2026-12-09).
 */
const PAGE_SCRIPT = String.raw`(() => {
  const norm = (t) => (t || "").replace(/\s+/g, " ").trim();
  const metaTitle = norm(document.querySelector('meta[property="og:title"]')?.getAttribute("content"));
  const h1pre = [...document.querySelectorAll("h1")].find((e) => norm(e.innerText).length >= 15)
    ?? (metaTitle ? [...document.body.querySelectorAll("*")].filter((e) => norm(e.innerText) === metaTitle && e.getBoundingClientRect().width > 0)[0] : undefined);
  const hide = (el) => el.style.setProperty("display", "none", "important");
  document.querySelectorAll("*").forEach((el) => {
    if (h1pre && (el.contains(h1pre) || h1pre.contains(el))) return;
    const cs = getComputedStyle(el);
    if (cs.position === "fixed" || cs.position === "sticky") return hide(el);
    const tag = el.tagName.toLowerCase();
    if (tag === "audio" || tag === "video" || tag === "iframe") return hide(el);
    const cls = typeof el.className === "string" ? el.className : "";
    if (/(^|[\s_-])(audio|player|share|social|ads|banner|cookie|popup)([\s_-]|$)/.test((cls + " " + (el.id || "")).toLowerCase())) hide(el);
  });
  const vis = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(el).display !== "none"; };
  const h1 = h1pre && vis(h1pre) && norm(h1pre.innerText).length >= 15 ? h1pre : undefined;
  const text = (document.querySelector("article") || document.body).innerText || "";
  if (!h1) return { text: text.slice(0, 5000), noHeadline: true };
  window.scrollTo(0, 0);
  const hb = h1.getBoundingClientRect();
  const top0 = hb.top + scrollY;
  const re = /\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{1,2}:\d{2}/;
  const all = [...document.body.querySelectorAll("*")];
  let dateTop = null, dateBottom = null;
  for (const e of all) {
    if (e.contains(h1) || h1.contains(e) || !vis(e) || e.children.length > 6) continue;
    const b = e.getBoundingClientRect();
    if (b.top + scrollY <= top0 - 120 || b.top + scrollY - (hb.bottom + scrollY) > 500) continue;
    const tx = norm(e.innerText);
    if (!tx || tx.length > 160 || !re.test(tx) || tx.includes(norm(h1.innerText).slice(0, 15))) continue;
    dateTop = b.top + scrollY;
    dateBottom = b.top + scrollY >= top0 ? b.bottom + scrollY : null;
    break;
  }
  let catTop = null;
  for (const e of all) {
    if (e === h1 || h1.contains(e) || e.contains(h1) || !vis(e) || e.closest("nav, header, ul, li, form")) continue;
    const tx = norm(e.innerText);
    if (!tx || tx.length >= 40 || e.children.length > 2) continue;
    const b = e.getBoundingClientRect();
    const bottom = b.bottom + scrollY;
    if (bottom <= top0 + 2 && top0 - bottom <= 80) catTop = Math.min(catTop === null ? 1e9 : catTop, b.top + scrollY);
  }
  const width = document.documentElement.clientWidth;
  const top = Math.max(0, Math.min(catTop === null ? 1e9 : catTop, dateTop === null ? 1e9 : dateTop, top0) - 16);
  const bottom = Math.max(hb.bottom + scrollY, dateBottom === null ? 0 : dateBottom) + 16;
  return { text: text.slice(0, 5000), headline: norm(h1.innerText), clip: { x: 0, y: top, width, height: Math.min(700, Math.max(80, bottom - top)) } };
})()`;

/**
 * Opens the documents that failed (to read them again) and, when `shotsDir` is given, every document (to screenshot its headline).
 * A page that cannot be opened or has no visible headline is reported in its own `error`; nothing is thrown for one page.
 */
export interface BrowseOptions {
  /** The machine's own Chrome. */
  chrome: string;
  /** Where the headline screenshots go; unset = none are taken. */
  shotsDir?: string;
  signal?: AbortSignal;
  log?: (t: string) => void;
}

export async function browseSources(docs: Doc[], opts: BrowseOptions): Promise<BrowsedDoc[]> {
  const todo = docs.map((d, index) => ({ d, index })).filter(({ d }) => d.error || opts.shotsDir).slice(0, MAX_PAGES);
  if (!todo.length || opts.signal?.aborted) return [];
  if (opts.shotsDir) await mkdir(opts.shotsDir, { recursive: true });
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ executablePath: opts.chrome, headless: true });
  const stop = () => void browser.close().catch(() => {});
  opts.signal?.addEventListener("abort", stop, { once: true });
  const out: BrowsedDoc[] = [];
  try {
    for (const { d, index } of todo) {
      if (opts.signal?.aborted) break;
      const res: BrowsedDoc = { index, finalUrl: d.url };
      const context = await browser.newContext({ ...PHONE, acceptDownloads: false });
      const timer = setTimeout(() => void context.close().catch(() => {}), PAGE_MS + 10_000);
      try {
        await assertPublicUrl(d.url, true);
        // Nothing the page loads may reach the machine's own network.
        await context.route("**/*", async (route) => {
          const url = route.request().url();
          try {
            if (/^(data|blob|about):/i.test(url)) await route.continue();
            else {
              await assertPublicUrl(url, false);
              await route.continue();
            }
          } catch {
            await route.abort().catch(() => {});
          }
        });
        const page = await context.newPage();
        page.setDefaultTimeout(PAGE_MS);
        await page.goto(d.url, { waitUntil: "domcontentloaded", timeout: PAGE_MS });
        if (/(^|\.)news\.google\.com$/i.test(new URL(d.url).hostname)) await page.waitForURL((u) => !u.hostname.endsWith("news.google.com"), { timeout: 15_000, waitUntil: "commit" });
        await page.waitForTimeout(2000);
        res.finalUrl = page.url();
        await assertPublicUrl(res.finalUrl, true);
        const html = await page.content();
        res.meta = articleMeta(html, res.finalUrl);
        const found = (await page.evaluate(PAGE_SCRIPT)) as { text: string; noHeadline?: true; headline?: string; clip?: { x: number; y: number; width: number; height: number } };
        if (d.error && found.text.length >= 200) {
          res.text = found.text;
          res.html = html;
        }
        if (opts.shotsDir && found.clip) {
          const file = `headline-${index + 1}.png`;
          await page.screenshot({ path: path.join(opts.shotsDir, file), clip: found.clip, fullPage: true });
          res.shot = { file, width: Math.round(found.clip.width * SCALE), height: Math.round(found.clip.height * SCALE) };
        } else if (opts.shotsDir && found.noHeadline) res.error = "không thấy tiêu đề bài trên trang để chụp";
        if (d.error && !res.text) res.error = res.error ?? "trang vẫn gần như không có chữ";
      } catch (e) {
        res.error = (e as Error).message.split("\n")[0].slice(0, 160);
        opts.log?.(`⚠ Chrome không mở được ${d.url}: ${res.error}`);
      } finally {
        clearTimeout(timer);
        await context.close().catch(() => {});
      }
      out.push(res);
    }
  } finally {
    opts.signal?.removeEventListener("abort", stop);
    await browser.close().catch(() => {});
  }
  return out;
}

type MergeDoc = NonNullable<VideoJob["sourceDocs"]>[number];

/**
 * The documents with what Chrome found put in: a document that had failed and was read now takes the article's text,
 * its pictures and the address it opened onto (the link given is kept in `via`); any document without `meta` gets it.
 */
export function mergeBrowsed(docs: MergeDoc[], browsed: BrowsedDoc[]): MergeDoc[] {
  return docs.map((d, i) => {
    const b = browsed.find((x) => x.index === i);
    if (!b) return d;
    const next: MergeDoc = { ...d };
    if (!next.meta && b.meta) next.meta = b.meta;
    if (d.error && b.text) {
      const photos: PhotoCandidate[] = b.html ? photoCandidates(b.html, b.finalUrl) : [];
      next.text = b.text;
      delete next.error;
      if (b.finalUrl !== d.url) {
        next.via = d.url;
        next.url = b.finalUrl;
      }
      if (photos.length) next.photos = photos;
    }
    return next;
  });
}
