import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { articleMeta, formatDate, outletName } from "./newsSources.js";
import { photoCandidates } from "./sourcePhotos.js";
import { langOf, type ArticleMeta, type Audience, type Hook, type PhotoCandidate, type VideoJob } from "./types.js";

/**
 * The CEO's quick controls for an explainer — who it is for, how it opens,
 * and reference material to stay faithful to — turned into prompt sections
 * shared by every writer (research, script, the collab reviewers).
 */

export const AUDIENCE: Record<Audience, { label: string; rule: string }> = {
  general: {
    label: "Phổ thông, dễ hiểu",
    rule: "General public. Everyday Vietnamese words; explain every term the first time it appears; one concrete analogy per idea; no formulas; never talk down to the viewer.",
  },
  student: {
    label: "Học sinh / sinh viên",
    rule: "Students. Use the correct textbook terms, each with a one-line definition; one formula or number with its unit where it helps; link the idea to what they study and to exam-style misunderstandings.",
  },
  expert: {
    label: "Chuyên ngành kỹ thuật / khoa học",
    rule: "Specialists. Precise technical terms without simplifying them away; explain mechanisms, give numbers with units and orders of magnitude; state assumptions, limits and edge cases; no basic definitions they already know.",
  },
};

export const HOOK: Record<Hook, { label: string; rule: string }> = {
  auto: { label: "Để AI chọn", rule: "Pick the opening that fits the topic best: a question, a misconception to break, or the result first." },
  question: { label: "Đặt câu hỏi / nghịch lý gây tò mò", rule: "Scene 1 opens with one concrete question or paradox the viewer cannot answer yet; the video answers it before the end." },
  myth: { label: "Phá bỏ hiểu lầm phổ biến", rule: "Scene 1 states a common misconception in the words people actually use, then says it is wrong; the video shows why, with the evidence." },
  result: { label: "Nói kết quả trước, giải thích sau", rule: "Scene 1 gives the answer or result in one line; the rest of the video explains how and why, step by step." },
};

export const parseAudience = (v: unknown): Audience | undefined => (typeof v === "string" && Object.hasOwn(AUDIENCE, v) ? (v as Audience) : undefined);
export const parseHook = (v: unknown): Hook | undefined => (typeof v === "string" && Object.hasOwn(HOOK, v) ? (v as Hook) : undefined);

export const MAX_SOURCES = 20_000;
const MAX_LINKS = 5;
const MAX_DOC = 5000;
/** All reference text that goes into one prompt. */
const MAX_IN_PROMPT = 22_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return true;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = nums;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

function parseIpv6(raw: string): number[] | null {
  const addr = raw.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const halves = addr.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string, allowIpv4Tail: boolean): number[] | null => {
    if (!side) return [];
    const tokens = side.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (allowIpv4Tail && i === tokens.length - 1 && tok.includes(".")) {
        if (isIP(tok) !== 4) return null;
        const [a, b, c, d] = tok.split(".").map(Number);
        out.push((a << 8) | b, (c << 8) | d);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(Number.parseInt(tok, 16));
      }
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0], true);
    return groups && groups.length === 8 ? groups : null;
  }
  const left = parseSide(halves[0], false);
  const right = parseSide(halves[1], true);
  if (!left || !right) return null;
  const fill = 8 - left.length - right.length;
  if (fill < 1) return null;
  return [...left, ...new Array<number>(fill).fill(0), ...right];
}

function isPrivateIpv6(raw: string): boolean {
  const groups = parseIpv6(raw);
  if (!groups) return true;
  if (groups.every((g) => g === 0)) return true; // ::
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1
  // IPv4-mapped (::ffff:a.b.c.d) or IPv4-compatible (::a.b.c.d)
  if (groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
    const ipv4 = `${(groups[6] >> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >> 8) & 0xff}.${groups[7] & 0xff}`;
    if (isPrivateIpv4(ipv4)) return true;
  }
  // An IPv4 address carried inside an IPv6 one (NAT64 64:ff9b::/96, 6to4 2002::/16) reaches that IPv4 host through a gateway.
  const v4 = (hi: number, lo: number) => `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0) && isPrivateIpv4(v4(groups[6], groups[7]))) return true;
  if (groups[0] === 0x2002 && isPrivateIpv4(v4(groups[1], groups[2]))) return true;
  if ((groups[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
  if ((groups[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((groups[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 (site-local)
  if ((groups[0] & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  return false;
}

export async function assertPublicUrl(rawUrl: string, resolveDns: boolean): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("chỉ hỗ trợ đường dẫn http/https");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (!bare || bare === "localhost" || bare.endsWith(".localhost") || bare.endsWith(".local") || bare.endsWith(".internal")) {
    throw new Error("không cho phép truy cập địa chỉ nội bộ");
  }
  const ipVer = isIP(bare);
  if (ipVer === 4) {
    if (isPrivateIpv4(bare)) throw new Error("không cho phép truy cập địa chỉ nội bộ");
    return parsed;
  }
  if (ipVer === 6) {
    if (isPrivateIpv6(bare)) throw new Error("không cho phép truy cập địa chỉ nội bộ");
    return parsed;
  }
  if (resolveDns) {
    const records = await lookup(bare, { all: true });
    if (!records.length) throw new Error("không phân giải được tên miền");
    for (const rec of records) {
      if ((rec.family === 4 && isPrivateIpv4(rec.address)) || (rec.family === 6 && isPrivateIpv6(rec.address))) {
        throw new Error("không cho phép truy cập địa chỉ nội bộ");
      }
    }
  }
  return parsed;
}

async function readTextLimited(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let out = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength >= maxBytes) {
        out += decoder.decode(value.subarray(0, maxBytes - total), { stream: false });
        await reader.cancel().catch(() => {});
        return out;
      }
      total += value.byteLength;
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    return out;
  } finally {
    reader.releaseLock();
  }
}

export function linksIn(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [];
  return [...new Set(found.map((u) => u.replace(/[.,;:]+$/, "")))].slice(0, MAX_LINKS);
}

/** Visible text of an HTML page: scripts, styles and tags dropped, common entities decoded. */
export function htmlText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => {
      const code = Number(n);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      const code = Number.parseInt(h, 16);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** The error of a Google News link, which is never fetched: the page only forwards to the article by running JavaScript. */
export const GOOGLE_NEWS_ERROR = "link Google News chỉ chuyển sang bài gốc khi chạy JavaScript";

export function isGoogleNewsLink(url: string): boolean {
  try {
    const u = new URL(url);
    return /(^|\.)news\.google\.com$/i.test(u.hostname) && /^\/(rss\/)?(articles|read)\//.test(u.pathname);
  } catch {
    return false;
  }
}

/** Reads each link in the pasted material; a link that fails is listed with its error and the writers are told. */
export async function fetchSources(text: string, fetchImpl: typeof fetch = fetch): Promise<{ url: string; text?: string; error?: string; photos?: PhotoCandidate[]; meta?: ArticleMeta }[]> {
  const resolveDns = fetchImpl === fetch;
  return Promise.all(
    linksIn(text).map(async (url) => {
      if (isGoogleNewsLink(url)) return { url, error: GOOGLE_NEWS_ERROR };
      try {
        const signal = AbortSignal.timeout(15_000);
        let currentUrl = url;
        let res!: Response;
        for (let hop = 0; ; hop++) {
          await assertPublicUrl(currentUrl, resolveDns);
          res = await fetchImpl(currentUrl, {
            signal,
            redirect: "manual",
            headers: { "User-Agent": "Mozilla/5.0 (compatible; AutoVideo/1.0)", Accept: "text/html,text/plain" },
          });
          const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
          if (!loc) break;
          await res.body?.cancel().catch(() => {});
          if (hop >= MAX_REDIRECTS) return { url, error: "chuyển hướng quá nhiều lần" };
          currentUrl = new URL(loc, currentUrl).toString();
        }
        if (!res.ok) return { url, error: `HTTP ${res.status}` };
        const type = res.headers.get("content-type") ?? "";
        if (!/text\/(html|plain)|xhtml/.test(type)) return { url, error: `không đọc được loại ${type || "không rõ"}` };
        const body = await readTextLimited(res, MAX_BODY_BYTES);
        const plain = (type.includes("html") ? htmlText(body) : body.trim()).slice(0, MAX_DOC);
        if (plain.length < 200) return { url, error: "trang gần như không có chữ (có thể cần đăng nhập hoặc chạy JavaScript)" };
        const photos = type.includes("html") ? photoCandidates(body, currentUrl) : [];
        return { url, text: plain, ...(photos.length ? { photos } : {}), ...(type.includes("html") ? { meta: articleMeta(body, currentUrl) } : {}) };
      } catch (e) {
        return { url, error: (e as Error).name === "TimeoutError" ? "quá 15 giây" : (e as Error).message };
      }
    }),
  );
}

/** Audience, opening and reference material, as one prompt section ("" when none was set). */
export function briefControls(job: VideoJob, part: "research" | "script" | "review"): string {
  const out: string[] = [];
  if (job.audience) out.push(`Audience: ${AUDIENCE[job.audience].rule}`);
  if (job.hook && part !== "research") out.push(`Opening (scene 1): ${HOOK[job.hook].rule}`);
  const src = sourceBlock(job);
  if (src) {
    out.push(
      part === "review"
        ? `The owner gave reference material (below). Flag any claim in the script that contradicts it or goes beyond it without saying so.\n${src}`
        : `The owner gave reference material (below). Build on it first: prefer its facts, numbers and wording over your memory; do not add claims it does not support unless they are well-established, and say so when they are. If something in it looks wrong, point it out instead of repeating it.\n${src}`,
    );
  }
  if (job.referenceBrief && part !== "research") out.push(referenceBlock(job.referenceBrief, part === "review" ? "review" : "write"));
  return out.length ? `--- Owner's controls ---\n${out.join("\n")}\n` : "";
}

/**
 * A video the owner likes, broken down by rea-video: follow its form —
 * hook, pacing, shot length, structure, caption and text style, where sound
 * lands — never its content, facts or wording.
 */
export function referenceBlock(brief: string, use: "write" | "review" | "edit"): string {
  const how = {
    write: "Write this video in the same form: how fast it opens and what the hook does, how long the lines and scenes are, the order of its beats (hook → context → proof → turn → payoff…), how often something changes. Take none of its subject, facts, names or wording.",
    review: "Check that the script follows the form of this reference (hook, pace, structure) without copying any of its content.",
    edit: "Cut this video to the rhythm of the reference: similar shot lengths and cut frequency, where text appears and how long it stays, where a pause or a punch-in lands. Our pictures and facts stay our own.",
  }[use];
  return `The owner gave a reference video they want this one to feel like. Its breakdown (by rea-video, English):\n=== Reference video ===\n${brief}\n=== End of reference video ===\n${how}`;
}

function sourceBlock(job: VideoJob): string {
  if (!job.sources?.trim()) return "";
  // A styled film names its sources aloud and on screen, so each page carries an id the writers can cite and the outlet, headline and date it was published with.
  const styled = (job as { engine?: string }).engine === "styled";
  const docs = (job.sourceDocs ?? []).map((d, i) => {
    if (styled && i < 5) {
      if (!d.text) return `[S${i + 1} ${d.url} could not be read: ${d.error}. Do not guess what it says.]`;
      const date = formatDate(d.meta?.published, langOf(job));
      return `[S${i + 1}${[d.meta?.site || outletName(d.url), d.meta?.title && `"${d.meta.title}"`, date, d.url].filter(Boolean).map((x) => ` · ${x}`).join("")}]\n${d.text}`;
    }
    return d.text ? `[Linked page ${d.url}]\n${d.text}` : `[Linked page ${d.url} could not be read: ${d.error}. Do not guess what it says.]`;
  });
  return ["=== Reference material ===", job.sources.trim(), ...docs, "=== End of reference material ==="].join("\n").slice(0, MAX_IN_PROMPT);
}
