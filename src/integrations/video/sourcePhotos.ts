import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../../store/atomicWrite.js";
import { assertPublicUrl } from "./brief.js";
import { imageSize } from "./imageFix.js";
import type { PhotoCandidate, SourcePhoto } from "./types.js";

/**
 * Pictures of the news pages the owner gave as sources, for a styled film to use: the page's own
 * picture (og:image), the pictures in the article with their captions, and what else it shows —
 * logos and the author's portrait included (a film about a club needs the club's badge). Only
 * advertising, tracking pixels, GIFs and inline data are left out. Our code downloads them into
 * film/sources/ with a photos.json beside; the builder only ever reads that folder.
 */

const PER_PAGE = 8;
const PER_VIDEO = 24;
export const MAX_PAGE_CANDIDATES = 15;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const MIN_SIDE = 64;
const MAX_REDIRECTS = 5;
const AD_HOST = /(^|\.)(doubleclick\.net|googlesyndication\.com|googletagmanager\.com|google-analytics\.com|adtima\.vn|admicro\.vn|adnxs\.com|scorecardresearch\.com)$|^ads?\./i;
const TYPES: Record<string, string> = { "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/avif": ".avif", "image/svg+xml": ".svg" };

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const plain = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** The widest entry of a srcset ("a.jpg 480w, b.jpg 1200w"); the only one when there is no descriptor. */
function widest(srcset: string): string | undefined {
  let best: { url: string; w: number } | undefined;
  for (const part of srcset.split(/,\s+/)) {
    const [url, d] = part.trim().split(/\s+/);
    if (!url) continue;
    const w = d ? parseFloat(d) * (d.endsWith("x") ? 1000 : 1) : 0;
    if (!best || w > best.w) best = { url, w };
  }
  return best?.url;
}

/** The picture an <img> really shows: lazy-loading attributes first, because `src` is often a placeholder. */
function imgUrl(a: Record<string, string>): string | undefined {
  const list = [a["data-src"], a["data-original"], a["data-lazy-src"], a["data-srcset"] && widest(a["data-srcset"]), a.srcset && widest(a.srcset), a.src];
  return list.find((u) => u && !u.startsWith("data:"));
}

/** The pictures a page offers, best first: og/twitter image, figures with captions, then the other images. */
export function photoCandidates(html: string, pageUrl: string): PhotoCandidate[] {
  const found: PhotoCandidate[] = [];
  const seen = new Set<string>();
  const add = (raw: string | undefined, kind: PhotoCandidate["kind"], extra: { caption?: string; alt?: string; width?: string; height?: string } = {}) => {
    if (!raw) return;
    if ([extra.width, extra.height].some((v) => v !== undefined && /^\d+$/.test(v) && Number(v) <= 2)) return;
    let url: URL;
    try {
      url = new URL(raw.trim(), pageUrl);
    } catch {
      return;
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || /\.gif$/i.test(url.pathname) || AD_HOST.test(url.hostname)) return;
    url.hash = "";
    if (seen.has(url.href)) return;
    seen.add(url.href);
    found.push({ url: url.href, kind, ...(extra.caption ? { caption: extra.caption.slice(0, 300) } : {}), ...(extra.alt ? { alt: extra.alt.slice(0, 200) } : {}) });
  };
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const a = attrs(tag);
    if (/^(og:image|og:image:url|og:image:secure_url|twitter:image)$/i.test(a.property ?? a.name ?? "")) add(a.content, "og");
  }
  for (const fig of html.match(/<figure\b[\s\S]*?<\/figure>/gi) ?? []) {
    const img = /<img\b[^>]*>/i.exec(fig);
    if (!img) continue;
    const a = attrs(img[0]);
    const caption = plain(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(fig)?.[1] ?? "");
    add(imgUrl(a), "figure", { caption, alt: a.alt, width: a.width, height: a.height });
  }
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const a = attrs(tag);
    add(imgUrl(a), "img", { alt: a.alt, width: a.width, height: a.height });
  }
  return found.slice(0, MAX_PAGE_CANDIDATES);
}

async function readCapped(res: Response, max: number): Promise<Buffer> {
  const len = Number(res.headers.get("content-length"));
  if (Number.isFinite(len) && len > max) throw new Error("ảnh quá lớn");
  if (!res.body) {
    const b = Buffer.from(await res.arrayBuffer());
    if (b.length > max) throw new Error("ảnh quá lớn");
    return b;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => {});
        throw new Error("ảnh quá lớn");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

const siteOf = (page: string) => {
  try {
    return new URL(page).hostname.replace(/^www\./, "");
  } catch {
    return page;
  }
};

/**
 * Downloads the candidates of every page into `dir` (film/sources) and writes photos.json there. A picture that
 * fails is only logged; the pictures Commons added earlier to photos.json are kept.
 */
export async function downloadSourcePhotos(
  docs: { url: string; photos?: PhotoCandidate[] }[],
  dir: string,
  opts: { fetchImpl?: typeof fetch; signal?: AbortSignal; log?: (text: string) => void } = {},
): Promise<SourcePhoto[]> {
  const f = opts.fetchImpl ?? fetch;
  const resolveDns = f === fetch;
  await mkdir(dir, { recursive: true });
  const keep = ((await readFile(path.join(dir, "photos.json"), "utf8").then((t) => JSON.parse(t) as SourcePhoto[]).catch(() => [])) as SourcePhoto[]).filter((p) => p.kind === "commons" || p.kind === "headline" || p.kind === "own");
  const out: SourcePhoto[] = [];
  const hashes = new Set<string>();
  for (const [pi, doc] of docs.entries()) {
    let taken = 0;
    for (const cand of doc.photos ?? []) {
      if (opts.signal?.aborted || out.length >= PER_VIDEO) break;
      if (taken >= PER_PAGE) break;
      const part = path.join(dir, `.part-${pi + 1}`);
      try {
        const signal = opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000);
        let current = cand.url;
        let res!: Response;
        for (let hop = 0; ; hop++) {
          await assertPublicUrl(current, resolveDns);
          res = await f(current, { signal, redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (compatible; AutoVideo/1.0)", Referer: doc.url, Accept: "image/*" } });
          const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
          if (!loc) break;
          await res.body?.cancel().catch(() => {});
          if (hop >= MAX_REDIRECTS) throw new Error("chuyển hướng quá nhiều lần");
          current = new URL(loc, current).toString();
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const ext = TYPES[(res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()];
        if (!ext) throw new Error(`không phải ảnh (${res.headers.get("content-type") ?? "không rõ loại"})`);
        const buf = await readCapped(res, MAX_PHOTO_BYTES);
        const sha = createHash("sha1").update(buf).digest("hex");
        if (hashes.has(sha)) continue;
        await writeFile(part, buf);
        const size = ext === ".svg" ? undefined : await imageSize(part).catch(() => undefined);
        if (size && Math.min(size.width, size.height) < MIN_SIDE) throw new Error("ảnh quá nhỏ");
        hashes.add(sha);
        const file = `src-${pi + 1}-${taken + 1}${ext}`;
        await rename(part, path.join(dir, file));
        out.push({ file, url: current, page: doc.url, site: siteOf(doc.url), kind: cand.kind, ...(cand.caption ? { caption: cand.caption } : {}), ...(cand.alt ? { alt: cand.alt } : {}), ...(size ? { width: size.width, height: size.height } : {}) });
        taken++;
      } catch (e) {
        if (opts.signal?.aborted) break;
        opts.log?.(`Bỏ ảnh ${cand.url.slice(0, 100)}: ${(e as Error).message.slice(0, 120)}`);
      } finally {
        await rm(part, { force: true }).catch(() => {});
      }
    }
  }
  await writeFileAtomic(path.join(dir, "photos.json"), JSON.stringify([...out, ...keep], null, 1));
  return out;
}
