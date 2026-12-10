import { randomBytes } from "node:crypto";
import { copyFile, readFile } from "node:fs/promises";
import { UserError } from "../../orchestrator/scheduler.js";
import { writeFileAtomic } from "../../store/atomicWrite.js";
import { LESSON_STAGES, type LessonRef, type LessonStage } from "./lessonBlock.js";
import { extractJson } from "./script.js";
import type { FilmIssue } from "./styledFilm.js";

export interface VideoLesson {
  id: string;
  stage: LessonStage;
  text: string;
  status: "pending" | "accepted" | "dismissed";
  by: "ai" | "ceo" | "seed";
  createdAt: string;
  decidedAt?: string;
  /** The videos whose problems led to it, first one first; their count is "seen N times". */
  sources: { jobId: string; title: string }[];
  /** A short quote of the problems it was written from (≤ 200 characters). */
  evidence?: string;
}
export const LESSON_LIMITS = { textChars: 300, perStage: 8, stageChars: 1500 } as const;

const squash = (t: string) => t.replace(/\s+/g, " ").trim();

export class VideoLessons {
  private lessons: VideoLesson[] = [];
  private seededAt: string | undefined;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now,
  ) {}

  async init(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      await this.backup(err);
      this.lessons = [];
      return;
    }
    try {
      const data = JSON.parse(raw) as { lessons?: VideoLesson[]; seededAt?: string };
      this.lessons = (Array.isArray(data.lessons) ? data.lessons : []).filter((l) => l && typeof l.id === "string" && (LESSON_STAGES as readonly string[]).includes(l.stage) && typeof l.text === "string" && l.text.trim());
      this.seededAt = data.seededAt;
    } catch (err) {
      await this.backup(err);
      this.lessons = [];
    }
  }

  private async backup(err: unknown): Promise<void> {
    const to = `${this.file}.corrupt-${this.now()}`;
    await copyFile(this.file, to).catch(() => undefined);
    console.warn(`video lessons: cannot read ${this.file} (${(err as Error).message}); copied to ${to}, starting empty`);
  }

  private save(): Promise<void> {
    const run = this.chain.then(() => writeFileAtomic(this.file, JSON.stringify({ lessons: this.lessons, ...(this.seededAt ? { seededAt: this.seededAt } : {}) }, null, 2)));
    this.chain = run.catch(() => undefined);
    return run;
  }

  list(): VideoLesson[] {
    return this.lessons.map((l) => ({ ...l, sources: [...l.sources] })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private clean(text: string, stage: string): string {
    if (!(LESSON_STAGES as readonly string[]).includes(stage)) throw new UserError("Chặng bài học không hợp lệ.");
    const t = squash(text);
    if (t.length < 10) throw new UserError("Bài học quá ngắn.");
    return t.slice(0, LESSON_LIMITS.textChars);
  }

  private newId(): string {
    for (;;) {
      const id = `vl-${randomBytes(4).toString("hex")}`;
      if (!this.lessons.some((l) => l.id === id)) return id;
    }
  }

  async add(o: { stage: LessonStage; text: string; status?: VideoLesson["status"]; by: VideoLesson["by"]; sources?: VideoLesson["sources"]; evidence?: string }): Promise<VideoLesson> {
    const text = this.clean(o.text, o.stage);
    const at = new Date(this.now()).toISOString();
    const status = o.status ?? "pending";
    const lesson: VideoLesson = { id: this.newId(), stage: o.stage, text, status, by: o.by, createdAt: at, sources: o.sources ? [...o.sources] : [], ...(status === "accepted" ? { decidedAt: at } : {}), ...(o.evidence ? { evidence: o.evidence.slice(0, 200) } : {}) };
    this.lessons.push(lesson);
    await this.save();
    return { ...lesson };
  }

  async decide(id: string, decision: "accept" | "dismiss" | "remove", edit?: { text?: string; stage?: LessonStage }): Promise<void> {
    const l = this.lessons.find((x) => x.id === id);
    if (!l) throw new UserError("Không tìm thấy bài học.");
    const at = new Date(this.now()).toISOString();
    if (decision === "remove") this.lessons = this.lessons.filter((x) => x !== l);
    else if (decision === "dismiss") {
      l.status = "dismissed";
      l.decidedAt = at;
    } else {
      const stage = edit?.stage ?? l.stage;
      l.text = this.clean(edit?.text ?? l.text, stage);
      l.stage = stage;
      if (l.status !== "accepted") {
        l.status = "accepted";
        l.decidedAt = at;
      }
    }
    await this.save();
  }

  async merge(id: string, source: { jobId: string; title: string }): Promise<boolean> {
    const l = this.lessons.find((x) => x.id === id);
    if (!l || l.status === "dismissed") return false;
    if (!l.sources.some((s) => s.jobId === source.jobId)) {
      l.sources.push(source);
      await this.save();
    }
    return true;
  }

  /** The accepted lessons of a stage, newest decision first, within the caps; one that would overflow the total is skipped and the next is tried. */
  forPrompt(stage: LessonStage): LessonRef[] {
    const out: LessonRef[] = [];
    let chars = 0;
    const accepted = this.lessons.filter((l) => l.status === "accepted" && l.stage === stage).sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
    for (const l of accepted) {
      if (out.length >= LESSON_LIMITS.perStage) break;
      if (chars + l.text.length > LESSON_LIMITS.stageChars) continue;
      chars += l.text.length;
      out.push({ id: l.id, text: l.text });
    }
    return out;
  }

  counts(): { pending: number; accepted: number } {
    return { pending: this.lessons.filter((l) => l.status === "pending").length, accepted: this.lessons.filter((l) => l.status === "accepted").length };
  }

  async seed(items: { stage: LessonStage; text: string; evidence: string; sources: VideoLesson["sources"] }[]): Promise<number> {
    if (this.seededAt) return 0;
    this.seededAt = new Date(this.now()).toISOString();
    for (const it of items) {
      const text = this.clean(it.text, it.stage);
      this.lessons.push({ id: this.newId(), stage: it.stage, text, status: "pending", by: "seed", createdAt: this.seededAt, sources: [...it.sources], evidence: it.evidence.slice(0, 200) });
    }
    await this.save();
    return items.length;
  }
}

const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n) : t);

/** The prompt asking Claude what, if anything, the problems found in one film teach the films after it. */
export function lessonProposalPrompt(o: {
  title: string;
  styleName: string;
  rounds: { issues: FilmIssue[]; answer: string }[];
  ownerNotes: string[];
  scriptIssues: string[];
  scriptNotApproved: boolean;
  existing: VideoLesson[];
}): string {
  const rounds = o.rounds
    .map((r, i) => `Vòng xem ${i + 1}:\n${r.issues.map((x, k) => `${k + 1}. ${x.source === "check" ? "[máy đo] " : ""}Cảnh ${x.scene}, giây ${x.at} — ${x.problem} → ${x.fix}`).join("\n") || "(không có ghi chú)"}\nNgười dựng trả lời:\n${r.answer.slice(-1500)}`)
    .join("\n\n");
  const existing = o.existing.map((l) => `${l.id} · ${l.stage} · ${l.status} · ${l.text}`).join("\n");
  return `VIDEO LESSON: rút bài học cho các phim sau từ những lỗi gặp ở phim "${o.title}" (phong cách ${o.styleName}).

Có hai chặng nhận bài học:
- "script": người viết và duyệt kịch bản.
- "build": Claude dựng và sửa phim bằng code.

${rounds || "(phim này không có vòng xem nào)"}
${o.ownerNotes.length ? `\nGóp ý của CEO:\n${o.ownerNotes.map((n) => `- ${n}`).join("\n")}\n` : ""}${o.scriptIssues.length ? `\nCảnh báo kịch bản:\n${o.scriptIssues.map((n) => `- ${n}`).join("\n")}\n` : ""}${o.scriptNotApproved ? "\nClaude chưa duyệt kịch bản sau các vòng góp ý.\n" : ""}
Các bài học đang có (cả đã chấp nhận, đang chờ và đã bỏ):
${existing || "(chưa có)"}

Yêu cầu:
1. Chỉ rút từ lỗi gặp từ 2 lần trong phim này, lỗi trùng một bài đang có, hoặc góp ý của CEO. Lỗi gặp một lần ở một cảnh thì bỏ.
2. Mỗi bài là một quy tắc chung cho các phim sau: tiếng Việt, 1–2 câu, tối đa ${LESSON_LIMITS.textChars} ký tự, bắt đầu bằng động từ hoặc "Khi …" hoặc "Ở phong cách …". Nói việc cần làm, không kể lại lỗi. Không nhắc tên phim, số cảnh, số giây, tên người hay đội. Bài chỉ đúng với một kiểu phong cách thì tự nói ra trong câu.
3. Bài học không được trái luật cố định của prompt kịch bản và prompt dựng (ví dụ luật lấy hơi: câu liệt kê từ ba vế thì mỗi vế ngắn, ngăn bằng dấu phẩy). Trái thì không viết.
4. Bỏ qua lỗi môi trường (agy, Muse, iPhone, mạng, hết giờ, mất đăng nhập).
5. Máy đo đã tự bắt các lỗi sau ở mọi phim: chữ (kể cả dòng nguồn và dòng ghi ảnh) ngoài vùng an toàn, đè chữ khác hoặc bị phụ đề đè; khung đen; độ to; tiếng động dưới giọng; đuôi phim; cả khung đứng yên khi giọng đọc; số từ của kịch bản. Chỉ viết bài học cho các lỗi này khi nó dạy **cách tránh từ đầu**.
6. Trùng ý một bài đang có (kể cả bài đã bỏ) thì không viết lại; ghi \`same_as\` là id bài đó.
7. Tối đa 3 bài. Không có gì đáng rút thì trả \`"lessons": []\`.

Trả lời đúng một khối \`\`\`json:
\`\`\`json
{"lessons": [{"stage": "build", "text": "…", "evidence": "trích ngắn lỗi đã gặp, tối đa 200 ký tự", "same_as": null}]}
\`\`\``;
}

export interface LessonProposal { stage: LessonStage; text: string; evidence: string; same_as: string | null }

/** Reads Claude's answer; throws (so askJson asks again) when it is not the object asked for. */
export function parseLessonProposal(text: string, existingIds: Set<string>): LessonProposal[] {
  const data = extractJson(text) as { lessons?: unknown } | null;
  if (!data || !Array.isArray(data.lessons)) throw new Error('Thiếu mảng "lessons".');
  const out: LessonProposal[] = [];
  for (const raw of data.lessons as Record<string, unknown>[]) {
    if (!raw || typeof raw !== "object" || !(LESSON_STAGES as readonly string[]).includes(raw.stage as string) || typeof raw.text !== "string") continue;
    const t = squash(raw.text.replace(/\*\*/g, "").replace(/^\s*[-•·]\s*/, ""));
    if (t.length < 15) continue;
    const same = typeof raw.same_as === "string" && existingIds.has(raw.same_as) ? raw.same_as : null;
    out.push({ stage: raw.stage as LessonStage, text: clip(t, LESSON_LIMITS.textChars), evidence: clip(typeof raw.evidence === "string" ? squash(raw.evidence) : "", 200), same_as: same });
    if (out.length === 3) break;
  }
  return out;
}
