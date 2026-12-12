import { AUDIENCE } from "./brief.js";
import { sanitizeYoutubeTags } from "./publish.js";
import { extractJson, lengthOf, withLanguage } from "./script.js";
import type { Language, Script, SeoPack, VideoFormat, VideoJob } from "./types.js";

/**
 * The publishing pack written after the render (automatically once YouTube
 * or Facebook is connected, or on the CEO's button): title variants with
 * over-the-top wording flagged, description, three key points, hashtags,
 * keywords, the thumbnail text and follow-up topics — plus a checklist of
 * what the video is made from, so the CEO sees the rights side before
 * pressing "Đăng".
 */

export type SeoDraft = Omit<SeoPack, "checks" | "by" | "at">;
/** What a regeneration rewrites: everything, or one part kept apart from the CEO's edits to the rest. */
export type SeoPart = "all" | "titles" | "points" | "followups";

export function seoPrompt(job: VideoJob, script: Script, platforms: string[], chapters?: ChapterBrief[]): string {
  return withLanguage(job, `SEO: You write the publishing pack of a finished Vietnamese explainer video for ${platforms.join(" and ")}. The channel's credibility matters more than one click.
Topic: ${job.topic || script.title}
Video: ${lengthOf(job)}
${job.audience ? `Audience: ${AUDIENCE[job.audience].rule}\n` : ""}--- Script ---
Working title: ${script.title}
Working description: ${script.description}
${script.scenes.map((s, i) => `${i + 1}. ${s.lines.map((l) => l.text).join(" ")}`).join("\n")}

Write in natural Vietnamese (with diacritics), honest to what the video actually says:
- titles: exactly 3 variants, each at most 60 characters (a desktop search cuts there), the main search phrase and the subject inside the first 40 (a phone feed cuts there): (1) a curiosity hook — a real question or surprising fact from the video, (2) a concrete number or result from the video, (3) plain and descriptive. Controlled hooks only: no ALL CAPS, at most one "?" or "!", no "SỐC", "kinh hoàng", "không thể tin nổi", "sự thật bị che giấu", no promise the video does not keep.
- description: 2 short paragraphs (the first 2 lines alone must make someone click: repeat the search phrase naturally). No links, no hashtags, no bullet list inside it, at most 1200 characters.
- keyPoints: exactly 3 key takeaways of the video, each one sentence of at most 18 words, concrete (numbers and names from the script), in the order the video gives them.
- followUps: 3–5 next video topics that follow from this one (a deeper "why", a related phenomenon, a common follow-up question), each phrased as a short video topic of at most 12 words; none may repeat this video.
- hashtags: 3–6, each "#" + words joined without spaces (e.g. "#KhoaHoc"), the most specific first.
- tags: 8–15 YouTube keywords, lowercase Vietnamese, from specific to broad.
- thumbnailText: 2–5 words that make the picture intriguing; none of its words may repeat a word of the title — different words, same promise.
- queries: exactly 3 phrases of 2–6 words that a viewer would really type into YouTube search to find this video; the title and the first two lines of the description must hold their words.
${chapters?.length ? `- chapters: exactly ${chapters.length} short chapter titles (at most 40 characters, no timestamps, no numbering), one per stretch below, in order, each naming what that stretch is about:\n${chapters.map((c, i) => `  ${i + 1}. (${stamp(c.at)}) ${c.said}`).join("\n")}\n` : ""}- Never name a brand, a celebrity, a film or a song unless the script itself is about it; no claims the script does not make.
Answer with exactly one \`\`\`json block:
{"titles": ["...", "...", "..."], "description": "...", "keyPoints": ["...", "...", "..."], "followUps": ["..."], "hashtags": ["#..."], "tags": ["..."], "queries": ["...", "...", "..."],${chapters?.length ? ' "chapters": ["..."],' : ""} "thumbnailText": "..."}`);
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const cleanYt = (s: string) => s.replace(/[<>]/g, "").trim();
const list = (v: unknown, max: number, len: number) =>
  (Array.isArray(v) ? v : [])
    .map(str)
    .filter(Boolean)
    .map((x) => x.slice(0, len))
    .slice(0, max);

/** Words that cost an explainer channel its credibility. */
const BAIT = ["sốc", "kinh hoàng", "không thể tin", "chấn động", "sự thật bị che giấu", "bí mật động trời", "ai cũng phải", "100% sự thật", "rùng mình", "cực sốc", "shocking", "you won't believe", "mind-blowing", "insane", "the truth they", "jaw-dropping", "gone wrong"];

/** What is over the top in a title, in Vietnamese; empty = fine. */
export function clickbaitIssues(title: string): string[] {
  const issues: string[] = [];
  const lower = title.toLowerCase();
  const bait = BAIT.filter((w) => lower.includes(w));
  if (bait.length) issues.push(`từ giật gân: ${bait.join(", ")}`);
  // Ignore short 2–4 letter acronyms (NASA, GPS, DNA) unless 3+ ALL CAPS words appear.
  const allCaps = title.split(/\s+/).filter((w) => w.length > 2 && /\p{Lu}/u.test(w) && w === w.toUpperCase() && /\p{L}/u.test(w));
  const longCaps = allCaps.filter((w) => w.replace(/[^\p{L}]/gu, "").length >= 5);
  if (longCaps.length > 1 || allCaps.length > 2) issues.push("viết hoa toàn bộ");
  if ((title.match(/[!?]/g) ?? []).length > 1) issues.push("nhiều dấu ! hoặc ?");
  if (/\p{Extended_Pictographic}/u.test(title)) issues.push("có emoji");
  if (title.length > 60) issues.push(`dài ${title.length} ký tự (tìm kiếm trên máy tính cắt ở khoảng 60)`);
  return issues;
}

export function parseSeo(text: string): SeoDraft {
  const o = extractJson(text) as any;
  const titles = list(o?.titles, 3, 100).map(cleanYt).filter(Boolean);
  if (!titles.length && str(o?.title)) titles.push(cleanYt(str(o.title)).slice(0, 100));
  if (!titles.length) throw new Error('missing "titles"');
  const description = cleanYt(str(o?.description)).slice(0, 4500);
  if (!description) throw new Error('missing "description"');
  const titleOptions = titles.map((t) => ({ title: t, issues: clickbaitIssues(t) }));
  const hashtags = list(o?.hashtags, 8, 40)
    .map((h) => h.replace(/\s+/g, "").replace(/[<>]/g, ""))
    .filter(Boolean)
    .map((h) => (h.startsWith("#") ? h : `#${h}`));
  const tags = sanitizeYoutubeTags(list(o?.tags, 30, 60));
  return {
    // The first variant without issues is the default; the CEO can pick another.
    title: (titleOptions.find((t) => !t.issues.length) ?? titleOptions[0]).title,
    titleOptions,
    description,
    keyPoints: list(o?.keyPoints, 3, 200).map(cleanYt),
    followUps: list(o?.followUps, 5, 120),
    hashtags,
    tags,
    thumbnailText: str(o?.thumbnailText).slice(0, 60),
    queries: list(o?.queries, 3, 80),
    chapterTitles: list(o?.chapters, 8, 60).map(cleanYt),
  };
}

export function mockSeo(script: Script, lang: Language = "vi"): SeoDraft {
  return {
    title: cleanYt(script.title),
    titleOptions: [{ title: cleanYt(script.title), issues: clickbaitIssues(script.title) }],
    description: cleanYt(script.description),
    keyPoints: [],
    followUps: [],
    hashtags: lang === "en" ? ["#Explainer", "#Science"] : ["#GiaiThich", "#KienThuc"],
    tags: sanitizeYoutubeTags(script.tags),
    thumbnailText: script.thumbnailText,
  };
}

const mmss = (n: number) => String(n).padStart(2, "0");
/** A time in the form YouTube chapters use: 0:00, 12:05, 1:02:03. */
export const stamp = (sec: number): string => {
  const t = Math.max(0, Math.floor(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}:${mmss(m)}:${mmss(t % 60)}` : `${m}:${mmss(t % 60)}`;
};

export interface ChapterPlan {
  at: number;
  /** First and last scene (1-based) of the chapter. */
  scenes: [number, number];
}
export interface ChapterBrief {
  at: number;
  said: string;
}
const MIN_CHAPTER = 10;

/**
 * Where the chapters of a long film fall, from the exact scene timings: 3–8 stretches of about
 * equal length, each at least 10 s (YouTube drops the whole list otherwise). Under a minute or
 * not a horizontal film there are none.
 */
export function planChapters(spans: { scene: number; start: number; end: number }[], format: VideoFormat): ChapterPlan[] | undefined {
  if (format !== "long" || !spans.length) return undefined;
  const total = spans[spans.length - 1].end;
  if (total < 60) return undefined;
  const want = Math.max(3, Math.min(8, Math.round(total / 75)));
  const goal = total / want;
  const out: ChapterPlan[] = [];
  let from = 0;
  for (let i = 0; i < spans.length; i++) {
    const open = spans[from].start;
    const lastScene = i === spans.length - 1;
    if (lastScene || (spans[i].end - open >= goal && out.length < want - 1 && total - spans[i].end >= MIN_CHAPTER)) {
      out.push({ at: out.length ? +open.toFixed(1) : 0, scenes: [spans[from].scene, spans[i].scene] });
      from = i + 1;
    }
  }
  // A short tail folds into the chapter before it.
  while (out.length > 1 && total - out[out.length - 1].at < MIN_CHAPTER) {
    const last = out.pop()!;
    out[out.length - 1].scenes[1] = last.scenes[1];
  }
  return out.length >= 3 ? out : undefined;
}

/** What each planned chapter says, for the AI that names them. */
export function chapterBriefs(plan: ChapterPlan[], script: Script): ChapterBrief[] {
  return plan.map((p) => ({ at: p.at, said: script.scenes.slice(p.scenes[0] - 1, p.scenes[1]).map((s) => s.lines.map((l) => l.text).join(" ")).join(" ").slice(0, 220) }));
}

/** The plan with its titles; undefined when the titles do not fit it or the list would not render on YouTube. */
export function buildChapters(plan: ChapterPlan[] | undefined, titles: string[] | undefined): { at: number; title: string }[] | undefined {
  if (!plan || !titles || titles.length !== plan.length) return undefined;
  const chapters = plan.map((p, i) => ({ at: p.at, title: cleanYt(titles[i]).replace(/^\d+[.)]\s*/, "").slice(0, 60) }));
  const valid = chapters.length >= 3 && chapters[0].at === 0 && chapters.every((c, i) => c.title && (i === 0 || c.at - chapters[i - 1].at >= MIN_CHAPTER));
  return valid ? chapters : undefined;
}

export const chaptersBlock = (chapters?: { at: number; title: string }[]) => (chapters?.length ? chapters.map((c) => `${stamp(c.at)} ${c.title}`).join("\n") : "");

const STOP = new Set(["và", "của", "là", "có", "không", "sao", "vì", "tại", "gì", "thế", "nào", "một", "những", "các", "cho", "với", "này", "khi", "để", "the", "a", "an", "of", "to", "in", "and", "is", "why", "how", "what"]);
const contentWords = (t: string) => (t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2 && !STOP.has(w));

/** Title, thumbnail text and search phrases judged as one set; each result is tagged "seo" so an edit replaces them. */
export function seoChecks(seo: { title: string; description: string; thumbnailText: string; queries?: string[] }, thumb = seo.thumbnailText): { ok: boolean; text: string; tag: "seo" }[] {
  const out: { ok: boolean; text: string; tag: "seo" }[] = [];
  const titleWords = new Set(contentWords(seo.title));
  const thumbWords = contentWords(thumb);
  if (thumbWords.length) {
    const repeated = thumbWords.filter((w) => titleWords.has(w));
    out.push(
      repeated.length / thumbWords.length >= 0.5
        ? { ok: false, text: `Chữ ảnh bìa lặp tiêu đề ("${[...new Set(repeated)].join(", ")}"): hai chỗ nói cùng một ý, nên đổi chữ ảnh bìa sang từ khác, cùng lời hứa.`, tag: "seo" }
        : { ok: true, text: "Chữ ảnh bìa không lặp tiêu đề.", tag: "seo" },
    );
  }
  const head = `${seo.title} ${seo.description.slice(0, 160)}`.toLowerCase();
  const queries = (seo.queries ?? []).filter(Boolean);
  if (queries.length) {
    const missing = queries.filter((q) => {
      const w = contentWords(q);
      return w.length && w.filter((x) => head.includes(x)).length / w.length < 0.7;
    });
    out.push(
      missing.length > queries.length / 3
        ? { ok: false, text: `Tiêu đề và hai dòng đầu mô tả chưa chứa từ của cụm người xem sẽ gõ: ${missing.map((q) => `"${q}"`).join(", ")}. Sửa tiêu đề hoặc mô tả cho có từ đó.`, tag: "seo" }
        : { ok: true, text: `Tiêu đề và hai dòng đầu mô tả chứa từ của các cụm tìm kiếm: ${queries.map((q) => `"${q}"`).join(", ")}.`, tag: "seo" },
    );
  }
  return out;
}

/** A regenerated part merged into the pack; the parts not asked for keep the CEO's edits. */
export function mergeSeo(old: SeoDraft, fresh: SeoDraft, part: SeoPart): SeoDraft {
  if (part === "all") return fresh;
  if (part === "titles") return { ...old, title: fresh.title, titleOptions: fresh.titleOptions };
  if (part === "points") return { ...old, keyPoints: fresh.keyPoints };
  return { ...old, followUps: fresh.followUps };
}

/** What each part of the video is made from, and whether it is safe to publish as is. */
export function rightsChecks(
  job: VideoJob & { engine?: string; voice?: string },
  ctx: {
    clonedVoices: string[];
    voicesUsed: string[];
    music?: { source: "acestep" | "openverse" | "folder"; title?: string; creator?: string; license: string; url?: string };
    sfxCount?: number;
    /** Styled films: the CREDITS file its builder wrote (sample libraries, fonts, their licences); "" when there is none. */
    filmCredits?: string;
  },
): { ok: boolean; text: string }[] {
  const checks: { ok: boolean; text: string }[] = [];
  if (job.engine === "lumreels") checks.push({ ok: true, text: "Hình: LumReels tự dựng bằng code (không dùng ảnh của người khác)." });
  else if (job.engine === "styled") {
    const photos = photoCredits(ctx.filmCredits);
    const others = photos.news.length || photos.open.length || photos.headlines.length;
    if (!others && !photos.own.length) checks.push({ ok: true, text: "Hình: Claude dựng cả phim bằng code (không dùng ảnh của người khác)." });
    else {
      if (!others) checks.push({ ok: true, text: "Hình: Claude dựng bằng code, có chèn ảnh bạn đính kèm." });
      else checks.push({ ok: true, text: photos.news.length || photos.open.length ? "Hình: Claude dựng bằng code, có chèn ảnh thật từ nguồn tin hoặc Wikimedia Commons (xem mục Ảnh thật)." : "Hình: Claude dựng cả phim bằng code, có ảnh chụp tiêu đề bài báo làm nguồn." });
      if (photos.own.length) checks.push({ ok: true, text: `Ảnh bạn đính kèm: ${photos.own.length} ảnh. Quyền dùng ảnh do bạn chịu trách nhiệm.` });
      if (photos.headlines.length) checks.push({ ok: true, text: `Ảnh chụp tiêu đề: ${photos.headlines.length} bài báo (trích dẫn tin tức, đã ghi nguồn trên hình và trong mô tả).` });
      if (photos.news.length || photos.open.length) checks.push(
        photos.news.length
          ? { ok: false, text: `Ảnh thật: ${photos.news.length} ảnh của báo (bản quyền thuộc báo, dùng để trích dẫn tin tức, đã ghi nguồn trên hình)${photos.open.length ? `, ${photos.open.length} ảnh giấy phép mở` : ""}. YouTube vẫn có thể báo vi phạm bản quyền; xem film/CREDITS và cân nhắc trước khi đăng.` }
          : { ok: true, text: `Ảnh thật: ${photos.open.length} ảnh giấy phép mở từ Wikimedia Commons, đã ghi công trong mô tả.` },
      );
    }
  }
  else checks.push({ ok: true, text: "Hình: Gemini (gói Google AI, có watermark SynthID) hoặc Muse vẽ mới theo yêu cầu, không chữ, không logo." });
  const cloned = ctx.voicesUsed.filter((v) => ctx.clonedVoices.includes(v));
  checks.push(
    cloned.length
      ? { ok: false, text: `Giọng nhái: ${cloned.join(", ")}. Chỉ đăng nếu chủ giọng đã đồng ý.` }
      : job.language === "en"
        ? { ok: true, text: "Giọng: giọng tiếng Anh có sẵn của Kokoro-82M (Apache-2.0)." }
        : { ok: true, text: "Giọng: giọng có sẵn của VieNeu-TTS (Apache-2.0)." },
  );
  checks.push(
    job.engine === "lumreels"
      ? { ok: false, text: "Âm nhạc: LumReels có thể chèn nhạc nền và hiệu ứng âm thanh. Nghe lại và kiểm tra nguồn nhạc trước khi đăng." }
      : job.engine === "styled"
        ? filmCreditsCheck(ctx.filmCredits)
        : ctx.music
        ? musicCheck(ctx.music)
        : { ok: true, text: "Âm nhạc: không dùng nhạc nền; tiếng chuyển cảnh do hệ thống tự tạo (không có nguy cơ Content ID)." },
  );
  if (ctx.sfxCount) checks.push({ ok: true, text: `Tiếng động (${ctx.sfxCount}): tự tổng hợp hoặc Openverse CC0 (đã lưu file .license.txt trong data/video/sfx/).` });
  if (job.sources) checks.push({ ok: true, text: "Nội dung: dựa trên tài liệu tham khảo bạn đưa — nên ghi nguồn trong mô tả nếu lấy số liệu từ đó." });
  checks.push({ ok: true, text: "YouTube: tự khai báo nội dung tạo bằng AI (containsSyntheticMedia)." });
  return checks;
}

type MusicCredit = NonNullable<Parameters<typeof rightsChecks>[1]["music"]>;

/** A licence that asks for more than CC0 or OFL does: attribution (CC BY), and with -NC no commercial use at all. */
const NEEDS_CREDIT = /\bCC[ -]BY\b|Creative Commons Attribution|\bGPL\b/i;

/** Photographs of a styled film that need a credit in the description or are free to use as they are. */
const OPEN_PHOTO = /\bCC0\b|public domain|\bCC[ -]BY(-SA)?\b/i;

/**
 * The `photo:` lines of a film's CREDITS (`photo: sources/<file> | <site or author> | <licence> | <page url>`),
 * split into photographs under an open licence (a credit is owed) and those of a news site (quoted, © the site).
 */
export function photoCredits(credits: string | undefined): { news: string[]; open: string[]; headlines: string[]; own: string[] } {
  const lines = (credits ?? "").split("\n").map((l) => l.trim()).filter((l) => /^photo:/i.test(l));
  // The owner's own photographs are theirs to answer for: they are not a newspaper's and need no licence credit.
  const own = lines.filter((l) => /^photo:\s*sources\/own-/i.test(l));
  const others = lines.filter((l) => !own.includes(l));
  // A screenshot of an article's headline is a news quotation, kept apart from the article's own photographs.
  const headlines = others.filter((l) => /^photo:\s*sources\/headline-/i.test(l));
  const rest = others.filter((l) => !headlines.includes(l));
  return { news: rest.filter((l) => !OPEN_PHOTO.test(l)), open: rest.filter((l) => OPEN_PHOTO.test(l)), headlines, own };
}

/**
 * One line per photograph for a description: who, under which licence, where. The owner's own photographs are listed
 * only when the owner wrote a credit (`own`), and then the line is that credit as written.
 */
export function photoCreditLines(credits: string | undefined, own?: { file: string; credit?: string }[]): string[] {
  const { news, open, headlines, own: ownLines } = photoCredits(credits);
  const mine = (own ?? []).filter((o) => o.credit && ownLines.some((l) => l.toLowerCase().includes(`sources/${o.file.toLowerCase()}`))).map((o) => o.credit as string);
  return [...open, ...news, ...headlines].map((l) => l.replace(/^photo:\s*/i, "").split("|").slice(1).map((x) => x.trim()).filter(Boolean).join(" — ")).filter(Boolean).concat(mine);
}

/** The articles a styled film was made from, one per line ("Dân trí — Headline (09/12/2026) — link"). */
const sourcesBlock = (lines: string[] | undefined, lang: Language) => (lines?.length ? `${lang === "en" ? "Sources" : "Nguồn tin"}:\n${[...new Set(lines)].slice(0, 10).map((l) => `• ${l}`).join("\n")}` : "");

const photoBlock = (lines: string[] | undefined, lang: Language) => (lines?.length ? `${lang === "en" ? "Photo credits" : "Nguồn ảnh"}:\n${[...new Set(lines)].slice(0, 20).map((l) => `• ${l}`).join("\n")}` : "");

/**
 * A styled film's score is played from sample libraries and set in fonts its builder fetched: what
 * its CREDITS file lists decides whether it can be published as is.
 */
function filmCreditsCheck(credits: string | undefined): { ok: boolean; text: string } {
  const lines = (credits ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !/^photo:/i.test(l));
  if (!lines.length) return { ok: false, text: "Âm nhạc và font (Lemo-Opuscar): phim không có file film/CREDITS nên chưa rõ nguồn bộ mẫu nhạc cụ và font. Kiểm tra trước khi đăng." };
  const asking = lines.filter((l) => NEEDS_CREDIT.test(l));
  if (asking.length) return { ok: false, text: `Âm nhạc và font (Lemo-Opuscar): có nguồn đòi ghi công hoặc hạn chế dùng — ${asking.slice(0, 3).map((l) => l.replace(/^[-·*]\s*/, "").slice(0, 140)).join(" | ")}. Ghi nguồn trong mô tả; nguồn có "NC" thì không dùng cho video kiếm tiền. Chi tiết ở film/CREDITS.` };
  const named = lines.filter((l) => /CC0|Open Font License|\bOFL\b|public domain/i.test(l)).length;
  return { ok: true, text: `Âm nhạc và font (Lemo-Opuscar): nhạc chơi từ bộ mẫu nhạc cụ mở, tiếng động tổng hợp bằng code, font mở — ${named} dòng ghi giấy phép CC0/OFL trong film/CREDITS, không nguồn nào đòi ghi công.` };
}

function formatLicense(license: string, lang: Language): string {
  const trimmed = license.trim();
  if (/^cc0\s*\(/i.test(trimmed)) return lang === "en" ? "CC0 (Public Domain)" : "CC0 (miền công cộng)";
  return trimmed;
}

function musicCheck(m: MusicCredit): { ok: boolean; text: string } {
  if (m.source === "acestep") return { ok: true, text: "Nhạc nền: AI sáng tác riêng cho video này (ACE-Step 1.5, MIT) — không lấy từ bài có sẵn. Tiếng chuyển cảnh do hệ thống tự tạo." };
  if (m.source === "openverse") return { ok: true, text: `Nhạc nền: "${m.title ?? "không tên"}"${m.creator ? ` — ${m.creator}` : ""}, ${formatLicense(m.license, "vi")}${m.url ? ` (${m.url})` : ""}. Đã ghi nguồn cuối mô tả.` };
  return m.license
    ? { ok: true, text: `Nhạc nền: ${m.title} — giấy phép: ${m.license}. Tiếng chuyển cảnh do hệ thống tự tạo.` }
    : { ok: false, text: `Nhạc nền: ${m.title} — chưa có file giấy phép (${m.title}.license.txt). Chỉ đăng nếu bạn chắc chắn có quyền dùng bài này.` };
}

/** A courtesy credit line for music someone else made (CC0 needs none, but it is fair to give). */
export const musicCreditLine = (m?: MusicCredit, lang: Language = "vi") =>
  m?.source === "openverse"
    ? `${lang === "en" ? "Music" : "Nhạc nền"}: "${m.title ?? (lang === "en" ? "untitled" : "không tên")}"${m.creator ? ` — ${m.creator}` : ""} (${formatLicense(m.license, lang)}${m.url ? `, ${m.url}` : ""})`
    : "";

/** The three key points as a block for a description or a post. */
export const keyPointsBlock = (points: string[] = [], lang: Language = "vi") => (points.length ? `${lang === "en" ? "Key points" : "Ý chính"}:\n${points.map((p) => `• ${p}`).join("\n")}` : "");

/** Title, description and keywords to upload: the SEO pack when there is one, else the script's own. */
export function publishText(script: Script, seo?: SeoPack, music?: MusicCredit, lang: Language = "vi", photos?: string[], sources?: string[]): Script {
  const credit = [sourcesBlock(sources, lang), photoBlock(photos, lang), musicCreditLine(music, lang)].filter(Boolean).join("\n\n");
  if (!seo) {
    const base = cleanYt(script.description);
    const full = credit ? `${base}\n\n${credit}` : base;
    return { ...script, title: cleanYt(script.title).slice(0, 100), description: full.slice(0, 5000), tags: sanitizeYoutubeTags(script.tags) };
  }
  const tail = [chaptersBlock(seo.chapters), keyPointsBlock(seo.keyPoints, lang), credit, seo.hashtags.join(" ")].filter(Boolean).map(cleanYt);
  const tailText = tail.join("\n\n");
  // Keep total description within YouTube's 5,000-char hard limit without clipping credits or hashtags.
  const room = Math.max(0, 5000 - (tailText ? tailText.length + 2 : 0));
  const body = cleanYt(seo.description).slice(0, room);
  const description = [body, ...tail].filter(Boolean).join("\n\n").slice(0, 5000);
  return {
    ...script,
    title: cleanYt(seo.title).slice(0, 100),
    description,
    tags: sanitizeYoutubeTags(seo.tags.length ? seo.tags : script.tags),
  };
}
