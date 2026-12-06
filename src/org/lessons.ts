import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { writeFileAtomic } from "../store/atomicWrite.js";
import type { TaskRecord } from "../types.js";

/**
 * Lessons a role picks up over time. When a task ships after being sent back
 * (review rejections, CEO revisions), its feedback becomes a *pending* lesson
 * for the task's role; the CEO edits it into a general rule and accepts it,
 * or dismisses it. Accepted lessons are added to that role's playbook
 * guidance on every later task. Stored in data/lessons.json — runtime data,
 * next to the tasks — while playbooks/*.md stay the curated standard.
 */
export interface Lesson {
  id: string;
  slotId: string;
  text: string;
  status: "pending" | "accepted" | "dismissed";
  createdAt: string;
  decidedAt?: string;
  source?: { taskId: string; title: string };
  /** Where in the pipeline the feedback it came from was given (the last entry's step); absent on older lessons and on CEO send-backs. */
  stage?: "architecture" | "implementation" | "review";
  /** The raw feedback the proposal was written from, kept when `text` is an AI summary of it. */
  original?: string;
}

/** Turns a task's raw review feedback into one short general rule; returns undefined when it cannot. */
export type LessonSummarizer = (prompt: string, task: TaskRecord) => Promise<string | undefined>;

const MAX_SUMMARY_CHARS = 600;
const FEEDBACK_CHARS_FOR_SUMMARY = 700;

/** Starts with "LESSON:" so the mock agent can recognise the call (like REVIEW:/PLAN:). */
export function buildLessonPrompt(task: TaskRecord): string {
  const log = task.feedbackLog ?? [];
  const lines = log.slice(-3).map((f) => `- [${f.by}] ${f.text.replace(/\s+/g, " ").slice(0, FEEDBACK_CHARS_FOR_SUMMARY)}`);
  return [
    "LESSON: Viết một bài học cho nhân sự AI từ phản hồi bên dưới.",
    `Task «${task.context.title}» phải sửa ${log.length} lần trước khi được duyệt. Phản hồi gần nhất (có thể bằng tiếng Anh, có thể bị cắt):`,
    ...lines,
    "",
    "Yêu cầu: trả lời BẰNG TIẾNG VIỆT, đúng 1–2 câu, là một QUY TẮC CHUNG áp dụng được cho các task sau",
    "(không kể lại task này, không nhắc tên file hay tên task). Bắt đầu bằng động từ hoặc \"Khi …\".",
    "Không dùng markdown, không tiêu đề, không giải thích thêm. Chỉ trả về nội dung bài học.",
    "NGOẠI LỆ: nếu phản hồi từ chối chỉ vì hệ thống không đưa đủ bằng chứng cho người duyệt (log bị cắt, thiếu kết quả test), hoặc vì thiếu file/đầu vào mà con người phải cung cấp — tức là không phải lỗi thiết kế hay lỗi code của vị trí này — thì trả về đúng một từ: SKIP_LESSON",
  ].join("\n");
}

/** Plain one-line text out of a model reply: no code fences, bullets or bold markers. */
export function cleanSummary(reply: string): string {
  return reply
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/\*\*|__/g, "")
    .replace(/^\s*(?:[-*•]|\d+[.)]|bài học:)\s*/gim, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SUMMARY_CHARS);
}

/** Lessons per role carried into prompts (most recent first), so guidance stays short. */
export const MAX_LESSONS_IN_PROMPT = 12;
const MAX_CANDIDATE_CHARS = 1200;
/** What one lesson may add to a prompt, and all of a role's lessons together. */
const MAX_LESSON_PROMPT_CHARS = 500;
const MAX_LESSONS_PROMPT_BUDGET = 3000;
const MAX_LESSON_STORED_CHARS = 2000;
/** Dismissed lessons only exist so a proposal is not made twice; they are dropped after this long. */
const DISMISSED_KEEP_MS = 30 * 24 * 3600 * 1000;

const file = () => path.resolve(process.cwd(), "data/lessons.json");

let chain: Promise<unknown> = Promise.resolve();
/** Serializes read-modify-write cycles on the lessons file. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => {});
  return next;
}

export async function loadLessons(): Promise<Lesson[]> {
  try {
    const parsed = JSON.parse(await readFile(file(), "utf8"));
    return Array.isArray(parsed?.lessons) ? parsed.lessons : [];
  } catch {
    return [];
  }
}

async function save(lessons: Lesson[]): Promise<void> {
  await mkdir(path.dirname(file()), { recursive: true });
  await writeFileAtomic(file(), JSON.stringify({ lessons }, null, 2));
}

async function update(fn: (lessons: Lesson[]) => Lesson | undefined): Promise<Lesson | undefined> {
  return locked(async () => {
    const lessons = await loadLessons();
    const changed = fn(lessons);
    const cutoff = Date.now() - DISMISSED_KEEP_MS;
    const kept = lessons.filter((l) => l.status !== "dismissed" || Date.parse(l.decidedAt ?? l.createdAt) > cutoff);
    await save(kept);
    return changed;
  });
}

export async function acceptedLessons(slotId: string): Promise<string[]> {
  const out: string[] = [];
  let budget = MAX_LESSONS_PROMPT_BUDGET;
  const recent = (await loadLessons())
    .filter((l) => l.slotId === slotId && l.status === "accepted")
    .sort((a, b) => (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt))
    .slice(0, MAX_LESSONS_IN_PROMPT);
  for (const l of recent) {
    const text = l.text.length > MAX_LESSON_PROMPT_CHARS ? `${l.text.slice(0, MAX_LESSON_PROMPT_CHARS)}…` : l.text;
    if (text.length > budget) break; // newest first: older ones are the ones to drop
    budget -= text.length;
    out.push(text);
  }
  return out;
}

export function addLesson(slotId: string, text: string, status: Lesson["status"] = "accepted", source?: Lesson["source"]): Promise<Lesson | undefined> {
  const clean = text.trim().slice(0, MAX_LESSON_STORED_CHARS);
  if (!clean) throw new Error("Bài học trống.");
  const now = new Date().toISOString();
  return update((lessons) => {
    const lesson: Lesson = { id: randomUUID(), slotId, text: clean, status, createdAt: now, decidedAt: status === "pending" ? undefined : now, source };
    lessons.push(lesson);
    return lesson;
  });
}

export function decideLesson(id: string, decision: "accept" | "dismiss" | "remove", text?: string): Promise<Lesson | undefined> {
  return update((lessons) => {
    const i = lessons.findIndex((l) => l.id === id);
    if (i === -1) throw new Error("Không tìm thấy bài học.");
    if (decision === "remove") return lessons.splice(i, 1)[0];
    const l = lessons[i];
    l.status = decision === "accept" ? "accepted" : "dismissed";
    if (decision === "accept" && text?.trim()) l.text = text.trim().slice(0, MAX_LESSON_STORED_CHARS);
    l.decidedAt = new Date().toISOString();
    return l;
  });
}

/**
 * A shipped task that needed corrections proposes what its role should take
 * away from them — pending until the CEO turns it into a general rule.
 * Nothing is proposed for a task that went through cleanly.
 */
const STAGE_OF_FEEDBACK: Record<string, Lesson["stage"]> = { architecture: "architecture", review: "review", role_check: "implementation" };
const SKIP_LESSON_RE = /^\W*SKIP_LESSON\b/i;

export async function proposeLessonFrom(task: TaskRecord, summarize?: LessonSummarizer): Promise<Lesson | undefined> {
  const log = task.feedbackLog ?? [];
  if (!task.slotId || !log.length) return undefined;
  const rounds = log.length;
  const lines = log.slice(-3).map((f) => `- [${f.by}] ${f.text.replace(/\s+/g, " ").slice(0, 360)}`);
  const raw = `Task «${task.context.title}» phải sửa ${rounds} lần trước khi được duyệt. Phản hồi chính:\n${lines.join("\n")}`.slice(0, MAX_CANDIDATE_CHARS);
  let text = raw;
  let summarized = false;
  // Skip the AI call when this task already has a pending proposal; the locked check below is still the real guard.
  if (summarize && !(await loadLessons()).some((l) => l.source?.taskId === task.id && l.status === "pending")) {
    try {
      const reply = (await summarize(buildLessonPrompt(task), task)) ?? "";
      // The rejection was the environment's fault (missing evidence, missing human input): nothing for this role to learn.
      if (SKIP_LESSON_RE.test(reply.trim())) return undefined;
      const rule = cleanSummary(reply);
      if (rule.length >= 15) {
        text = rule;
        summarized = true;
      }
    } catch {
      // The raw feedback is still a usable proposal.
    }
  }
  const slotId = task.slotId;
  const stage = STAGE_OF_FEEDBACK[log[log.length - 1].kind];
  const now = new Date().toISOString();
  // The duplicate check lives inside the locked update: two shipments of one task at once would both pass it outside.
  return update((lessons) => {
    if (lessons.some((l) => l.source?.taskId === task.id && l.status === "pending")) return undefined;
    const lesson: Lesson = { id: randomUUID(), slotId, text, status: "pending", createdAt: now, source: { taskId: task.id, title: task.context.title }, ...(stage ? { stage } : {}), ...(summarized ? { original: raw } : {}) };
    lessons.push(lesson);
    return lesson;
  });
}
