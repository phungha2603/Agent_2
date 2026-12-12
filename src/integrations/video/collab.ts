import { agyNeedsCeo } from "../../agents/antigravity.js";
import type { Agent } from "../../types.js";
import { looksBlock, motionIssues, AGE_RULE_VI, MOTION_CAMERA, MOTION_LITERAL, MOTION_PEOPLE, MOTION_REALISM, MOTION_SIMPLE, NO_TEXT_VI, REALISM_AVOID, REALISM_GUIDE, REALISM_STYLE_VI, SINGLE_FRAME_VI } from "./realism.js";
import { HOLD_SEC, MAX_HOLDS, SHOT_SEC, autoShots, normalizeShots } from "./shots.js";
import { briefControls, referenceBlock } from "./brief.js";
import { lessonBlock } from "./lessonBlock.js";
import { COMPARE_EXCEPTION_VI, NUMBER_RULE, NUMBER_RULE_VI, ONE_SUBJECT_VI, bibleText, lengthOf, extractJson, fieldResearchPrompt, filmPhotoRule, parseScript, photosOf, researchPrompt, scriptPrompt, scriptLessonTexts, styledOf, withLanguage, withSetting, wordsSlack, viewerRuleText, FILM_TEXT_RULE_SIGHT, FILM_TEXT_RULE_SIGHT_VI } from "./script.js";
import { viewerOf } from "./viewerRules.js";
import { CLOSE_RULE, CLOSE_RULE_VI, PLAIN_RULE, PLAIN_RULE_VI, SOURCE_FIELD_RULE, SOURCE_FIELD_RULE_VI, SOURCE_RULE, SOURCE_RULE_VI, hasSourceRefs } from "./script.js";
import { langOf, type ClipFlag, type Script, type Series, type Shot, type VideoFormat, type VideoJob } from "./types.js";

/**
 * The "collab" engine: several AIs talk a video through before the CEO
 * sees it. It makes explainers and the episodes of a series; an episode's
 * outline comes from Gemini (series.ts flow in service.ts), so its debate
 * starts at the script, and its pictures follow the series' art style.
 *
 *   research  Claude writes the brief → Gemini critiques → Claude answers
 *             and revises, until Gemini agrees (or the round cap).
 *   script    Gemini writes the script → Muse critiques → Gemini revises,
 *             until Muse agrees; then Claude approves it or sends notes back.
 *   images    Gemini writes one Muse request per scene from Claude's brief.
 *   motion    Gemini writes one image → video request per approved picture.
 *   edit      Claude plans the cut (trim, speed, transitions, captions).
 *
 * Agreement is read only from a last-line marker (AGREE: YES / VERDICT:
 * APPROVE), the way verdict.ts reads reviews, so a polite "looks good but…"
 * never counts as a yes.
 */

export type CollabWho = "claude" | "gemini" | "muse";

export interface DebateEntry {
  stage: "research" | "style" | "script" | "images" | "motion" | "edit" | "review";
  who: CollabWho;
  text: string;
  at: string;
}

export interface CollabScene {
  /** Hash of the scene's lines and visual: a changed scene gets a new picture. */
  key: string;
  request?: string;
  image?: string;
  /** CEO's note for redrawing this picture. */
  redo?: string;
  /** With `redo`: edit the current picture (attached) instead of drawing from a new request. */
  redoEdit?: boolean;
  /** What the next Muse clips of this scene must do or avoid (an AI-look fix). */
  clipNote?: string;
  /** The AI-look fix last applied to this scene, shown at the picture review. */
  fixNote?: string;
  /** Recurring subjects (cast ids) this picture shows. */
  uses?: string[];
  motion?: string;
  /** One motion per Muse clip when the scene needs several (the first equals `motion`). */
  motions?: string[];
  /** Per clip: the second camera position that clip starts from, when it has its own picture. */
  angles?: (string | undefined)[];
  /** Per clip: the picture drawn for `angles`; a clip without one starts from `image`. */
  angleImages?: (string | undefined)[];
  /** The scene's Muse clips in order; `clip` is them joined (or the only one). */
  parts?: string[];
  clip?: string;
  /** Measured length of `clip`. */
  clipSec?: number;
  /** Measured length of each of `parts`. */
  clipLens?: number[];
  /** Per part: stretches where the text check saw letters, numbers or logos. */
  clipFlags?: ClipFlag[][];
  /** A compare/process scene drawn as HyperFrames motion graphics instead of a Muse picture: one clip, never cut up. */
  graphic?: boolean;
  /** Per clip: still almost motionless after one remake, so the cut uses it sparingly. */
  clipStill?: boolean[];
  /** Why this scene fell back from clips to its picture (the video watch found no clean stretch in two tries). */
  degraded?: string;
  /** Hash of the picture and motions the clip was made from. */
  clipKey?: string;
}

export interface EditPlan {
  scenes: {
    shots: Shot[];
    transition: "cut" | "fade" | "slide" | "zoom";
    captionPosition: "bottom" | "top";
    onScreenText?: string;
    /** Seconds into the scene when onScreenText appears. */
    textAt?: number;
    /** Words of the narration the captions highlight. */
    emphasis?: string[];
    /** The one scene whose onScreenText is the video's main takeaway: shown as a bigger card. */
    key?: boolean;
    /** Sound of the place (English keyword), and up to two sounds of things happening, each at a second of the scene. */
    ambience?: string;
    sounds?: { at: number; sound: string }[];
  }[];
  thumbnail: { scene: number; text: string };
}

export interface CollabState {
  researchAgreed?: boolean;
  researchRounds?: number;
  scriptAgreed?: boolean;
  claudeApproved?: boolean;
  /** Claude's last notes when it never approved within the cap: shown to the CEO. */
  claudeNotes?: string;
  style?: string;
  /** People and objects that recur across scenes, each drawn the same way (the first picture of each is the reference). */
  cast?: CastItem[];
  scenes: CollabScene[];
  edit?: EditPlan;
  /** Rounds of the frame review done on the current plan. */
  reviewRound?: number;
  /** What each frame review changed and why, so a later round never undoes it. */
  reviewLog?: string[];
  /** The owner's notes on the cut (AI-look fixes): every later plan keeps them. */
  editNotes?: string[];
  /** Where each thing a mark points at was found, by picture file and name (null = not in the picture). */
  markBoxes?: Record<string, { x: number; y: number; w: number; h: number } | null>;
  /** Per scene, the marks of the last plan that were not found in the picture: told to the next review. */
  unfound?: string[][];
  debate: DebateEntry[];
}

export interface CastItem {
  /** Short latin id, e.g. "quat". */
  id: string;
  /** Fixed look in Vietnamese: every request showing it repeats this. */
  what: string;
}

export interface CollabCtx {
  claude: Agent;
  gemini: Agent;
  muse: Agent;
  claudeModel: string;
  geminiModel: string;
  /** Antigravity conversation Gemini's turns of this video continue (one per video). */
  geminiSession?: string;
  /** Cap on critique ↔ revision rounds of one debate. */
  rounds: number;
  /** Rounds of Claude looking at frames of the render and fixing the cut; 0 = off. */
  reviewRounds?: number;
  /**
   * The visual researcher: one turn on the plan's model that searches the web
   * (field research, the picture requests). Unset = no field research, and the
   * picture requests are written in Gemini's own conversation.
   */
  visual?: (prompt: string) => Promise<string>;
  visualModel?: string;
  signal?: AbortSignal;
  log: (text: string) => void;
  record: (e: Omit<DebateEntry, "at">) => void;
}

/** Muse's clips are 10 s, fixed (measured: manual/MUSE_MANUAL.md §10); a long scene gets several clips in a row. */
export const CLIP_SEC = 10;
const MAX_CLIPS = 3;
const CLAUDE_REVIEWS = 3;

export const ASPECT: Record<VideoFormat, string> = { short: "9:16", long: "16:9", square: "1:1" };

const lastMarker = (text: string, keyword: string, values: string): string | undefined => {
  const tail = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-6);
  const startRe = new RegExp(`^(?:[-*#>]+\\s*)*(?:\\*{1,2}|_{1,2}|\`)?${keyword}(?:\\*{1,2}|_{1,2}|\`)?\\s*:(?:\\*{1,2}|_{1,2}|\`|\\s)*(${values})\\b`, "i");
  const endRe = new RegExp(`(?:^|[\\s:*_\`])${keyword}(?:\\*{1,2}|_{1,2}|\`)?\\s*:(?:\\*{1,2}|_{1,2}|\`|\\s)*(${values})(?:\\*{1,2}|_{1,2}|\`)?\\.?\\s*$`, "i");
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = tail[i];
    const m = startRe.exec(line) ?? endRe.exec(line);
    if (m) return m[1].toUpperCase();
  }
  return undefined;
};
export const agreed = (text: string) => lastMarker(text, "AGREE", "YES|NO") === "YES";
export const approved = (text: string) => lastMarker(text, "VERDICT", "APPROVE|REJECT") === "APPROVE";

const BRIEF_MARK = "=== BẢN NGHIÊN CỨU ===";

/** A review without its optional craft suggestions: only the required changes bind the other writers. */
export const requiredOf = (review: string) => review.split(/^\s*\**GỢI Ý:?/im)[0].trim();

/** The brief part of Claude's revision (it answers Gemini's notes first). */
export function splitRevision(reply: string): { answer: string; brief: string } {
  const at = reply.indexOf(BRIEF_MARK);
  if (at === -1) return { answer: "", brief: reply.trim() };
  return { answer: reply.slice(0, at).trim(), brief: reply.slice(at + BRIEF_MARK.length).trim() };
}

async function ask(ctx: CollabCtx, who: CollabWho, prompt: string, title: string, extra?: { tools?: string; maxTurns?: number; cwd?: string }): Promise<string> {
  const agent = ctx[who];
  const model = who === "claude" ? ctx.claudeModel : who === "gemini" ? ctx.geminiModel : undefined;
  let res;
  try {
    res = await agent.send(prompt, { title }, { signal: ctx.signal, model, ...(who === "gemini" && ctx.geminiSession ? { session: ctx.geminiSession } : {}), ...extra });
  } catch (err) {
    // One more try for Muse: the pool moves to another account after a failure.
    if (who !== "muse" || ctx.signal?.aborted) throw err;
    ctx.log(`Muse lỗi (${(err as Error).message.slice(0, 160)}) — thử lại một lần…`);
    res = await agent.send(prompt, { title }, { signal: ctx.signal, model });
  }
  const text = res.content.trim();
  if (!text) throw new Error(`${NAME[who]} trả lời rỗng.`);
  return text;
}

export const NAME: Record<CollabWho, string> = { claude: "Claude", gemini: "Gemini", muse: "Muse" };

/** What the video is, for the prompts: an explainer, or one episode of a series. */
const videoOf = (job: VideoJob, series?: Series) => {
  const lang = langOf(job) === "en" ? "English" : "Vietnamese";
  return series ? `episode ${job.episode} of the original ${lang} animated series "${series.title}"` : `${lang} explainer video`;
};

/** Latin id of a series character in the picture cast, e.g. "Bé Na" → "be_na". */
export const castIdOf = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "nhan_vat";

/** Asks for JSON and gives the model one chance to fix an invalid answer. */
async function askJson<T>(ctx: CollabCtx, who: CollabWho, prompt: string, title: string, parse: (t: string) => T): Promise<{ value: T; text: string }> {
  let text = await ask(ctx, who, prompt, title);
  try {
    return { value: parse(text), text };
  } catch (err) {
    if (ctx.signal?.aborted) throw err;
    text = await ask(ctx, who, `${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, title);
    try {
      return { value: parse(text), text };
    } catch (err2) {
      throw new Error(`${NAME[who]} trả JSON không hợp lệ sau 2 lần: ${(err2 as Error).message}`);
    }
  }
}

// ---------------- research: Claude ↔ Gemini ----------------

export function researchCritiquePrompt(job: VideoJob, brief: string, previous?: { notes: string; answer: string }): string {
  return withSetting(job, `RESEARCH CRITIQUE: You are the second researcher of a Vietnamese explainer channel. Claude wrote the research brief below; a script will be written only from it.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${job.notes ? `Notes from the channel owner: ${job.notes}\n` : ""}${briefControls(job, "review")}--- Claude's brief ---
${brief}
${previous ? `--- Your notes last round ---\n${previous.notes}\n--- Claude's answer to them ---\n${previous.answer || "(Claude revised the brief without comment)"}\nIf Claude rejected a note with a sound reason, drop it.\n` : ""}
Check: wrong or unsupported facts, certainty labels that are off, important facts missing, misleading claims, a weak angle, and section 6 — a part, material, place or way of use described differently from the real thing as it is found in Vietnam (the pictures are drawn from it). In Vietnamese, list only the changes that matter, numbered, each with the reason. Do not rewrite the brief.
When nothing important is left to change, say so in one sentence.
The last line must be exactly AGREE: YES (the brief is ready for the script) or AGREE: NO.`);
}

export function researchRevisionPrompt(job: VideoJob, brief: string, notes: string): string {
  return withSetting(job, `RESEARCH REVISION: You wrote the research brief below for a Vietnamese explainer video. Gemini, the second researcher, sent notes on it.
Topic: ${job.topic}
--- Your brief ---
${brief}
--- Gemini's notes ---
${notes}

For each note decide: accept it (change the brief) or reject it (say why in one sentence — a note can be wrong). Never invent facts to satisfy a note.
Answer in Vietnamese, in two parts:
PHẢN HỒI: one line per note, "1. Nhận — …" or "1. Không nhận — …".
${BRIEF_MARK}
then the full revised brief with the same sections.`);
}

/** Compact follow-up for round >= 2 when Gemini already has the full brief and rules in its persistent session. */
function researchCritiqueFollowup(job: VideoJob, brief: string, answer?: string): string {
  return `RESEARCH CRITIQUE: Follow-up round for the research brief already discussed above.
Topic: ${job.topic}
--- Claude's answer to your last notes ---
${answer || "(Claude revised the brief without comment)"}
--- Revised brief ---
${brief}

If Claude rejected a note with a sound reason, drop it. In Vietnamese, list only important changes still needed, numbered, each with the reason (or say in one sentence that nothing important is left).
The last line must be exactly AGREE: YES or AGREE: NO.`;
}

export async function researchDebate(job: VideoJob, ctx: CollabCtx): Promise<{ brief: string; agreed: boolean; rounds: number }> {
  // The field research comes first: what is published and what the things look like, from a model that can search.
  let field: string | undefined;
  if (ctx.visual) {
    ctx.log(`Gemini ${ctx.visualModel ?? ""} tra cứu web: dữ kiện và "ngoài đời trông ra sao"…`);
    try {
      // Two turns at once, one per half: each half that comes back is used.
      const parts = await Promise.allSettled((["facts", "looks"] as const).map((part) => ctx.visual!(fieldResearchPrompt(job, part))));
      if (ctx.signal?.aborted) throw new Error("aborted");
      const signedOut = parts.find((p) => p.status === "rejected" && agyNeedsCeo(p.reason));
      if (signedOut) throw (signedOut as PromiseRejectedResult).reason;
      for (const p of parts) if (p.status === "rejected") ctx.log(`⚠ Gemini không tra cứu được một phần (${String((p.reason as Error)?.message ?? p.reason).slice(0, 160)}).`);
      field = parts.flatMap((p) => (p.status === "fulfilled" && p.value.trim() ? [p.value.trim()] : [])).join("\n\n") || undefined;
      if (field) ctx.record({ stage: "research", who: "gemini", text: field });
      else ctx.log("⚠ Gemini không tra cứu được — Claude viết bản nghiên cứu từ kiến thức sẵn có.");
    } catch (err) {
      if (ctx.signal?.aborted || agyNeedsCeo(err)) throw err;
      ctx.log(`⚠ Gemini không tra cứu được (${(err as Error).message.slice(0, 160)}) — Claude viết bản nghiên cứu từ kiến thức sẵn có.`);
    }
  }
  ctx.log(field ? "Claude viết bản nghiên cứu từ kết quả tra cứu và xét mục \"ngoài đời trông ra sao\"…" : "Claude đang viết bản nghiên cứu…");
  let brief = await ask(ctx, "claude", researchPrompt(job, field), job.topic);
  ctx.record({ stage: "research", who: "claude", text: brief });
  let previous: { notes: string; answer: string } | undefined;
  for (let round = 1; round <= ctx.rounds; round++) {
    ctx.log(`Vòng ${round}: Gemini đọc và góp ý bản nghiên cứu…`);
    const critiquePrompt = round >= 2 && ctx.geminiSession ? researchCritiqueFollowup(job, brief, previous?.answer) : researchCritiquePrompt(job, brief, previous);
    const notes = await ask(ctx, "gemini", critiquePrompt, job.topic);
    ctx.record({ stage: "research", who: "gemini", text: notes });
    if (agreed(notes)) {
      ctx.log(`Gemini đồng ý bản nghiên cứu ở vòng ${round}.`);
      return { brief, agreed: true, rounds: round };
    }
    ctx.log(`Vòng ${round}: Claude trả lời góp ý và sửa bản nghiên cứu…`);
    const reply = await ask(ctx, "claude", researchRevisionPrompt(job, brief, notes), job.topic);
    ctx.record({ stage: "research", who: "claude", text: reply });
    const split = splitRevision(reply);
    brief = split.brief || brief;
    previous = { notes, answer: split.answer };
  }
  ctx.log(`⚠ Sau ${ctx.rounds} vòng Gemini vẫn chưa đồng ý hẳn — dùng bản Claude sửa cuối.`);
  return { brief, agreed: false, rounds: ctx.rounds };
}

// ---------------- script: Gemini ↔ Muse, Claude approves ----------------

export function scriptCritiquePrompt(job: VideoJob, brief: string, script: Script, reviewerNotes?: string, series?: Series): string {
  if (series) return episodeCritiquePrompt(job, series, brief, script, reviewerNotes);
  const film = styledOf(job);
  if (film) return styledCritiquePrompt(job, film, brief, script, reviewerNotes);
  return withLanguage(job, `SCRIPT CRITIQUE: Bạn là biên kịch thứ hai của một kênh video giải thích kiến thức bằng tiếng Việt. Gemini viết kịch bản dưới đây từ bản nghiên cứu.
Chủ đề: ${job.topic}
Độ dài yêu cầu: ${lengthOf(job)}
${briefControls(job, "review")}--- Bản nghiên cứu ---
${brief}
--- Kịch bản (JSON) ---
${JSON.stringify(script)}

Góp ý bằng tiếng Việt, chia hai phần. Không viết lại cả kịch bản.
PHẢI SỬA (đánh số; chỉ những điều làm video sai hoặc không dùng được): câu nói khác hoặc nói quá bản nghiên cứu; điều gây hiểu lầm; "visual" không vẽ được thành một hình hoặc cần chữ trong hình; ${ONE_SUBJECT_VI}${COMPARE_EXCEPTION_VI}; độ dài lệch xa mục tiêu; câu tiếng Việt đọc lên bị sai hoặc vấp; cảnh 1 chào hỏi hay giới thiệu chủ đề.
GỢI Ý (tối đa 4 điều, người viết được nhận hoặc bỏ): phần tay nghề — xét kết quả khi nghe, không dò theo luật: câu mở có cho người xem lý do ở lại trong khoảng 3 giây không; lời đọc có giống người đang nói chuyện thật không; người xem có phải chờ lâu mà không có gì mới không; câu cuối có đọng lại không — thường là khép lại câu hỏi mở đầu (lời dặn, lưu ý an toàn đứng trước nó). Một kịch bản có thể phá một mẹo quen thuộc mà vẫn hay.
Luật hình ảnh (không được đòi làm ngược): "visual" không bao giờ có chữ, số hay vạch số đọc được — ảnh AI vẽ sai chữ và bước dò chữ sẽ loại ảnh đó. Con số mà lời đọc nhắc tới nằm ở "onScreenText", không nằm trong hình; mặt đồng hồ, biển, màn hình phải quay đi hoặc mờ.
${reviewerNotes ? `--- Quyết định của Claude, người duyệt cuối (đã có hiệu lực) ---\n${requiredOf(reviewerNotes).slice(0, 4000)}\nKhông góp ý đòi làm ngược các điểm này. Kịch bản đã làm theo chúng là đúng; chỉ góp ý điều khác.\n` : ""}
Nếu không có mục PHẢI SỬA nào, nói một câu (vẫn được ghi GỢI Ý).
Dòng cuối cùng phải đúng là AGREE: YES (không còn mục PHẢI SỬA nào, dù còn gợi ý) hoặc AGREE: NO.`, "vi");
}

export function scriptReviewPrompt(job: VideoJob, brief: string, script: Script, series?: Series): string {
  if (series) return episodeReviewPrompt(job, series, brief, script);
  const film = styledOf(job);
  if (film) return styledReviewPrompt(job, film, brief, script);
  return withLanguage(job, `SCRIPT REVIEW: You give the final approval of a Vietnamese explainer script before the channel owner reads it. Gemini wrote it and Muse critiqued it, both from your research brief.
Topic: ${job.topic}
Required length: ${lengthOf(job)}
${briefControls(job, "review")}--- Your research brief ---
${brief}
--- Script (JSON) ---
${JSON.stringify(script)}

Two tiers. REJECT only for what would make the video wrong or unusable: a claim that does not match the brief (a new fact, uncertainty dropped), something misleading or unsafe, a title that promises more than the video delivers, a "visual" that cannot be drawn as one picture or needs text in it, a "visual" that contradicts its scene's "realityAnchor" or an anchor that is not what the brief says of the thing, a "video_ai" scene whose movement is a hand working a tool or several actions in a row (it belongs in a "still" with a callout), a "triggerWord" that does not name what the picture shows, a scene whose lines are about one thing while its picture shows another (a scene whose lines move to another vehicle, part or place must be split — except a scene of kind "compare" or "process", whose picture holds both things), a length far from the target, Vietnamese that reads wrong aloud${job.hook && job.hook !== "auto" ? ", an opening that is not the kind the owner chose" : ""}.
Everything else is craft, and a matter of judgement rather than a checklist — does the opening give a reason to stay within about 3 seconds (no greeting), do the lines sound like someone talking, does the pace hold, do the words fit the audience, does the ending stay with the viewer (most often it closes the loop on the opening; cautions and tips come before the last line). A script can break a rule of thumb and still be good: judge the result, not the rule. Craft alone is never a reason to reject.
When you reject: list the required changes in Vietnamese, numbered, blocking ones only. With either verdict you may add, under "GỢI Ý:", up to 4 craft suggestions the retention editor can take or leave.
The last line must be exactly VERDICT: APPROVE or VERDICT: REJECT.`);
}

// A film drawn in code (styledFilm.ts): none of the photograph rules apply — words can be drawn, a scene can hold several things.

/** True when the owner attached photographs of their own to this styled film. */
const ownAttached = (job: VideoJob): boolean => (photosOf(job) ?? []).some((p) => p.kind === "own");

function styledCritiquePrompt(job: VideoJob, film: { name: string; idea?: string }, brief: string, script: Script, reviewerNotes?: string): string {
  return withLanguage(job, `SCRIPT CRITIQUE: Bạn là biên kịch thứ hai của một kênh video giải thích kiến thức bằng tiếng Việt. Gemini viết kịch bản dưới đây từ bản nghiên cứu. Phim được vẽ bằng code (hoạt hình đồ hoạ) theo phong cách "${film.name}"${photosOf(job) ? ", chen ảnh thật từ nguồn ở cảnh nói đúng về ảnh đó" : ", không có ảnh chụp hay cảnh quay"}.
Chủ đề: ${job.topic}
Độ dài yêu cầu: ${lengthOf(job)}
${briefControls(job, "review")}${film.idea ? `--- Hướng hình đã thống nhất ---\n${film.idea}\n` : ""}${photosOf(job) ? `--- Ảnh thật của phim ---\n${filmPhotoRule(photosOf(job)!, "vi", viewerOf(job)?.photos)}` : ""}--- Bản nghiên cứu ---
${brief}
--- Kịch bản (JSON) ---
${JSON.stringify(script)}

Góp ý bằng tiếng Việt, chia hai phần. Không viết lại cả kịch bản.
PHẢI SỬA (đánh số; chỉ những điều làm video sai hoặc không dùng được): câu nói khác hoặc nói quá bản nghiên cứu;${ownAttached(job) ? " câu nói trái với chú thích của ảnh chủ kênh đính kèm (điều lấy từ chú thích là dữ kiện đã xác nhận, không tính là điều mới);" : ""} điều gây hiểu lầm; "visual" không cho biết vẽ gì, hoặc đòi thứ code không vẽ được (${photosOf(job) ? "cảnh quay, hoặc ảnh không có trong danh sách ảnh và không phải tìm trên Commons" : "ảnh chụp, người thật, cảnh quay"}); "visual" vẽ một ý khác với lời đọc của cảnh; "triggerWord" không gọi tên thứ hình đang vẽ; ${viewerOf(job)?.words ? `độ dài ngoài khoảng ${wordsSlack(viewerOf(job)!.words!).join("–")} từ` : "độ dài lệch xa mục tiêu"}; câu tiếng Việt đọc lên bị sai hoặc vấp; cảnh 1 chào hỏi hay giới thiệu chủ đề.
GỢI Ý (tối đa 4 điều, người viết được nhận hoặc bỏ): ${ownAttached(job) ? "ảnh chủ kênh đính kèm có cảnh hợp mà chưa được dùng; " : ""}phần tay nghề — xét kết quả khi nghe, không dò theo luật: câu mở có cho người xem lý do ở lại trong khoảng 3 giây không; lời đọc có giống người đang nói chuyện thật không; người xem có phải chờ lâu mà không có gì mới không; hình có giúp hiểu ý nhanh hơn chỉ nghe không; các cảnh có khác nhau về cách hiện (dựng dần, so sánh, phóng to, số đếm lên) hay lặp một bố cục như trình chiếu ảnh, chữ trên màn hình có chỉ để ghi nhãn cho hình không; ${CLOSE_RULE_VI} Một kịch bản có thể phá một mẹo quen thuộc mà vẫn hay.
Hình của phim này được có chữ và số tiếng Việt (code vẽ chữ đúng): không góp ý đòi bỏ chữ khỏi hình, không đòi mỗi cảnh chỉ có một vật.
${viewerOf(job)?.sight ? FILM_TEXT_RULE_SIGHT_VI : `"onScreenText" là con số hoặc từ khoá nổi bật duy nhất của cảnh, được vẽ liền vào hình (không phải thẻ chữ đè lên trên); nhãn nhỏ của sơ đồ nằm trong "visual". Cảnh đã có "onScreenText" thì "visual" không chép lại đúng những chữ đó.`} "beat" ("turn" hoặc "peak", nhiều nhất hai cảnh, không đặt ở cảnh 1) là chỗ giọng đọc ngừng gần một giây trước cú ngoặt hoặc lời giải: chỉ góp ý khi nó đặt sai chỗ.
${langOf(job) === "vi" ? `${NUMBER_RULE_VI} Câu viết sai luật này chỉ ghi ở GỢI Ý, không là mục PHẢI SỬA.` : ""}
${PLAIN_RULE_VI} Câu viết sai luật này chỉ ghi ở GỢI Ý, không là mục PHẢI SỬA.
${SOURCE_RULE_VI} ${hasSourceRefs(job) ? SOURCE_FIELD_RULE_VI : ""} Dẫn nguồn mơ hồ ("theo báo Anh", "theo chuyên gia") trong khi bản nghiên cứu ghi rõ ai nói là mục PHẢI SỬA.
${reviewerNotes ? `--- Quyết định của Claude, người duyệt cuối (đã có hiệu lực) ---\n${requiredOf(reviewerNotes).slice(0, 4000)}\nKhông góp ý đòi làm ngược các điểm này. Kịch bản đã làm theo chúng là đúng; chỉ góp ý điều khác.\n` : ""}
${viewerRuleText(job, "critique")}${lessonBlock(scriptLessonTexts(job), "script-critique")}Nếu không có mục PHẢI SỬA nào, nói một câu (vẫn được ghi GỢI Ý).
Dòng cuối cùng phải đúng là AGREE: YES (không còn mục PHẢI SỬA nào, dù còn gợi ý) hoặc AGREE: NO.`, "vi");
}

function styledReviewPrompt(job: VideoJob, film: { name: string; idea?: string }, brief: string, script: Script): string {
  return withLanguage(job, `SCRIPT REVIEW: You give the final approval of a Vietnamese explainer script before the channel owner reads it. Gemini wrote it and Muse critiqued it, both from your research brief. The film is drawn in code (animated graphics${photosOf(job) ? ", with real photographs from the sources where a scene is about them" : " — no photographs, no footage"}) in the "${film.name}" style.
Topic: ${job.topic}
Required length: ${lengthOf(job)}
${briefControls(job, "review")}${film.idea ? `--- Visual direction agreed for the film ---\n${film.idea}\n` : ""}${photosOf(job) ? `--- Real photographs of the film ---\n${filmPhotoRule(photosOf(job)!, "en", viewerOf(job)?.photos)}` : ""}--- Your research brief ---
${brief}
--- Script (JSON) ---
${JSON.stringify(script)}

Two tiers. REJECT only for what would make the video wrong or unusable: a claim that does not match the brief (a new fact, uncertainty dropped), something misleading or unsafe, a title that promises more than the video delivers, a "visual" that does not say what is drawn or asks for what code cannot draw (${photosOf(job) ? "filmed footage, or a photograph that is not in the photo list and not a Commons search" : "a photograph, a real person, filmed footage"}), a "visual" that draws another idea than its scene's lines or goes against the agreed visual direction, a "triggerWord" that does not name what the picture shows, a vague attribution ("theo báo Anh", "theo chuyên gia") where the brief names who said it, ${viewerOf(job)?.words ? `a length outside ${wordsSlack(viewerOf(job)!.words!).join("–")} words` : "a length far from the target"}, Vietnamese that reads wrong aloud${job.hook && job.hook !== "auto" ? ", an opening that is not the kind the owner chose" : ""}. Words and numbers drawn in the picture are fine, and so is a scene that holds several things.
${viewerOf(job)?.sight ? `Key texts and the sound-off rule are craft, not a reason to reject: ${FILM_TEXT_RULE_SIGHT.replace(/^- /, "").replace(/\n- /, " ")}` : `"onScreenText" is the scene's one hero number or key term, drawn into the picture rather than laid over it as a card; smaller labels of a diagram live in "visual", and a scene with an "onScreenText" does not quote the same words again in "visual".`} "beat" ("turn" or "peak", on at most two scenes and never on scene 1) puts a short silence into the narration before the scene where the story turns or the answer lands. Both are craft: a repeated label or a misplaced beat goes under "GỢI Ý", not into a rejection.
${langOf(job) === "vi" ? `${NUMBER_RULE.slice(2)} A number written against this goes under GỢI Ý, never a reason to reject.` : ""}
${PLAIN_RULE.slice(2)} A line written against this goes under GỢI Ý, never a reason to reject.${ownAttached(job) ? "\nA claim taken from the caption of a photograph the owner attached matches the brief by definition. An attached photograph left unused although a scene is about it is craft, not a reason to reject; a line that contradicts such a caption is a reason to reject." : ""}
Everything else is craft, and a matter of judgement rather than a checklist — does the opening give a reason to stay within about 3 seconds (no greeting), do the lines sound like someone talking, does the pace hold, do the words fit the audience, does the picture make the idea quicker to grasp than the words alone, does the film feel directed rather than slides (the pictures vary what they do, each motion reveals, compares or points, the on-screen words only label what is drawn), does the ending land (${CLOSE_RULE.slice(2)}). A script can break a rule of thumb and still be good: judge the result, not the rule. Craft alone is never a reason to reject.
${SOURCE_RULE}${hasSourceRefs(job) ? `\n${SOURCE_FIELD_RULE}` : ""}
${viewerRuleText(job, "review")}${lessonBlock(scriptLessonTexts(job), "script-review")}When you reject: list the required changes in Vietnamese, numbered, blocking ones only. With either verdict you may add, under "GỢI Ý:", up to 4 craft suggestions the retention editor can take or leave.
The last line must be exactly VERDICT: APPROVE or VERDICT: REJECT.`);
}

const PICTURE_RULE = `Luật hình ảnh (không được đòi làm ngược): "visual" không bao giờ có chữ hay số đọc được — ảnh AI vẽ sai chữ và bước dò chữ sẽ loại ảnh đó.`;

function episodeCritiquePrompt(job: VideoJob, series: Series, outline: string, script: Script, reviewerNotes?: string): string {
  return withLanguage(job, `SCRIPT CRITIQUE: Bạn là biên kịch thứ hai của phim hoạt hình dài tập "${series.title}". Gemini viết kịch bản tập ${job.episode} dưới đây từ dàn ý.
Độ dài yêu cầu: ${lengthOf(job)}
--- Bộ khung phim ---
${bibleText(series)}
--- Dàn ý tập này ---
${outline}
--- Kịch bản (JSON) ---
${JSON.stringify(script)}

Góp ý bằng tiếng Việt, chia hai phần. Không viết lại cả kịch bản.
PHẢI SỬA (đánh số; chỉ những điều làm tập phim sai hoặc không dùng được): lệch dàn ý hoặc trái bộ khung và các tập trước; lời không đúng người nói (narrator hoặc tên nhân vật trong bộ khung); "visual" không vẽ được thành một khung hình hoặc cần chữ trong hình; ${ONE_SUBJECT_VI}; độ dài lệch xa mục tiêu; câu tiếng Việt đọc lên bị sai hoặc vấp.
GỢI Ý (tối đa 4 điều, người viết được nhận hoặc bỏ): phần tay nghề — cảnh đầu có vào thẳng câu hỏi hoặc xung đột trong khoảng 3 giây không; lời thoại có đúng tính cách từng nhân vật và nghe như người thật nói không; nhịp giữa các cảnh.
${PICTURE_RULE}
${reviewerNotes ? `--- Quyết định của Claude, người duyệt cuối (đã có hiệu lực) ---\n${requiredOf(reviewerNotes).slice(0, 4000)}\nKhông góp ý đòi làm ngược các điểm này.\n` : ""}
Nếu không có mục PHẢI SỬA nào, nói một câu (vẫn được ghi GỢI Ý).
Dòng cuối cùng phải đúng là AGREE: YES (không còn mục PHẢI SỬA nào, dù còn gợi ý) hoặc AGREE: NO.`, "vi");
}

function episodeReviewPrompt(job: VideoJob, series: Series, outline: string, script: Script): string {
  return withLanguage(job, `SCRIPT REVIEW: You give the final approval of episode ${job.episode} of the Vietnamese animated series "${series.title}" before the channel owner reads it. Gemini wrote it from the episode outline and Muse critiqued it.
Required length: ${lengthOf(job)}
--- Series bible ---
${bibleText(series)}
--- Episode outline ---
${outline}
--- Script (JSON) ---
${JSON.stringify(script)}

Two tiers. REJECT only for what would make the episode wrong or unusable: it leaves the outline or contradicts the bible (characters, their personalities, the world, what already happened), a line has no valid speaker, a "visual" cannot be drawn as one frame or needs text in it, a scene whose lines are about one thing or moment while its frame shows another (a scene whose lines move to another thing or place must be split), a length far from the target, Vietnamese that reads wrong aloud, a summary that does not say what happened, a title that promises more than the episode delivers.
Everything else is craft, a matter of judgement rather than a checklist — does the first scene open on the question or conflict within about 3 seconds, does each line sound like that character, does the pacing work. Craft alone is never a reason to reject.
When you reject: list the required changes in Vietnamese, numbered, blocking ones only. With either verdict you may add, under "GỢI Ý:", up to 4 craft suggestions.
The last line must be exactly VERDICT: APPROVE or VERDICT: REJECT.`);
}

const draftNotes = (script: Script, who: string, notes: string) =>
  `--- Your current draft ---\n${JSON.stringify(script)}\n--- Notes from ${who} (do each required one that is right; keep the draft where a note is wrong; anything under "GỢI Ý" is a suggestion to take or leave) ---\n${notes}`;

/** Compact revision prompt when Gemini already has the full brief, rules and schema in its persistent session. */
function scriptRevisionFollowup(job: VideoJob, feedback: string, series?: Series): string {
  const owner = job.feedback.length ? `--- Owner's requests (every one must be done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n` : "";
  return `VIDEO SCRIPT: Revise the script using the research brief${series ? ", series bible" : ""}, rules and JSON schema already given above in this conversation.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${owner}${feedback}

Answer with exactly one \`\`\`json block and nothing else.`;
}

export async function scriptDebate(
  job: VideoJob,
  brief: string,
  ctx: CollabCtx,
  previousScript?: Script,
  priorNotes?: string,
  series?: Series,
): Promise<{ script: Script; agreed: boolean; approved: boolean; claudeNotes?: string }> {
  const speakers = series?.characters.map((c) => c.name);
  // Claude's latest required changes (from the last review, or the last run when the owner asked for a rewrite):
  // Muse is told not to undo them, and Gemini keeps them while answering Muse.
  let claudeNotes: string | undefined = priorNotes;
  let geminiCalls = 0;
  const write = async (extra?: string, fromMuse = false) => {
    geminiCalls++;
    const keep = fromMuse && claudeNotes ? `\n--- Claude's decisions, which still stand (keep every one while you answer Muse) ---\n${claudeNotes.slice(0, 4000)}\n` : "";
    const prompt =
      geminiCalls >= 2 && ctx.geminiSession && extra
        ? scriptRevisionFollowup(job, `${extra}${keep}`, series)
        : scriptPrompt({ job, series, brief, previousScript: job.feedback.length ? previousScript : undefined, extra: extra ? `${extra}${keep}` : undefined });
    const { value, text } = await askJson(ctx, "gemini", prompt, job.topic, (t) => parseScript(t, speakers));
    ctx.record({ stage: "script", who: "gemini", text });
    return value;
  };
  ctx.log(previousScript ? "Gemini viết lại kịch bản theo yêu cầu của bạn…" : "Gemini đang viết kịch bản…");
  let script = await write();
  let museAgreed = false;
  for (let review = 1; review <= CLAUDE_REVIEWS; review++) {
    museAgreed = false;
    for (let round = 1; round <= ctx.rounds; round++) {
      ctx.log(`Vòng ${round}: Muse đọc và góp ý kịch bản…`);
      const notes = await ask(ctx, "muse", scriptCritiquePrompt(job, brief, script, claudeNotes, series), job.topic);
      ctx.record({ stage: "script", who: "muse", text: notes });
      if (agreed(notes)) {
        museAgreed = true;
        ctx.log(`Muse đồng ý kịch bản ở vòng ${round}.`);
        break;
      }
      ctx.log(`Vòng ${round}: Gemini sửa kịch bản theo góp ý của Muse…`);
      script = await write(draftNotes(script, "Muse, the second writer", notes), true);
    }
    if (!museAgreed) ctx.log(`⚠ Sau ${ctx.rounds} vòng Muse vẫn chưa đồng ý hẳn — gửi Claude duyệt bản cuối.`);
    ctx.log(`Lần ${review}: Claude duyệt kịch bản…`);
    const verdict = await ask(ctx, "claude", scriptReviewPrompt(job, brief, script, series), job.topic);
    ctx.record({ stage: "script", who: "claude", text: verdict });
    if (approved(verdict)) {
      ctx.log("Claude duyệt kịch bản.");
      return { script, agreed: museAgreed, approved: true };
    }
    claudeNotes = verdict;
    if (review === CLAUDE_REVIEWS) break;
    ctx.log("Claude trả về kịch bản — Gemini sửa theo ghi chú của Claude…");
    script = await write(draftNotes(script, "Claude, who gives the final approval", verdict));
  }
  ctx.log(`⚠ Claude chưa duyệt sau ${CLAUDE_REVIEWS} lần — bạn xem ghi chú của Claude trước khi duyệt.`);
  return { script, agreed: museAgreed, approved: false, claudeNotes };
}

/** One more Claude review, of the script as it now stands (after the retention edit did Claude's notes). */
export async function reviewScript(job: VideoJob, brief: string, script: Script, ctx: CollabCtx): Promise<{ approved: boolean; notes: string }> {
  ctx.log("Claude duyệt lại bản đã sửa theo ghi chú của mình…");
  const verdict = await ask(ctx, "claude", scriptReviewPrompt(job, brief, script), job.topic);
  ctx.record({ stage: "script", who: "claude", text: verdict });
  return { approved: approved(verdict), notes: verdict };
}

// ---------------- pictures and motion: Gemini writes Muse's requests ----------------

export interface SceneRequest {
  scene: number; // 1-based
  request: string;
  /** Cast ids shown (image requests only). */
  uses?: string[];
}

function parseRequests(text: string, want: number[]): { style?: string; cast: CastItem[]; scenes: SceneRequest[] } {
  const o = extractJson(text) as any;
  const cast: CastItem[] = (Array.isArray(o?.cast) ? o.cast : [])
    .map((c: any) => ({ id: String(c?.id ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, ""), what: typeof c?.what === "string" ? c.what.trim() : "" }))
    .filter((c: CastItem) => c.id && c.what)
    .slice(0, 12);
  const list: SceneRequest[] = (Array.isArray(o?.scenes) ? o.scenes : [])
    .map((x: any) => ({
      scene: Number(x?.scene),
      request: typeof x?.request === "string" ? x.request.trim() : "",
      uses: (Array.isArray(x?.uses) ? x.uses : []).map((u: unknown) => String(u).trim().toLowerCase()).filter(Boolean),
    }))
    .filter((x: SceneRequest) => want.includes(x.scene) && x.request);
  const missing = want.filter((n) => !list.some((x) => x.scene === n));
  if (missing.length) throw new Error(`no "request" for scene ${missing.join(", ")}`);
  return { style: typeof o?.style === "string" ? o.style.trim() : undefined, cast, scenes: list };
}

const sceneBlock = (script: Script, n: number) => {
  const s = script.scenes[n - 1];
  const anchor = s.realityAnchor ? `\n  the real thing (draw it as it is): ${s.realityAnchor.truth}${s.realityAnchor.setting ? `\n  where: ${s.realityAnchor.setting}` : ""}` : "";
  const made = s.shotType === "still" ? `\n  shown as a still picture${s.callout ? ` with a pointer on "${s.callout.what}": that part is in the frame, large, sharp and unobstructed` : ""}` : s.shotType === "video_ai" ? "\n  shown as a moving clip made from this picture" : "";
  return `Scene ${n}${s.kind ? ` (${s.kind})` : ""}:\n  spoken: ${s.lines.map((l) => l.text).join(" ")}${s.triggerWord ? `\n  the words the picture must match: "${s.triggerWord}"` : ""}\n  visual idea: ${s.visual}${anchor}${made}`;
};

export function imageRequestsPrompt(job: VideoJob, brief: string, script: Script, want: { scene: number; previous?: string; note?: string }[], style?: string, cast: CastItem[] = [], series?: Series): string {
  if (series) return episodeImagesPrompt(job, series, brief, script, want, cast);
  return withSetting(job, `IMAGE REQUESTS: You are the art director of a Vietnamese explainer video. Muse, an AI image generator, will draw one picture per scene from your request. Base every picture on Claude's research brief: show what is true, never a misleading picture. Where the brief says what a thing looks like in real life (its section 6: parts and where they sit, materials, colours, where it is found), the request describes it that way.
Topic: ${job.topic}
Aspect ratio: ${ASPECT[job.format]}
--- Claude's research brief ---
${brief}
--- Scenes to draw ---
${want.map((w) => `${sceneBlock(script, w.scene)}${w.previous ? `\n  previous request: ${w.previous}` : ""}${w.note ? `\n  owner's note on the previous picture (must be done): ${w.note}` : ""}`).join("\n")}
${style ? `--- Visual style already used for the other scenes (keep it) ---\n${style}\n` : ""}${cast.length ? `--- Recurring subjects already drawn (reuse these ids and descriptions exactly) ---\n${cast.map((c) => `${c.id}: ${c.what}`).join("\n")}\n` : ""}
Continuity: a person or object that appears in more than one scene (the same fan, the same hand, the same plane) must look identical everywhere — viewers notice when it changes. List each one in "cast" with a short latin id and a fixed description in Vietnamese (age, build, clothes, colours, model, material, wear — a person or a hand always with its age). Settings recur too: consecutive scenes of one experiment or example happen in the same place under the same light (e.g. id "phong": "góc bàn gỗ cũ cạnh cửa sổ, nắng chiều xiên từ trái"); list such a setting in "cast" as well, and change the setting only when the narration moves somewhere new — never change subject, setting and light all at once between two consecutive scenes of one idea. In each scene, "uses" names the cast ids shown, and the request repeats their description word for word. The first picture of each subject becomes the reference for the others.
Each request is written in natural Vietnamese (Muse reads Vietnamese; the owner reviews these requests) and follows the realism guide below.
Most pictures show something happening that a clip can carry on — whatever really moves in that place, chosen for that scene rather than the same steam or the same hand every time. A "motion" scene and the scene that states the video's main takeaway always do. A thing at rest is fine when the thing itself is what the narration is about: the clip brings the movement later. A "compare" scene shows both things in one real frame, side by side in the same place and light.
The thing the narration names (a rubber gasket, beef tendon, a valve) is the clear main subject: large in frame, sharp, recognisable at a glance on a phone — not a vague close-up of a surface. It is the thing THIS scene's narration names, never the one from the scene before: when the narration says "ô tô số tự động" the picture shows a car, not the scooter of the previous scene.
${REALISM_GUIDE}
${looksBlock(job.id)}
${style ? "" : `Also give "style", in Vietnamese: one photographic look shared by every scene (camera, colour, grain — not the light or the hour, which each request names itself), e.g. "${REALISM_STYLE_VI}". Never an illustration or 3D-render style.\n`}Answer with exactly one \`\`\`json block:
{${style ? "" : '"style": "...", '}"cast": [{"id": "quat", "what": "..."}], "scenes": [{"scene": 1, "uses": ["quat"], "request": "..."}]}`);
}

/** An episode's pictures: the series' art style and its characters, not the photographic realism of an explainer. */
function episodeImagesPrompt(job: VideoJob, series: Series, outline: string, script: Script, want: { scene: number; previous?: string; note?: string }[], cast: CastItem[]): string {
  return `IMAGE REQUESTS: You are the art director of ${videoOf(job, series)}. An AI image generator will draw one frame per scene from your request.
Aspect ratio: ${ASPECT[job.format]}
Art style of the whole series (fixed, added to every request automatically): ${series.style}
--- Episode outline ---
${outline}
--- Scenes to draw ---
${want.map((w) => `${sceneBlock(script, w.scene)}\n  speakers: ${[...new Set(script.scenes[w.scene - 1].lines.map((l) => l.speaker))].join(", ")}${w.previous ? `\n  previous request: ${w.previous}` : ""}${w.note ? `\n  owner's note on the previous picture (must be done): ${w.note}` : ""}`).join("\n")}
--- Recurring subjects (reuse these ids and descriptions exactly; characters have a reference portrait) ---
${cast.length ? cast.map((c) => `${c.id}: ${c.what}`).join("\n") : "(none yet)"}
Continuity: every character or object that appears in more than one scene looks identical everywhere. Put the ids of the characters and recurring objects a frame shows in "uses"; add a new recurring object to "cast" with a short latin id and a fixed description in Vietnamese. Settings recur too: scenes in the same place keep the same place.
Each request is natural Vietnamese (the owner reviews these requests): the setting, who is in frame and what they are doing, pose and expression, camera angle and light. Every frame shows something happening that a clip can carry on (a character moving, wind, water, light changing). Do not describe the art style or the characters' looks beyond their ids — those come from the cast and the series style.
The frame shows the thing or moment THIS scene's lines are about, never the one from the scene before.
Each request is ONE single frame from one camera position. Describe only what IS in it, in positive terms — an image model draws the words it reads, so never list what to avoid. A machine or object is shown in its real shape with its parts where they really sit; a vehicle that is moving has its rider or driver in the frame.
People and hands that are not a listed character: healthy adults of about 25–40 with smooth, healthy skin unless the lines are about someone older or younger — state the age.
No readable text, numbers or letters anywhere in the frame.
Answer with exactly one \`\`\`json block:
{"cast": [{"id": "...", "what": "..."}], "scenes": [{"scene": 1, "uses": ["..."], "request": "..."}]}`;
}

/**
 * How many 10-second Muse clips a scene needs: a clip written as three timed
 * beats gives three windows to cut to, so one covers up to ~14 s of shots
 * (with crops of the picture in between) and each further clip ~12 s more,
 * at most 3.
 */
export function clipsNeeded(narrationSec: number): number {
  return narrationSec <= 14 ? 1 : Math.min(MAX_CLIPS, Math.ceil(narrationSec / 12));
}

export interface MotionPlan {
  scene: number;
  /** One request per clip. */
  motions: string[];
  /** Per clip: where a second camera stands, when that clip starts from its own picture instead of the approved one (never the first clip). */
  angles?: (string | undefined)[];
}

/** A viewpoint that reads as a new angle is a camera somewhere else, not the same frame moved a little. */
const ANGLE_RULE = `A scene with more than one clip may give its later clips their own picture: "angles" lists, per clip, null (the clip starts from the approved picture) or one Vietnamese sentence of 15–35 words saying where a second camera stands at the same moment and what fills its frame — "Máy đứng sát bên trái xe, ngang tầm tay lái: cận hai bàn tay trên tay lái và cần phanh, thấy một phần tay áo." The art model redraws the approved picture from there with the same people, clothes, objects, place and light, and that clip begins on the new picture, so its request describes the start as the new viewpoint shows it. The first entry is always null. Choose a viewpoint that is clearly another camera (close on the thing the narration names, a step back for the whole place, from the other side) and that shows only things the approved picture or its request already has; describe what is in the frame, nothing to avoid. Cutting between two real viewpoints looks like two cameras, where two moves over one picture look like one frame drifting two ways — so a scene with two or more clips usually has at least one angle.`;

export function motionRequestsPrompt(job: VideoJob, brief: string, script: Script, scenes: { scene: number; image: string; seconds: number; note?: string }[], angles = false): string {
  return `MOTION REQUESTS: The owner approved Muse's pictures for a Vietnamese video. Muse turns a picture into a clip of exactly ${CLIP_SEC} seconds (image → video; the length cannot be changed). The editor never plays a clip whole: it cuts each scene into shots of ${SHOT_SEC[job.format][0]}–${SHOT_SEC[job.format][1]} seconds, using the most natural moments of the clips between crops of the picture. A long scene gets several clips of the same picture, each a different camera move, so the editor can cut between angles.
Topic: ${job.topic}
--- Claude's research brief ---
${brief}
--- Scenes ---
${scenes
  .map((s) => {
    const min = clipsNeeded(s.seconds);
    const max = Math.min(MAX_CLIPS, min + 1);
    return `${sceneBlock(script, s.scene)}\n  picture request: ${s.image}${s.note ? `\n  the previous clips gave the AI away; the owner's note (must be done): ${s.note}` : ""}\n  narration length: ${s.seconds.toFixed(1)} s → ${min === max ? `${min} clip${min > 1 ? "s" : ""}` : `${min} or ${max} clips (one more only when the narration has a clear turn worth its own angle)`}`;
  })
  .join("\n")}

For each scene write "clips": one request per clip, in natural Vietnamese — one paragraph of 60–110 words that says, in this order:
1. the camera: one behaviour (see below);
2. the start: a few words of what the approved picture already shows (the subject and one landmark behind it), so the clip begins on it;
3. three timed beats that fill the whole clip, written with their seconds — "0–4 giây: … 4–7 giây: … 7–10 giây: …" — each ONE small action with its pace and direction, real things moving the way they do in life (a hand squeezes, steam rises, a person looks down). The beat the narration is about comes first; one beat may be the surroundings answering (a curtain stirs, water ripples, a leaf shifts). Muse follows the seconds, and the seconds a request leaves empty it fills in by itself — that is where a clip drifts and morphs. Each beat also gives the editor a window to cut to;
4. the last beat ends on a stated resting state ("…rồi dừng lại, tay đặt yên trên tay lái");
5. the lock line, written for this picture: what must stay, by name and not described again, each with what it must not do, and one landmark of the background — "Giữ đúng gương mặt, mũ và áo khoác; người lái ngồi nguyên trên yên, không quay mặt về ống kính, không đổi xe. Hộ lan đỏ trắng và vách núi giữ nguyên." What a request neither shows at the start nor locks, the model treats as free to change (a guardrail left out of the lock line changed colour halfway).
The beats and the lock line are never left out. ${MOTION_CAMERA} ${MOTION_PEOPLE} ${MOTION_LITERAL} A camera move alone is not enough: something in the picture itself must visibly move (steam, water, hands, people, leaves); if the picture has nothing that moves, add a natural action (a hand reaches in, steam starts to rise, a person walks past). ${MOTION_SIMPLE}
Muse is sent this line with every request, so write requests that fit it and do not repeat it: ${MOTION_REALISM}${angles ? `\n${ANGLE_RULE}` : ""}
Answer with exactly one \`\`\`json block:
{"scenes": [{"scene": 1, "clips": ["..."]${angles ? ', "angles": [null]' : ""}}]}`;
}

export function parseMotions(text: string, want: { scene: number; seconds: number }[]): MotionPlan[] {
  const o = extractJson(text) as any;
  const got: any[] = Array.isArray(o?.scenes) ? o.scenes : [];
  return want.map((w) => {
    const x = got.find((s) => Number(s?.scene) === w.scene);
    const raw: unknown[] = Array.isArray(x?.clips) ? x.clips : typeof x?.request === "string" ? [x.request] : [];
    const motions = raw.map((m) => (typeof m === "string" ? m.trim() : "")).filter(Boolean);
    const min = clipsNeeded(w.seconds);
    if (motions.length < min) throw new Error(`scene ${w.scene} needs ${min} clips in "clips", got ${motions.length}`);
    const kept = motions.slice(0, Math.min(MAX_CLIPS, min + 1));
    const said: unknown[] = Array.isArray(x?.angles) ? x.angles : [];
    const angles = kept.map((_, k) => (k > 0 && typeof said[k] === "string" && said[k].trim().length > 8 ? (said[k] as string).trim() : undefined));
    return { scene: w.scene, motions: kept, ...(angles.some(Boolean) ? { angles } : {}) };
  });
}

export async function imageRequests(job: VideoJob, brief: string, script: Script, want: { scene: number; previous?: string; note?: string }[], ctx: CollabCtx, style?: string, cast: CastItem[] = [], series?: Series) {
  const prompt = imageRequestsPrompt(job, brief, script, want, style, cast, series);
  const parse = (t: string) => parseRequests(t, want.map((w) => w.scene));
  // An explainer's requests are written by the model that looked the things up; when it cannot answer, Gemini's own conversation writes them.
  if (ctx.visual && !series) {
    ctx.log(`Gemini ${ctx.visualModel ?? ""} viết yêu cầu vẽ ảnh cho ${want.length} cảnh…`);
    try {
      let text = await ctx.visual(prompt);
      let value;
      try {
        value = parse(text);
      } catch (err) {
        text = await ctx.visual(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`);
        value = parse(text);
      }
      ctx.record({ stage: "images", who: "gemini", text });
      return value;
    } catch (err) {
      if (ctx.signal?.aborted || agyNeedsCeo(err)) throw err;
      ctx.log(`⚠ Gemini ${ctx.visualModel ?? ""} không viết được yêu cầu vẽ (${(err as Error).message.slice(0, 160)}) — Gemini ${ctx.geminiModel} viết thay.`);
    }
  }
  ctx.log(`Gemini viết yêu cầu vẽ ảnh cho ${want.length} cảnh…`);
  const { value, text } = await askJson(ctx, "gemini", prompt, job.topic, parse);
  ctx.record({ stage: "images", who: "gemini", text });
  return value;
}

export async function motionRequests(job: VideoJob, brief: string, script: Script, scenes: { scene: number; image: string; seconds: number; note?: string }[], ctx: CollabCtx, angles = false): Promise<MotionPlan[]> {
  ctx.log(`Gemini viết yêu cầu chuyển động cho ${scenes.length} cảnh (cảnh dài được nhiều clip nối tiếp)…`);
  const prompt = motionRequestsPrompt(job, brief, script, scenes, angles);
  const first = await askJson(ctx, "gemini", prompt, job.topic, (t) => parseMotions(t, scenes));
  ctx.record({ stage: "motion", who: "gemini", text: first.text });
  const issues = first.value.flatMap((p) => p.motions.flatMap((m, k) => motionIssues(m).map((x) => `scene ${p.scene}, clip ${k + 1}: ${x}`)));
  if (!issues.length || ctx.signal?.aborted) return first.value;
  // One more try for what a code check can see; a second answer that still has it is used as it is.
  ctx.log(`Yêu cầu chuyển động còn ${issues.length} chỗ chưa đạt (thiếu mốc giây hoặc dùng lối so sánh) — Gemini viết lại một lần…`);
  try {
    const fix = `${prompt}\n\n--- Your previous answer ---\n${first.text}\n--- What to fix in it (keep everything else) ---\n${issues.slice(0, 20).map((x) => `- ${x}`).join("\n")}`;
    const again = await askJson(ctx, "gemini", fix, job.topic, (t) => parseMotions(t, scenes));
    ctx.record({ stage: "motion", who: "gemini", text: again.text });
    return again.value;
  } catch (err) {
    if (ctx.signal?.aborted) throw err;
    return first.value;
  }
}

/** What Muse is sent for a picture: Gemini's request plus the fixed rules. */
/** refs = recurring subjects whose reference pictures are attached, in the order attached. */
/** `realism` = an explainer's photographic look; off for a series, which keeps its own art style. */
export const museImagePrompt = (request: string, style: string | undefined, format: VideoFormat, refs: CastItem[] = [], realism = true, editMode?: boolean) => {
  const isEdit = editMode ?? /bản sửa ảnh đính kèm thứ nhất/i.test(request);
  const refBlock = isEdit
    ? refs.length
      ? `Ảnh đính kèm thứ nhất là ảnh gốc cần sửa: giữ nguyên bố cục, góc máy, ánh sáng và mọi chi tiết không yêu cầu đổi; chỉ sửa đúng phần đã nêu ở trên. Các ảnh đính kèm từ thứ hai trở đi chỉ là ảnh tham chiếu ngoại hình của: ${refs.map((r) => r.what).join("; ")} — giữ đúng hình dạng, màu sắc và chi tiết của chúng theo ảnh tham chiếu.\n`
      : `Ảnh đính kèm là ảnh gốc cần sửa: giữ nguyên bố cục, góc máy, ánh sáng và mọi chi tiết không yêu cầu đổi; chỉ sửa đúng phần đã nêu ở trên.\n`
    : refs.length
      ? `Ảnh đính kèm là ảnh tham chiếu của: ${refs.map((r) => r.what).join("; ")}. Giữ đúng hình dạng, màu sắc, chi tiết và độ cũ của chúng như trong ảnh đính kèm; chỉ bố cục, góc máy và bối cảnh theo yêu cầu ở trên. Không chép nguyên ảnh đính kèm.\n`
      : "";
  return `Tạo đúng 1 ảnh, tỉ lệ ${ASPECT[format]}.\n${request}\n${style ? `Phong cách ảnh: ${style}.\n` : ""}${refBlock}${realism ? REALISM_AVOID : SINGLE_FRAME_VI}\n${AGE_RULE_VI}\n${NO_TEXT_VI} Không hỏi lại, tạo luôn.`;
};

/**
 * `face`: who the second attached picture is a portrait of. Measured
 * 02/12/2026: Muse keeps the portrait out of the clip and the face a person
 * turns towards the camera comes out as that person's.
 */
export const museClipPrompt = (request: string, format: VideoFormat, face?: string) =>
  face
    ? `Tạo 1 video ${CLIP_SEC} giây, tỉ lệ ${ASPECT[format]}. Ảnh đính kèm thứ nhất là khung hình đầu tiên của clip: giữ nguyên bố cục, màu và các vật trong ảnh đó. Ảnh đính kèm thứ hai chỉ là ảnh tham chiếu gương mặt của ${face}: gương mặt trong clip phải đúng như ảnh đó; ảnh thứ hai không xuất hiện trong clip.\nChuyển động: ${request}\n${MOTION_REALISM}\nClip im lặng, chỉ có hình của ảnh thứ nhất. Không hỏi lại, tạo luôn.`
    : `Tạo 1 video ${CLIP_SEC} giây, tỉ lệ ${ASPECT[format]}, từ ảnh đính kèm. Giữ nguyên bố cục, màu và các vật trong ảnh.\nChuyển động: ${request}\n${MOTION_REALISM}\nClip im lặng, chỉ có hình của ảnh đính kèm. Không hỏi lại, tạo luôn.`;

/** A clip request that turns a face: the moment a reference portrait earns its upload. */
export const turnsFace = (request: string) => /quay (đầu|mặt|lại|sang|người)|ngoảnh|ngoái|ngẩng (đầu|mặt|lên)|nhìn (về phía|sang|lên|thẳng vào) /i.test(request);

/** The second camera's picture of a scene: the approved picture (attached) seen from somewhere else. */
export const anglePicturePrompt = (angle: string, style: string | undefined, format: VideoFormat) =>
  `Tạo đúng 1 ảnh, tỉ lệ ${ASPECT[format]}.\nẢnh chụp cùng khoảnh khắc trong ảnh đính kèm, từ một vị trí máy khác: cùng người, cùng quần áo, cùng đồ vật, cùng nơi chốn, cùng ánh sáng và giờ trong ngày như ảnh đính kèm.\n${angle}\n${style ? `Phong cách ảnh: ${style}.\n` : ""}${SINGLE_FRAME_VI}\n${NO_TEXT_VI} Không hỏi lại, tạo luôn.`;

// ---------------- the cut: Claude ----------------

/** What the editor may put over a still shot of an explainer: the sharp, written part of the video. */
const MARK_FIELD = `
  A still shot may carry one "mark" — the editor's pointer at the thing the narration is naming: {"sec": 3.2, "source": "still", "zoom": 1, "mark": {"what": "má phanh trước", "kind": "ring", "label": "Má phanh", "say": "má phanh"}}.
    what: the one thing to point at, 2–8 Vietnamese words naming a part the approved picture visibly shows (take it from the scene's picture request; a vision model finds it in the picture, and a thing it cannot find gets no mark).
    kind: "ring" (an outline drawn around it — the default), "arrow" (an arrow to it: for a small part, or one of several alike), "loupe" (a round magnifier beside it showing it larger: for a detail too small to see at full frame).
    label: at most 3 Vietnamese words written next to it — its name, or a number with its unit that the narration says; "" for the outline alone.
    say: the words of this scene's narration, copied exactly, at which the mark appears; it must be said during this shot.
  A mark is what makes an explainer clear: the viewer sees which part is meant at the moment it is named, in sharp lines no generated clip can draw. Use one wherever the narration names a part, a place on the object or a detail the viewer has to find — in a video about how a thing works, most scenes without a clip have one, and a scene comparing two things marks each in its own shot. Never on a clip shot (the thing moves away from the mark), never on scene 1's first shot, never on a shot that is up while the scene's onScreenText card shows, and not for a whole object that already fills the frame. The code frames a marked shot on the thing, so its zoom and focus are yours only as a wish; give the shot at least 2.5 s.`;

const planFields = (marks: boolean) => `For each scene choose:
- shots: cut the scene into shots of ${SHOT_SEC.short[0]}–${SHOT_SEC.short[1]} s (vertical/square) or ${SHOT_SEC.long[0]}–${SHOT_SEC.long[1]} s (horizontal); their "sec" add up to the narration length. Put each cut on one of the scene's voice pauses, so the picture changes when a new phrase starts (the code moves a cut up to 0.6 s to the nearest pause anyway).
  Continuity inside the video: the same subject and setting stay the same through one experiment or example; do not change subject, setting and light all at once without a transition. Next to a clip window with strong motion, prefer a "punch" crop of the same subject over a plain cut to an unrelated still. An AI clip held long usually shows its drift, so short shots are the rule. The exception is "hold": true on a clip shot — one continuous action that is worth watching whole and stays clean all the way (up to ${HOLD_SEC} s; rate down to 0.7 only on the scene marked "key"). At most ${MAX_HOLDS} in a video. Two kinds:
  {"sec": 2.8, "source": "clip", "clip": 0, "from": 3.0, "rate": 1} — a window of the scene's clip #0 starting at second 3. A clip's request (listed with the clip above) says what happens in which seconds ("0–4 giây: … 4–7 giây: …"): each of those beats is a ready window — start a shot where a beat starts, and give the beat the narration is talking about to the words that say it. A clip listed without seconds: its first seconds are usually cleanest. A clip marked SECOND CAMERA shows the same moment from another position: cutting to it is a real change of angle, so use it where the narration turns to what that camera shows, and prefer it to one more crop. Skip warping or floating parts; never the same window twice; rate 0.9–1.15 (slow motion only on a held shot, as above).
  {"sec": 2.5, "source": "still", "zoom": 1.35, "focus": {"x": 40, "y": 30}} — the approved picture cropped (always the first camera's view): zoom 1 = the whole frame, up to 1.6 = a close-up around focus (percent from left/top, on the subject the narration names).
  Mix wide, medium and close like several cameras. "cut": "punch" on a shot makes a quick zoom-in cut onto a detail; "cut": "cut" a plain cut.${marks ? MARK_FIELD : ""}
- transition into this scene: "cut" (default — a straight cut; scene 1 is always "cut" so the first frame is a picture) or "zoom" (the new picture settles in from slightly closer; for diving into a detail or a clear turn of topic, at most a few times per video). There is no crossfade or slide: two pictures blended over each other look auto-edited.
- captionPosition: "bottom", or "top" when the subject${marks ? ", a marked thing" : ""} or the busy part of the picture is at the bottom.
- onScreenText: a small one-line card at the top of the frame, at most 5 Vietnamese words and ~28 characters (symbols like = → · do not count as words). It is optional and most scenes have "": a card on every scene reads as a template and pulls the eye off the picture. Use one only where the viewer gains from seeing it written — a number with its unit, a term they must remember, the video's main takeaway — typically two to four in a short video. Scene 1 may have one (shown from second 0) or none.
- textAt: seconds after the scene starts when onScreenText appears — when the narration says it (it stays ~3 s; keep the picture on one shot while it is up); scene 1: 0.
- emphasis: 0–2 words or short phrases copied exactly from the narration that the captions show in the accent colour — only a number with its unit or the key term, never more than one in a sentence.
- key: true on at most one scene — the one whose onScreenText states the video's main takeaway (usually where the answer to the opening question is said). Its card stays up longer (same place and size as the others). Give that scene a picture with movement, not a still object.
- ambience: the sound of the place this scene shows, as a short ENGLISH keyword of 1–3 plain words the sound library is searched with ("wind", "street traffic", "rain", "kitchen", "workshop", "sizzle"), or "" for a scene with no place (a diagram) — a silent picture under a voice is what makes a video feel generated. Consecutive scenes in one place keep the same ambience.
- sounds: 0–2 sounds of things that visibly happen in the picture, each {"at": seconds into the scene when it happens, "sound": ENGLISH keyword of 1–3 plain words ("brake squeal", "engine start", "pop", "whoosh", "water pour")}. Only what the picture shows making a sound, at the moment it shows it; never a sound for its own sake, never over the hook's first line. [] for none.
Pace: the picture changes with the narration's phrases, not ahead of them — a viewer reads the captions and needs the shot to last as long as the phrase. A new framing every ${SHOT_SEC.short[0]}–${SHOT_SEC.short[1]} seconds is enough.
And the thumbnail: the scene with the strongest picture, and at most 5 Vietnamese words that are not the title.
Answer with exactly one \`\`\`json block:
{"scenes": [{"scene": 1, "shots": [{"sec": 2.5, "source": "clip", "clip": 0, "from": 0, "rate": 1}, {"sec": 2.2, "source": "still", "zoom": 1.4, "focus": {"x": 50, "y": 40}, "cut": "punch"}], "transition": "cut", "captionPosition": "bottom", "onScreenText": "", "textAt": 0, "emphasis": [], "key": false, "ambience": "street traffic", "sounds": [{"at": 1.4, "sound": "brake squeal"}]}], "thumbnail": {"scene": 1, "text": "..."}}`;

export interface EditScene {
  seconds: number;
  /** Where the voice starts a new phrase (seconds into the scene): the natural places to cut. */
  breaks?: number[];
  /** The scene's clips: measured length, the camera move each was made with, stretches with text/logos. */
  clips: { sec: number; motion?: string; bad?: ClipFlag[]; still?: boolean; angle?: string }[];
  /** What the approved picture was asked to show: the editor names the things it marks from this. */
  picture?: string;
  /** Marks of the current plan the locator could not find in the picture. */
  unfound?: string[];
  /** When the scene's trigger word is said (seconds), and the pointer the script planned for it. */
  trigger?: { word: string; at?: number };
  callout?: { what: string; kind: string; label?: string };
}

const sceneLine = (script: Script, s: EditScene, i: number) =>
  `Scene ${i + 1}: narration ${s.seconds.toFixed(2)} s — "${script.scenes[i].lines.map((l) => l.text).join(" ")}"${s.breaks?.length ? `\n  voice pauses (cut here): ${s.breaks.map((b) => b.toFixed(1)).join(", ")} s` : ""}${s.clips.map((c, k) => `\n  clip #${k}: ${c.sec.toFixed(1)} s${c.angle ? ` — SECOND CAMERA (its own picture: ${c.angle})` : ""}${c.motion ? ` — ${c.motion}` : ""}${c.still ? "\n    ALMOST NO MOTION: use at most one short window of it; build the rest from crops of the picture at clearly different framings" : ""}${(c.bad ?? []).map((b) => `\n    NEVER USE ${b.from.toFixed(1)}–${b.to.toFixed(1)} s: ${b.note}`).join("")}`).join("")}${s.picture ? `\n  the approved picture shows: ${s.picture.slice(0, 700)}` : ""}${s.trigger ? `\n  trigger word "${s.trigger.word}"${s.trigger.at !== undefined ? ` said at ${s.trigger.at.toFixed(1)} s` : ""}: the thing it names is on screen by then — cut to it just before, never away from it at that moment` : ""}${s.callout ? `\n  the script's pointer: ${s.callout.kind} on "${s.callout.what}"${s.callout.label ? `, label "${s.callout.label}"` : ""} — put it as a "mark" on the still shot that is up when the trigger word is said (the code adds it there if you leave it out)` : ""}${!s.clips.length ? "\n  NO CLIP: this scene is a still object, shown as the picture alone — cut it from crops at clearly different framings and point at what the narration names" : ""}${s.unfound?.length ? `\n  NOT FOUND in the picture, so not drawn (name a part that is visible, or leave the mark out): ${s.unfound.map((u) => `"${u}"`).join(", ")}` : ""}${script.scenes[i].onScreenText ? `\n  writer's on-screen text: ${script.scenes[i].onScreenText}` : ""}`;

export function editPlanPrompt(job: VideoJob, script: Script, scenes: EditScene[], notes: string[] = []): string {
  return withLanguage(job, `EDIT PLAN: You are the editor who finishes a Vietnamese explainer video. You have, per scene: the narration (already recorded, its length fixed), the approved picture, and the clips Muse made from it (measured lengths and camera moves below). You cut each scene into short shots of clip windows and picture crops.
Title: ${script.title}
Format: ${ASPECT[job.format]}
${job.referenceBrief ? `${referenceBlock(job.referenceBrief, "edit")}\n` : ""}
--- Scenes ---
${scenes.map((s, i) => sceneLine(script, s, i)).join("\n")}
${notes.length ? `\n--- The owner's notes on the cut (every one must be done) ---\n${notes.map((n) => `- ${n}`).join("\n")}\n` : ""}
${planFields(!job.seriesId)}`);
}

/**
 * The on-screen takeaway, kept short without breaking it: only words with
 * letters or digits count toward the limit (=, →, · are free), and a cut
 * falls between words with no dangling symbol left at the end. The limits
 * are one word above what the prompts ask for (5 words, ~28 characters): a
 * card that is slightly over is better shown whole than chopped.
 */
export function takeawayText(raw: string, maxWords = 6, maxChars = 32): string {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let words = 0;
  for (const t of tokens) {
    const isWord = /[\p{L}\p{N}]/u.test(t);
    if (isWord && words === maxWords) break;
    if ([...out, t].join(" ").length > maxChars) break;
    out.push(t);
    if (isWord) words++;
  }
  return out.join(" ").replace(/[\s=→·:,;–—-]+$/u, "").trim();
}

type PlanScene = EditPlan["scenes"][number];
/** "fade" and "slide" blended two pictures over each other; an answer that still asks for one gets a cut. */
const TRANSITIONS = ["cut", "zoom"] as const;

/** Validates Claude's plan: shots made playable (lengths, windows, crops), only real words emphasised. */
/** A sound keyword as the library is searched with: a few plain English words, or nothing. */
const soundWord = (v: unknown) => (typeof v === "string" && !/[^\x00-\x7f]/.test(v) ? v.toLowerCase().replace(/[^a-z\s-]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 3).join(" ") : "");

function soundsOf(x: any, sec: number): { ambience?: string; sounds?: { at: number; sound: string }[] } {
  const ambience = soundWord(x?.ambience);
  const sounds = (Array.isArray(x?.sounds) ? x.sounds : [])
    .map((s: any) => ({ at: Math.round(Math.min(Math.max(0, sec - 0.3), Math.max(0, Number(s?.at) || 0)) * 10) / 10, sound: soundWord(s?.sound) }))
    .filter((s: { sound: string }) => s.sound)
    .slice(0, 2);
  return { ...(ambience ? { ambience } : {}), ...(sounds.length ? { sounds } : {}) };
}

export function parseEditPlan(
  text: string,
  scenes: { seconds: number; breaks?: number[]; clips?: (number | { sec: number; bad?: ClipFlag[] })[]; words?: string }[],
  fallbackThumb: string,
  format: VideoFormat = "short",
): EditPlan {
  const o = extractJson(text) as any;
  const list: any[] = Array.isArray(o?.scenes) ? o.scenes : [];
  if (list.length < scenes.length) throw new Error(`"scenes" needs ${scenes.length} entries, got ${list.length}`);
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  // Match each scene by explicit scene number first; only fall back positionally to unnumbered entries.
  const used = new Set<any>();
  const matched = scenes.map((_, i) => {
    const byNum = list.find((s) => Number(s?.scene) === i + 1);
    if (byNum) {
      used.add(byNum);
      return byNum;
    }
    const pos = list[i];
    if (pos && !used.has(pos) && (pos.scene === undefined || pos.scene === null)) {
      used.add(pos);
      return pos;
    }
    throw new Error(`missing scene ${i + 1}`);
  });
  // Deduplicate key: true (one main takeaway only) before enforcing MAX_HOLDS and slow-motion rules.
  let seenKey = false;
  const prepared = matched.map((x) => {
    const ost = typeof x?.onScreenText === "string" ? takeawayText(x.onScreenText) : "";
    let isKey = Boolean(ost && x?.key === true);
    if (isKey) {
      if (seenKey) isKey = false;
      else seenKey = true;
    }
    return { x, ost, isKey };
  });
  let holds = 0;
  const out = scenes.map(({ seconds: sec, breaks, clips = [CLIP_SEC], words = "" }, i): PlanScene => {
    const { x, ost, isKey } = prepared[i];
    const rawShots = Array.isArray(x?.shots)
      ? x.shots.map((s: any) => {
          if (s?.hold !== true || s?.source !== "clip") return s;
          const copy = { ...s };
          if (++holds > MAX_HOLDS) copy.hold = false;
          // Slow motion belongs to the main takeaway only.
          else if (!isKey && Number(copy.rate) < 0.9) copy.rate = 0.9;
          return copy;
        })
      : [];
    const lens = clips.map((c) => (typeof c === "number" ? { sec: c } : c));
    const shots = rawShots.length ? normalizeShots(rawShots, sec, lens, { format, breaks }) : autoShots({ audio: "", image: "", durationSec: sec, captions: [], clips: lens.map((c, k) => ({ file: String(k), ...c })) }, format);
    const transition = TRANSITIONS.includes(x?.transition) && i > 0 ? (x.transition as PlanScene["transition"]) : "cut";
    const lower = words.toLowerCase();
    // Only words the narration really says can be highlighted.
    const emphasis = (Array.isArray(x?.emphasis) ? x.emphasis : [])
      .filter((w: unknown): w is string => typeof w === "string" && w.trim().length > 0 && lower.includes(w.trim().toLowerCase()))
      .map((w: string) => w.trim())
      .slice(0, 2);
    return {
      shots,
      transition,
      captionPosition: x?.captionPosition === "top" ? "top" : "bottom",
      onScreenText: ost || undefined,
      textAt: ost ? (i === 0 ? 0 : Math.round(Math.min(Math.max(0, sec - 1.5), Math.max(0, num(x?.textAt, 0.3))) * 10) / 10) : undefined,
      emphasis: emphasis.length ? emphasis : undefined,
      key: isKey ? true : undefined,
      ...soundsOf(x, sec),
    };
  });
  const t = o?.thumbnail ?? {};
  const scene = Math.min(scenes.length, Math.max(1, Math.round(num(t.scene, 1))));
  const thumbText = typeof t.text === "string" && t.text.trim() ? t.text.trim().split(/\s+/).slice(0, 5).join(" ") : fallbackThumb;
  return { scenes: out, thumbnail: { scene, text: thumbText } };
}

const planInput = (script: Script, scenes: EditScene[]) =>
  scenes.map((s, i) => ({ seconds: s.seconds, breaks: s.breaks, clips: s.clips.map((c) => ({ sec: c.sec, bad: c.bad })), words: script.scenes[i].lines.map((l) => l.text).join(" ") }));

export async function editPlan(job: VideoJob, script: Script, scenes: EditScene[], ctx: CollabCtx): Promise<EditPlan> {
  ctx.log("Claude đang lên kế hoạch dựng (chia đoạn quay, khung cắt, chuyển cảnh, chữ nhấn)…");
  const { value, text } = await askJson(ctx, "claude", editPlanPrompt(job, script, scenes, (job as { collab?: CollabState }).collab?.editNotes), job.topic, (t) => parseEditPlan(t, planInput(script, scenes), script.thumbnailText, job.format));
  ctx.record({ stage: "edit", who: "claude", text });
  return value;
}

// ---------------- the look: Claude watches frames of the render ----------------

export function editReviewPrompt(job: VideoJob, script: Script, scenes: EditScene[], plan: EditPlan, frames: { scene: number; at: number; path: string; label?: string }[], round: number, previous: string[] = []): string {
  return withLanguage(job, `EDIT REVIEW: You planned the cut of this Vietnamese explainer video and it has been rendered (round ${round}). Look at the frames below — open every image file with the Read tool before you judge — and fix what looks wrong on screen.
Title: ${script.title}
Format: ${ASPECT[job.format]}
--- Scenes ---
${scenes.map((s, i) => sceneLine(script, s, i)).join("\n")}
--- Your current plan ---
${JSON.stringify(plan)}
${previous.length ? `--- What you changed in earlier rounds, and why ---\n${previous.join("\n\n")}\nThose problems are solved: never undo these changes or bring back a clip window you removed. If something you removed looked better than its replacement, pick a different window or crop instead.\n` : ""}
--- Frames of the render: pairs just before and just after cuts, and the middle of other scenes ---
${frames.map((f) => `${f.label ?? `Scene ${f.scene} at ${f.at.toFixed(1)} s`}: ${f.path}`).join("\n")}

Judge each before/after pair as one cut: a harsh jump in brightness or colour, a prop or subject that changes for no reason (another fan, another hand), the setting and the light changing at once, strong motion cut to an unrelated still. Fix it with a different clip window or crop of the same subject, or a "punch" instead of a plain cut (scene changes are straight cuts; there is no crossfade).
Check each frame: anything that looks AI-generated (warped hands or faces, melting objects, floating motion) — replace that clip window with another moment or a crop of the picture; captions or the on-screen text covering a face or the subject (move the caption, change focus); a crop cutting off the subject; a mark (outline, arrow or magnifier) that sits on the wrong thing, covers the thing it names or runs into the captions — rename what it points at, change its kind or remove it; text hard to read on its background; shots that hold too long; transitions that jar against the narration; a weak thumbnail choice.
Change only what you can see is wrong; keep everything else exactly as it is.

${planFields(!job.seriesId)}

If nothing needs changing, answer only the line VERDICT: APPROVE.
Otherwise answer the full corrected plan as one \`\`\`json block, then a short Vietnamese list of what you changed and why, and the last line VERDICT: REVISE.`);
}

/** What a review says it changed: the text after its JSON block, without the verdict line. */
export function reviewChanges(text: string): string {
  const fence = text.lastIndexOf("```");
  let after = "";
  if (fence !== -1) {
    after = text.slice(fence + 3);
  } else {
    const close = text.lastIndexOf("}");
    if (close !== -1) after = text.slice(close + 1);
  }
  return after.replace(/(?:\*{1,2})?VERDICT(?:\*{1,2})?:\s*(?:\*{1,2})?\w+(?:\*{1,2})?\s*$/i, "").trim().slice(0, 1500);
}

/** Claude looks at frames of the render (Read tool) and answers the plan again, or approves it. */
export async function reviewEdit(
  job: VideoJob,
  script: Script,
  scenes: EditScene[],
  plan: EditPlan,
  frames: { scene: number; at: number; path: string; label?: string }[],
  round: number,
  ctx: CollabCtx,
  cwd: string,
  previous: string[] = [],
): Promise<{ plan?: EditPlan; changes: string }> {
  ctx.log(`Claude xem ${frames.length} khung hình của bản dựng (vòng ${round})…`);
  const prompt = editReviewPrompt(job, script, scenes, plan, frames, round, previous);
  // The one call with a tool: Claude has to open the frames. A turn per image plus room to answer.
  const opts = { tools: "Read", maxTurns: frames.length + 6, cwd };
  let text = await ask(ctx, "claude", prompt, job.topic, opts);
  ctx.record({ stage: "review", who: "claude", text });
  if (approved(text)) return { changes: "" };
  try {
    return { plan: parseEditPlan(text, planInput(script, scenes), plan.thumbnail.text, job.format), changes: reviewChanges(text) };
  } catch (err) {
    text = await ask(ctx, "claude", `${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again: the full corrected plan as one \`\`\`json block and VERDICT: REVISE, or only VERDICT: APPROVE.`, job.topic, opts);
    ctx.record({ stage: "review", who: "claude", text });
    return approved(text) ? { changes: "" } : { plan: parseEditPlan(text, planInput(script, scenes), plan.thumbnail.text, job.format), changes: reviewChanges(text) };
  }
}
