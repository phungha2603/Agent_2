import type { ArticleMeta, VideoJob } from "./types.js";
import { langOf, type Language } from "./types.js";

/**
 * What the news pages a styled film was made from say about themselves: the outlet's name, the headline
 * and the day it was published. The writers name the outlet aloud, the film shows a small credit and
 * the description lists the articles. Pure functions: nothing here reaches the network.
 */

export type { ArticleMeta };

export interface SourceRef {
  /** "S1"…"S5": the position of the link among the owner's links (an unreadable link keeps its number). */
  id: string;
  site: string;
  title?: string;
  /** Publication day in Vietnam, as shown (dd/mm/yyyy, or "Dec 9, 2026" in English). */
  date?: string;
  /** The same day as YYYY-MM-DD, for ranges. */
  day?: string;
  url: string;
}

/** Domain (without www) → how the outlet is written. A subdomain ("m.", "the-thao.") matches by its tail. */
export const OUTLETS: Record<string, string> = {
  "dantri.com.vn": "Dân trí",
  "vnexpress.net": "VnExpress",
  "tuoitre.vn": "Tuổi Trẻ",
  "thanhnien.vn": "Thanh Niên",
  "znews.vn": "Znews",
  "tienphong.vn": "Tiền Phong",
  "laodong.vn": "Lao Động",
  "vietnamnet.vn": "VietNamNet",
  "nld.com.vn": "Người Lao Động",
  "vtv.vn": "VTV",
  "vov.vn": "VOV",
  "baochinhphu.vn": "Báo Chính phủ",
  "cafef.vn": "CafeF",
  "vneconomy.vn": "VnEconomy",
  "bongda.com.vn": "Bongda.com.vn",
  "thethao247.vn": "Thể Thao 247",
  "24h.com.vn": "24h",
  "kenh14.vn": "Kênh 14",
  "soha.vn": "Soha",
  "bbc.com": "BBC",
  "reuters.com": "Reuters",
  "theguardian.com": "The Guardian",
  "skysports.com": "Sky Sports",
  "espn.com": "ESPN",
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** The outlet's name: the table first, then the page's own og:site_name (without "Báo điện tử"), then the domain. */
export function outletName(url: string, ogSiteName?: string): string {
  const host = hostOf(url);
  for (const [domain, name] of Object.entries(OUTLETS)) if (host === domain || host.endsWith(`.${domain}`)) return name;
  const og = (ogSiteName ?? "").replace(/\s+/g, " ").replace(/^Báo điện tử\s+/i, "").replace(/^Báo\s+/i, "").trim();
  return og && og.length <= 40 ? og : host;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (m, d) => (Number(d) <= 0x10ffff ? String.fromCodePoint(Number(d)) : m));
const plain = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** Outlet, headline, publication time and author from the page's own tags. */
export function articleMeta(html: string, url: string): ArticleMeta {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrsOf(m[0]));
  const meta = (key: string) => metas.find((a) => (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase() === key && a.content)?.content?.trim();
  const og = meta("og:site_name");
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const title = (meta("og:title") || (h1 && plain(h1[1])) || plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "")).slice(0, 200) || undefined;
  const itemprop = [...html.matchAll(/<[a-z]+\b[^>]*\bitemprop\s*=\s*["']datePublished["'][^>]*>/gi)].map((m) => attrsOf(m[0])).map((a) => a.content || a.datetime).find(Boolean);
  const timeTag = [...html.matchAll(/<time\b[^>]*>/gi)].map((m) => attrsOf(m[0]).datetime).find(Boolean);
  const published = meta("article:published_time") || itemprop || meta("pubdate") || timeTag || undefined;
  const author = [meta("author"), meta("article:author")].find((a) => a && !/^https?:/i.test(a));
  return { site: outletName(url, og), ...(title ? { title } : {}), ...(published ? { published: published.trim() } : {}), ...(author ? { author } : {}) };
}

/** The day (YYYY-MM-DD) of a publication time in Vietnam (UTC+7); a time without a zone is taken as Vietnam's already. */
export function dayOf(published: string | undefined): string | undefined {
  const m = (published ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ]+(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\s*\d{2}:?\d{2})?)?/);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  let ms = Date.UTC(y, mo - 1, d, m[4] ? Number(m[4]) : 12, m[5] ? Number(m[5]) : 0);
  if (m[6]) {
    const z = m[6].replace(/\s+/g, "");
    if (z !== "Z") {
      const sign = z[0] === "-" ? -1 : 1;
      const digits = z.slice(1).replace(":", "");
      ms -= sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4))) * 60_000;
    }
    ms += 7 * 3_600_000;
  }
  const t = new Date(ms);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const showDay = (day: string, lang: Language): string => {
  const [y, m, d] = day.split("-").map(Number);
  return lang === "en" ? `${MONTHS[m - 1]} ${d}, ${y}` : `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
};

/** A publication time as the day it is shown on screen: 09/12/2026, or "Dec 9, 2026" in English. */
export function formatDate(published: string | undefined, lang: Language): string | undefined {
  const day = dayOf(published);
  return day ? showDay(day, lang) : undefined;
}

/** The sources a styled film was made from, the ones that were read, with the ids the writers use. */
export function sourceRefs(job: VideoJob): SourceRef[] {
  const lang = langOf(job);
  const refs: SourceRef[] = [];
  for (const [i, d] of (job.sourceDocs ?? []).entries()) {
    if (!d.text || i >= 5) continue;
    const day = dayOf(d.meta?.published);
    refs.push({ id: `S${i + 1}`, site: d.meta?.site || outletName(d.url), ...(d.meta?.title ? { title: d.meta.title } : {}), ...(day ? { date: showDay(day, lang), day } : {}), url: d.url });
  }
  return refs;
}

const unique = <T,>(xs: T[]) => [...new Set(xs)];
const nameList = (refs: SourceRef[]) => unique(refs.map((r) => r.site));

/** The small credit on a scene: "Nguồn: Dân trí, 09/12/2026"; two sources drop the date unless it is the same day. */
export function sourceTag(ids: string[] | undefined, refs: SourceRef[] | undefined, lang: Language): string | undefined {
  const picked = (ids ?? []).map((id) => refs?.find((r) => r.id === id)).filter((r): r is SourceRef => !!r);
  if (!picked.length) return undefined;
  const days = unique(picked.map((r) => r.date).filter(Boolean));
  const date = picked.length === 1 || days.length === 1 ? days[0] : undefined;
  return `${lang === "en" ? "Source" : "Nguồn"}: ${nameList(picked).join(", ")}${date ? `, ${date}` : ""}`;
}

const range = (days: string[], lang: Language): string => {
  const sorted = [...days].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return showDay(first, lang);
  const [y1, m1, d1] = first.split("-").map(Number);
  const [y2, m2, d2] = last.split("-").map(Number);
  if (lang === "en") return y1 === y2 && m1 === m2 ? `${MONTHS[m1 - 1]} ${d1}–${d2}, ${y1}` : y1 === y2 ? `${MONTHS[m1 - 1]} ${d1} – ${MONTHS[m2 - 1]} ${d2}, ${y1}` : `${showDay(first, lang)} – ${showDay(last, lang)}`;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (y1 === y2 && m1 === m2) return `${pad(d1)}–${pad(d2)}/${pad(m1)}/${y1}`;
  if (y1 === y2) return `${pad(d1)}/${pad(m1)}–${pad(d2)}/${pad(m2)}/${y1}`;
  return `${showDay(first, lang)}–${showDay(last, lang)}`;
};

/** The line of the outro: the outlets in the order they appear (four at most) and the day or days of the articles. */
export function outroSourceLine(refs: SourceRef[], lang: Language): string | undefined {
  if (!refs.length) return undefined;
  const names = nameList(refs);
  const shown = names.slice(0, 4).join(", ");
  const more = names.length - 4;
  const days = refs.map((r) => r.day).filter((d): d is string => !!d);
  return `${lang === "en" ? "Source" : "Nguồn"}: ${shown}${more > 0 ? (lang === "en" ? ` and ${more} more` : ` và ${more} nguồn khác`) : ""}${days.length ? ` · ${range(days, lang)}` : ""}`;
}

/** One line per article that was read, for the description: "Dân trí — Headline (09/12/2026) — link". */
export function newsSourceLines(job: VideoJob): string[] {
  return sourceRefs(job).map((r) => `${r.site}${r.title ? ` — ${r.title}` : ""}${r.date ? ` (${r.date})` : ""} — ${r.url}`);
}
