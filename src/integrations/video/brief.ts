import type { Audience, Hook, VideoJob } from "./types.js";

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

export const parseAudience = (v: unknown): Audience | undefined => (typeof v === "string" && v in AUDIENCE ? (v as Audience) : undefined);
export const parseHook = (v: unknown): Hook | undefined => (typeof v === "string" && v in HOOK ? (v as Hook) : undefined);

export const MAX_SOURCES = 20_000;
const MAX_LINKS = 3;
const MAX_DOC = 6000;
/** All reference text that goes into one prompt. */
const MAX_IN_PROMPT = 14_000;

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
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Reads each link in the pasted material; a link that fails is listed with its error and the writers are told. */
export async function fetchSources(text: string, fetchImpl: typeof fetch = fetch): Promise<{ url: string; text?: string; error?: string }[]> {
  return Promise.all(
    linksIn(text).map(async (url) => {
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; AutoVideo/1.0)", Accept: "text/html,text/plain" } });
        if (!res.ok) return { url, error: `HTTP ${res.status}` };
        const type = res.headers.get("content-type") ?? "";
        if (!/text\/(html|plain)|xhtml/.test(type)) return { url, error: `không đọc được loại ${type || "không rõ"}` };
        const body = await res.text();
        const plain = (type.includes("html") ? htmlText(body) : body.trim()).slice(0, MAX_DOC);
        return plain.length < 200 ? { url, error: "trang gần như không có chữ (có thể cần đăng nhập hoặc chạy JavaScript)" } : { url, text: plain };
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
  const docs = (job.sourceDocs ?? []).map((d) => (d.text ? `[Linked page ${d.url}]\n${d.text}` : `[Linked page ${d.url} could not be read: ${d.error}. Do not guess what it says.]`));
  return ["=== Reference material ===", job.sources.trim(), ...docs, "=== End of reference material ==="].join("\n").slice(0, MAX_IN_PROMPT);
}
