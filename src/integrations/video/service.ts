import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { access, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Agent, ClaudeQuota, Usage } from "../../types.js";
import { onQuota } from "../../agents/claudeQuota.js";
import type { MuseAgent } from "../../agents/muse.js";
import { MORE_MOTION, REALISM_STYLE, REALISM_STYLE_VI, sanitizePrompt } from "./realism.js";
import { autoShots, clipsOf, normalizeShots, speechBreaks } from "./shots.js";
import type { MusicProvider } from "./music.js";
import type { GeminiWebImages } from "./geminiWeb.js";
import { CLIP_SEC, editPlan, imageRequests, motionRequests, museClipPrompt, museImagePrompt, researchDebate, reviewScript, reviewEdit, scriptDebate, type CollabCtx, type CollabState, type EditPlan, type EditScene } from "./collab.js";
import { STILL_SCORE, createClipTools, type ClipTools } from "./clipTools.js";
import { UserError } from "../../orchestrator/scheduler.js";
import { writeFileAtomic } from "../../store/atomicWrite.js";
import { captionChunks, concatPcm, encodeWav, parseWav, voicedRange, wavDurationSec, whooshWav, type Pcm } from "./media.js";
import type { ImageProvider, TtsProvider, Voice } from "./providers.js";
import type { Publisher } from "./publish.js";
import type { Renderer } from "./render.js";
import { lumreelsContent, lumreelsDuration, lumreelsSceneContent, narrationMatch, type LumreelsClient, type LumreelsTemplate } from "./lumreels.js";
import { spawn } from "node:child_process";
import { SCENE_KINDS, parsePolish, polishPrompt, scriptLint, biblePrompt, mockWriter, outlinePrompt, parseBible, parseScript, researchPrompt, scriptPrompt, spokenWords } from "./script.js";
import { estimates, FLOW } from "./eta.js";
import { keyPointsBlock, mergeSeo, mockSeo, parseSeo, publishText, rightsChecks, seoPrompt, type SeoPart } from "./seo.js";
import { applyFx, cleanFx, NO_FX, isPlain, type VoiceFx } from "./voiceFx.js";
import { MAX_SOURCES, fetchSources, linksIn, parseAudience, parseHook } from "./brief.js";
import type { TextCheck, TextVerdict } from "./textCheck.js";
import type { ImageFix } from "./imageFix.js";
import { parseBreakdown, referenceBrief, type ReaVideo } from "./aiLook.js";
import { renderHyperframesScene } from "./hyperframes.js";
import { loadPromptLibrary, type PromptLibrary } from "./promptLibrary.js";
import { buildStyledFilm, listStyles, type FilmStyle } from "./styledFilm.js";
import type { Character, ClaudeUsage, ClipFlag, Niche, RenderInput, SceneAsset, Script, Series, VideoDuration, VideoFormat, VideoJob, VideoStage } from "./types.js";

/**
 * The Auto Video tab. One job at a time moves through
 *   researching → writing → script_review (CEO) → producing → rendering
 *   → final_review (CEO) → publishing → published
 * and stops at the two CEO gates. Nothing is uploaded without the CEO
 * pressing "Đăng" on a video they have watched.
 *
 * Files: data/video/{jobs,series}.json, data/video/jobs/<id>/ (audio,
 * images, final.mp4, thumbnail.png), data/video/series/<id>/ (portraits).
 * Generated files are named by a hash of what produced them, so a retry or a
 * rewrite reuses every image that didn't change instead of paying for it again.
 */

/** mixed = the picture source follows each scene's kind (FLUX, Openverse, LumReels, Muse). */
export type ImageSource = "ai" | "stock" | "mixed";

const geminiSessionOf = (jobId: string) => `video-${jobId}`;

export interface VideoDeps {
  dataDir?: string;
  /** null = the mock writer (no Gemini/Claude configured). */
  gemini: Agent | null;
  /** AI collab pictures from gemini.google.com (the strong model's plan); Muse draws when it fails. */
  geminiWeb?: GeminiWebImages;
  /** Tries per picture on gemini.google.com before Muse draws it (default 5). */
  geminiWebAttempts?: number;
  /** Minutes gemini.google.com is skipped once a picture failed every try, so the other scenes don't each go through them. */
  geminiWebPauseMin?: number;
  /** Seconds before the next try; grows with each failure (default 10, 20, 30…). */
  geminiWebRetrySec?: number;
  /** Deletes the Antigravity conversation Gemini kept for a video (AI collab), once the video needs it no more. */
  endGeminiSession?: (session: string) => Promise<void>;
  claude: Agent | null;
  tts: TtsProvider;
  images: { ai?: ImageProvider; stock?: ImageProvider };
  renderer: Renderer;
  publisher: Publisher;
  defaultVoice: string;
  explainerStyle?: string;
  defaultPrivacy?: "public" | "unlisted" | "private";
  /** Motion-graphics explainers through a local LumReels server (optional). */
  lumreels?: LumreelsClient;
  lumreelsModel?: string;
  /** For the thumbnail of a LumReels video; unset = "ffmpeg" on PATH. */
  ffmpeg?: string;
  /** The collab engine: Muse draws and animates (the same pool the company uses: one browser per profile). */
  muse?: MuseAgent;
  collab?: {
    claudeModel: string;
    geminiModel: string;
    rounds: number;
    /** Rounds of Claude looking at frames of the render and fixing the cut; 0 = off. */
    reviewRounds?: number;
    /** false when Claude cannot open image files (API provider): the frame review is skipped. */
    claudeSeesImages?: boolean;
  };
  /** ffmpeg/ffprobe work on clips; default from `ffmpeg`. */
  clipTools?: ClipTools;
  /** Licensed background music the CEO put there; default data/video/music. */
  musicDir?: string;
  /** Music made per video: ACE-Step composes, Openverse (CC0) is the fallback. */
  music?: { ai?: MusicProvider; stock?: MusicProvider };
  /** Reads AI pictures for stray text/numbers before the render (Gemini vision); unset = no check. */
  textCheck?: TextCheck;
  /** LaMa paints out the text the check found; Real-ESRGAN sharpens pictures too small for a close crop. */
  imageFix?: ImageFix;
  /** rea-video: how the finished render gives the AI away, and the breakdown of a reference video. */
  reaVideo?: ReaVideo;
  /** HyperFrames for compare/process scenes (repo clone for docs and blocks, the CLI, Claude's model for it). */
  hyperframes?: { repo: string; bin: string; model?: string };
  /** awesome-opus5-5-videos clone: its prompts go to Claude when it writes a scene or a film as code. */
  promptLibraryDir?: string;
  /** Lemo-Opuscar clone (with its core installed): films in code-made styles, built by Claude. */
  styledFilm?: { lib: string; model?: string };
  /** For reading the links in the CEO's reference material. */
  fetch?: typeof fetch;
}

export interface LumreelsRef {
  templateId: string;
  templateName: string;
  model: string;
  jobId?: string;
  /** Hash of what the LumReels job was made from: a rewritten script starts a new one. */
  contentHash?: string;
}

export type JobWithSource = VideoJob & {
  imageSource: ImageSource;
  failedStage?: VideoStage;
  /** Explainer narrator; empty = default. */
  voice?: string;
  /** "lumreels" = motion graphics by LumReels; "collab" = Claude, Gemini and Muse together (collab.ts). */
  engine?: "slides" | "lumreels" | "collab" | "styled";
  /** The Lemo-Opuscar style of a styled film. */
  styled?: { slug: string; name: string };
  lumreels?: LumreelsRef;
  collab?: CollabState;
  /** A retry of chosen scenes (0-based): the other failed scenes stay failed. */
  retryOnly?: number[];
  /** What the SEO stage does: "thumb" = only draw the thumbnail again (the CEO edited its text); a part = rewrite only that part. */
  seoMode?: "thumb" | SeoPart;
  /** Where the SEO stage returns to when the CEO asked for it after publishing. */
  seoBack?: "final_review" | "published";
  /** The picture a thumbnail is drawn on when the video has no scene pictures (LumReels). */
  thumbFrame?: string;
  /** Compare/process scenes as HyperFrames motion graphics (mixed sources and the collab engine). */
  sceneGraphics?: "hyperframes";
  /** mixed sources: the LumReels style for compare/process scenes (unset = Remotion draws the diagram). */
  sceneLumreels?: { templateId: string; templateName: string; model: string };
  /** mixed sources: per scene index, the LumReels or Muse media made for it, by a key of what made it. */
  sceneMedia?: Record<string, { key: string; lumreelsJobId?: string; image?: string; clip?: string }>;
  /** Text-check verdicts by image file name, so a picture is checked once. */
  checkedImages?: Record<string, TextVerdict>;
  /** Pictures the CEO kept although the check flagged them. */
  approvedImages?: string[];
  /** CEO's redraw notes per scene index (slides engine); n makes each redraw a new picture. */
  imageRedo?: Record<string, { note: string; n: number }>;
};

const AUTO_STAGES: VideoStage[] = ["researching", "writing", "producing", "animating", "editing", "rendering", "polishing", "seo", "publishing"];
const MAX_STAGE_LOG = 60;
/** Music sits well under the voice (Remotion volume, 0–1). */
const MUSIC_VOLUME = 0.1;
const MUSIC_RE = /\.(mp3|m4a|wav|aac|ogg)$/i;
/** Background mood when the writer gave none. */
const MOOD: Record<"general" | "student" | "expert", string> = {
  general: "warm and curious, soft piano, light acoustic guitar, gentle pulse",
  student: "bright and upbeat, plucked strings, light percussion, steady groove",
  expert: "focused and minimal, soft synth pads, subtle electronic pulse",
};
const PREVIEW_TEXT = "Xin chào, đây là giọng đọc thử. Tốc độ và cao độ này sẽ dùng cho mọi video đọc bằng giọng này.";
const MAX_DEBATE = 60;
const MAX_PROGRESS = 200;
const LINE_GAP_SEC = 0.3;
/** The breath before a key line, and after a question. */
const BEAT_GAP_SEC = 0.55;
/** A key line is read this much slower. */
const KEY_LINE_SPEED = 0.95;
const SCENE_TAIL_SEC = 0.45;
const FILE_RE = /^[\w.-]+\.(png|jpg|jpeg|webp|wav|mp4)$/;

const now = () => new Date().toISOString();
/**
 * A scheduled publish time from the form, checked: YouTube wants it at least
 * a few minutes ahead, Facebook between 10 minutes and 30 days ahead.
 */
export function scheduleTime(raw: string | undefined, facebook: boolean, at = Date.now()): string | undefined {
  if (!raw?.trim()) return undefined;
  const t = new Date(raw).getTime();
  if (!Number.isFinite(t)) throw new UserError("Giờ hẹn đăng không hợp lệ.");
  if (t < at + 15 * 60_000) throw new UserError("Giờ hẹn đăng phải sau bây giờ ít nhất 15 phút.");
  if (facebook && t > at + 30 * 86_400_000) throw new UserError("Facebook chỉ hẹn được trong vòng 30 ngày.");
  if (t > at + 180 * 86_400_000) throw new UserError("Chỉ hẹn được trong vòng 6 tháng.");
  return new Date(t).toISOString();
}

/**
 * How long each stage really took, from the stage log: work stages and the
 * time the video waited for you are kept apart. The stage still running is
 * counted up to now.
 */
export function stageTimes(log: { stage: VideoStage; at: string }[] | undefined, nowMs = Date.now()): { stage: VideoStage; sec: number; wait: boolean; running?: boolean }[] {
  const out = new Map<VideoStage, { stage: VideoStage; sec: number; wait: boolean; running?: boolean }>();
  const list = log ?? [];
  list.forEach((e, i) => {
    const end = i + 1 < list.length ? new Date(list[i + 1].at).getTime() : nowMs;
    const last = i + 1 === list.length;
    if (last && ["published", "stopped", "failed", "paused"].includes(e.stage)) return;
    const wait = e.stage.endsWith("_review");
    const row = out.get(e.stage) ?? { stage: e.stage, sec: 0, wait };
    row.sec += Math.max(0, (end - new Date(e.at).getTime()) / 1000);
    if (last) row.running = true;
    out.set(e.stage, row);
  });
  return [...out.values()].filter((r) => !["failed", "paused", "stopped"].includes(r.stage)).map((r) => ({ ...r, sec: Math.round(r.sec) }));
}

/** Adds one Claude answer to the video's totals and to its stage's. */
export function addClaudeUsage(job: VideoJob, stage: VideoStage, u: Usage): void {
  const add = (t: { calls: number; inputTokens: number; outputTokens: number; costUsd: number }) => {
    t.calls += 1;
    t.inputTokens += u.inputTokens || 0;
    t.outputTokens += u.outputTokens || 0;
    t.costUsd = Math.round((t.costUsd + (u.costUsd ?? 0)) * 1e6) / 1e6;
  };
  const zero = () => ({ calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
  const total = (job.claudeUsage ??= { ...zero(), byStage: {} });
  add(total);
  add((total.byStage[stage] ??= zero()));
  const w = u.quota?.sevenDay;
  if (!w) return;
  if (!total.week) total.week = { start: w.utilization, last: w.utilization, resetsAt: w.resetsAt, carried: 0 };
  else if (w.resetsAt !== total.week.resetsAt && w.utilization < total.week.last) {
    // A new week began during the video: keep what it had used of the old one.
    Object.assign(total.week, { carried: total.week.carried + total.week.last - total.week.start, start: 0, last: w.utilization, resetsAt: w.resetsAt });
  } else Object.assign(total.week, { last: Math.max(total.week.last, w.utilization), resetsAt: w.resetsAt });
}

/** Share of the weekly Claude limit a video used (0–1), or undefined before any reading. */
export const weekShare = (u?: ClaudeUsage) => (u?.week ? Math.max(0, u.week.carried + u.week.last - u.week.start) : undefined);

const hash = (...parts: string[]) => createHash("sha1").update(parts.join("\u0000")).digest("hex").slice(0, 12);
const exists = (p: string) => access(p).then(() => true, () => false);

export class VideoService extends EventEmitter {
  readonly dataDir: string;
  private jobs: JobWithSource[] = [];
  private series: Series[] = [];
  private queue: string[] = [];
  private running: { id: string; abort: AbortController } | null = null;
  private busySeries = new Set<string>();
  /** Tracks in the music folder, as of the last look (refreshed on init and when the tab asks). */
  private musicCache: { name: string; license?: string }[] = [];
  /** Speed and pitch per voice name; absent = as spoken. */
  private voiceFx: Record<string, VoiceFx> = {};

  /** The job whose stage is running, so every Claude call made inside it is counted on that video. */
  private readonly usageScope = new AsyncLocalStorage<VideoJob>();

  constructor(private readonly deps: VideoDeps) {
    super();
    this.dataDir = deps.dataDir ?? path.resolve(process.cwd(), "data", "video");
    if (deps.claude) this.deps = { ...deps, claude: this.metered(deps.claude) };
  }

  /** Claude, counting each answer's tokens on the video being made (calls outside a video's stages are not counted). */
  private metered(agent: Agent): Agent {
    const send: Agent["send"] = async (...args) => {
      const res = await agent.send(...args);
      const job = this.usageScope.getStore();
      if (job && res.usage) addClaudeUsage(job, job.stage, res.usage);
      return res;
    };
    return Object.assign(Object.create(agent), { send });
  }

  // ---------------- storage ----------------

  async init(): Promise<void> {
    this.jobs = await this.readJson("jobs.json", []);
    this.series = await this.readJson("series.json", []);
    this.voiceFx = await this.readJson("voice-settings.json", {});
    this.claudeQuota = await this.readJson<ClaudeQuota | undefined>("claude-quota.json", undefined);
    if (this.deps.promptLibraryDir) this.library = await loadPromptLibrary(this.deps.promptLibraryDir, this.dataDir).catch(() => undefined);
    this.stopQuota = onQuota((q) => {
      this.claudeQuota = q;
      this.emit("change");
      // One write at a time: parallel company calls can report in the same millisecond.
      this.quotaWrite = this.quotaWrite.then(() => writeFileAtomic(path.join(this.dataDir, "claude-quota.json"), JSON.stringify(q, null, 2))).catch(() => {});
    });
    await mkdir(this.musicDir(), { recursive: true }).catch(() => {});
    this.musicCache = await this.musicTracks();
    for (const j of this.jobs) {
      if (AUTO_STAGES.includes(j.stage)) Object.assign(j, { failedStage: j.stage, stage: "failed", error: "Dashboard đã dừng khi video này đang xử lý. Bấm Chạy lại để tiếp tục từ bước đó." });
    }
  }

  private async readJson<T>(name: string, fallback: T): Promise<T> {
    try {
      return JSON.parse(await readFile(path.join(this.dataDir, name), "utf8"));
    } catch {
      return fallback;
    }
  }

  private saving: Promise<void> = Promise.resolve();

  /** Saves one after another: the worker and a dashboard request can save at the same moment, and two writes would share a temp file name. */
  /** awesome-opus5-5-videos, written to data/video/prompt-library.md for Claude to search. */
  private library?: PromptLibrary;
  /** The account's Claude limits as last read on any call (company or video); kept across restarts. */
  private claudeQuota: ClaudeQuota | undefined;
  private stopQuota?: () => void;
  private quotaWrite: Promise<void> = Promise.resolve();

  private save(): Promise<void> {
    const next = this.saving.then(async () => {
      await mkdir(this.dataDir, { recursive: true });
      await writeFileAtomic(path.join(this.dataDir, "jobs.json"), JSON.stringify(this.jobs, null, 2));
      await writeFileAtomic(path.join(this.dataDir, "series.json"), JSON.stringify(this.series, null, 2));
      await writeFileAtomic(path.join(this.dataDir, "voice-settings.json"), JSON.stringify(this.voiceFx, null, 2));
      this.emit("change");
    });
    this.saving = next.catch(() => {});
    return next;
  }

  jobDir(id: string): string {
    return path.join(this.dataDir, "jobs", id);
  }

  private seriesDir(id: string): string {
    return path.join(this.dataDir, "series", id);
  }

  /** Absolute path of a job or series file the dashboard may serve; undefined for anything else. */
  filePath(kind: "job" | "series", id: string, name: string): string | undefined {
    if (!FILE_RE.test(name) || !/^[\w-]+$/.test(id)) return undefined;
    const known = kind === "job" ? this.jobs.some((j) => j.id === id) : this.series.some((s) => s.id === id);
    return known ? path.join(kind === "job" ? this.jobDir(id) : this.seriesDir(id), name) : undefined;
  }

  // ---------------- reference videos and the AI-look check (rea-video) ----------------

  private refsDir(): string {
    return path.join(this.dataDir, "refs");
  }

  /** Keeps an uploaded reference video under its content hash; the same file uploaded twice is one reference. */
  async addReference(data: Buffer, ext: string): Promise<{ id: string }> {
    const e = ext.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!["mp4", "mov", "webm", "m4v", "mkv"].includes(e)) throw new UserError("Video mẫu phải là mp4, mov, webm, m4v hoặc mkv.");
    if (data.length < 10_000) throw new UserError("File video mẫu trống hoặc hỏng.");
    const id = `${createHash("sha1").update(data).digest("hex").slice(0, 16)}.${e}`;
    await mkdir(this.refsDir(), { recursive: true });
    const file = path.join(this.refsDir(), id);
    if (!(await exists(file))) await writeFile(file, data);
    return { id };
  }

  private async referenceFile(id: string): Promise<string | undefined> {
    if (!/^[a-f0-9]{16}\.[a-z0-9]+$/.test(id)) return undefined;
    const file = path.join(this.refsDir(), id);
    return (await exists(file)) ? file : undefined;
  }

  /** The reference video broken down once (kept beside it), trimmed for the prompts. */
  private async referenceBreakdown(job: JobWithSource, signal: AbortSignal): Promise<string> {
    const file = await this.referenceFile(job.reference!);
    if (!file) throw new Error("file video mẫu đã bị xoá");
    const out = `${file}.breakdown`;
    if (!(await exists(path.join(out, "VIDEO.md")))) {
      this.log(job, "rea-video mổ xẻ video mẫu (nhịp cắt, cấu trúc, phụ đề, âm thanh) — khoảng 1–3 phút…");
      await this.deps.reaVideo!.decompose(file, out, { signal });
    }
    const brief = await referenceBrief(out);
    this.log(job, "Đã có bản mổ xẻ video mẫu: kịch bản và kế hoạch dựng sẽ theo nhịp của nó.");
    return brief;
  }

  /**
   * rea-video looks at the finished render beside the queue (about a minute
   * and a half): which shots give the AI away and why. It never blocks the
   * video; the result shows on the review screen when ready.
   */
  private async aiLookCheck(job: JobWithSource): Promise<void> {
    const rea = this.deps.reaVideo;
    if (!rea || !job.output || job.aiLookRunning) return;
    const dir = this.jobDir(job.id);
    const out = path.join(dir, "ai-look");
    job.aiLookRunning = true;
    job.aiLookError = undefined;
    this.emit("change");
    try {
      await rm(out, { recursive: true, force: true });
      await rea.decompose(path.join(dir, job.output), out);
      const starts: number[] = [];
      let at = 0;
      for (const a of job.scenes ?? []) {
        starts.push(at);
        at += a.durationSec;
      }
      const b = JSON.parse(await readFile(path.join(out, "breakdown.json"), "utf8"));
      job.aiLook = { ...parseBreakdown(b, starts), at: now(), report: (await exists(path.join(out, "report.html"))) ? "ai-look/report.html" : undefined };
      const worst = job.aiLook.shots.filter((s) => s.ai >= 0.75).length;
      this.log(job, `rea-video xem bản dựng: ${worst ? `${worst} đoạn lộ AI rõ (≥ 75 %)` : "không đoạn nào lộ AI rõ"}${job.aiLook.common.length ? `; dấu hiệu chung: ${job.aiLook.common[0]}` : ""}.`);
    } catch (e) {
      job.aiLookError = (e as Error).message;
      this.log(job, `⚠ rea-video không xem được bản dựng: ${job.aiLookError}`);
    } finally {
      job.aiLookRunning = false;
      await this.save();
    }
  }

  /** A file of the AI-look report (report.html and its pictures), never outside that folder. */
  aiLookFile(id: string, rel: string): string | undefined {
    if (!/^[\w-]+$/.test(id) || !this.jobs.some((j) => j.id === id)) return undefined;
    const root = path.join(this.jobDir(id), "ai-look");
    const file = path.resolve(root, rel);
    return file.startsWith(root + path.sep) ? file : undefined;
  }

  // ---------------- snapshot ----------------

  snapshot() {
    return {
      config: {
        writer: this.deps.claude && this.deps.gemini ? "real" : "mock",
        tts: this.deps.tts.kind,
        images: { ai: this.deps.images.ai?.kind ?? null, stock: this.deps.images.stock?.kind ?? null },
        youtube: this.deps.publisher.youtubeReady,
        facebook: this.deps.publisher.facebookReady,
        defaultPrivacy: this.deps.defaultPrivacy ?? "private",
        defaultVoice: this.deps.defaultVoice,
        lumreels: Boolean(this.deps.lumreels),
        collab: this.collabReady(),
        hyperframes: this.hyperframesReady(),
        styled: this.styledReady(),
        reaVideo: Boolean(this.deps.reaVideo),
        imageFix: Boolean(this.deps.imageFix),
        promptLibrary: this.library?.count ?? 0,
        collabModels: this.deps.collab ? { claude: this.deps.collab.claudeModel, gemini: this.deps.collab.geminiModel } : null,
        music: this.musicCache,
        musicSources: { ai: Boolean(this.deps.music?.ai), stock: Boolean(this.deps.music?.stock) },
        musicDir: this.musicDir(),
      },
      running: this.running?.id ?? null,
      queued: [...this.queue],
      eta: estimates(this.jobs, this.running?.id ?? null, this.queue, { parallel: this.deps.muse?.parallel, seo: this.publishReady() }),
      voiceFx: this.voiceFx,
      claudeQuota: this.claudeQuota ?? null,
      series: this.series,
      busySeries: [...this.busySeries],
      jobs: this.jobs.slice(0, 100).map((j) => ({
        ...j,
        progress: j.progress.slice(-40),
        stageLog: undefined,
        stageTimes: stageTimes(j.stageLog),
        words: j.script ? spokenWords(j.script) : 0,
        flow: this.flowOf(j),
      })),
    };
  }

  /** The steps this video goes through: SEO only when it will run, the picture review of the slides engine only when it stopped there. */
  private flowOf(j: JobWithSource): VideoStage[] {
    const flow = FLOW[j.engine ?? "slides"].filter((st) => st !== "seo" || j.seo || j.stage === "seo" || this.publishReady());
    if (!flow.includes("image_review") && (j.stage === "image_review" || j.imageChecks?.some((c) => !c.ok))) flow.splice(flow.indexOf("producing") + 1, 0, "image_review");
    return flow;
  }

  private publishReady(): boolean {
    return this.deps.publisher.youtubeReady || this.deps.publisher.facebookReady;
  }

  voices(): Promise<Voice[]> {
    return this.deps.tts.voices();
  }

  /** A cloned voice from a 3–8 s clip of someone who agreed to it — usually the owner's own voice. */
  async addVoice(name: string, clip: Buffer, ext: string): Promise<void> {
    const tts = this.deps.tts;
    if (!tts.addVoice) throw new UserError("Chỉ VieNeu-TTS nhái được giọng (VIDEO_TTS=vieneu).");
    const clean = name.trim().normalize("NFC"); // VieNeu checks names with Python's \w, which rejects combining marks
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M}_ .-]{0,63}$/u.test(clean)) throw new UserError("Tên giọng: 1–64 chữ, số, dấu cách, '.', '-' hoặc '_'.");
    if (!["wav", "mp3", "m4a", "flac", "ogg"].includes(ext)) throw new UserError("File ghi âm phải là wav, mp3, m4a, flac hoặc ogg.");
    if (clip.length < 20_000) throw new UserError("File ghi âm quá ngắn — cần 3–8 giây nói rõ.");
    const existing = await tts.voices().catch(() => [] as Voice[]);
    if (existing.some((v) => v.name === clean && v.label !== "Giọng nhái")) throw new UserError(`"${clean}" trùng tên một giọng có sẵn.`);
    await tts.addVoice(clean, clip, ext);
    this.emit("change");
  }

  /** Deletes a cloned voice; refused while a series or an unfinished video still reads with it. */
  async removeVoice(name: string): Promise<void> {
    const tts = this.deps.tts;
    if (!tts.removeVoice || !tts.clipPath) throw new UserError("Chỉ VieNeu-TTS có giọng nhái.");
    if (!(await tts.clipPath(name))) throw new UserError("Chỉ xoá được giọng nhái bạn đã thêm, không xoá giọng có sẵn.");
    const series = this.series.filter((s) => s.narratorVoice === name || s.characters.some((c) => c.voice === name));
    if (series.length) throw new UserError(`Phim "${series.map((s) => s.title).join('", "')}" còn dùng giọng này — đổi giọng trong phim trước.`);
    const busy = this.jobs.filter((j) => j.voice === name && !["published", "stopped", "final_review"].includes(j.stage));
    if (busy.length) throw new UserError(`${busy.length} video chưa xong còn dùng giọng này — dừng hoặc làm xong chúng trước.`);
    await tts.removeVoice(name);
    delete this.voiceFx[name];
    await this.save();
  }

  /** Speed and pitch applied to every line read with this voice from now on (lines already read keep theirs). */
  async setVoiceFx(name: string, raw: { speed?: unknown; pitch?: unknown; expr?: unknown }): Promise<VoiceFx> {
    const voice = name.trim() || this.deps.defaultVoice;
    let fx: VoiceFx;
    try {
      fx = cleanFx(raw);
    } catch (e) {
      throw new UserError((e as Error).message);
    }
    if (isPlain(fx) && fx.expr === undefined) delete this.voiceFx[voice];
    else this.voiceFx[voice] = fx;
    await this.save();
    return fx;
  }

  private fxFor(voice: string): VoiceFx {
    return this.voiceFx[voice] ?? NO_FX;
  }

  /** A short sample read with the voice and its current speed and pitch; cached per setting. */
  async previewVoice(name: string): Promise<string> {
    const voice = name.trim() || this.deps.defaultVoice;
    const fx = this.fxFor(voice);
    const dir = path.join(this.dataDir, "previews");
    const file = path.join(dir, `preview-${hash(this.deps.tts.kind, voice, String(fx.speed), String(fx.pitch), String(fx.expr ?? ""))}.wav`);
    if (!(await exists(file))) {
      await mkdir(dir, { recursive: true });
      await this.deps.tts.synthesize(PREVIEW_TEXT, voice, file, { temperature: fx.expr });
      await applyFx(file, fx, this.deps.ffmpeg);
    }
    return file;
  }

  async voiceClip(name: string): Promise<string> {
    const p = await this.deps.tts.clipPath?.(name);
    if (!p) throw new UserError("Không có file mẫu của giọng này.");
    return p;
  }

  // ---------------- series ----------------

  async createSeries(input: { premise?: string; genre?: string; style?: string; format?: string; duration?: string }): Promise<Series> {
    const premise = (input.premise ?? "").trim();
    const genre = (input.genre ?? "").trim() || "phiêu lưu";
    if (premise.length < 20) throw new UserError("Mô tả ý tưởng phim ít nhất vài câu (từ 20 ký tự).");
    const format = parseFormat(input.format);
    const voices = await this.voices().catch(() => [] as Voice[]);
    const draft = this.deps.claude
      ? await this.askJson(this.deps.claude, biblePrompt({ premise, genre, style: input.style?.trim(), voices: voices.map((v) => `${v.name} — ${v.gender}`) }), "Series bible", parseBible)
      : mockWriter.bible(premise);
    const known = new Set(voices.map((v) => v.name));
    const pick = (v?: string) => (v && known.has(v) ? v : undefined);
    const series: Series = {
      id: `series-${Date.now()}`,
      title: draft.title || premise.slice(0, 40),
      premise,
      genre,
      style: input.style?.trim() || draft.style || "2D anime, soft cel shading, warm muted palette",
      format,
      duration: parseDuration(input.duration, format),
      narratorVoice: pick(draft.narratorVoice),
      characters: draft.characters.map((c) => ({ ...c, voice: pick(c.voice) })),
      createdAt: now(),
    };
    this.series.unshift(series);
    await this.save();
    return series;
  }

  async updateSeries(id: string, patch: Partial<Pick<Series, "title" | "premise" | "genre" | "style" | "format" | "duration" | "narratorVoice" | "characters">>): Promise<Series> {
    const s = this.needSeries(id);
    if (patch.characters !== undefined) {
      if (!Array.isArray(patch.characters) || !patch.characters.length) throw new UserError("Phim cần ít nhất một nhân vật.");
      const names = new Set<string>();
      s.characters = patch.characters.map((c: Partial<Character>, i) => {
        const name = String(c?.name ?? "").trim();
        const look = String(c?.look ?? "").trim();
        if (!name || !look) throw new UserError(`Nhân vật ${i + 1} cần tên và ngoại hình.`);
        if (names.has(name)) throw new UserError(`Trùng tên nhân vật: ${name}`);
        names.add(name);
        const old = s.characters.find((o) => o.name === name);
        // A changed look makes the old portrait wrong.
        const refImage = old && old.look === look ? old.refImage : undefined;
        return { name, look, personality: String(c?.personality ?? "").trim(), voice: String(c?.voice ?? "").trim() || undefined, refImage };
      });
    }
    for (const k of ["title", "premise", "genre", "style", "narratorVoice"] as const) {
      if (typeof patch[k] === "string") (s as any)[k] = (patch[k] as string).trim() || (k === "narratorVoice" ? undefined : (s as any)[k]);
    }
    if (patch.format) s.format = parseFormat(patch.format);
    if (patch.duration) s.duration = parseDuration(patch.duration, s.format);
    await this.save();
    return s;
  }

  /** One reference portrait per character, used as an input image for every scene they appear in. */
  async makePortraits(id: string): Promise<Series> {
    const s = this.needSeries(id);
    const ai = this.deps.images.ai;
    if (!ai) throw new UserError("Chưa có nguồn ảnh AI (VIDEO_IMAGES=mflux).");
    if (this.busySeries.has(id)) throw new UserError("Đang tạo ảnh nhân vật cho phim này.");
    this.busySeries.add(id);
    this.emit("change");
    try {
      for (const c of s.characters) {
        if (c.refImage && (await exists(path.join(this.seriesDir(id), c.refImage)))) continue;
        const name = `char-${hash(c.name, c.look, s.style)}.png`;
        await ai.generate(
          `Character reference portrait of ${c.name}: ${c.look}. Front view, head and shoulders, neutral expression, plain light background. Art style: ${s.style}. No text, signature or watermark.`,
          path.join(this.seriesDir(id), name),
          { format: "long" },
        );
        c.refImage = name;
        await this.save();
      }
    } finally {
      this.busySeries.delete(id);
      this.emit("change");
    }
    return s;
  }

  private needSeries(id: string): Series {
    const s = this.series.find((x) => x.id === id);
    if (!s) throw new UserError("Không tìm thấy phim này.");
    return s;
  }

  // ---------------- jobs ----------------

  async createExplainer(input: {
    topic?: string;
    format?: string;
    duration?: string;
    notes?: string;
    imageSource?: string;
    voice?: string;
    engine?: string;
    templateId?: string;
    model?: string;
    audience?: string;
    hook?: string;
    sources?: string;
    music?: string;
    musicMood?: string;
    reference?: string;
    graphics?: string;
    style?: string;
  }): Promise<VideoJob> {
    const topic = (input.topic ?? "").trim();
    if (topic.length < 4) throw new UserError("Nhập chủ đề cần giải thích.");
    const sources = typeof input.sources === "string" ? input.sources.trim() : "";
    if (sources.length > MAX_SOURCES) throw new UserError(`Tài liệu tham khảo dài quá ${MAX_SOURCES.toLocaleString("vi-VN")} ký tự — dán phần liên quan nhất.`);
    const music = typeof input.music === "string" && input.music.trim() ? input.music.trim() : "auto";
    if (!["auto", "none", "ai", "openverse"].includes(music) && !(await this.musicTracks()).some((t) => t.name === music)) throw new UserError(`Không có bài "${music}" trong thư mục nhạc.`);
    if (music === "ai" && !this.deps.music?.ai) throw new UserError("ACE-Step chưa cấu hình (ACESTEP_DIR).");
    if (music === "openverse" && !this.deps.music?.stock) throw new UserError("Nhạc Openverse đang tắt.");
    const musicMood = typeof input.musicMood === "string" ? input.musicMood.trim().slice(0, 200) : "";
    const reference = typeof input.reference === "string" && input.reference.trim() ? input.reference.trim() : undefined;
    if (reference && !(await this.referenceFile(reference))) throw new UserError("Không tìm thấy video mẫu đã tải lên — tải lại.");
    if (reference && !this.deps.reaVideo) throw new UserError("Chưa cài rea-video nên chưa học được video mẫu (VIDEO_REA=off hoặc thiếu lệnh rea-video).");
    const sceneGraphics = input.graphics === "hyperframes" ? ("hyperframes" as const) : undefined;
    if (sceneGraphics && !this.hyperframesReady()) throw new UserError("HyperFrames chưa sẵn sàng (cần HYPERFRAMES_DIR, lệnh hyperframes và Claude CLI).");
    const controls = { audience: parseAudience(input.audience), hook: parseHook(input.hook), sources: sources || undefined, music, musicMood: musicMood || undefined, reference, sceneGraphics };
    if (input.engine === "lumreels") {
      const lr = this.deps.lumreels;
      if (!lr) throw new UserError("LumReels chưa cấu hình (LUMREELS_DIR).");
      const tpl = (await lr.templates()).find((t) => t.id === String(input.templateId ?? "").padStart(3, "0"));
      if (!tpl) throw new UserError("Chọn một mẫu LumReels.");
      const voice = input.voice?.trim() || this.deps.defaultVoice;
      const voices = await lr.voices();
      if (!voices.includes(voice)) throw new UserError(`LumReels chỉ đọc được giọng VieNeu có sẵn (${voices.slice(0, 4).join(", ")}…) — giọng nhái chưa dùng được với LumReels.`);
      const model = ["auto", "sonnet", "opus", "haiku"].includes(String(input.model)) ? String(input.model) : (this.deps.lumreelsModel ?? "auto");
      return this.addJob({
        niche: "explainer",
        topic,
        format: "short", // LumReels renders 9:16 only
        duration: parseDuration(input.duration, "short"),
        notes: input.notes,
        imageSource: "ai", // unused: LumReels draws the scenes itself
        voice,
        engine: "lumreels",
        lumreels: { templateId: tpl.id, templateName: tpl.name, model },
        ...controls,
      });
    }
    if (input.engine === "styled") {
      if (!this.styledReady()) throw new UserError("Phim phong cách cần Lemo-Opuscar (LEMO_OPUSCAR_DIR, đã cài phần lõi) và Claude CLI.");
      const style = (await this.filmStyles()).find((s) => s.slug === input.style);
      if (!style) throw new UserError("Chọn một phong cách phim.");
      return this.addJob({
        niche: "explainer",
        topic,
        format: parseFormat(input.format),
        duration: parseDuration(input.duration, parseFormat(input.format)),
        notes: input.notes,
        imageSource: "ai", // unused: the film is drawn in code
        voice: input.voice?.trim() || undefined,
        engine: "styled",
        styled: { slug: style.slug, name: style.name },
        ...controls,
        sceneGraphics: undefined,
      });
    }
    if (input.engine === "collab") {
      if (!this.collabReady()) throw new UserError("Kiểu AI phối hợp cần Claude, Gemini và Muse thật (VIDEO_WRITER=real, MUSE_PROVIDER=real).");
      return this.addJob({
        niche: "explainer",
        topic,
        format: parseFormat(input.format),
        duration: parseDuration(input.duration, parseFormat(input.format)),
        notes: input.notes,
        imageSource: "ai", // unused: Muse draws the pictures
        voice: input.voice?.trim() || undefined,
        engine: "collab",
        collab: { scenes: [], debate: [] },
        ...controls,
      });
    }
    const format = parseFormat(input.format);
    const imageSource = this.pickSource(input.imageSource, "explainer");
    let sceneLumreels: JobWithSource["sceneLumreels"];
    if (imageSource === "mixed" && this.deps.lumreels && input.templateId) {
      const tpl = (await this.deps.lumreels.templates()).find((t) => t.id === String(input.templateId).padStart(3, "0"));
      if (!tpl) throw new UserError("Không có mẫu LumReels này.");
      const model = ["auto", "sonnet", "opus", "haiku"].includes(String(input.model)) ? String(input.model) : (this.deps.lumreelsModel ?? "auto");
      sceneLumreels = { templateId: tpl.id, templateName: tpl.name, model };
    }
    return this.addJob({ niche: "explainer", topic, format, duration: parseDuration(input.duration, format), notes: input.notes, imageSource, sceneLumreels, voice: input.voice?.trim() || undefined, ...controls });
  }

  /** A new explainer on one of the follow-up topics of a finished one, with the same settings. */
  async createFollowUp(id: string, index: number): Promise<VideoJob> {
    const job = this.needJob(id);
    const topic = job.seo?.followUps?.[index];
    if (!topic) throw new UserError("Không có gợi ý chủ đề này.");
    const from = job.seo?.title ?? job.script?.title ?? job.topic;
    const engine =
      (job.engine === "lumreels" && !this.deps.lumreels) || (job.engine === "collab" && !this.collabReady()) || (job.engine === "styled" && !this.styledReady()) ? "slides" : (job.engine ?? "slides");
    return this.createExplainer({
      topic,
      format: job.format,
      duration: job.duration,
      imageSource: job.imageSource,
      voice: job.voice,
      engine,
      templateId: engine === "lumreels" ? job.lumreels?.templateId : job.sceneLumreels?.templateId,
      model: engine === "lumreels" ? job.lumreels?.model : job.sceneLumreels?.model,
      audience: job.audience,
      hook: job.hook,
      music: job.music,
      musicMood: job.musicMood,
      graphics: job.sceneGraphics,
      style: job.styled?.slug,
      notes: [job.notes, `Video tiếp theo sau "${from}": nếu tự nhiên, nhắc một câu về video trước ở phần mở đầu; không lặp lại nội dung đã nói.`].filter(Boolean).join("\n"),
    });
  }

  private collabReady(): boolean {
    return Boolean(this.deps.claude && this.deps.gemini && this.deps.muse?.media && this.deps.collab);
  }

  /**
   * CEO's call on Muse's pictures (collab engine): approve → Muse animates
   * them; redo → the listed scenes are drawn again with the note; reject → stop.
   */
  async decideImages(id: string, action: string, redo?: { scene?: unknown; note?: unknown }[]): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "image_review") throw new UserError("Video này không ở bước duyệt ảnh.");
    if (!job.collab) return this.decideSlideImages(job, action, redo);
    if (action === "approve") {
      this.setStage(job, "animating", "Bạn đã duyệt ảnh.");
    } else if (action === "redo") {
      const list = (Array.isArray(redo) ? redo : []).map((r) => ({ scene: Number(r?.scene), note: String(r?.note ?? "").trim() }));
      if (!list.length) throw new UserError("Chọn ít nhất một cảnh cần vẽ lại.");
      for (const r of list) {
        const sc = job.collab.scenes[r.scene - 1];
        if (!sc) throw new UserError(`Không có cảnh ${r.scene}.`);
        if (!r.note) throw new UserError(`Ghi rõ cần sửa gì ở ảnh cảnh ${r.scene}.`);
        sc.redo = r.note;
      }
      this.setStage(job, "producing", `Yêu cầu vẽ lại cảnh ${list.map((r) => r.scene).join(", ")}.`);
    } else if (action === "reject") {
      this.setStage(job, "stopped", "Bạn đã bỏ video này.");
    } else throw new UserError("action phải là approve, redo hoặc reject");
    await this.save();
    if (action !== "reject") this.enqueue(id);
  }

  /** Slides engine: the review only happens when the text check flagged a picture. */
  private async decideSlideImages(job: JobWithSource, action: string, redo?: { scene?: unknown; note?: unknown }[]): Promise<void> {
    if (action === "approve") {
      job.approvedImages = [...new Set([...(job.approvedImages ?? []), ...(job.imageChecks ?? []).filter((c) => !c.ok).map((c) => job.scenes?.[c.scene - 1]?.image ?? "")])].filter(Boolean);
      this.setStage(job, "rendering", "Bạn đã duyệt ảnh.");
    } else if (action === "redo") {
      const list = (Array.isArray(redo) ? redo : []).map((r) => ({ scene: Number(r?.scene), note: String(r?.note ?? "").trim() }));
      if (!list.length) throw new UserError("Chọn ít nhất một cảnh cần vẽ lại.");
      for (const r of list) {
        if (!job.script?.scenes[r.scene - 1]) throw new UserError(`Không có cảnh ${r.scene}.`);
        if (!r.note) throw new UserError(`Ghi rõ cần sửa gì ở ảnh cảnh ${r.scene}.`);
        const old = job.imageRedo?.[r.scene - 1];
        (job.imageRedo ??= {})[r.scene - 1] = { note: r.note, n: (old?.n ?? 0) + 1 };
      }
      this.setStage(job, "producing", `Yêu cầu vẽ lại cảnh ${list.map((r) => r.scene).join(", ")}.`);
    } else if (action === "reject") {
      this.setStage(job, "stopped", "Bạn đã bỏ video này.");
    } else throw new UserError("action phải là approve, redo hoặc reject");
    await this.save();
    if (action !== "reject") this.enqueue(job.id);
  }

  async createEpisode(seriesId: string, input: { topic?: string; notes?: string; format?: string; duration?: string }): Promise<VideoJob> {
    const s = this.needSeries(seriesId);
    const episodes = this.jobs.filter((j) => j.seriesId === s.id && j.stage !== "stopped");
    const episode = Math.max(0, ...episodes.map((j) => j.episode ?? 0)) + 1;
    return this.addJob({
      niche: "series",
      seriesId: s.id,
      episode,
      topic: (input.topic ?? "").trim(),
      notes: input.notes,
      format: input.format ? parseFormat(input.format) : s.format,
      duration: input.duration ? parseDuration(input.duration, s.format) : (s.duration ?? parseDuration(undefined, s.format)),
      imageSource: this.pickSource("ai", "series"),
    });
  }

  private pickSource(wanted: string | undefined, niche: Niche): ImageSource {
    const { ai, stock } = this.deps.images;
    if (niche === "series") {
      if (!ai) throw new UserError("Phim dài tập cần ảnh AI: đặt VIDEO_IMAGES=mflux (hoặc mock để thử).");
      return "ai";
    }
    if (wanted === "mixed") {
      if (!ai) throw new UserError("Tự chọn nguồn theo loại cảnh cần ảnh AI (VIDEO_IMAGES=mflux).");
      return "mixed";
    }
    if (wanted === "ai" && ai) return "ai";
    if (wanted === "stock" && stock) return "stock";
    if (stock) return "stock";
    if (ai) return "ai";
    throw new UserError("Chưa có nguồn ảnh: bật Openverse (mặc định) hoặc đặt VIDEO_IMAGES=mflux.");
  }

  private async addJob(fields: Pick<JobWithSource, "niche" | "topic" | "format" | "imageSource"> & Partial<JobWithSource>): Promise<VideoJob> {
    const job: JobWithSource = {
      id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stage: "researching",
      feedback: [],
      publish: {},
      progress: [],
      createdAt: now(),
      updatedAt: now(),
      ...fields,
      notes: fields.notes?.trim() || undefined,
    };
    job.stageLog = [{ stage: job.stage, at: job.createdAt }];
    this.jobs.unshift(job);
    this.log(job, fields.niche === "series" ? `Tạo tập ${job.episode}.` : "Tạo video giải thích.");
    await this.save();
    this.enqueue(job.id);
    return job;
  }

  /** The CEO's own words for the background music, before the video is made (ACE-Step composes from them). */
  async setMusicMood(id: string, mood: string): Promise<void> {
    const job = this.needJob(id);
    if (!job.script) throw new UserError("Video này chưa có kịch bản.");
    if (!["script_review", "image_review"].includes(job.stage)) throw new UserError("Chỉ sửa nhạc nền trước khi dựng video (lúc duyệt kịch bản hoặc duyệt ảnh).");
    const clean = mood.trim().slice(0, 200);
    if (!clean) throw new UserError("Mô tả nhạc nền không được trống.");
    job.script.music = clean;
    this.log(job, `Bạn đặt nhạc nền: "${clean}".`);
    await this.save();
  }

  /**
   * "Sửa theo Claude": the writer (Gemini in the collab engine) never saw
   * Claude's review, so a note that points at Claude carries Claude's last
   * notes with it — or the retention editor's notes when there was no review.
   */
  private withReviewerNotes(job: JobWithSource, note: string): string {
    if (!/claude/i.test(note)) return note;
    const notes = job.collab?.claudeNotes ?? (job.collab ? undefined : job.scriptNotes);
    if (!notes) return note;
    this.log(job, "Đính kèm ghi chú của Claude vào yêu cầu sửa.");
    return `${note}\n[Ghi chú của Claude mà yêu cầu này nhắc tới — làm đủ từng điểm]:\n${notes.slice(0, 4000)}`;
  }

  /** CEO's call on the script: approve → produce; revise → rewrite with the note; reject → stop. */
  async decideScript(id: string, action: string, feedback?: string): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "script_review") throw new UserError("Video này không ở bước duyệt kịch bản.");
    if (action === "approve") {
      this.setStage(job, "producing", "Bạn đã duyệt kịch bản.");
    } else if (action === "revise") {
      const note = (feedback ?? "").trim();
      if (!note) throw new UserError("Ghi rõ cần sửa gì trong kịch bản.");
      job.feedback.push(this.withReviewerNotes(job, note));
      this.setStage(job, "writing", `Yêu cầu sửa: ${note}`);
    } else if (action === "reject") {
      this.setStage(job, "stopped", "Bạn đã bỏ kịch bản này.");
    } else throw new UserError("action phải là approve, revise hoặc reject");
    await this.save();
    if (action !== "reject") this.enqueue(id);
  }

  /** CEO's call on the rendered video: revise → back to the script with the note; reject → stop. Publishing is publish(). */
  async decideFinal(id: string, action: string, feedback?: string): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "final_review") throw new UserError("Video này không ở bước duyệt video.");
    if (action === "revise") {
      const note = (feedback ?? "").trim();
      if (!note) throw new UserError("Ghi rõ cần sửa gì.");
      job.feedback.push(this.withReviewerNotes(job, note));
      this.setStage(job, "writing", `Yêu cầu sửa sau khi xem: ${note}`);
      await this.save();
      this.enqueue(id);
    } else if (action === "reject") {
      this.setStage(job, "stopped", "Bạn đã bỏ video này.");
      await this.save();
    } else throw new UserError("action phải là revise hoặc reject");
  }

  async publish(id: string, opts: { youtube?: boolean; facebook?: boolean; privacy?: string; publishAt?: string }): Promise<void> {
    const job = this.needJob(id);
    const again = job.stage === "published" || (job.stage === "failed" && job.failedStage === "publishing");
    if (job.stage !== "final_review" && !again) throw new UserError("Chỉ đăng được video đã dựng xong và bạn đã xem.");
    const targets = { youtube: Boolean(opts.youtube) && !job.publish.youtube?.id, facebook: Boolean(opts.facebook) && !job.publish.facebook?.id };
    if (!targets.youtube && !targets.facebook) throw new UserError("Chọn ít nhất một nơi đăng chưa đăng.");
    if (targets.youtube && !this.deps.publisher.youtubeReady) throw new UserError("YouTube chưa cấu hình.");
    if (targets.facebook && !this.deps.publisher.facebookReady) throw new UserError("Facebook chưa cấu hình.");
    const privacy = opts.privacy === "public" || opts.privacy === "unlisted" || opts.privacy === "private" ? opts.privacy : (this.deps.defaultPrivacy ?? "private");
    const publishAt = scheduleTime(opts.publishAt, targets.facebook);
    (job as any).pendingPublish = { ...targets, privacy, publishAt };
    this.setStage(job, "publishing", `Đăng ${[targets.youtube && "YouTube", targets.facebook && "Facebook"].filter(Boolean).join(" + ")} (${publishAt ? `hẹn công khai lúc ${new Date(publishAt).toLocaleString("vi-VN")}` : privacy}).`);
    await this.save();
    this.enqueue(id);
  }

  /**
   * Runs the failed stage again; with `scene`, only that failed scene is
   * redone (the others stay failed); with `from`, one of the earlier stages
   * (or "skip") the failure offered in `retryFrom`.
   */
  async retry(id: string, scene?: number, from?: string): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "failed") throw new UserError("Chỉ chạy lại được video đang lỗi.");
    if (from) {
      const pick = job.retryFrom?.find((r) => r.stage === from);
      if (!pick) throw new UserError("Không chạy lại được từ bước này.");
      job.error = undefined;
      job.retryOnly = undefined;
      if (pick.stage === "skip") {
        this.afterRender(job, "Bạn bỏ qua bước Claude xem bản dựng, dùng bản dựng hiện có.");
      } else {
        this.setStage(job, pick.stage, `Chạy lại từ: ${pick.label}.`);
      }
      await this.save();
      if (AUTO_STAGES.includes(job.stage)) this.enqueue(id);
      return;
    }
    if (scene !== undefined) {
      if (!job.sceneErrors?.some((e) => e.scene === scene)) throw new UserError(`Cảnh ${scene} không lỗi.`);
      job.retryOnly = [scene - 1];
    } else job.retryOnly = undefined;
    this.setStage(job, job.failedStage ?? "researching", scene !== undefined ? `Chạy lại cảnh ${scene}.` : "Chạy lại.");
    job.error = undefined;
    await this.save();
    this.enqueue(id);
  }

  /** Takes a running or queued video out of the queue; resume() continues from the same stage, keeping every finished scene. */
  async pause(id: string): Promise<void> {
    const job = this.needJob(id);
    if (!AUTO_STAGES.includes(job.stage)) throw new UserError("Chỉ tạm dừng được video đang chạy hoặc đang chờ trong hàng đợi.");
    this.queue = this.queue.filter((q) => q !== id);
    if (this.running?.id === id) this.running.abort.abort();
    job.pausedStage = job.stage;
    this.setStage(job, "paused", "Bạn đã tạm dừng video này.");
    await this.save();
  }

  async resume(id: string): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "paused") throw new UserError("Video này không tạm dừng.");
    this.setStage(job, job.pausedStage ?? "researching", "Tiếp tục.");
    job.pausedStage = undefined;
    await this.save();
    this.enqueue(id);
  }

  async stop(id: string): Promise<void> {
    const job = this.needJob(id);
    if (["published", "stopped"].includes(job.stage)) throw new UserError("Video này đã kết thúc.");
    this.queue = this.queue.filter((q) => q !== id);
    if (this.running?.id === id) this.running.abort.abort();
    this.setStage(job, "stopped", "Bạn đã dừng video này.");
    await this.save();
  }

  async remove(id: string): Promise<void> {
    const job = this.needJob(id);
    if (!["stopped", "failed", "paused"].includes(job.stage)) throw new UserError("Chỉ xoá được video đã dừng, tạm dừng hoặc lỗi.");
    this.jobs = this.jobs.filter((j) => j !== job);
    await this.save();
    await this.deps.endGeminiSession?.(geminiSessionOf(id)).catch(() => undefined);
  }

  /** The script as plain text, for download: what is said in each scene and what is shown. */
  scriptText(id: string): { name: string; text: string } {
    const job = this.needJob(id);
    const sc = job.script;
    if (!sc) throw new UserError("Video này chưa có kịch bản.");
    const seo = job.seo;
    const text = [
      seo?.title ?? sc.title,
      "",
      seo?.description ?? sc.description,
      seo?.keyPoints?.length ? `\n${keyPointsBlock(seo.keyPoints)}` : "",
      seo?.hashtags.length ? `\n${seo.hashtags.join(" ")}` : "",
      seo?.followUps?.length ? `\nGợi ý tập tiếp theo:\n${seo.followUps.map((t) => `- ${t}`).join("\n")}` : "",
      `\nTừ khoá: ${(seo?.tags ?? sc.tags).join(", ")}`,
      `Chữ ảnh bìa: ${seo?.thumbnailText ?? sc.thumbnailText}`,
      "",
      ...sc.scenes.flatMap((s, i) => [
        `--- Cảnh ${i + 1} ---`,
        ...s.lines.map((l) => (l.speaker === "narrator" ? l.text : `${l.speaker}: ${l.text}`)),
        `[Hình: ${s.visual}]${s.onScreenText ? ` [Chữ trên hình: ${s.onScreenText}]` : ""}`,
        "",
      ]),
    ].join("\n");
    return { name: `${fileSlug(sc.title)}-kich-ban.txt`, text };
  }

  /** All scenes' voice joined into one WAV (made once per set of scene files). */
  async narrationFile(id: string): Promise<{ name: string; path: string }> {
    const job = this.needJob(id);
    if (!job.scenes?.length) throw new UserError(job.engine === "lumreels" ? "Video LumReels không tách riêng giọng đọc — tải MP4." : "Video này chưa có giọng đọc.");
    const dir = this.jobDir(job.id);
    const file = path.join(dir, `narration-${hash(...job.scenes.map((a) => a.audio))}.wav`);
    if (!(await exists(file))) {
      const clips = await Promise.all(job.scenes.map(async (a) => parseWav(await readFile(path.join(dir, a.audio)))));
      await writeFile(file, encodeWav(concatPcm(clips, 0).pcm));
    }
    return { name: `${fileSlug(job.script?.title ?? job.topic)}-giong-doc.wav`, path: file };
  }

  async refreshStats(id: string): Promise<void> {
    const job = this.needJob(id);
    const p = this.deps.publisher;
    const yt = job.publish.youtube;
    const fb = job.publish.facebook;
    const errors: string[] = [];
    if (yt?.id) yt.views = await p.youtubeViews(yt.id).catch((e) => (errors.push(String(e.message)), yt.views));
    if (fb?.id) fb.views = await p.facebookViews(fb.id).catch((e) => (errors.push(String(e.message)), fb.views));
    for (const post of [yt, fb]) {
      if (!post) continue;
      post.statsAt = now();
      // One point a day is enough for the chart: a second refresh the same day replaces the first.
      if (typeof post.views === "number") {
        const log = (post.viewsLog ??= []);
        if (log.length && log[log.length - 1].at.slice(0, 10) === post.statsAt.slice(0, 10)) log.pop();
        log.push({ at: post.statsAt, views: post.views });
        if (log.length > 90) log.splice(0, log.length - 90);
      }
    }
    await this.save();
    if (errors.length) throw new UserError(errors.join(" · "));
  }

  /** Videos waiting for you: a review gate or a failure to deal with. */
  waitingCount(): number {
    return this.jobs.filter((j) => j.stage.endsWith("_review") || j.stage === "failed").length;
  }

  /** Views of every published video, one after another; returns how many were refreshed and the errors. */
  async refreshAllStats(): Promise<{ refreshed: number; errors: string[] }> {
    const published = this.jobs.filter((j) => j.publish.youtube?.id || j.publish.facebook?.id);
    if (!published.length) throw new UserError("Chưa có video nào đã đăng.");
    const errors: string[] = [];
    let refreshed = 0;
    for (const j of published) {
      try {
        await this.refreshStats(j.id);
        refreshed++;
      } catch (e) {
        errors.push(`${j.script?.title ?? j.topic}: ${(e as Error).message}`);
      }
    }
    return { refreshed, errors };
  }

  private needJob(id: string): JobWithSource {
    const j = this.jobs.find((x) => x.id === id);
    if (!j) throw new UserError("Không tìm thấy video này.");
    return j;
  }

  // ---------------- worker ----------------

  private enqueue(id: string): void {
    // A run that was just paused may still be winding down: queue it again rather than lose the resume.
    if (!this.queue.includes(id) && (this.running?.id !== id || this.running.abort.signal.aborted)) this.queue.push(id);
    this.emit("change");
    void this.pump();
  }

  /** One job at a time: free tiers (Gemini, TTS) and the renderer would only slow each other down. */
  private async pump(): Promise<void> {
    if (this.running) return;
    const id = this.queue.shift();
    if (!id) return;
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return void this.pump();
    const abort = new AbortController();
    this.running = { id, abort };
    this.emit("change");
    try {
      while (AUTO_STAGES.includes(job.stage) && !abort.signal.aborted) {
        await this.usageScope.run(job, () => this.step(job, abort.signal));
        await this.save();
      }
    } catch (err) {
      if (!abort.signal.aborted) {
        job.failedStage = job.stage;
        job.error = (err as Error).message;
        this.setStage(job, "failed", `Lỗi ở bước ${job.failedStage}: ${job.error}`);
        this.emit("finished", job);
      }
      await this.save().catch(() => {});
    } finally {
      this.running = null;
      this.emit("change");
      void this.pump();
    }
  }

  private async step(job: JobWithSource, signal: AbortSignal): Promise<void> {
    switch (job.stage) {
      case "researching":
        return this.research(job, signal);
      case "writing":
        return this.write(job, signal);
      case "producing":
        return this.produce(job, signal);
      case "animating":
        return this.animate(job, signal);
      case "editing":
        return this.edit(job, signal);
      case "rendering":
        return this.renderJob(job, signal);
      case "polishing":
        return this.polish(job, signal);
      case "seo":
        return this.seoJob(job, signal);
      case "publishing":
        return this.publishJob(job);
    }
  }

  private async research(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const series = job.seriesId ? this.needSeries(job.seriesId) : undefined;
    if (job.reference && !job.referenceBrief && this.deps.reaVideo) {
      try {
        job.referenceBrief = await this.referenceBreakdown(job, signal);
      } catch (e) {
        if (signal.aborted) return;
        this.log(job, `⚠ Không mổ xẻ được video mẫu (${(e as Error).message}) — viết như bình thường.`);
      }
      if (signal.aborted) return;
    }
    if (job.sources && !job.sourceDocs && linksIn(job.sources).length) {
      this.log(job, `Đọc ${linksIn(job.sources).length} link trong tài liệu tham khảo…`);
      job.sourceDocs = await fetchSources(job.sources, this.deps.fetch);
      for (const d of job.sourceDocs) this.log(job, d.text ? `Đã đọc ${d.url} (${d.text.length.toLocaleString("vi-VN")} ký tự).` : `⚠ Không đọc được ${d.url}: ${d.error}. AI sẽ chỉ dùng phần chữ bạn dán.`);
      if (signal.aborted) return;
    }
    if (job.engine === "collab") {
      const res = await researchDebate(job, this.collabCtx(job, signal));
      if (signal.aborted) return;
      job.research = res.brief;
      Object.assign(job.collab!, { researchAgreed: res.agreed, researchRounds: res.rounds });
      this.setStage(job, "writing", res.agreed ? `Claude và Gemini thống nhất bản nghiên cứu sau ${res.rounds} vòng.` : "Xong bản nghiên cứu (chưa thống nhất hoàn toàn).");
      return;
    }
    this.log(job, series ? "Gemini đang viết dàn ý tập phim…" : "Gemini đang nghiên cứu chủ đề…");
    if (!this.deps.gemini) {
      job.research = series ? mockWriter.outline(job) : mockWriter.research(job);
    } else {
      const prompt = series ? outlinePrompt(job, series, this.previousEpisodes(series.id, job.episode ?? 1)) : researchPrompt(job);
      const res = await this.deps.gemini.send(prompt, { title: job.topic || `Tập ${job.episode}` }, { signal, tier: "strong" });
      if (!res.content.trim()) throw new Error("Gemini trả lời rỗng.");
      job.research = res.content.trim();
    }
    if (signal.aborted) return;
    this.setStage(job, "writing", series ? "Xong dàn ý." : "Xong bản nghiên cứu.");
  }

  private async write(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const series = job.seriesId ? this.needSeries(job.seriesId) : undefined;
    if (job.engine === "collab") {
      // A rewrite the owner asked for starts from Claude's last notes, so the new round does not undo them.
      const res = await scriptDebate(job, job.research ?? "", this.collabCtx(job, signal), job.script, job.feedback.length ? job.collab?.claudeNotes : undefined);
      if (signal.aborted) return;
      job.script = res.script;
      Object.assign(job.collab!, { scriptAgreed: res.agreed, claudeApproved: res.approved, claudeNotes: res.claudeNotes });
      // Claude's last review was a reject when the round cap ran out: its required changes go to the retention edit as must-fix.
      const before = job.script;
      await this.polishScript(job, signal, undefined, this.deps.collab?.claudeModel, res.approved ? undefined : res.claudeNotes);
      if (signal.aborted) return;
      // The retention edit worked through Claude's notes: Claude looks once more, so the badge is about this script.
      if (!res.approved && job.script !== before) {
        const again = await reviewScript(job, job.research ?? "", job.script!, this.collabCtx(job, signal));
        if (signal.aborted) return;
        Object.assign(job.collab!, { claudeApproved: again.approved, claudeNotes: again.approved ? undefined : again.notes });
        this.log(job, again.approved ? "Claude duyệt bản đã sửa." : "⚠ Claude vẫn chưa duyệt bản đã sửa — xem ghi chú mới của Claude.");
      }
      const ok = job.collab!.claudeApproved;
      this.setStage(job, "script_review", `Kịch bản xong: ${job.script!.scenes.length} cảnh, ${spokenWords(job.script!)} từ${ok ? ", Claude đã duyệt" : ", Claude CHƯA duyệt"}. Chờ bạn duyệt.`);
      this.emit("finished", job);
      return;
    }
    this.log(job, job.script ? "Claude đang viết lại kịch bản theo yêu cầu…" : "Claude đang viết kịch bản…");
    const speakers = series?.characters.map((c) => c.name);
    const script = this.deps.claude
      ? await this.askJson(
          this.deps.claude,
          scriptPrompt({ job, series, brief: job.research ?? "", imageSource: job.imageSource, previousScript: job.script }),
          job.topic || `Tập ${job.episode}`,
          (t) => parseScript(t, speakers),
          signal,
        )
      : mockWriter.script(job, series);
    if (signal.aborted) return;
    job.script = script;
    if (!series) await this.polishScript(job, signal, speakers);
    if (signal.aborted) return;
    this.setStage(job, "script_review", `Kịch bản xong: ${job.script.scenes.length} cảnh, ${spokenWords(job.script)} từ. Chờ bạn duyệt.`);
    this.emit("finished", job);
  }

  /**
   * Claude reads the explainer as a scrolling viewer would: where people
   * leave, plus what the checker finds (hook, filler, long sentences), and
   * fixes the script there. What remains is shown at the script review.
   * A failed edit keeps the script as written.
   */
  private async polishScript(job: JobWithSource, signal: AbortSignal, speakers?: string[], model?: string, reviewerNotes?: string): Promise<void> {
    const before = job.script!;
    const issues = scriptLint(before, job);
    job.scriptNotes = undefined;
    if (this.deps.claude) {
      this.log(job, `Claude đọc kịch bản như người xem lướt${issues.length ? ` và sửa ${issues.length} lỗi nhịp/lời thoại` : ""}${reviewerNotes ? ", làm nốt các điểm Claude duyệt còn yêu cầu" : ""}…`);
      try {
        const res = await this.askJson(this.deps.claude, polishPrompt(job, before, job.research ?? "", issues, reviewerNotes), job.topic, (t) => parsePolish(t, speakers), signal, model);
        if (signal.aborted) return;
        job.script = res.script;
        job.scriptNotes = res.notes || undefined;
      } catch (e) {
        if (signal.aborted) return;
        this.log(job, `⚠ Claude chưa sửa được nhịp kịch bản (${(e as Error).message}) — giữ bản đã viết.`);
      }
    }
    const left = scriptLint(job.script!, job);
    job.scriptIssues = left.length ? left : undefined;
    if (left.length) this.log(job, `⚠ Còn ${left.length} điểm cần xem ở kịch bản (câu mở, cụm sáo rỗng, câu dài).`);
  }

  lumreelsTemplates(): Promise<LumreelsTemplate[]> {
    if (!this.deps.lumreels) throw new UserError("LumReels chưa cấu hình (LUMREELS_DIR).");
    return this.deps.lumreels.templates();
  }

  lumreelsThumb(id: string): Promise<Response> {
    if (!this.deps.lumreels || !/^\d{3}$/.test(id)) throw new UserError("Không có mẫu này.");
    return this.deps.lumreels.thumb(id);
  }

  /**
   * LumReels builds the whole video from the approved lines (its own Claude
   * call per scene, its own VieNeu voice, music and effects), so this stage
   * ends at final_review without the picture/voice/Remotion steps.
   */
  private async produceLumreels(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const lr = this.deps.lumreels;
    const ref = job.lumreels!;
    if (!lr) throw new Error("LumReels không còn được cấu hình (LUMREELS_DIR).");
    const script = job.script!;
    const content = lumreelsContent(script);
    const durationS = lumreelsDuration(script);
    const voice = job.voice || this.deps.defaultVoice;
    const contentHash = hash(content, ref.templateId, voice, ref.model, String(durationS));
    if (!ref.jobId || ref.contentHash !== contentHash) {
      const created = await lr.createJob({ templateId: ref.templateId, content, durationS, voice, model: ref.model });
      Object.assign(ref, { jobId: created.id, contentHash });
      await this.save();
      this.log(job, `LumReels mẫu ${ref.templateId} "${ref.templateName}", ${durationS} giây, giọng ${voice}, model ${ref.model}: Claude đang viết cảnh (thường 5–10 phút)…`);
    } else {
      this.log(job, `Theo dõi tiếp video LumReels ${ref.jobId}…`);
    }
    try {
      if (!(await this.waitLumreels(job, ref.jobId!, signal, ""))) return;
    } catch (e) {
      ref.jobId = undefined; // a retry starts a fresh LumReels job
      throw e;
    }
    const dir = this.jobDir(job.id);
    await mkdir(dir, { recursive: true });
    const name = `lumreels-${ref.jobId}.mp4`; // a new name per build, so the browser never shows a cached old cut
    await lr.download(ref.jobId!, path.join(dir, name));
    const loud = this.clipTools().loudnorm;
    if (loud) {
      // LumReels masters its own mix; bringing it to platform loudness is a courtesy, not a gate.
      await loud(path.join(dir, name)).then(
        (l) => this.log(job, `Chuẩn hoá âm lượng: ${l.before.toFixed(1)} → ${l.after} LUFS.`),
        (e) => this.log(job, `⚠ Không chuẩn hoá được âm lượng (${(e as Error).message}).`),
      );
    }
    job.output = name;
    job.thumbnail = (await this.frameAt(path.join(dir, name), path.join(dir, `thumb-${ref.jobId}.png`), durationS * 0.3)) ? `thumb-${ref.jobId}.png` : undefined;
    job.thumbFrame = job.thumbnail;
    const read = await lr.narration(ref.jobId!);
    if (read) {
      const share = narrationMatch(script, read);
      this.log(job, share === 1 ? "Lời đọc khớp đúng nguyên văn kịch bản đã duyệt." : `⚠ Lời đọc chỉ khớp ${Math.round(share * 100)}% kịch bản đã duyệt — nghe kỹ trước khi đăng.`);
    }
    if (signal.aborted) return;
    this.afterRender(job, "Video LumReels đã xong.");
  }

  /** Polls a LumReels job until it is done; false when the video was stopped meanwhile. */
  private async waitLumreels(job: JobWithSource, lrJobId: string, signal: AbortSignal, label: string): Promise<boolean> {
    const lr = this.deps.lumreels!;
    const STATUS: Record<string, string> = { queued: "đang chờ", generating: "Claude viết cảnh", previewing: "xem thử và tự sửa", rendering: "dựng hình + âm thanh", waiting_agent: "chờ agent viết cảnh" };
    const until = Date.now() + 90 * 60_000;
    let last = "";
    for (;;) {
      if (signal.aborted) return false;
      const j = await lr.job(lrJobId);
      if (j.status !== last) {
        last = j.status;
        if (STATUS[j.status]) this.log(job, `LumReels${label ? ` ${label}` : ""}: ${STATUS[j.status]}…`);
      }
      if (j.status === "done") return true;
      if (j.status === "error") throw new Error(`LumReels báo lỗi: ${j.error ?? "không rõ"}`);
      if (j.status === "waiting_agent") throw new Error("LumReels không tìm thấy Claude Code để viết cảnh (chế độ agent).");
      if (Date.now() > until) throw new Error("LumReels chạy quá 90 phút — xem nhật ký trong thư mục lumreels/jobs.");
      await sleep(5000, signal);
    }
  }

  /** With YouTube or Facebook connected, the AI writes the publishing pack before the CEO watches. */
  private afterRender(job: JobWithSource, note: string): void {
    job.seoMode = undefined;
    job.aiLook = undefined;
    void this.aiLookCheck(job);
    if (this.publishReady()) return this.setStage(job, "seo", `${note} AI viết tiêu đề, mô tả, hashtag và ảnh bìa…`);
    this.setStage(job, "final_review", `${note} Chờ bạn xem và quyết định đăng.`);
    this.emit("finished", job);
  }

  /** One frame as a PNG (the thumbnail of a LumReels video); false when ffmpeg is missing or fails. */
  private frameAt(video: string, out: string, sec: number): Promise<boolean> {
    return new Promise((resolve) => {
      const p = spawn(this.deps.ffmpeg ?? "ffmpeg", ["-v", "error", "-y", "-ss", String(Math.max(0, sec)), "-i", video, "-frames:v", "1", out], { stdio: "ignore" });
      p.on("error", () => resolve(false));
      p.on("close", (code) => resolve(code === 0));
    });
  }

  /** Voice of one scene: one clip per line, joined with a short pause; captions are exact at line boundaries. */
  /**
   * Voice of one scene: one clip per line, joined with pauses; captions
   * timed over where the voice really is. Not read flat: a key line (a
   * number, or the scene's on-screen takeaway) is read 5 % slower after a
   * longer breath, and a question gets a beat to land.
   */
  private async voiceScene(job: JobWithSource, scene: Script["scenes"][number], i: number, dir: string, series?: Series): Promise<Omit<SceneAsset, "image">> {
    const clips: Pcm[] = [];
    const gaps: number[] = [];
    const takeaway = (scene.onScreenText ?? "").toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}%]/gu, "")).filter((w) => w.length >= 3);
    for (const [k, line] of scene.lines.entries()) {
      const voice = series ? this.voiceFor(line.speaker, series) : job.voice || this.deps.defaultVoice;
      const base = this.fxFor(voice);
      const lower = line.text.toLowerCase();
      const key = /\d/.test(line.text) || takeaway.some((w) => lower.includes(w));
      const fx = key ? { ...base, speed: Math.round(base.speed * KEY_LINE_SPEED * 1000) / 1000 } : base;
      // The plain voice keeps its old name, so lines read before speed/pitch existed are reused.
      const name = `line-${isPlain(fx) && base.expr === undefined ? hash(this.deps.tts.kind, voice, line.text) : hash(this.deps.tts.kind, voice, line.text, String(fx.speed), String(fx.pitch), String(base.expr ?? ""))}.wav`;
      const file = path.join(dir, name);
      if (!(await exists(file))) {
        const tmp = `${file}.part.wav`;
        await this.deps.tts.synthesize(line.text, voice, tmp, { temperature: base.expr });
        await applyFx(tmp, fx, this.deps.ffmpeg);
        await rename(tmp, file);
      }
      clips.push(parseWav(await readFile(file)));
      const prev = scene.lines[k - 1]?.text.trim() ?? "";
      gaps.push(k === 0 ? 0 : key || /[?？]$/.test(prev) ? BEAT_GAP_SEC : LINE_GAP_SEC);
    }
    const { pcm, starts } = concatPcm(clips, gaps);
    const tail = Buffer.alloc(Math.round(SCENE_TAIL_SEC * pcm.sampleRate) * pcm.channels * (pcm.bitsPerSample / 8));
    const sceneAudio = { ...pcm, data: Buffer.concat([pcm.data, tail]) };
    const audio = `scene-${i + 1}-${hash(...clips.map((c) => String(c.data.length)), ...gaps.map(String), ...scene.lines.map((l) => l.text))}.wav`;
    await writeFile(path.join(dir, audio), encodeWav(sceneAudio));
    const perChunk = job.format === "short" ? 5 : job.format === "square" ? 6 : 8;
    const captions = scene.lines.flatMap((l, k) => {
      const v = voicedRange(clips[k]);
      return captionChunks(l.text, starts[k] + v.start, Math.max(0.3, v.end - v.start), perChunk);
    });
    return { audio, durationSec: Math.round(wavDurationSec(sceneAudio) * 1000) / 1000, captions };
  }

  private async produce(job: JobWithSource, signal: AbortSignal): Promise<void> {
    if (job.engine === "lumreels") return this.produceLumreels(job, signal);
    if (job.engine === "styled") return this.produceStyled(job, signal);
    if (job.engine === "collab") return this.produceCollab(job, signal);
    const script = job.script!;
    const series = job.seriesId ? this.needSeries(job.seriesId) : undefined;
    const dir = this.jobDir(job.id);
    await mkdir(dir, { recursive: true });
    const images = job.imageSource === "stock" ? this.deps.images.stock : this.deps.images.ai;
    if (!images) throw new Error(`Nguồn ảnh "${job.imageSource}" không còn được cấu hình.`);
    const assets: SceneAsset[] = [];
    const skip = this.takeRetryScope(job);
    const errors: { scene: number; error: string }[] = [];
    job.work = { done: 0, total: script.scenes.length };
    // A failing scene does not stop the others: the CEO retries just the ones that failed.
    for (const [i, scene] of script.scenes.entries()) {
      if (signal.aborted) return;
      const old = skip(i);
      if (old) {
        errors.push(old);
        continue;
      }
      const kind = scene.kind && job.imageSource === "mixed" ? ` (${SCENE_KINDS[scene.kind].toLowerCase()})` : "";
      this.log(job, `Cảnh ${i + 1}/${script.scenes.length}${kind}: giọng đọc + hình…`);
      try {
        const voiced = await this.voiceScene(job, scene, i, dir, series);
        const media = job.imageSource === "mixed" ? await this.mixedMedia(job, scene, i, voiced.durationSec, dir, signal) : { image: await this.drawStill(job, images, scene, i, dir, series) };
        if (signal.aborted) return;
        assets.push({ ...voiced, ...media });
      } catch (err) {
        if (signal.aborted) return;
        errors.push({ scene: i + 1, error: (err as Error).message });
        this.log(job, `⚠ Cảnh ${i + 1} lỗi: ${(err as Error).message}`);
      }
      job.work = { done: i + 1, total: script.scenes.length };
      this.emit("change");
    }
    this.failScenes(job, errors);
    job.scenes = assets;
    const flagged = await this.checkImages(job, signal);
    if (signal.aborted) return;
    const total = assets.reduce((n, a) => n + a.durationSec, 0);
    const waiting = flagged.filter((f) => !job.approvedImages?.includes(job.scenes![f.scene - 1].image));
    if (waiting.length) {
      this.setStage(job, "image_review", `⚠ Ảnh cảnh ${waiting.map((f) => f.scene).join(", ")} có chữ/số. Chờ bạn xem: vẽ lại cảnh đó hoặc vẫn dùng.`);
      this.emit("finished", job);
      return;
    }
    this.setStage(job, "rendering", `Xong giọng và hình: tổng ${Math.round(total)} giây.`);
  }

  /** One picture from an image provider (AI prompt or stock words), named by what produced it so it is never made twice. */
  private async drawStill(job: JobWithSource, images: ImageProvider, scene: Script["scenes"][number], i: number, dir: string, series?: Series, query?: string): Promise<string> {
    const stock = images.kind === "openverse";
    const { prompt, refs } = stock ? { prompt: query ?? scene.visual, refs: [] as string[] } : this.imagePrompt(this.clean(job, scene.visual), scene.lines.map((l) => l.speaker), job, series, job.imageRedo?.[i]);
    // "photo-" marks a real photo in a mixed video: the text check skips it (a real street has real signs).
    const image = `${stock && job.imageSource === "mixed" ? "photo" : "img"}-${hash(images.kind, prompt, job.format, ...refs)}.${stock ? "jpg" : "png"}`;
    if (!(await exists(path.join(dir, image)))) await images.generate(prompt, path.join(dir, image), { format: job.format, refs });
    return image;
  }

  /**
   * Mixed sources: the scene's kind picks where its picture comes from —
   * a real photo for an example, a LumReels clip (or a diagram Remotion
   * draws) for compare/process, a Muse clip for motion, FLUX otherwise.
   * Every route falls back to the FLUX picture when its source is missing.
   */
  private async mixedMedia(job: JobWithSource, scene: Script["scenes"][number], i: number, seconds: number, dir: string, signal: AbortSignal): Promise<Omit<SceneAsset, "audio" | "durationSec" | "captions">> {
    const kind = scene.kind ?? "concept";
    const { ai, stock } = this.deps.images;
    const drawAi = () => this.drawStill(job, ai!, scene, i, dir);
    if (kind === "example" && stock) {
      try {
        return { image: await this.drawStill(job, stock, scene, i, dir, undefined, scene.search || scene.visual) };
      } catch (e) {
        this.log(job, `Cảnh ${i + 1}: không có ảnh thật phù hợp (${(e as Error).message}) — vẽ ảnh AI.`);
      }
    }
    if ((kind === "compare" || kind === "process") && job.sceneGraphics === "hyperframes" && this.hyperframesReady()) {
      const hf = await this.hyperframesSceneClip(job, scene, i, seconds, dir, signal, job.imageRedo?.[i]?.note);
      return { image: hf.image, clip: hf.clip, clipSec: hf.clipSec, clipStart: 0, rate: 1, clipFit: "contain" };
    }
    if (kind === "compare" || kind === "process") {
      const image = await drawAi();
      if (this.deps.lumreels && job.sceneLumreels) {
        const { clip, clipSec } = await this.lumreelsSceneClip(job, scene, i, seconds, dir, signal);
        return { image, clip, clipSec, clipStart: 0, rate: 1, clipFit: "contain" };
      }
      return scene.graphic ? { image, graphic: { kind, ...scene.graphic } } : { image };
    }
    if (kind === "motion" && this.deps.muse?.media) return this.museSceneClip(job, scene, i, dir, signal);
    return { image: await drawAi() };
  }

  styledReady(): boolean {
    return Boolean(this.deps.styledFilm && this.deps.claude);
  }

  /** The Lemo-Opuscar styles a film can be made in (those needing an outside image generator are left out). */
  async filmStyles(): Promise<FilmStyle[]> {
    return this.deps.styledFilm ? listStyles(this.deps.styledFilm.lib) : [];
  }

  /**
   * A styled film: our voice for every scene, joined into one narration with
   * line and word timings; then Claude builds the whole film in the style
   * (styledFilm.ts) in the job's film/ folder, which a retry continues from.
   */
  private async produceStyled(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const script = job.script!;
    const dir = this.jobDir(job.id);
    await mkdir(dir, { recursive: true });
    const voiced: SceneAsset[] = [];
    const errors: { scene: number; error: string }[] = [];
    for (const [i, scene] of script.scenes.entries()) {
      if (signal.aborted) return;
      this.log(job, `Cảnh ${i + 1}/${script.scenes.length}: giọng đọc…`);
      try {
        voiced.push({ ...(await this.voiceScene(job, scene, i, dir)), image: "" });
      } catch (err) {
        if (signal.aborted) return;
        errors.push({ scene: i + 1, error: `Giọng đọc: ${(err as Error).message}` });
      }
    }
    this.failScenes(job, errors);
    job.scenes = voiced;
    const project = path.join(dir, "film");
    await mkdir(project, { recursive: true });
    const narration = await this.narrationFile(job.id);
    await copyFile(narration.path, path.join(project, "narration.wav"));
    // Line and word timings over the whole narration, so the film needs no speech recognition.
    let at = 0;
    const lines: { scene: number; text: string; start: number; end: number }[] = [];
    const words: { text: string; start: number; end: number }[] = [];
    for (const [i, a] of voiced.entries()) {
      for (const c of a.captions) {
        lines.push({ scene: i + 1, text: c.text, start: +(at + c.start).toFixed(3), end: +(at + c.end).toFixed(3) });
        for (const w of c.words ?? []) words.push({ text: w.text, start: +(at + w.start).toFixed(3), end: +(at + w.end).toFixed(3) });
      }
      at += a.durationSec;
    }
    await writeFile(path.join(project, "narration.json"), JSON.stringify({ seconds: +at.toFixed(3), lines, words }, null, 1));
    const style = (await this.filmStyles()).find((s) => s.slug === job.styled?.slug);
    if (!style) throw new Error(`Không còn phong cách "${job.styled?.name}" trong Lemo-Opuscar.`);
    this.log(job, `Claude dựng phim phong cách "${style.name}" bằng code (vẽ, nhạc, phụ đề) — thường 30–90 phút, tốn nhiều hạn mức Claude…`);
    const film = await buildStyledFilm(this.deps.claude!, { lib: this.deps.styledFilm!.lib, style, project, script, format: job.format, seconds: at, library: this.library, model: this.deps.styledFilm!.model }, signal);
    if (signal.aborted) return;
    const name = `film-${hash(String(Date.now()))}.mp4`; // a new name per build, so the browser never shows a cached old cut
    await copyFile(film, path.join(dir, name));
    job.output = name;
    const sec = (await this.clipTools().duration(path.join(dir, name))) ?? at;
    job.thumbnail = (await this.frameAt(path.join(dir, name), path.join(dir, `thumb-${name}.png`), sec * 0.3)) ? `thumb-${name}.png` : undefined;
    job.thumbFrame = job.thumbnail;
    this.afterRender(job, `Phim phong cách "${style.name}" đã xong (${Math.round(sec)} giây).`);
  }

  hyperframesReady(): boolean {
    return Boolean(this.deps.hyperframes && this.deps.claude);
  }

  /**
   * A compare/process scene as HyperFrames motion graphics written by Claude
   * (hyperframes.ts), kept under a key of what it shows; a still frame of it
   * stands for the scene in the picture review and the thumbnail.
   */
  private async hyperframesSceneClip(job: JobWithSource, scene: Script["scenes"][number], i: number, seconds: number, dir: string, signal: AbortSignal, note?: string): Promise<{ image: string; clip: string; clipSec: number }> {
    const sec = Math.ceil((seconds + 0.6) * 10) / 10;
    const key = hash("hf", job.format, String(sec), scene.lines.map((l) => l.text).join(" "), scene.onScreenText ?? "", JSON.stringify(scene.graphic ?? null), note ?? "");
    const media = (job.sceneMedia ??= {});
    const cur = media[i]?.key === key ? media[i] : (media[i] = { key });
    if (!cur.clip || !(await exists(path.join(dir, cur.clip)))) {
      const clip = `hf-scene-${i + 1}-${key}.mp4`;
      this.log(job, `Cảnh ${i + 1}: Claude dựng sơ đồ bằng HyperFrames (${sec} giây) — vài phút…`);
      await renderHyperframesScene(
        this.deps.claude!,
        { scene: i + 1, seconds: sec, format: job.format, kind: scene.kind ?? "process", narration: scene.lines.map((l) => l.text).join(" "), onScreenText: scene.onScreenText, graphic: scene.graphic, visual: scene.visual, videoTitle: job.script?.title ?? job.topic ?? "", note },
        path.join(dir, `hf-scene-${i + 1}`),
        path.join(dir, clip),
        { ...this.deps.hyperframes!, library: this.library },
        signal,
      );
      cur.clip = clip;
      cur.image = undefined;
      await this.save();
    }
    const clipSec = (await this.clipTools().duration(path.join(dir, cur.clip))) ?? sec;
    if (!cur.image || !(await exists(path.join(dir, cur.image)))) {
      const still = cur.clip.replace(/\.mp4$/, ".png");
      if (await this.frameAt(path.join(dir, cur.clip), path.join(dir, still), Math.min(clipSec - 0.2, Math.max(1, clipSec * 0.6)))) cur.image = still;
    }
    if (!cur.image) throw new Error("không lấy được khung hình của sơ đồ HyperFrames");
    this.log(job, `Cảnh ${i + 1}: xong sơ đồ HyperFrames (${clipSec.toFixed(1)} giây).`);
    return { image: cur.image, clip: cur.clip, clipSec };
  }

  /** A compare/process scene as a short LumReels clip; the LumReels job is kept so a retry follows it instead of starting over. */
  private async lumreelsSceneClip(job: JobWithSource, scene: Script["scenes"][number], i: number, seconds: number, dir: string, signal: AbortSignal): Promise<{ clip: string; clipSec: number }> {
    const lr = this.deps.lumreels!;
    const ref = job.sceneLumreels!;
    const clipSec = Math.max(10, Math.ceil(seconds + 0.5));
    const content = lumreelsSceneContent(scene, SCENE_KINDS[scene.kind ?? "process"]);
    const key = hash(content, ref.templateId, ref.model, String(clipSec));
    const media = (job.sceneMedia ??= {});
    const cur = media[i]?.key === key ? media[i] : (media[i] = { key });
    if (cur.clip && (await exists(path.join(dir, cur.clip)))) return { clip: cur.clip, clipSec };
    if (!cur.lumreelsJobId) {
      const voices = await lr.voices();
      // Its voice is muted under ours, but LumReels still needs one it knows.
      const voice = voices.includes(this.deps.defaultVoice) ? this.deps.defaultVoice : voices[0];
      cur.lumreelsJobId = (await lr.createJob({ templateId: ref.templateId, content, durationS: clipSec, voice, model: ref.model })).id;
      await this.save();
      this.log(job, `Cảnh ${i + 1}: LumReels vẽ sơ đồ (${clipSec} giây, mẫu ${ref.templateId}) — thường 5–10 phút…`);
    }
    const lrId = cur.lumreelsJobId;
    try {
      if (!(await this.waitLumreels(job, lrId, signal, `cảnh ${i + 1}`))) throw new Error("đã dừng");
    } catch (e) {
      if (!signal.aborted) cur.lumreelsJobId = undefined;
      throw e;
    }
    const name = `lr-scene-${i + 1}-${lrId}.mp4`;
    await lr.download(lrId, path.join(dir, name));
    cur.clip = name;
    return { clip: name, clipSec };
  }

  /** A motion scene: Muse draws the picture, then turns it into a 10-second clip. */
  private async museSceneClip(job: JobWithSource, scene: Script["scenes"][number], i: number, dir: string, signal: AbortSignal): Promise<Omit<SceneAsset, "audio" | "durationSec" | "captions">> {
    const redo = job.imageRedo?.[i];
    const request = `${scene.visual}${redo ? `\nSửa theo yêu cầu: ${redo.note}. (Lần vẽ ${redo.n + 1})` : ""}`;
    const key = hash(request, job.format);
    const media = (job.sceneMedia ??= {});
    const cur = media[i]?.key === key ? media[i] : (media[i] = { key });
    if (!cur.image || !(await exists(path.join(dir, cur.image)))) {
      this.log(job, `Cảnh ${i + 1}: Muse vẽ ảnh…`);
      cur.image = await this.museFile(job, "image", museImagePrompt(this.clean(job, request), REALISM_STYLE_VI, job.format), `muse-img-${key}`, signal);
      cur.clip = undefined;
      await this.save();
    }
    if (!cur.clip || !(await exists(path.join(dir, cur.clip)))) {
      this.log(job, `Cảnh ${i + 1}: Muse dựng clip chuyển động — vài phút…`);
      const motion = "Chuyển động thật của chính những gì trong ảnh, như ngoài đời; máy cầm tay gần như đứng yên.";
      cur.clip = await this.museFile(job, "video", museClipPrompt(motion, job.format), `muse-clip-${key}`, signal, path.join(dir, cur.image));
      await this.save();
    }
    const sec = (await this.clipTools().duration(path.join(dir, cur.clip))) ?? CLIP_SEC;
    const bad = await this.checkClip(job, cur.clip, sec, `cảnh ${i + 1}`, signal);
    return { image: cur.image, clip: cur.clip, clipSec: sec, clips: [{ file: cur.clip, sec, bad: bad.length ? bad : undefined }] };
  }

  /**
   * The text check on a clip: five frames across it; a frame with letters,
   * numbers or a logo marks the stretch around it, which no shot may use.
   * AI clips invent text the picture did not have (an airline's name on a
   * plane), so the picture's own check is not enough. Verdicts are kept per
   * frame, so a clip is looked at once.
   */
  private async checkClip(job: JobWithSource, file: string, sec: number, label: string, signal: AbortSignal): Promise<ClipFlag[]> {
    const check = this.deps.textCheck;
    if (!check) return [];
    const times = [0.4, sec * 0.25, sec * 0.5, sec * 0.75, sec - 0.4].map((t) => Math.round(Math.min(Math.max(0, t), Math.max(0, sec - 0.1)) * 10) / 10);
    const seen = (job.checkedImages ??= {});
    const key = (t: number) => `${file}@${t}`;
    const todo = [...new Set(times)].filter((t) => !seen[key(t)]);
    if (todo.length) {
      try {
        const reviewDir = path.join(this.jobDir(job.id), "review");
        await mkdir(reviewDir, { recursive: true });
        const paths = await this.clipTools().frames(path.join(this.jobDir(job.id), file), todo, reviewDir, `chk-${hash(file)}`);
        for (const [k, t] of todo.entries()) {
          if (signal.aborted) return [];
          seen[key(t)] = await check(paths[k]);
        }
      } catch (e) {
        if (signal.aborted) return [];
        this.log(job, `⚠ Không kiểm tra được chữ trong clip ${label} (${(e as Error).message}) — clip vẫn dùng, xem kỹ trước khi đăng.`);
        return [];
      }
    }
    // Half the gap between checked frames on each side, so the whole suspect stretch is avoided.
    const half = sec / 8 + 0.5;
    const flags = times.filter((t) => seen[key(t)] && !seen[key(t)].ok).map((t) => ({ from: Math.max(0, Math.round((t - half) * 10) / 10), to: Math.min(sec, Math.round((t + half) * 10) / 10), note: seen[key(t)].note }));
    if (flags.length) this.log(job, `⚠ Clip ${label} có chữ/logo (${flags[0].note}) ở giây ${flags.map((f) => `${f.from}–${f.to}`).join(", ")} — các đoạn này không được dùng.`);
    return flags;
  }

  /**
   * Shows each AI picture of the video to the text check (once per file) and
   * returns the scenes whose picture has text or numbers in it. A check that
   * cannot run is logged and blocks nothing.
   */
  private async checkImages(job: JobWithSource, signal: AbortSignal): Promise<{ scene: number; note: string }[]> {
    const check = this.deps.textCheck;
    const scenes = job.scenes ?? [];
    if (!check || job.imageSource === "stock") return [];
    const dir = this.jobDir(job.id);
    const seen = (job.checkedImages ??= {});
    // A LumReels clip or a Remotion diagram covers the picture, and a real photo may carry real signs.
    const todo = scenes.map((a, i) => ({ a, i })).filter(({ a }) => !a.image.startsWith("photo-") && !a.graphic && a.clipFit !== "contain");
    const fresh = todo.filter(({ a }) => !seen[a.image]);
    if (fresh.length) this.log(job, `Gemini kiểm tra chữ/số trong ${fresh.length} ảnh…`);
    for (const { a } of fresh) {
      if (signal.aborted) return [];
      try {
        seen[a.image] = await check(path.join(dir, a.image));
      } catch (e) {
        this.log(job, `⚠ Không kiểm tra được chữ trong ảnh (${(e as Error).message}) — bỏ qua bước kiểm tra lần này.`);
        break;
      }
    }
    await this.paintOutText(job, todo, seen, signal);
    if (signal.aborted) return [];
    job.imageChecks = todo.filter(({ a }) => seen[a.image]).map(({ a, i }) => ({ scene: i + 1, ok: seen[a.image].ok, note: seen[a.image].note }));
    const flagged = job.imageChecks.filter((c) => !c.ok);
    if (fresh.length) this.log(job, flagged.length ? `⚠ ${flagged.length} ảnh có chữ/số: cảnh ${flagged.map((c) => c.scene).join(", ")}.` : "Không ảnh nào có chữ/số.");
    return flagged;
  }

  /**
   * Text the check located is painted out with LaMa and the picture checked
   * again; when it comes back clean the scene uses the cleaned copy, so the
   * CEO is not asked to wait for a new drawing. Pictures still flagged go
   * to the review as before.
   */
  private async paintOutText(job: JobWithSource, todo: { a: SceneAsset; i: number }[], seen: Record<string, TextVerdict>, signal: AbortSignal): Promise<void> {
    const fix = this.deps.imageFix;
    const check = this.deps.textCheck;
    if (!fix || !check) return;
    const dir = this.jobDir(job.id);
    for (const item of todo) {
      const v = seen[item.a.image];
      if (!v || v.ok || !v.boxes?.length || signal.aborted) continue;
      const clean = `clean-${item.a.image.replace(/\.[a-z0-9]+$/i, "")}.png`;
      try {
        if (!(await exists(path.join(dir, clean)))) {
          this.log(job, `Cảnh ${item.i + 1}: LaMa xoá ${v.boxes.length} vùng chữ/logo…`);
          await fix.inpaint(path.join(dir, item.a.image), path.join(dir, clean), v.boxes, signal);
        }
        seen[clean] ??= await check(path.join(dir, clean));
      } catch (e) {
        if (signal.aborted) return;
        this.log(job, `⚠ Cảnh ${item.i + 1}: không xoá được chữ (${(e as Error).message}).`);
        continue;
      }
      if (!seen[clean].ok) {
        this.log(job, `Cảnh ${item.i + 1}: xoá xong vẫn còn chữ — để bạn quyết định.`);
        continue;
      }
      const old = item.a.image;
      item.a.image = clean;
      job.scenes![item.i] = { ...job.scenes![item.i], image: clean };
      const sc = job.collab?.scenes[item.i];
      if (sc?.image === old) sc.image = clean;
      this.log(job, `Cảnh ${item.i + 1}: đã tự xoá chữ/logo khỏi ảnh (LaMa), Gemini kiểm lại sạch.`);
    }
  }

  private async renderJob(job: JobWithSource, signal: AbortSignal): Promise<void> {
    if (!(await this.renderNow(job, signal))) return;
    if (job.engine === "collab" && this.reviewOn()) return this.setStage(job, "polishing", "Video đã dựng xong. Claude xem lại bản dựng…");
    this.afterRender(job, "Video đã dựng xong.");
  }

  private reviewOn(): boolean {
    return (this.deps.collab?.reviewRounds ?? 0) > 0 && this.deps.collab?.claudeSeesImages !== false;
  }

  private clipTools(): ClipTools {
    return this.deps.clipTools ?? createClipTools(this.deps.ffmpeg);
  }

  /** Renders the video as planned; false when the job was stopped meanwhile. */
  private async renderNow(job: JobWithSource, signal: AbortSignal): Promise<boolean> {
    const script = job.script!;
    const dir = this.jobDir(job.id);
    // Scenes nobody cut (slides engine, old jobs) get the automatic cut; every cut is then checked once more:
    // no shot too long, cuts on the voice's pauses, no clip window with text in it.
    job.scenes = job.scenes!.map((a) => {
      if (a.graphic || a.clipFit === "contain") return a.shots?.length ? a : { ...a, shots: autoShots(a, job.format) };
      const shots = a.shots?.length ? a.shots : autoShots(a, job.format);
      return { ...a, shots: normalizeShots(shots, a.durationSec, clipsOf(a), { format: job.format, breaks: speechBreaks(a.captions) }) };
    });
    const scenes = job.scenes;
    const hd = await this.sharpen(job, signal);
    if (signal.aborted) return false;
    const sfx = "sfx-whoosh.wav";
    if (!(await exists(path.join(dir, sfx)))) await writeFile(path.join(dir, sfx), whooshWav());
    const music = await this.musicFor(job, signal);
    if (signal.aborted) return false;
    job.musicUsed = music?.name;
    if (!music) job.musicCredit = undefined;
    if (music) this.log(job, `Nhạc nền: ${music.name}.`);
    this.log(job, "Đang dựng video (lần đầu Remotion tải Chrome ~100 MB)…");
    let last = -10;
    const { video, thumbnail, loudness } = await this.deps.renderer.render(
      this.jobDir(job.id),
      {
        format: job.format,
        // Muse clips are 24 fps: a 30 fps render repeats every fourth frame, a judder rea-video flags as AI.
        fps: job.engine === "collab" ? 24 : 30,
        title: script.title,
        thumbnailText: job.collab?.edit?.thumbnail.text ?? script.thumbnailText,
        thumbnailScene: job.collab?.edit ? job.collab.edit.thumbnail.scene - 1 : 0,
        scenes: scenes.map((a, i) => ({ ...a, image: hd.get(a.image) ?? a.image, onScreenText: job.collab?.edit ? job.collab.edit.scenes[i]?.onScreenText : script.scenes[i]?.onScreenText })),
        music: music ? { file: music.file, volume: MUSIC_VOLUME } : undefined,
        sfx,
      },
      (pct) => {
        if (pct - last >= 10) {
          last = pct;
          this.log(job, `Dựng video: ${pct}%`);
        }
      },
      signal,
    );
    if (signal.aborted) return false;
    if (loudness && loudness.after !== loudness.before) this.log(job, `Chuẩn hoá âm lượng: ${loudness.before.toFixed(1)} → ${loudness.after} LUFS (mức YouTube/Facebook phát).`);
    job.output = path.basename(video);
    job.thumbnail = path.basename(thumbnail);
    return true;
  }

  /**
   * Pictures too small for the closest crop (zoom 1.6) are sharpened once
   * with Real-ESRGAN; the render uses the sharp copy, the job keeps the
   * original name (checks and reviews stay keyed on it).
   */
  private async sharpen(job: JobWithSource, signal: AbortSignal): Promise<Map<string, string>> {
    const fix = this.deps.imageFix;
    const out = new Map<string, string>();
    if (!fix) return out;
    const dir = this.jobDir(job.id);
    const width = { short: 1080, square: 1080, long: 1920 }[job.format] * 1.6;
    const todo: [string, string][] = [];
    for (const a of job.scenes ?? []) {
      if (a.graphic || a.clipFit === "contain" || !a.image || out.has(a.image)) continue;
      const hd = `hd-${a.image.replace(/\.[a-z0-9]+$/i, "")}.png`;
      out.set(a.image, hd);
      if (!(await exists(path.join(dir, hd)))) todo.push([path.join(dir, a.image), path.join(dir, hd)]);
    }
    if (!todo.length) return out;
    this.log(job, `Real-ESRGAN làm nét ${todo.length} ảnh cho khung cận…`);
    try {
      const n = await fix.upscaleMany(todo, width, signal);
      this.log(job, n ? `Đã làm nét ${n} ảnh nhỏ hơn khung cận.` : "Ảnh đã đủ nét, giữ nguyên.");
    } catch (e) {
      if (signal.aborted) return out;
      this.log(job, `⚠ Không làm nét được ảnh (${(e as Error).message}) — dựng bằng ảnh gốc.`);
      for (const [src] of todo) out.delete(path.basename(src));
    }
    return out;
  }

  /** Tracks in the music folder (licensed by the CEO), with the first line of a `<track>.license.txt` beside each. */
  async musicTracks(): Promise<{ name: string; license?: string }[]> {
    const dir = this.musicDir();
    const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => MUSIC_RE.test(f)).sort();
    return (this.musicCache = await Promise.all(
      files.map(async (name) => {
        const license = await readFile(path.join(dir, `${name}.license.txt`), "utf8").then((t: string) => t.split("\n").map((l) => l.trim()).find(Boolean), () => undefined);
        return { name, license };
      }),
    ));
  }

  private musicDir(): string {
    return this.deps.musicDir ?? path.join(this.dataDir, "music");
  }

  /**
   * The job's background music, as a file in its folder (the renderer only
   * reads files there); undefined = no music. A track picked from the music
   * folder is used as is; "ai" composes one (ACE-Step), "openverse" fetches
   * a CC0 one; "auto" tries ACE-Step, then Openverse, then the folder, and
   * goes on without music when none works. Made music is kept per job, so a
   * re-render does not compose again.
   */
  private async musicFor(job: JobWithSource, signal: AbortSignal): Promise<{ name: string; file: string } | undefined> {
    const choice = job.music ?? "auto";
    if (choice === "none" || job.engine === "lumreels") return undefined;
    const dir = this.jobDir(job.id);
    const seconds = (job.scenes ?? []).reduce((n, a) => n + a.durationSec, 0) + 1;
    const mood = job.script?.music || job.musicMood || MOOD[job.audience ?? "general"];
    const fromFolder = async (name: string) => {
      const file = `music-${hash(name)}${path.extname(name).toLowerCase()}`;
      if (!(await exists(path.join(dir, file)))) await copyFile(path.join(this.musicDir(), name), path.join(dir, file));
      const license = (await this.musicTracks()).find((t) => t.name === name)?.license;
      job.musicCredit = { source: "folder", title: name, license: license ?? "" };
      return { name, file };
    };
    const made = async (provider: MusicProvider) => {
      const base = `music-${provider.kind}-${hash(mood, String(Math.ceil(seconds)), provider.kind)}`;
      const kept = job.musicCredit && job.musicUsed?.startsWith(base) ? job.musicUsed : undefined;
      if (kept && (await exists(path.join(dir, kept)))) return { name: kept, file: kept };
      this.log(job, provider.kind === "acestep" ? `ACE-Step sáng tác nhạc nền ${Math.ceil(seconds)} giây: "${mood}"…` : `Tìm nhạc CC0 trên Openverse: "${mood}"…`);
      const track = await provider.make({ mood, seconds, outBase: path.join(dir, base), seed: job.id }, signal);
      job.musicCredit = track.credit;
      const name = path.basename(track.file);
      return { name, file: name };
    };
    const { ai, stock } = this.deps.music ?? {};
    if (choice === "ai") {
      if (!ai) throw new Error("ACE-Step chưa cấu hình (ACESTEP_DIR) — chọn nguồn nhạc khác.");
      return made(ai);
    }
    if (choice === "openverse") {
      if (!stock) throw new Error("Nhạc Openverse đang tắt (VIDEO_MUSIC_STOCK=none).");
      return made(stock);
    }
    if (choice !== "auto") {
      if (!(await this.musicTracks()).some((t) => t.name === choice)) throw new Error(`Không còn bài nhạc "${choice}" trong thư mục nhạc.`);
      return fromFolder(choice);
    }
    for (const provider of [ai, stock]) {
      if (!provider) continue;
      try {
        return await made(provider);
      } catch (e) {
        if (signal.aborted) throw e;
        this.log(job, `⚠ ${provider.kind === "acestep" ? "ACE-Step" : "Openverse"} không cho được nhạc (${(e as Error).message}) — thử nguồn tiếp theo.`);
      }
    }
    const tracks = await this.musicTracks();
    if (tracks.length) return fromFolder(tracks[parseInt(hash(job.id).slice(0, 8), 16) % tracks.length].name);
    this.log(job, "⚠ Không có nguồn nhạc nào dùng được — dựng video không nhạc nền.");
    job.musicCredit = undefined;
    return undefined;
  }

  /**
   * Collab engine: Claude looks at frames of the render (two per scene) and
   * either approves or answers a corrected plan, which is rendered again —
   * up to reviewRounds times. When any part of it fails the video stops at
   * "failed", naming what failed and the stages it can be run again from.
   */
  private async polish(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const state = job.collab!;
    const round = (state.reviewRound ?? 0) + 1;
    if (!state.edit || !job.output || round > (this.deps.collab?.reviewRounds ?? 0)) return this.afterRender(job, round > 1 ? `Claude đã xem lại ${round - 1} vòng.` : "Video đã dựng xong.");
    let phase: "frames" | "claude" | "render" = "frames";
    try {
      const ctx = this.collabCtx(job, signal);
      const dir = this.jobDir(job.id);
      const reviewDir = path.join(dir, "review");
      await mkdir(reviewDir, { recursive: true });
      const picks = reviewPicks(job.scenes!);
      const paths = await this.clipTools().frames(path.join(dir, job.output), picks.map((p) => p.t), reviewDir, `r${round}`);
      if (signal.aborted) return;
      phase = "claude";
      const { plan: revised, changes } = await reviewEdit(job, job.script!, this.editScenes(job), state.edit, picks.map((p, k) => ({ scene: p.scene, at: p.at, label: p.label, path: paths[k] })), round, ctx, dir, state.reviewLog ?? []);
      if (signal.aborted) return;
      state.reviewRound = round;
      if (revised && changes) (state.reviewLog ??= []).push(`Vòng ${round}:\n${changes}`);
      if (!revised) return this.afterRender(job, `Claude xem bản dựng (vòng ${round}) và duyệt.`);
      this.applyPlan(job, revised);
      this.log(job, `Claude sửa kế hoạch dựng sau khi xem (vòng ${round}) — dựng lại…`);
      await this.save();
      phase = "render";
      // Still "polishing": the next pass looks at the new render, until the round cap.
      await this.renderNow(job, signal);
    } catch (e) {
      if (signal.aborted) return;
      const msg = (e as Error).message;
      const SKIP = { stage: "skip" as const, label: "Bỏ qua bước này, dùng bản dựng hiện có" };
      const POLISH = { stage: "polishing" as const, label: "Chạy lại bước Claude xem bản dựng" };
      const EDIT = { stage: "editing" as const, label: "Lên lại kế hoạch dựng từ đầu (Claude)" };
      const how = {
        frames: {
          what: "trích khung hình từ bản dựng",
          fix: "ffmpeg không chạy được hoặc file video hỏng: kiểm tra ffmpeg (brew install ffmpeg) rồi chạy lại bước này.",
          from: [POLISH, { stage: "rendering" as const, label: "Dựng lại video rồi xem lại" }, SKIP],
        },
        claude: {
          what: "Claude xem khung hình",
          fix: "Claude CLI lỗi, hết hạn mức hoặc trả lời sai định dạng: đợi hạn mức rồi chạy lại bước này, hoặc cho Claude lên lại kế hoạch dựng từ đầu.",
          from: [POLISH, EDIT, SKIP],
        },
        render: {
          what: "dựng lại theo kế hoạch Claude vừa sửa",
          // A render that failed half-way may have left a broken final.mp4: keeping it is not offered.
          fix: "Remotion lỗi khi dựng lại: chạy lại bước Dựng với kế hoạch đã sửa, hoặc lên lại kế hoạch dựng.",
          from: [{ stage: "rendering" as const, label: "Dựng lại với kế hoạch Claude vừa sửa" }, EDIT],
        },
      }[phase];
      job.retryFrom = how.from;
      this.log(job, `Cách xử lý: ${how.fix}`);
      throw new Error(`Bước Claude xem bản dựng lỗi khi ${how.what} (vòng ${round}): ${msg}`);
    }
  }

  private thumbInput(job: JobWithSource, text: string): RenderInput | undefined {
    const script = job.script!;
    if (job.scenes?.length) {
      return {
        format: job.format,
        fps: 30,
        title: script.title,
        thumbnailText: text,
        thumbnailScene: job.collab?.edit ? job.collab.edit.thumbnail.scene - 1 : 0,
        scenes: job.scenes,
      };
    }
    if (!job.thumbFrame) return undefined;
    return { format: job.format, fps: 30, title: script.title, thumbnailText: text, scenes: [{ image: job.thumbFrame, audio: "", durationSec: 1, captions: [] }] };
  }

  /** Draws the thumbnail again with new text; false when this renderer can't draw thumbnails alone. */
  private async redrawThumbnail(job: JobWithSource, text: string): Promise<boolean> {
    const input = this.thumbInput(job, text);
    if (!this.deps.renderer.thumbnail || !input) return false;
    const name = `thumb-${hash(text, job.format, ...input.scenes.map((x) => x.image))}.png`;
    if (!(await exists(path.join(this.jobDir(job.id), name)))) await this.deps.renderer.thumbnail(this.jobDir(job.id), input, name);
    job.thumbnail = name;
    return true;
  }

  /** The publishing pack: Gemini writes it (Claude if Gemini is not set, a copy of the script without either). */
  private async seoJob(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const script = job.script!;
    const mode = job.seoMode ?? "all";
    const back = job.seoBack ?? "final_review";
    if (mode !== "thumb") {
      const platforms = [this.deps.publisher.youtubeReady && "YouTube", this.deps.publisher.facebookReady && "Facebook"].filter(Boolean) as string[];
      const agent = this.deps.gemini ?? this.deps.claude;
      const name = agent === this.deps.gemini ? "Gemini" : "Claude";
      const what = { all: "tiêu đề, mô tả, 3 ý chính, hashtag, gợi ý tập tiếp", titles: "3 phương án tiêu đề", points: "3 ý chính", followups: "gợi ý tập tiếp theo" }[mode];
      this.log(job, `${agent ? name : "Bản sao kịch bản"}: ${what}…`);
      let by = agent ? name : "bản sao kịch bản";
      let draft = mockSeo(script);
      if (agent) {
        // The pack is a convenience: when the AI fails, the script's own text is used and the video goes on.
        try {
          draft = await this.askJson(agent, seoPrompt(job, script, platforms.length ? platforms : ["YouTube", "Facebook"]), job.topic || script.title, parseSeo, signal);
        } catch (e) {
          if (signal.aborted) return;
          by = "bản sao kịch bản";
          this.log(job, `⚠ ${name} không viết được gói xuất bản (${(e as Error).message}) — dùng chữ của kịch bản; bấm tạo lại để thử lại.`);
        }
      }
      if (signal.aborted) return;
      const merged = job.seo && mode !== "all" ? mergeSeo(job.seo, draft, mode) : draft;
      const series = job.seriesId ? this.series.find((x) => x.id === job.seriesId) : undefined;
      const voicesUsed = series ? [...new Set(script.scenes.flatMap((sc) => sc.lines.map((l) => this.voiceFor(l.speaker, series))))] : [job.voice || this.deps.defaultVoice];
      const cloned = (await this.voices().catch(() => [] as Voice[])).filter((v) => v.label === "Giọng nhái").map((v) => v.name);
      const clips = (job.scenes ?? []).filter((a) => a.clip);
      const checks = rightsChecks(job, {
        music: job.musicUsed ? job.musicCredit : undefined,
        clonedVoices: cloned,
        voicesUsed,
        aiImages: this.deps.images.ai?.kind,
        sceneClips: { lumreels: clips.some((a) => a.clipFit === "contain"), muse: clips.some((a) => a.clipFit !== "contain"), photos: (job.scenes ?? []).some((a) => a.image.startsWith("photo-")) },
      });
      job.seo = { ...merged, thumbnailText: merged.thumbnailText || script.thumbnailText, checks, by: mode === "all" ? by : (job.seo?.by ?? by), at: now() };
    }
    const seo = job.seo!;
    let drawn = false;
    if (mode === "all" || mode === "thumb") {
      // A drawing problem must not hold the video back: the old thumbnail stays.
      drawn = await this.redrawThumbnail(job, seo.thumbnailText).catch((e) => (this.log(job, `⚠ Không vẽ lại được ảnh bìa: ${(e as Error).message}`), false));
    }
    if (signal.aborted) return;
    job.seoMode = undefined;
    job.seoBack = undefined;
    this.setStage(job, back, back === "published" ? "Xong gói xuất bản." : `Xong gói xuất bản${drawn ? " và ảnh bìa" : ""}. Chờ bạn xem và quyết định đăng.`);
    if (back === "final_review") this.emit("finished", job);
  }

  /**
   * CEO's edits to the publishing pack; a new thumbnail text draws the
   * thumbnail again. action "regen" (with part: all, titles, points,
   * followups) lets the AI write it, or just that part, again.
   */
  async updateSeo(
    id: string,
    body: { action?: unknown; part?: unknown; title?: unknown; description?: unknown; hashtags?: unknown; tags?: unknown; thumbnailText?: unknown; keyPoints?: unknown },
  ): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "final_review" && job.stage !== "published") throw new UserError("Chỉ làm gói xuất bản khi video đã dựng xong.");
    if (!job.script) throw new UserError("Video này chưa có kịch bản.");
    if (body.action === "regen") {
      const part: SeoPart = body.part === "titles" || body.part === "points" || body.part === "followups" ? body.part : "all";
      if (job.stage === "published" && part === "all") throw new UserError("Video đã đăng: chỉ tạo lại được tiêu đề, ý chính hoặc gợi ý tập tiếp.");
      job.seoMode = job.seo ? part : "all";
      job.seoBack = job.stage;
      this.setStage(job, "seo", { all: "Viết gói xuất bản.", titles: "Viết lại tiêu đề.", points: "Viết lại 3 ý chính.", followups: "Gợi ý tập tiếp theo." }[job.seoMode]);
    } else {
      const seo = job.seo ?? { ...mockSeo(job.script), checks: [], by: "bạn", at: now() };
      const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
      const list = (v: unknown) => (typeof v === "string" ? v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : undefined);
      const title = text(body.title, 100);
      if (title === "") throw new UserError("Tiêu đề không được trống.");
      const oldThumb = seo.thumbnailText;
      Object.assign(seo, {
        title: title ?? seo.title,
        description: text(body.description, 4500) ?? seo.description,
        hashtags: list(body.hashtags)?.map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/\s+/g, "")) ?? seo.hashtags,
        tags: list(body.tags) ?? seo.tags,
        keyPoints: typeof body.keyPoints === "string" ? body.keyPoints.split("\n").map((x) => x.replace(/^[\s•\-*]+/, "").trim()).filter(Boolean).slice(0, 5) : seo.keyPoints,
        thumbnailText: text(body.thumbnailText, 60) ?? seo.thumbnailText,
        at: now(),
      });
      job.seo = seo;
      if (seo.thumbnailText === oldThumb || job.stage === "published") return void (await this.save());
      job.seoMode = "thumb";
      job.seoBack = "final_review";
      this.setStage(job, "seo", `Vẽ lại ảnh bìa với chữ "${seo.thumbnailText}".`);
    }
    await this.save();
    this.enqueue(id);
  }

  private async publishJob(job: JobWithSource): Promise<void> {
    const pending = (job as any).pendingPublish as { youtube: boolean; facebook: boolean; privacy: "public" | "unlisted" | "private"; publishAt?: string } | undefined;
    if (!pending) throw new Error("Không rõ cần đăng lên đâu.");
    const video = path.join(this.jobDir(job.id), job.output!);
    const thumb = job.thumbnail ? path.join(this.jobDir(job.id), job.thumbnail) : undefined;
    const meta = { script: publishText(job.script!, job.seo, job.musicCredit), niche: job.niche, privacy: pending.privacy, publishAt: pending.publishAt };
    const errors: string[] = [];
    if (pending.youtube && !job.publish.youtube?.id) {
      this.log(job, "Đang tải lên YouTube…");
      try {
        job.publish.youtube = { ...(await this.deps.publisher.youtube(video, thumb, meta)), ...(meta.publishAt ? { scheduledAt: meta.publishAt } : {}) };
        this.log(job, `YouTube: ${job.publish.youtube.url}${job.publish.youtube.error ? ` (${job.publish.youtube.error})` : ""}`);
      } catch (e) {
        errors.push((e as Error).message);
      }
      await this.save();
    }
    if (pending.facebook && !job.publish.facebook?.id) {
      this.log(job, "Đang tải lên Facebook…");
      try {
        job.publish.facebook = { ...(await this.deps.publisher.facebook(video, meta)), ...(meta.publishAt ? { scheduledAt: meta.publishAt } : {}) };
        this.log(job, `Facebook: ${job.publish.facebook.url}`);
      } catch (e) {
        errors.push((e as Error).message);
      }
    }
    // What went up stays up; a retry only sends what failed.
    if (errors.length) throw new Error(errors.join(" · "));
    delete (job as any).pendingPublish;
    this.setStage(job, "published", "Đã đăng.");
    this.emit("finished", job);
    await this.deps.endGeminiSession?.(geminiSessionOf(job.id)).catch(() => undefined);
  }

  // ---------------- collab engine ----------------

  private collabCtx(job: JobWithSource, signal: AbortSignal): CollabCtx {
    const { claude, gemini, muse, collab } = this.deps;
    if (!claude || !gemini || !muse?.media || !collab) throw new Error("Kiểu AI phối hợp cần Claude, Gemini và Muse thật (VIDEO_WRITER=real, MUSE_PROVIDER=real).");
    const state = (job.collab ??= { scenes: [], debate: [] });
    return {
      claude,
      gemini,
      muse,
      ...collab,
      geminiSession: geminiSessionOf(job.id),
      signal,
      log: (text) => this.log(job, text),
      record: (e) => {
        state.debate.push({ ...e, text: e.text.slice(0, 6000), at: now() });
        if (state.debate.length > MAX_DEBATE) state.debate.splice(0, state.debate.length - MAX_DEBATE);
        this.emit("change");
      },
    };
  }

  private geminiWebPausedUntil = 0;
  private geminiWebReady(): boolean {
    return Boolean(this.deps.geminiWeb) && Date.now() >= this.geminiWebPausedUntil;
  }

  /** An AI-collab picture: gemini.google.com in the strong model, else (or when it fails) Muse. */
  private async collabImage(job: JobWithSource, prompt: string, signal: AbortSignal, refs: string[]): Promise<string> {
    const id = hash(prompt, String(Date.now()));
    if (this.geminiWebReady()) {
      const tries = Math.max(1, this.deps.geminiWebAttempts ?? 5);
      for (let n = 1; n <= tries; n++) {
        try {
          return await this.deps.geminiWeb!.draw(prompt, this.jobDir(job.id), `gw-img-${id}`, refs, signal);
        } catch (e) {
          if (signal.aborted) throw e;
          const why = (e as Error).message.slice(0, 200);
          // Another scene already gave up on Gemini web (it draws side by side): stop here too.
          if (n < tries && !this.geminiWebReady()) {
            this.log(job, `⚠ Gemini web lỗi lần ${n}/${tries}: ${why} — Gemini web đang tạm bỏ qua, Muse vẽ thay.`);
            break;
          }
          if (n < tries) {
            const wait = (this.deps.geminiWebRetrySec ?? 10) * n;
            this.log(job, `⚠ Gemini web lỗi lần ${n}/${tries}: ${why} — vẽ lại sau ${wait} giây.`);
            await sleep(wait * 1000, signal);
            continue;
          }
          const min = this.deps.geminiWebPauseMin ?? 30;
          this.geminiWebPausedUntil = Date.now() + min * 60_000;
          this.log(job, `⚠ Gemini web lỗi ${tries} lần liên tiếp (lần cuối: ${why}) — Muse vẽ thay; bỏ qua Gemini web ${min} phút.`);
        }
      }
    }
    return this.museFile(job, "image", prompt, `muse-img-${id}`, signal, refs);
  }

  /** Asks Muse for one image or video and moves it into the job folder under a name made from what produced it. */
  private async museFile(job: JobWithSource, kind: "image" | "video", prompt: string, baseName: string, signal: AbortSignal, attach?: string | string[]): Promise<string> {
    const dir = this.jobDir(job.id);
    // One folder per request: requests run side by side on different accounts.
    const tmp = path.join(dir, `muse-tmp-${Math.random().toString(36).slice(2, 10)}`);
    await mkdir(tmp, { recursive: true });
    try {
      const files = (Array.isArray(attach) ? attach : attach ? [attach] : []).filter(Boolean);
      let res = await this.deps.muse!.media!(prompt, { dir: tmp, files: files.length ? files : undefined, signal, want: kind });
      // Muse sometimes answers in words (repeating the request) instead of making the file: ask once more.
      if (!res.files.some((f) => f.kind === kind) && !signal.aborted) {
        this.log(job, `Muse trả lời bằng chữ thay vì ${kind === "image" ? "ảnh" : "video"} — gửi lại một lần.`);
        res = await this.deps.muse!.media!(`${prompt}\nChỉ cần trả về ${kind === "image" ? "ảnh" : "video"}, không trả lời bằng chữ.`, { dir: tmp, files: files.length ? files : undefined, signal, want: kind });
      }
      const pick = res.files.find((f) => f.kind === kind);
      if (!pick) throw new Error(`Muse không trả về ${kind === "image" ? "ảnh" : "video"}. Muse trả lời: ${res.reply.slice(0, 300) || "(trống)"}`);
      const name = `${baseName}.${pick.ext}`;
      await rename(pick.path, path.join(dir, name));
      return name;
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  /**
   * For a retry of chosen scenes: returns, per scene index, the old error to
   * keep (scene not chosen and still failed) or undefined (do the scene).
   */
  private takeRetryScope(job: JobWithSource): (i: number) => { scene: number; error: string } | undefined {
    const only = job.retryOnly;
    const old = job.sceneErrors ?? [];
    job.retryOnly = undefined;
    if (!only) return () => undefined;
    return (i) => (only.includes(i) ? undefined : old.find((e) => e.scene === i + 1));
  }

  /** Records the scenes that failed in this stage; throws so the job stops at "failed" with them listed. */
  private failScenes(job: JobWithSource, errors: { scene: number; error: string }[]): void {
    job.sceneErrors = errors.length ? errors.sort((a, b) => a.scene - b.scene) : undefined;
    if (errors.length) throw new Error(`${errors.length} cảnh lỗi (${errors.map((e) => e.scene).join(", ")}). Các cảnh khác đã xong — chạy lại riêng từng cảnh hoặc tất cả cảnh lỗi.`);
  }

  /**
   * Runs one Muse request per scene, as many at once as the pool has
   * accounts (the pool still keeps two profiles of one Muse user apart).
   * A failed scene does not stop the others; the failures are returned
   * (1-based) so each can be retried on its own.
   */
  private async eachMuse(job: JobWithSource, scenes: number[], signal: AbortSignal, run: (i: number) => Promise<void>): Promise<{ scene: number; error: string }[]> {
    const limit = Math.max(1, Math.min(this.deps.muse?.parallel ?? 1, scenes.length));
    if (limit > 1) this.log(job, `Gửi Muse ${limit} cảnh cùng lúc (${this.deps.muse?.parallel} tài khoản).`);
    let next = 0;
    const errors: { scene: number; error: string }[] = [];
    job.work = { done: 0, total: scenes.length };
    const worker = async () => {
      while (next < scenes.length && !signal.aborted) {
        const i = scenes[next++];
        try {
          await run(i);
        } catch (err) {
          if (signal.aborted) return;
          errors.push({ scene: i + 1, error: (err as Error).message });
          this.log(job, `⚠ Cảnh ${i + 1} lỗi: ${(err as Error).message}`);
        }
        job.work = { done: (job.work?.done ?? 0) + 1, total: scenes.length };
        this.emit("change");
      }
    };
    await Promise.all(Array.from({ length: limit }, worker));
    return errors;
  }

  /** Voice as usual; pictures: Gemini writes the requests from Claude's brief, Muse draws them; then the CEO looks. */
  private async produceCollab(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const ctx = this.collabCtx(job, signal);
    const state = job.collab!;
    const script = job.script!;
    const dir = this.jobDir(job.id);
    await mkdir(dir, { recursive: true });
    const skip = this.takeRetryScope(job);
    const voiced: Omit<SceneAsset, "image">[] = [];
    const voiceErrors: { scene: number; error: string }[] = [];
    for (const [i, scene] of script.scenes.entries()) {
      if (signal.aborted) return;
      this.log(job, `Cảnh ${i + 1}/${script.scenes.length}: giọng đọc…`);
      try {
        voiced.push(await this.voiceScene(job, scene, i, dir));
      } catch (err) {
        if (signal.aborted) return;
        voiceErrors.push({ scene: i + 1, error: `Giọng đọc: ${(err as Error).message}` });
      }
    }
    // Without the voice of every scene nothing can be shown for review; the pictures wait for the retry.
    this.failScenes(job, voiceErrors);
    // A scene whose words or picture idea changed (a rewrite) starts over; the rest keep their picture.
    state.scenes = script.scenes.map((sc, i) => {
      const key = hash(job.format, sc.visual, ...sc.lines.map((l) => l.text));
      const old = state.scenes[i];
      return old && old.key === key ? old : { key };
    });
    const missing: number[] = [];
    const kept: { scene: number; error: string }[] = [];
    // Compare/process scenes become HyperFrames motion graphics when asked: Claude builds them while Muse draws the rest.
    const asGraphic = (i: number) => job.sceneGraphics === "hyperframes" && this.hyperframesReady() && ["compare", "process"].includes(script.scenes[i].kind ?? "");
    const graphics: number[] = [];
    for (const [i, sc] of state.scenes.entries()) {
      if (!(sc.redo || !sc.image || !(await exists(path.join(dir, sc.image))) || Boolean(sc.graphic) !== asGraphic(i))) continue;
      const old = skip(i);
      old ? kept.push(old) : asGraphic(i) ? graphics.push(i) : missing.push(i);
    }
    const toWrite = missing.filter((i) => !state.scenes[i].request || state.scenes[i].redo);
    if (toWrite.length) {
      const res = await imageRequests(job, job.research ?? "", script, toWrite.map((i) => ({ scene: i + 1, previous: state.scenes[i].request, note: state.scenes[i].redo })), ctx, state.style, state.cast ?? []);
      if (signal.aborted) return;
      state.style ||= res.style;
      // New recurring subjects are added; those already drawn keep their description.
      const cast = (state.cast ??= []);
      for (const c of res.cast) if (!cast.some((x) => x.id === c.id)) cast.push(c);
      for (const r of res.scenes) Object.assign(state.scenes[r.scene - 1], { request: r.request, uses: (r.uses ?? []).filter((u) => cast.some((c) => c.id === u)) });
      await this.save();
    }
    // Continuity: the first scene showing a recurring subject is drawn first; later scenes get its picture as a reference.
    const anchorOf = (id: string) => state.scenes.findIndex((x) => x.uses?.includes(id));
    const isAnchor = (i: number) => (state.scenes[i].uses ?? []).some((id) => anchorOf(id) === i);
    const graphicErrors: { scene: number; error: string }[] = [];
    const building = (async () => {
      for (const i of graphics) {
        if (signal.aborted) return;
        const sc = state.scenes[i];
        try {
          const hf = await this.hyperframesSceneClip(job, script.scenes[i], i, voiced[i].durationSec, dir, signal, sc.redo);
          Object.assign(sc, { image: hf.image, clip: hf.clip, clipSec: hf.clipSec, clipKey: hf.image, parts: [hf.clip], clipLens: [hf.clipSec], motions: [], motion: undefined, graphic: true, redo: undefined });
          await this.save();
        } catch (e) {
          if (!signal.aborted) graphicErrors.push({ scene: i + 1, error: `Sơ đồ HyperFrames: ${(e as Error).message}` });
        }
      }
    })();
    let drawn = 0;
    const draw = async (i: number) => {
      const sc = state.scenes[i];
      const refs = (sc.uses ?? [])
        .map((id) => ({ id, at: anchorOf(id) }))
        .filter((r) => r.at >= 0 && r.at !== i && state.scenes[r.at].image)
        .slice(0, 3);
      const files: string[] = [];
      for (const r of refs) if (await exists(path.join(dir, state.scenes[r.at].image!))) files.push(path.join(dir, state.scenes[r.at].image!));
      const items = refs.filter((_, k) => files[k]).map((r) => state.cast!.find((c) => c.id === r.id)!);
      this.log(job, `${this.geminiWebReady() ? `Gemini ${this.deps.geminiWeb!.mode}` : "Muse"} vẽ ảnh cảnh ${i + 1}${items.length ? ` (giữ đúng ${items.map((c) => c.id).join(", ")} theo ảnh cảnh ${[...new Set(refs.map((r) => r.at + 1))].join(", ")})` : ""}…`);
      const prompt = museImagePrompt(this.clean(job, sc.request!), state.style, job.format, items);
      sc.image = await this.collabImage(job, prompt, signal, files);
      sc.redo = undefined;
      sc.graphic = undefined;
      sc.clip = sc.clipKey = sc.motion = undefined;
      this.log(job, `Xong ảnh cảnh ${i + 1} (${++drawn}/${missing.length}).`);
      await this.save();
    };
    const drawErrors = [...(await this.eachMuse(job, missing.filter(isAnchor), signal, draw))];
    if (signal.aborted) return;
    drawErrors.push(...(await this.eachMuse(job, missing.filter((i) => !isAnchor(i)), signal, draw)));
    await building;
    if (signal.aborted) return;
    this.failScenes(job, [...kept, ...drawErrors, ...graphicErrors]);
    job.scenes = voiced.map((v, i) => {
      const sc = state.scenes[i];
      return sc.graphic ? { ...v, image: sc.image!, clip: sc.clip, clipSec: sc.clipSec, clipStart: 0, rate: 1, clipFit: "contain" as const } : { ...v, image: sc.image! };
    });
    await this.checkImages(job, signal);
    if (signal.aborted) return;
    this.setStage(job, "image_review", `Đã vẽ xong ${script.scenes.length} ảnh${missing.length < script.scenes.length ? ` (vẽ mới ${missing.length})` : ""}. Chờ bạn duyệt ảnh.`);
    this.emit("finished", job);
  }

  /**
   * Gemini writes each scene's camera moves — one per 10-second Muse clip,
   * several (different angles of the same picture) for a long scene; Muse
   * makes them from the approved picture, each is measured, and Claude
   * cuts short shots out of them.
   */
  private async animate(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const ctx = this.collabCtx(job, signal);
    const state = job.collab!;
    const dir = this.jobDir(job.id);
    const tools = this.clipTools();
    const skip = this.takeRetryScope(job);
    const need: number[] = [];
    const kept: { scene: number; error: string }[] = [];
    for (const [i, sc] of state.scenes.entries()) {
      if (!(sc.clipKey !== sc.image || !sc.clip || !(await exists(path.join(dir, sc.clip))))) continue;
      const old = skip(i);
      old ? kept.push(old) : need.push(i);
    }
    // Motions are written once per picture; a retry keeps them and the clips already made.
    const toPlan = need.filter((i) => !state.scenes[i].motions?.length || state.scenes[i].clipKey !== state.scenes[i].image);
    if (toPlan.length) {
      const plans = await motionRequests(job, job.research ?? "", job.script!, toPlan.map((i) => ({ scene: i + 1, image: state.scenes[i].request ?? "", seconds: job.scenes![i].durationSec })), ctx);
      if (signal.aborted) return;
      for (const p of plans) Object.assign(state.scenes[p.scene - 1], { motions: p.motions, motion: p.motions[0], parts: [], clipLens: [], clip: undefined, clipSec: undefined });
      await this.save();
    }
    let made = 0;
    const clipErrors = await this.eachMuse(job, need, signal, async (i) => {
      const sc = state.scenes[i];
      const motions = sc.motions?.length ? sc.motions : [sc.motion ?? "Chuyển động tự nhiên"];
      const parts = (sc.parts ??= []);
      const lens = (sc.clipLens ??= []);
      for (const [k, motion] of motions.entries()) {
        if (parts[k] && (await exists(path.join(dir, parts[k])))) continue;
        this.log(job, `Muse dựng clip cảnh ${i + 1}${motions.length > 1 ? ` (góc ${k + 1}/${motions.length})` : ""} — vài phút…`);
        const prompt = museClipPrompt(this.clean(job, motion), job.format);
        parts[k] = await this.museFile(job, "video", prompt, `muse-clip-${hash(sc.image!, motion)}`, signal, path.join(dir, sc.image!));
        // Muse always makes 10 s, but trust the file, not the promise.
        lens[k] = (await tools.duration(path.join(dir, parts[k]))) ?? CLIP_SEC;
        // A clip where nothing moves reads as a slideshow: Muse gets one more try with the motion spelt out.
        const still = (sc.clipStill ??= []);
        still[k] = (await this.isStill(tools, path.join(dir, parts[k])));
        if (still[k] && !signal.aborted) {
          this.log(job, `Clip cảnh ${i + 1}${motions.length > 1 ? ` góc ${k + 1}` : ""} gần như đứng yên — Muse làm lại với chuyển động rõ hơn…`);
          const again = await this.museFile(job, "video", museClipPrompt(`${this.clean(job, motion)} ${MORE_MOTION}`, job.format), `muse-clip-${hash(sc.image!, motion, "more")}`, signal, path.join(dir, sc.image!));
          const sec = (await tools.duration(path.join(dir, again))) ?? CLIP_SEC;
          const stillAgain = await this.isStill(tools, path.join(dir, again));
          if (!stillAgain) [parts[k], lens[k], still[k]] = [again, sec, false];
          else this.log(job, `⚠ Clip cảnh ${i + 1} vẫn gần như đứng yên — Claude chỉ dùng một đoạn ngắn, còn lại cắt khung ảnh.`);
        }
        await this.save();
      }
      if (signal.aborted) return;
      parts.length = lens.length = motions.length;
      if (sc.clipStill) sc.clipStill.length = parts.length;
      const flags = (sc.clipFlags ??= []);
      for (const [k, part] of parts.entries()) flags[k] = await this.checkClip(job, part, lens[k], `cảnh ${i + 1}${parts.length > 1 ? ` góc ${k + 1}` : ""}`, signal);
      flags.length = parts.length;
      sc.clip = parts[0];
      sc.clipSec = lens[0];
      sc.clipKey = sc.image;
      this.log(job, `Xong clip cảnh ${i + 1}: ${parts.length} góc, ${lens.map((l) => `${l.toFixed(1)} s`).join(" + ")} (${++made}/${need.length}).`);
      await this.save();
    });
    if (signal.aborted) return;
    this.failScenes(job, [...kept, ...clipErrors]);
    this.setStage(job, "editing", `Muse đã dựng xong clip của ${state.scenes.length} cảnh.`);
  }

  /** Claude plans the cut; Remotion then renders it with the voice and captions. */
  private async edit(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const ctx = this.collabCtx(job, signal);
    const state = job.collab!;
    const plan = await editPlan(job, job.script!, this.editScenes(job), ctx);
    if (signal.aborted) return;
    state.reviewRound = 0;
    state.reviewLog = [];
    this.applyPlan(job, plan);
    this.setStage(job, "rendering", `Claude lên xong kế hoạch dựng; thumbnail lấy cảnh ${plan.thumbnail.scene}.`);
  }

  /** What Claude edits from: narration and the measured clip of each scene. */
  private editScenes(job: JobWithSource): EditScene[] {
    return job.scenes!.map((a, i) => ({ seconds: a.durationSec, breaks: speechBreaks(a.captions), clips: this.sceneClips(job, i).map((c) => ({ sec: c.sec, motion: c.motion, bad: c.bad, still: c.still })) }));
  }

  /** A collab scene's clips (one per camera move) with their measured length. */
  private sceneClips(job: JobWithSource, i: number): { file: string; sec: number; motion?: string; bad?: ClipFlag[]; still?: boolean }[] {
    const sc = job.collab!.scenes[i];
    const parts = sc?.parts?.length ? sc.parts : sc?.clip ? [sc.clip] : [];
    return parts.map((file, k) => ({ file, sec: sc.clipLens?.[k] ?? CLIP_SEC, motion: sc.motions?.[k] ?? (k === 0 ? sc.motion : undefined), bad: sc.clipFlags?.[k]?.length ? sc.clipFlags[k] : undefined, still: sc.clipStill?.[k] || undefined }));
  }

  private async isStill(tools: ClipTools, file: string): Promise<boolean> {
    const m = await tools.motion?.(file);
    return m !== undefined && m < STILL_SCORE;
  }

  private applyPlan(job: JobWithSource, plan: EditPlan): void {
    const state = job.collab!;
    state.edit = plan;
    job.scenes = job.scenes!.map((a, i) => {
      const { onScreenText: _ost, ...cut } = plan.scenes[i];
      const clips = this.sceneClips(job, i).map(({ file, sec, bad }) => ({ file, sec, bad }));
      // A HyperFrames diagram plays whole: no crops, no windows, whatever the plan says.
      if (state.scenes[i]?.graphic) return { ...a, ...cut, clip: clips[0]?.file, clipSec: clips[0]?.sec, clips, shots: undefined, clipStart: 0, rate: 1, clipFit: "contain" as const };
      return { ...a, clip: clips[0]?.file, clipSec: clips[0]?.sec, clips, ...cut };
    });
  }

  /** An AI-written prompt without the words that make pictures look generated; what was removed is logged. */
  private clean(job: JobWithSource, text: string): string {
    const { text: out, removed } = sanitizePrompt(text);
    if (removed.length) this.log(job, `Bỏ từ làm ảnh trông "AI" khỏi yêu cầu: ${removed.join(", ")}.`);
    return out;
  }

  // ---------------- helpers ----------------

  private voiceFor(speaker: string, series?: Series): string {
    if (!series || speaker === "narrator") return series?.narratorVoice || this.deps.defaultVoice;
    return series.characters.find((c) => c.name === speaker)?.voice || this.deps.defaultVoice;
  }

  private imagePrompt(visual: string, speakers: string[], job: JobWithSource, series?: Series, redo?: { note: string; n: number }): { prompt: string; refs: string[] } {
    if (job.imageSource === "stock") return { prompt: visual, refs: [] };
    // A redraw changes the prompt, so the picture (named and seeded by its prompt) is new.
    const fix = redo ? `\nOwner's correction (${redo.n}): ${redo.note}. Absolutely no text, letters, digits or signs with writing anywhere.` : "";
    if (!series) {
      return { prompt: `${visual}. Style: ${this.deps.explainerStyle ?? REALISM_STYLE}. No text, letters, captions, signature or watermark in the image.${fix}`, refs: [] };
    }
    const lower = visual.toLowerCase();
    const cast = series.characters.filter((c) => speakers.includes(c.name) || lower.includes(c.name.toLowerCase())).slice(0, 3);
    const looks = cast.map((c) => `${c.name}: ${c.look}`).join("; ");
    const refs = cast.filter((c) => c.refImage).map((c) => path.join(this.seriesDir(series.id), c.refImage!));
    return {
      prompt: `${visual}${looks ? `\nCharacters in this frame — ${looks}.` : ""}\nArt style: ${series.style}. Cinematic composition. No text, letters, captions, signature or watermark in the image.${fix}`,
      refs,
    };
  }

  private previousEpisodes(seriesId: string, before: number): { episode: number; summary: string }[] {
    return this.jobs
      .filter((j) => j.seriesId === seriesId && (j.episode ?? 0) < before && j.script?.summary && ["final_review", "publishing", "published"].includes(j.stage))
      .sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0))
      .slice(-12)
      .map((j) => ({ episode: j.episode ?? 0, summary: j.script!.summary! }));
  }

  /** Asks for JSON and gives the model one chance to fix an invalid answer, with the parse error. */
  private async askJson<T>(agent: Agent, prompt: string, title: string, parse: (t: string) => T, signal?: AbortSignal, model?: string): Promise<T> {
    let res = await agent.send(prompt, { title }, { signal, model });
    try {
      return parse(res.content);
    } catch (err) {
      if (signal?.aborted) throw err;
      res = await agent.send(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, { title }, { signal, model });
      try {
        return parse(res.content);
      } catch (err2) {
        throw new Error(`Kịch bản không hợp lệ sau 2 lần: ${(err2 as Error).message}`);
      }
    }
  }

  private setStage(job: JobWithSource, stage: VideoStage, note?: string): void {
    job.stage = stage;
    job.work = undefined;
    if (stage !== "failed") job.retryFrom = undefined;
    (job.stageLog ??= []).push({ stage, at: now() });
    if (job.stageLog.length > MAX_STAGE_LOG) job.stageLog.splice(0, job.stageLog.length - MAX_STAGE_LOG);
    if (stage !== "failed") job.failedStage = undefined;
    if (note) this.log(job, note);
    job.updatedAt = now();
  }

  private log(job: VideoJob, text: string): void {
    job.progress.push({ at: now(), text });
    if (job.progress.length > MAX_PROGRESS) job.progress.splice(0, job.progress.length - MAX_PROGRESS);
    job.updatedAt = now();
    this.emit("change");
  }

  close(): void {
    this.stopQuota?.();
    this.running?.abort.abort();
    this.deps.tts.close?.();
    this.deps.images.ai?.close?.();
    void this.deps.geminiWeb?.close();
    this.deps.lumreels?.close();
    this.deps.music?.ai?.close?.();
  }
}

/** Waits, but returns early (without throwing) when the job is stopped. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });
}

/** Cut pairs the frame review looks at, at most this many: a frame just before and just after each. */
const REVIEW_CUTS = 12;

/**
 * What Claude looks at in the render: both sides of the cuts (scene changes
 * and cuts inside a scene) — where smoothness is decided — and the middle of
 * any scene none of those reached, for text over the picture.
 */
export function reviewPicks(scenes: SceneAsset[]): { scene: number; at: number; t: number; label: string }[] {
  const cuts: { scene: number; t: number; inScene: number; label: string }[] = [];
  let start = 0;
  for (const [i, a] of scenes.entries()) {
    if (i > 0) cuts.push({ scene: i + 1, t: start, inScene: 0, label: `Cắt cảnh ${i} → cảnh ${i + 1} (${a.transition ?? "cut"})` });
    let at = 0;
    for (const [k, sh] of (a.shots ?? []).entries()) {
      if (k > 0) cuts.push({ scene: i + 1, t: start + at, inScene: at, label: `Cảnh ${i + 1}, đoạn ${k} → ${k + 1} (${sh.cut ?? "cut"})` });
      at += sh.sec;
    }
    start += a.durationSec;
  }
  const step = Math.max(1, cuts.length / REVIEW_CUTS);
  const chosen = cuts.length <= REVIEW_CUTS ? cuts : Array.from({ length: REVIEW_CUTS }, (_, k) => cuts[Math.floor(k * step)]);
  const picks: { scene: number; at: number; t: number; label: string }[] = [];
  for (const c of chosen) {
    picks.push({ scene: c.scene - (c.inScene === 0 && c.scene > 1 ? 1 : 0), at: 0, t: Math.max(0, c.t - 0.07), label: `${c.label} — ngay trước` });
    // After a crossfade (~0.2 s) has finished, so the frame shows the new shot.
    picks.push({ scene: c.scene, at: c.inScene + 0.25, t: c.t + 0.25, label: `${c.label} — ngay sau` });
  }
  start = 0;
  for (const [i, a] of scenes.entries()) {
    if (!picks.some((p) => p.scene === i + 1)) picks.push({ scene: i + 1, at: a.durationSec / 2, t: start + a.durationSec / 2, label: `Giữa cảnh ${i + 1}` });
    start += a.durationSec;
  }
  return picks.sort((x, y) => x.t - y.t);
}

/** A download name: no diacritics, no spaces. */
function fileSlug(title: string): string {
  return (
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .replace(/[^\w]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .toLowerCase() || "video"
  );
}

function parseFormat(v: string | undefined): VideoFormat {
  return v === "long" || v === "square" ? v : "short";
}

/** Unset = what the frame used to mean: vertical about a minute, horizontal several minutes. */
function parseDuration(v: string | undefined, format: VideoFormat): VideoDuration {
  if (v === "30s" || v === "60s" || v === "3-5m") return v;
  return format === "long" ? "3-5m" : "60s";
}
