import type { CallRecord } from "../agents/limited.js";
import type { StageRun, TaskRecord } from "../types.js";

/**
 * The AI conversation of a plan, for the "Hội thoại AI" view and its
 * download: every call (what the agent was sent and what it answered),
 * task by task, cut into segments by the pipeline stage it was made in.
 */

export const SEGMENT_LABEL: Record<string, string> = {
  planning: "Lập kế hoạch",
  ideation: "Ý tưởng",
  checkpoint_idea: "Chờ duyệt ý tưởng",
  architecture: "Thiết kế",
  architecture_review: "Thẩm định thiết kế",
  implementation: "Viết code",
  verification: "Kiểm tra",
  review_gemini: "Gemini review",
  review_claude: "Claude review",
  checkpoint_final: "Chờ duyệt cuối",
  done: "Xong",
  rejected: "Bị trả về",
  other: "Khác",
};

export const ENGINE_NAME: Record<string, string> = { claude: "Claude", gemini: "Gemini", muse: "Muse", workspace: "Thư mục dự án" };

/** The call as the drawer shows it: `stage` is the pipeline step it fell in by time (the call's own recorded stage is not used here). */
export interface ConversationCall extends Omit<CallRecord, "stage"> {
  stage: string;
  /** Set when the text was left out of a list view: how long it is. */
  promptChars?: number;
  outputChars?: number;
}

export interface ConversationSegment {
  stage: string;
  label: string;
  /** 1 for the first time the task is in this stage, 2 after a retry or a revision, … */
  round: number;
  calls: ConversationCall[];
}

export interface ConversationThread {
  id: string;
  title: string;
  slotId?: string;
  stage?: string;
  segments: ConversationSegment[];
  calls: number;
  lastAt?: string;
}

/** The stage a call was made in: the last stage run that had started by then. */
export function stageAt(runs: StageRun[] | undefined, at: string, fallback = "other"): string {
  let stage = fallback;
  for (const r of runs ?? []) if (r.startedAt <= at) stage = r.stage;
  return stage;
}

/** Consecutive calls of one stage form a segment; coming back to a stage starts a new round. */
export function segmentsOf(calls: CallRecord[], runs: StageRun[] | undefined, fallback?: string): ConversationSegment[] {
  const out: ConversationSegment[] = [];
  const rounds = new Map<string, number>();
  for (const c of [...calls].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const stage = stageAt(runs, c.startedAt, fallback);
    let seg = out[out.length - 1];
    if (!seg || seg.stage !== stage) {
      const round = (rounds.get(stage) ?? 0) + 1;
      rounds.set(stage, round);
      seg = { stage, label: SEGMENT_LABEL[stage] ?? stage, round, calls: [] };
      out.push(seg);
    }
    seg.calls.push({ ...c, stage });
  }
  return out;
}

export function threadOf(id: string, title: string, calls: CallRecord[], task?: Pick<TaskRecord, "runs" | "slotId" | "stage">, fallback?: string): ConversationThread {
  const segments = segmentsOf(calls, task?.runs, fallback);
  const all = segments.flatMap((s) => s.calls);
  return { id, title, slotId: task?.slotId, stage: task?.stage, segments, calls: all.length, lastAt: all[all.length - 1]?.endedAt };
}

/** A code fence longer than any run of backticks in the text, so prompts that contain code never break it. */
function fence(text: string): string {
  // A loop, not Math.max(...spread): a very large text has too many matches to pass as arguments.
  let longest = 0;
  for (const m of text.matchAll(/`+/g)) if (m[0].length > longest) longest = m[0].length;
  return "`".repeat(Math.max(3, longest + 1));
}

const time = (iso: string) => new Date(iso).toLocaleString("vi-VN", { hour12: false });
const secs = (a: string, b: string) => `${Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000))} giây`;

function callMarkdown(c: ConversationCall): string {
  const head = `#### ${ENGINE_NAME[c.engine] ?? c.engine} · ${time(c.startedAt)} · ${secs(c.startedAt, c.endedAt)}${c.verdict ? ` · kết luận: ${c.verdict}` : ""}`;
  const p = fence(c.prompt);
  const o = fence(c.output);
  return [head, "", "**Gửi đi:**", "", `${p}text`, c.prompt, p, "", "**Trả lời:**", "", `${o}text`, c.output || "(trống)", o, c.error ? `\n**Lỗi:** ${c.error}` : ""].join("\n");
}

/** The whole conversation (or one task, or one segment of it) as Markdown. */
export function conversationMarkdown(title: string, threads: ConversationThread[], only?: { stage?: string; round?: number }): string {
  const parts = [`# Hội thoại AI — ${title}`, "", `Xuất lúc ${time(new Date().toISOString())}.`, ""];
  for (const t of threads) {
    const segs = t.segments.filter((s) => (!only?.stage || s.stage === only.stage) && (!only?.round || s.round === only.round));
    if (!segs.length) continue;
    parts.push(`## ${t.title}${t.slotId ? ` (${t.slotId})` : ""}`, "");
    for (const s of segs) {
      parts.push(`### Phân đoạn: ${s.label}${s.round > 1 ? ` (lần ${s.round})` : ""}`, "");
      for (const c of s.calls) parts.push(callMarkdown(c), "");
    }
  }
  return parts.join("\n");
}
