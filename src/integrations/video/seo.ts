import { AUDIENCE } from "./brief.js";
import { extractJson, lengthOf } from "./script.js";
import type { Script, SeoPack, VideoJob } from "./types.js";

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

export function seoPrompt(job: VideoJob, script: Script, platforms: string[]): string {
  return `SEO: You write the publishing pack of a finished Vietnamese explainer video for ${platforms.join(" and ")}. The channel's credibility matters more than one click.
Topic: ${job.topic || script.title}
Video: ${lengthOf(job)}
${job.audience ? `Audience: ${AUDIENCE[job.audience].rule}\n` : ""}--- Script ---
Working title: ${script.title}
Working description: ${script.description}
${script.scenes.map((s, i) => `${i + 1}. ${s.lines.map((l) => l.text).join(" ")}`).join("\n")}

Write in natural Vietnamese (with diacritics), honest to what the video actually says:
- titles: exactly 3 variants, each at most 70 characters, the main search phrase near the start: (1) a curiosity hook — a real question or surprising fact from the video, (2) a concrete number or result from the video, (3) plain and descriptive. Controlled hooks only: no ALL CAPS, at most one "?" or "!", no "SỐC", "kinh hoàng", "không thể tin nổi", "sự thật bị che giấu", no promise the video does not keep.
- description: 2 short paragraphs (the first 2 lines alone must make someone click: repeat the search phrase naturally). No links, no hashtags, no bullet list inside it, at most 1200 characters.
- keyPoints: exactly 3 key takeaways of the video, each one sentence of at most 18 words, concrete (numbers and names from the script), in the order the video gives them.
- followUps: 3–5 next video topics that follow from this one (a deeper "why", a related phenomenon, a common follow-up question), each phrased as a short video topic of at most 12 words; none may repeat this video.
- hashtags: 3–6, each "#" + words joined without spaces (e.g. "#KhoaHoc"), the most specific first.
- tags: 8–15 YouTube keywords, lowercase Vietnamese, from specific to broad.
- thumbnailText: 2–5 words that make the picture intriguing; not a title again.
- Never name a brand, a celebrity, a film or a song unless the script itself is about it; no claims the script does not make.
Answer with exactly one \`\`\`json block:
{"titles": ["...", "...", "..."], "description": "...", "keyPoints": ["...", "...", "..."], "followUps": ["..."], "hashtags": ["#..."], "tags": ["..."], "thumbnailText": "..."}`;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown, max: number, len: number) =>
  (Array.isArray(v) ? v : [])
    .map(str)
    .filter(Boolean)
    .map((x) => x.slice(0, len))
    .slice(0, max);

/** Words that cost an explainer channel its credibility. */
const BAIT = ["sốc", "kinh hoàng", "không thể tin", "chấn động", "sự thật bị che giấu", "bí mật động trời", "ai cũng phải", "100% sự thật", "rùng mình", "cực sốc"];

/** What is over the top in a title, in Vietnamese; empty = fine. */
export function clickbaitIssues(title: string): string[] {
  const issues: string[] = [];
  const lower = title.toLowerCase();
  const bait = BAIT.filter((w) => lower.includes(w));
  if (bait.length) issues.push(`từ giật gân: ${bait.join(", ")}`);
  const caps = title.split(/\s+/).filter((w) => w.length > 2 && /\p{Lu}/u.test(w) && w === w.toUpperCase() && /\p{L}/u.test(w));
  if (caps.length > 1) issues.push("viết hoa toàn bộ");
  if ((title.match(/[!?]/g) ?? []).length > 1) issues.push("nhiều dấu ! hoặc ?");
  if (/\p{Extended_Pictographic}/u.test(title)) issues.push("có emoji");
  if (title.length > 70) issues.push(`dài ${title.length} ký tự (nên ≤ 70)`);
  return issues;
}

export function parseSeo(text: string): SeoDraft {
  const o = extractJson(text) as any;
  const titles = list(o?.titles, 3, 100);
  if (!titles.length && str(o?.title)) titles.push(str(o.title).slice(0, 100));
  if (!titles.length) throw new Error('missing "titles"');
  const description = str(o?.description).slice(0, 4500);
  if (!description) throw new Error('missing "description"');
  const titleOptions = titles.map((t) => ({ title: t, issues: clickbaitIssues(t) }));
  const hashtags = list(o?.hashtags, 8, 40)
    .map((h) => h.replace(/\s+/g, ""))
    .map((h) => (h.startsWith("#") ? h : `#${h}`));
  const tags: string[] = [];
  let room = 450; // YouTube's limit on all keywords together
  for (const t of list(o?.tags, 30, 60)) {
    const v = t.replace(/[<>,]/g, "");
    if (!v || tags.includes(v) || v.length + 1 > room) continue;
    tags.push(v);
    room -= v.length + 1;
  }
  return {
    // The first variant without issues is the default; the CEO can pick another.
    title: (titleOptions.find((t) => !t.issues.length) ?? titleOptions[0]).title,
    titleOptions,
    description,
    keyPoints: list(o?.keyPoints, 3, 200),
    followUps: list(o?.followUps, 5, 120),
    hashtags,
    tags,
    thumbnailText: str(o?.thumbnailText).slice(0, 60),
  };
}

export function mockSeo(script: Script): SeoDraft {
  return {
    title: script.title,
    titleOptions: [{ title: script.title, issues: clickbaitIssues(script.title) }],
    description: script.description,
    keyPoints: [],
    followUps: [],
    hashtags: ["#GiaiThich", "#KienThuc"],
    tags: script.tags,
    thumbnailText: script.thumbnailText,
  };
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
  job: VideoJob & { imageSource?: string; engine?: string; voice?: string },
  ctx: { clonedVoices: string[]; voicesUsed: string[]; aiImages?: string; sceneClips?: { lumreels: boolean; muse: boolean; photos?: boolean }; music?: { source: "acestep" | "openverse" | "folder"; title?: string; creator?: string; license: string; url?: string } },
): { ok: boolean; text: string }[] {
  const checks: { ok: boolean; text: string }[] = [];
  if (job.engine === "lumreels") checks.push({ ok: true, text: "Hình: LumReels tự dựng bằng code (không dùng ảnh của người khác)." });
  else if (job.engine === "collab") checks.push({ ok: true, text: "Hình: Muse vẽ mới theo yêu cầu, không chữ, không logo." });
  else if (job.imageSource === "stock") checks.push({ ok: true, text: "Hình: ảnh Openverse chỉ lấy loại CC0 / miền công cộng." });
  else if (ctx.aiImages === "mflux") checks.push({ ok: true, text: "Hình: ảnh AI vẽ trên máy (FLUX.2-klein-4B, Apache-2.0)." });
  else if (ctx.aiImages === "gemini") checks.push({ ok: true, text: "Hình: ảnh AI do Gemini vẽ (theo điều khoản Google, có watermark SynthID)." });
  else checks.push({ ok: false, text: "Hình: ảnh giả lập để chạy thử — không đăng video này." });
  if (job.imageSource === "mixed") {
    if (ctx.sceneClips?.photos) checks.push({ ok: true, text: "Ảnh thật (cảnh ví dụ): Openverse, chỉ CC0 / miền công cộng." });
    if (ctx.sceneClips?.lumreels) checks.push({ ok: true, text: "Sơ đồ: LumReels dựng bằng code, đã tắt tiếng và nhạc của clip." });
    if (ctx.sceneClips?.muse) checks.push({ ok: true, text: "Cảnh chuyển động: Muse vẽ và dựng mới." });
  }
  const cloned = ctx.voicesUsed.filter((v) => ctx.clonedVoices.includes(v));
  checks.push(
    cloned.length
      ? { ok: false, text: `Giọng nhái: ${cloned.join(", ")}. Chỉ đăng nếu chủ giọng đã đồng ý.` }
      : { ok: true, text: "Giọng: giọng có sẵn của VieNeu-TTS (Apache-2.0)." },
  );
  checks.push(
    job.engine === "lumreels"
      ? { ok: false, text: "Âm nhạc: LumReels có thể chèn nhạc nền và hiệu ứng âm thanh. Nghe lại và kiểm tra nguồn nhạc trước khi đăng." }
      : ctx.music
        ? musicCheck(ctx.music)
        : { ok: true, text: "Âm nhạc: không dùng nhạc nền; tiếng chuyển cảnh do hệ thống tự tạo (không có nguy cơ Content ID)." },
  );
  if (job.sources) checks.push({ ok: true, text: "Nội dung: dựa trên tài liệu tham khảo bạn đưa — nên ghi nguồn trong mô tả nếu lấy số liệu từ đó." });
  checks.push({ ok: true, text: "YouTube: tự khai báo nội dung tạo bằng AI (containsSyntheticMedia)." });
  return checks;
}

type MusicCredit = NonNullable<Parameters<typeof rightsChecks>[1]["music"]>;

function musicCheck(m: MusicCredit): { ok: boolean; text: string } {
  if (m.source === "acestep") return { ok: true, text: "Nhạc nền: AI sáng tác riêng cho video này (ACE-Step 1.5, MIT) — không lấy từ bài có sẵn. Tiếng chuyển cảnh do hệ thống tự tạo." };
  if (m.source === "openverse") return { ok: true, text: `Nhạc nền: "${m.title ?? "không tên"}"${m.creator ? ` — ${m.creator}` : ""}, ${m.license}${m.url ? ` (${m.url})` : ""}. Đã ghi nguồn cuối mô tả.` };
  return m.license
    ? { ok: true, text: `Nhạc nền: ${m.title} — giấy phép: ${m.license}. Tiếng chuyển cảnh do hệ thống tự tạo.` }
    : { ok: false, text: `Nhạc nền: ${m.title} — chưa có file giấy phép (${m.title}.license.txt). Chỉ đăng nếu bạn chắc chắn có quyền dùng bài này.` };
}

/** A courtesy credit line for music someone else made (CC0 needs none, but it is fair to give). */
export const musicCreditLine = (m?: MusicCredit) => (m?.source === "openverse" ? `Nhạc nền: "${m.title ?? "không tên"}"${m.creator ? ` — ${m.creator}` : ""} (${m.license}${m.url ? `, ${m.url}` : ""})` : "");

/** The three key points as a block for a description or a post. */
export const keyPointsBlock = (points: string[] = []) => (points.length ? `Ý chính:\n${points.map((p) => `• ${p}`).join("\n")}` : "");

/** Title, description and keywords to upload: the SEO pack when there is one, else the script's own. */
export function publishText(script: Script, seo?: SeoPack, music?: MusicCredit): Script {
  const credit = musicCreditLine(music);
  if (!seo) return credit ? { ...script, description: `${script.description}\n\n${credit}` } : script;
  return {
    ...script,
    title: seo.title,
    description: [seo.description, keyPointsBlock(seo.keyPoints), credit, seo.hashtags.join(" ")].filter(Boolean).join("\n\n"),
    tags: seo.tags.length ? seo.tags : script.tags,
  };
}
