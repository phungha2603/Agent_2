import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { access, copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Agent } from "../../types.js";
import type { MuseAgent } from "../../agents/muse.js";
import { MORE_MOTION, lockedOff, sanitizePrompt } from "./realism.js";
import { autoShots, clipsOf, addCallout, normalizeShots, saidAt, speechBreaks, timeMarks } from "./shots.js";
import { measureLufs, measureMix, shortTermLoudness, type MusicProvider } from "./music.js";
import type { GeminiWebImages } from "./geminiWeb.js";
import { CLIP_SEC, anglePicturePrompt, castIdOf, turnsFace, editPlan, imageRequests, motionRequests, museClipPrompt, museImagePrompt, researchDebate, reviewScript, reviewEdit, scriptDebate, type CastItem, type CollabCtx, type CollabState, type EditPlan, type EditScene } from "./collab.js";
import { STILL_SCORE, STILL_SCORE_LOCKED, createClipTools, run, type ClipTools } from "./clipTools.js";
import { UserError } from "../../orchestrator/scheduler.js";
import { captionChunksAligned, concatPcm, encodeWav, parseWav, voicedRange, wavDurationSec, whooshWav, type Pcm } from "./media.js";
import type { TtsProvider, Voice } from "./providers.js";
import { sanitizeYoutubeTags, type Publisher } from "./publish.js";
import type { Renderer } from "./render.js";
import { lumreelsContent, lumreelsDuration, narrationMatch, type LumreelsClient, type LumreelsTemplate } from "./lumreels.js";
import { spawn } from "node:child_process";
import { parsePolish, polishPrompt, scriptLint, biblePrompt, mockWriter, outlinePrompt, parseBible, parseScript, researchPrompt, scriptPrompt, spokenWords } from "./script.js";
import { estimates, FLOW, type Engine } from "./eta.js";
import { buildChapters, chapterBriefs, keyPointsBlock, mergeSeo, mockSeo, parseSeo, photoCreditLines, planChapters, publishText, rightsChecks, seoChecks, seoPrompt, type SeoPart } from "./seo.js";
import { applyFx, cleanFx, NO_FX, isPlain, type VoiceFx } from "./voiceFx.js";
import { downloadSourcePhotos } from "./sourcePhotos.js";
import { MAX_SOURCES, fetchSources, linksIn, parseAudience, parseHook } from "./brief.js";
import type { TextCheck, TextVerdict } from "./textCheck.js";
import type { Locate } from "./locate.js";
import type { ClipWatch } from "./clipWatch.js";
import { drawerLogoBox, imageSize, type ImageFix } from "./imageFix.js";
import { videoCapabilities } from "./capabilities.js";
import { clearClipSlots, removeClipSlot } from "./clipSlots.js";
import { childEnv, safeVoiceName } from "./env.js";
import { VideoStore } from "./store.js";
import { BED_LUFS, BED_UNDER_VOICE_DB, SPOT_MEAN_DB, SPOT_UNDER_VOICE_DB, gainUnder, voiceDb, type SfxKind, type SfxLibrary } from "./sfx.js";
import { parseBreakdown, referenceBrief, type ReaVideo } from "./aiLook.js";
import type { ModelRow } from "./modelMap.js";
import type { StrongGemini } from "../../agents/antigravity.js";
import { cutFlags, FIX_KINDS, fixedScenes, parseProposal, parseReview, proposePrompt, reviewPrompt, shotFrames, type AiFixState, type FixItem, type ShotReview } from "./aiFix.js";
import { renderHyperframesScene } from "./hyperframes.js";
import { loadPromptLibrary, type PromptLibrary } from "./promptLibrary.js";
import { FILM_CHECK, FILM_REVIEW_ROUNDS, FRAME, STYLE_CHANGE, buildStyledFilm, checkIssues, cuesSrt, filmCues, isStyleChange, mixProblem, stemProblems, STEM_RULES, countingClaude, filmReviewPrompt, filmWatchPrompt, fixStyledFilm, listStyles, parseBlack, parseFilmCheck, parseFilmReview, parseFilmWatch, realitySection, reviewTimes, safeArg, styleDebate, type FilmBrief, type FilmCue, type FilmFrame, type FilmIssue, type FilmStyle, type FixMode, type StyledState } from "./styledFilm.js";
import { fileURLToPath } from "node:url";
import { langOf, type Language } from "./types.js";
import type { Callout, Character, ClipFlag, RenderInput, SceneAsset, Script, Series, VideoDuration, VideoFormat, VideoJob, VideoStage } from "./types.js";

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

const geminiSessionOf = (jobId: string) => `video-${jobId}`;

export interface VideoDeps {
  /** Which model runs each step, for the model table on /video. */
  models?: ModelRow[];
  dataDir?: string;
  /** null = the mock writer (no Gemini/Claude configured). */
  gemini: Agent | null;
  /** AI collab pictures from the Gemini app (iPhone) or gemini.google.com; once set, Muse never draws in its place. Unset = Muse draws. */
  geminiWeb?: GeminiWebImages;
  /** Tries per picture before its scene is reported as failed (default 5). */
  geminiWebAttempts?: number;
  /** Seconds before the next try; grows with each failure (default 10, 20, 30…). */
  geminiWebRetrySec?: number;
  /** Gemini on gemini.google.com watching the whole built film as a video (VIDEO_FILM_REVIEW_VIA=web). Unset = single frames through `strong`. */
  filmWatch?: { model: string; watch: NonNullable<GeminiWebImages["watch"]>; close?(): Promise<void> };
  /** The plan's Gemini through Antigravity, called directly for the AI-look review (other models of the plan, frames attached). */
  strong?: StrongGemini;
  /** Models of the AI-look fix: the one that looks at the frames, the one that plans the fixes. */
  aiFixModels?: { review: string; propose: string };
  /** Deletes the Antigravity conversation Gemini kept for a video (AI collab), once the video needs it no more. */
  endGeminiSession?: (session: string) => Promise<void>;
  claude: Agent | null;
  tts: TtsProvider;
  renderer: Renderer;
  publisher: Publisher;
  /** Where English videos are posted: their own channel and page. Unset = they are not posted from here. */
  publisherEn?: Publisher;
  defaultVoice: string;
  /** Voice of an English video when none is chosen. */
  defaultVoiceEn?: string;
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
    /** Model of the visual researcher (field research on the web, picture requests of explainers), reached through `strong`; unset = neither. */
    visualModel?: string;
  };
  /** ffmpeg/ffprobe work on clips; default from `ffmpeg`. */
  clipTools?: ClipTools;
  /** Licensed background music the CEO put there; default data/video/music. */
  musicDir?: string;
  /** Music made per video: ACE-Step composes, Openverse (CC0) is the fallback. */
  music?: { ai?: MusicProvider; stock?: MusicProvider };
  /** Reads AI pictures for stray text/numbers before the render (Gemini vision); unset = no check. */
  textCheck?: TextCheck;
  /** Finds the things the cut points at in their pictures (Gemini vision); unset = no marks are drawn. */
  locate?: Locate;
  /** Watches each generated clip as video for motion no real footage has; unset = clips are checked by frames only. */
  clipWatch?: ClipWatch;
  /** LaMa paints out the text the check found; Real-ESRGAN sharpens pictures too small for a close crop. */
  imageFix?: ImageFix;
  /** Ambience and spot sounds under the voice (the local folder first, then Openverse CC0). */
  sfx?: SfxLibrary;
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
  failedStage?: VideoStage;
  /** Explainer narrator; empty = default. */
  voice?: string;
  /** "lumreels" = motion graphics by LumReels; "collab" = Claude, Gemini and Muse together (collab.ts, also every series episode); "styled" = a Lemo-Opuscar film. */
  engine: Engine;
  /** The Lemo-Opuscar style of a styled film, the look agreed for it and what was built. */
  styled?: StyledState;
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
  /** Compare/process scenes as HyperFrames motion graphics (collab engine). */
  sceneGraphics?: "hyperframes";
  /** "motion" = only scenes that must be seen moving (and the opening) get Muse clips, the others stay sharp pictures with crops and marks; unset = every scene gets clips (jobs made before 03/12/2026, and series). */
  clipScenes?: "motion";
  /** Per clip file, what the video watch found in it (looked at once). */
  watchedClips?: Record<string, ClipFlag[]>;
  /** Gemini's look at the AI-look report and the fixes chosen from it (final review of a collab video). */
  aiFix?: AiFixState;
  /** Per scene index, the HyperFrames clip made for it, by a key of what made it. */
  sceneMedia?: Record<string, { key: string; image?: string; clip?: string }>;
  /** Text-check verdicts by image file name, so a picture is checked once. */
  checkedImages?: Record<string, TextVerdict>;
};

/** Where a picture is saved and whose log tells about it: a video's folder, or a series' (character portraits). */
type Out = { dir: string; log: (text: string) => void };

/** Only the CEO can fix this (iPhone unplugged, WebDriverAgent down, signed out, Muse refusing videos for the region): the whole stage stops. */
class DrawerDown extends Error {}

/**
 * How long a Muse clip is waited for: one made takes 1–2 minutes, one refused used to hang 15.
 * 180 was too short behind a slow proxy: the page took a minute to load and the finished clip
 * another one to two to show up, so clips Muse had made were reported as missing.
 */
const CLIP_WAIT_SEC = 300;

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
const NO_PUBLISHER: Publisher = {
  youtubeReady: false,
  facebookReady: false,
  youtube: async () => Promise.reject(new Error("Chưa nối kênh YouTube tiếng Anh.")),
  facebook: async () => Promise.reject(new Error("Chưa nối trang Facebook tiếng Anh.")),
  youtubeViews: async () => undefined,
  facebookViews: async () => undefined,
};
const PREVIEW_TEXT_EN = "Hello, this is a sample of this voice. Every video read with it will use this speed and pitch.";
const PREVIEW_TEXT = "Xin chào, đây là giọng đọc thử. Tốc độ và cao độ này sẽ dùng cho mọi video đọc bằng giọng này.";
const MAX_DEBATE = 60;
const MAX_PROGRESS = 200;
const LINE_GAP_SEC = 0.3;
/** The breath before a key line, and after a question. */
const BEAT_GAP_SEC = 0.55;
/** A key line is read this much slower. */
const KEY_LINE_SPEED = 0.95;
const SCENE_TAIL_SEC = 0.45;
/** Styled films: the silence put into the narration before a scene the script marks as its turn or its peak. */
const BEAT_PAUSE_SEC = 0.8;
/** A scene's stretch of a styled film's narration, with the silence put before it and the second its trigger words are said. */
type FilmSpan = { scene: number; start: number; end: number; pauseBefore?: number; trigger?: { words: string; at: number } };
/** The geometry check of a styled film's page, kept in the repo and copied into each film's project for its builder. */
const FILM_CHECK_SRC = fileURLToPath(new URL("./filmCheck.mjs", import.meta.url));
const COMMONS_PHOTO_SRC = fileURLToPath(new URL("./commonsPhoto.mjs", import.meta.url));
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

/** What the picture check saw besides text, for the image review: a split frame, another thing than the narration names. */
const issueOf = (v: TextVerdict): string | undefined => [v.split ? "Ảnh bị chia khung hoặc ghép nhiều ảnh" : "", v.mismatch ? `Lệch lời đọc: ${v.mismatch}` : ""].filter(Boolean).join(". ") || undefined;

const hash = (...parts: string[]) => createHash("sha1").update(parts.join("\u0000")).digest("hex").slice(0, 12);
const exists = (p: string) => access(p).then(() => true, () => false);

export class VideoService extends EventEmitter {
  readonly dataDir: string;
  private readonly store: VideoStore;
  private jobs: JobWithSource[] = [];
  private series: Series[] = [];
  private queue: string[] = [];
  private running: { id: string; abort: AbortController; done?: Promise<void> } | null = null;
  private busySeries = new Set<string>();
  private bgTasks = new Map<string, Set<AbortController>>();
  private aiLookGen = new Map<string, number>();
  /** Tracks in the music folder, as of the last look (refreshed on init and when the tab asks). */
  private musicCache: { name: string; license?: string }[] = [];
  /** Speed and pitch per voice name; absent = as spoken. */
  private voiceFx: Record<string, VoiceFx> = {};

  constructor(private readonly deps: VideoDeps) {
    super();
    this.dataDir = deps.dataDir ?? path.resolve(process.cwd(), "data", "video");
    this.store = new VideoStore(this.dataDir);
  }

  private trackBg(key: string): { ac: AbortController; done: () => void } {
    const ac = new AbortController();
    let set = this.bgTasks.get(key);
    if (!set) this.bgTasks.set(key, (set = new Set()));
    set.add(ac);
    return {
      ac,
      done: () => {
        set?.delete(ac);
        if (set?.size === 0) this.bgTasks.delete(key);
      },
    };
  }

  private cancelBg(key: string): void {
    const set = this.bgTasks.get(key);
    if (!set) return;
    for (const ac of set) ac.abort();
    this.bgTasks.delete(key);
  }

  // ---------------- storage ----------------

  async init(): Promise<void> {
    this.jobs = await this.store.readJson("jobs.json", []);
    this.series = await this.store.readJson("series.json", []);
    this.voiceFx = await this.store.readJson("voice-settings.json", {});
    if (this.deps.promptLibraryDir) this.library = await loadPromptLibrary(this.deps.promptLibraryDir, this.dataDir).catch(() => undefined);
    await mkdir(this.musicDir(), { recursive: true }).catch(() => {});
    this.musicCache = await this.musicTracks();
    let recovered = false;
    for (const j of this.jobs) {
      // Work beside the queue died with the process: say so instead of showing it running forever.
      if (j.aiLookRunning) {
        j.aiLookRunning = false;
        recovered = true;
      }
      if (j.aiFix?.status === "analyzing") {
        Object.assign(j.aiFix, { status: "failed", error: "Dashboard đã dừng giữa lúc phân tích." });
        recovered = true;
      }
      if (j.aiFix?.status === "rechecking") {
        Object.assign(j.aiFix, { status: "done", error: "Dashboard đã dừng giữa lúc kiểm tra lại." });
        recovered = true;
      }
      if (AUTO_STAGES.includes(j.stage)) {
        j.failedStage = j.stage;
        j.error = "Dashboard đã dừng khi video này đang xử lý. Bấm Chạy lại để tiếp tục từ bước đó.";
        this.setStage(j, "failed");
        recovered = true;
      }
    }
    if (recovered) await this.save();
    // Clean up orphaned reference uploads older than 7 days in the background.
    const activeRefs = new Set(this.jobs.map((j) => j.reference).filter((r): r is string => Boolean(r)));
    void this.store.pruneOrphanRefs(activeRefs).catch(() => undefined);
  }

  /** awesome-opus5-5-videos, written to data/video/prompt-library.md for Claude to search. */
  private library?: PromptLibrary;

  private save(): Promise<void> {
    return this.store.saveAll(
      { "jobs.json": this.jobs, "series.json": this.series, "voice-settings.json": this.voiceFx },
      () => this.emit("change"),
    );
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

  /** Streaming variant for HTTP uploads: moves/copies a pre-hashed temp file without buffering 400 MB in RAM. */
  async addReferenceFromFile(tmpFile: string, ext: string, sha1Hex: string): Promise<{ id: string }> {
    const e = ext.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!["mp4", "mov", "webm", "m4v", "mkv"].includes(e)) throw new UserError("Video mẫu phải là mp4, mov, webm, m4v hoặc mkv.");
    const st = await stat(tmpFile).catch(() => undefined);
    if (!st || st.size < 10_000) throw new UserError("File video mẫu trống hoặc hỏng.");
    const digest = sha1Hex.toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 16);
    if (digest.length < 16) throw new UserError("Mã kiểm tra file video mẫu không hợp lệ.");
    const id = `${digest}.${e}`;
    await mkdir(this.refsDir(), { recursive: true });
    const file = path.join(this.refsDir(), id);
    if (!(await exists(file))) {
      await rename(tmpFile, file).catch(async () => {
        await copyFile(tmpFile, file);
      });
    }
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
    if (!rea || !job.output) {
      if (job.aiFix?.status === "rechecking") Object.assign(job.aiFix, { status: "done", error: "Không kiểm tra lại được: rea-video không chạy được lúc này." });
      return;
    }
    // Cancel any stale check from an earlier render of the same job before starting the new one.
    this.cancelBg(`ailook:${job.id}`);
    const gen = (this.aiLookGen.get(job.id) ?? 0) + 1;
    this.aiLookGen.set(job.id, gen);
    const { ac, done } = this.trackBg(`ailook:${job.id}`);
    const dir = this.jobDir(job.id);
    const out = path.join(dir, "ai-look");
    const outputFile = job.output;
    const isCurrent = () => !ac.signal.aborted && this.aiLookGen.get(job.id) === gen && this.jobs.includes(job);
    job.aiLookRunning = true;
    job.aiLookError = undefined;
    this.emit("change");
    try {
      await rm(out, { recursive: true, force: true });
      await rea.decompose(path.join(dir, outputFile), out, { signal: ac.signal });
      if (!isCurrent()) return;
      const starts: number[] = [];
      let at = 0;
      for (const a of job.scenes ?? []) {
        starts.push(at);
        at += a.durationSec;
      }
      const b = JSON.parse(await readFile(path.join(out, "breakdown.json"), "utf8"));
      if (!isCurrent()) return;
      job.aiLook = { ...parseBreakdown(b, starts), at: now(), report: (await exists(path.join(out, "report.html"))) ? "ai-look/report.html" : undefined };
      const worst = job.aiLook.shots.filter((s) => s.ai >= 0.75).length;
      this.log(job, `rea-video xem bản dựng: ${worst ? `${worst} đoạn lộ AI rõ (≥ 75 %)` : "không đoạn nào lộ AI rõ"}${job.aiLook.common.length ? `; dấu hiệu chung: ${job.aiLook.common[0]}` : ""}.`);
      if (job.aiFix?.status === "rechecking") void this.aiFixRecheck(job).catch((e) => console.error("AI-look recheck:", e));
    } catch (e) {
      if (!isCurrent()) return;
      job.aiLookError = (e as Error).message;
      this.log(job, `⚠ rea-video không xem được bản dựng: ${job.aiLookError}`);
      if (job.aiFix?.status === "rechecking") Object.assign(job.aiFix, { status: "done", error: `Không kiểm tra lại được: rea-video lỗi (${job.aiLookError}).` });
    } finally {
      done();
      if (this.aiLookGen.get(job.id) === gen && this.jobs.includes(job)) {
        job.aiLookRunning = false;
        await this.save();
      }
    }
  }

  // ---------------- AI-look fix (Gemini reads rea-video's report and proposes; the CEO picks) ----------------

  aiFixReady(): boolean {
    return videoCapabilities(this.deps).aiFix;
  }

  /** The light model looks at each shot's frames, in groups of four (fewer images per turn keep its attention). */
  private async reviewShots(job: JobWithSource, numbers: number[], signal?: AbortSignal): Promise<ShotReview[]> {
    const strong = this.deps.strong!;
    const look = path.join(this.jobDir(job.id), "ai-look", "shots");
    const all = job.aiLook!.shots.map((s, k) => ({ n: k + 1, s })).filter((x) => numbers.includes(x.n));
    // A shot whose frames are missing is left unreviewed: the model must never be asked to look at files it does not have.
    const seen: typeof all = [];
    for (const g of all) if ((await Promise.all(shotFrames(g.n).map((f) => exists(path.join(look, f))))).every(Boolean)) seen.push(g);
    if (!seen.length) throw new Error("rea-video không để lại khung hình của đoạn nào để xem.");
    // The groups go to agy together; its own queue (ANTIGRAVITY_CONCURRENCY) decides how many run at once.
    const groups: (typeof seen)[] = [];
    for (let k = 0; k < seen.length; k += 4) groups.push(seen.slice(k, k + 4));
    const out = await Promise.all(
      groups.map(async (group) => {
        const files = group.flatMap((g) => shotFrames(g.n).map((f) => path.join(look, f)));
        const prompt = reviewPrompt(job, group);
        let res = await strong.ask(prompt, signal, undefined, { model: this.deps.aiFixModels!.review, files });
        let review: ShotReview[];
        try {
          review = parseReview(res.text, group);
        } catch (err) {
          if (signal?.aborted) throw err;
          res = await strong.ask(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, signal, undefined, { model: this.deps.aiFixModels!.review, files });
          review = parseReview(res.text, group);
        }
        this.log(job, `Gemini ${this.deps.aiFixModels!.review} xem xong đoạn ${group.map((g) => g.n).join(", ")}.`);
        return review;
      }),
    );
    return out.flat();
  }

  /**
   * Beside the queue: the light model reviews every shot's frames, then the
   * strong model plans one fix per real problem. Nothing changes until the
   * CEO applies some of them.
   */
  async analyzeAiLook(id: string): Promise<void> {
    const job = this.needJob(id);
    if (!this.aiFixReady()) throw new UserError("Cần Gemini model mạnh qua Antigravity (GEMINI_MODEL_STRONG + agy) và kiểu AI phối hợp.");
    if (job.engine !== "collab" || job.stage !== "final_review") throw new UserError("Chỉ phân tích được video AI phối hợp đang chờ bạn xem.");
    if (!job.aiLook?.shots.length) throw new UserError("Chưa có báo cáo rea-video của bản dựng này.");
    if (job.aiFix && ["analyzing", "applying", "rechecking"].includes(job.aiFix.status)) throw new UserError("Đang phân tích hoặc đang sửa video này.");
    job.aiFix = { status: "analyzing", at: now() };
    const lookAt = job.aiLook.at;
    this.emit("change");
    await this.save();
    const { ac, done } = this.trackBg(`aifix:${job.id}`);
    const stillValid = () => !ac.signal.aborted && this.jobs.includes(job) && job.stage === "final_review" && job.aiLook?.at === lookAt;
    void (async () => {
      const models = this.deps.aiFixModels!;
      try {
        this.log(job, `Gemini ${models.review} xem khung hình ${job.aiLook!.shots.length} đoạn quay…`);
        const review = await this.reviewShots(job, job.aiLook!.shots.map((_, k) => k + 1), ac.signal);
        if (!stillValid()) return;
        this.log(job, `Gemini ${models.propose} lên đề xuất sửa…`);
        const prompt = proposePrompt(job, review, job.aiLook!.common);
        let res = await this.deps.strong!.ask(prompt, ac.signal, undefined, { model: models.propose });
        let parsed: ReturnType<typeof parseProposal>;
        try {
          parsed = parseProposal(res.text, job.script!.scenes.length);
        } catch (err) {
          if (ac.signal.aborted) throw err;
          res = await this.deps.strong!.ask(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, ac.signal, undefined, { model: models.propose });
          parsed = parseProposal(res.text, job.script!.scenes.length);
        }
        // A HyperFrames scene has no picture or Muse clip to fix: only a new diagram (redraw, with the note) or a change to the cut applies.
        const items = parsed.items.filter((i) => !job.collab?.scenes[i.scene - 1]?.graphic || i.kind === "image_redraw" || i.kind === "edit");
        const summary = parsed.summary;
        // The video moved on meanwhile (a revise, a new render): this analysis no longer fits it.
        if (!stillValid()) {
          if (this.jobs.includes(job) && job.aiFix?.status === "analyzing") {
            job.aiFix = undefined;
            this.log(job, "Bỏ kết quả phân tích lộ AI: video đã đổi trong lúc phân tích.");
          }
        } else {
          job.aiFix = { status: "ready", at: now(), review, summary, items };
          this.log(job, `Đề xuất sửa lộ AI: ${items.length ? items.map((i) => `cảnh ${i.scene} ${FIX_KINDS[i.kind].toLowerCase()}`).join(", ") : "không có gì cần sửa"}.`);
        }
      } catch (e) {
        if (!stillValid()) return;
        job.aiFix = { status: "failed", at: now(), error: (e as Error).message };
        this.log(job, `⚠ Gemini không phân tích được: ${(e as Error).message}`);
      } finally {
        done();
        if (this.jobs.includes(job)) {
          await this.save();
          this.emit("change");
        }
      }
    })().catch((e) => console.error("AI-look analysis:", e));
  }

  /**
   * The CEO's chosen fixes: cuts and notes go on the scenes, then the video
   * goes back to the earliest stage they need — pictures (then the picture
   * review), clips, or the cut — and through the render again; the changed
   * scenes are checked once more when rea-video has looked at the new render.
   */
  async applyAiFix(id: string, ids: unknown): Promise<void> {
    const job = this.needJob(id);
    const fix = job.aiFix;
    if (job.stage !== "final_review" || fix?.status !== "ready" || !fix.items) throw new UserError("Chưa có đề xuất để áp dụng.");
    const chosen = fix.items.filter((i) => Array.isArray(ids) && ids.includes(i.id));
    if (!chosen.length) throw new UserError("Chọn ít nhất một đề xuất.");
    const state = job.collab!;
    const starts: number[] = [];
    let t = 0;
    for (const a of job.scenes ?? []) (starts.push(t), (t += a.durationSec));
    // Validate every item before mutating persisted job state so an all-skipped request leaves no dirty writes.
    const computedCuts = new Map<string, ReturnType<typeof cutFlags>>();
    const skipped: string[] = [];
    for (const it of chosen) {
      if (!state.scenes[it.scene - 1]) {
        skipped.push(it.id);
        continue;
      }
      if (it.kind === "cut") {
        const a = job.scenes?.[it.scene - 1];
        const lo = starts[it.scene - 1];
        const hi = lo + (a?.durationSec ?? 0);
        const clamp = (x: number | undefined, d: number) => Math.min(hi, Math.max(lo, x ?? d));
        const [from, to] = [clamp(it.from, lo), clamp(it.to, hi)].sort((x, y) => x - y);
        const flags = cutFlags(lo, a?.shots ?? [], from, to === from ? hi : to, `Lộ AI: ${it.problem || it.fix}`);
        if (!flags.length) skipped.push(it.id);
        else computedCuts.set(it.id, flags);
      }
    }
    const applied = chosen.filter((i) => !skipped.includes(i.id));
    if (!applied.length) throw new UserError("Không đề xuất nào áp dụng được (đoạn cần cắt không nằm trong clip nào).");
    this.cancelBg(`ailook:${job.id}`);
    this.cancelBg(`aifix:${job.id}`);
    // Before: per scene actually applied, its picture, rea-video's worst shot and the light model's worst verdict.
    const rank = { ok: 0, minor: 1, major: 2 } as const;
    fix.before = {};
    for (const n of fixedScenes(applied)) {
      const shots = job.aiLook?.shots.filter((s) => s.scene === n) ?? [];
      const reviews = fix.review?.filter((r) => r.scene === n) ?? [];
      const worst = reviews.reduce<ShotReview | undefined>((a, b) => (!a || rank[b.verdict] > rank[a.verdict] ? b : a), undefined);
      fix.before[n] = { image: state.scenes[n - 1]?.image, ai: shots.length ? Math.max(...shots.map((s) => s.ai)) : undefined, verdict: worst?.verdict, tells: reviews.flatMap((r) => r.tells).slice(0, 4) };
    }
    const order = { image_edit: 0, image_redraw: 0, clip: 1, cut: 2, edit: 2 } as const;
    let earliest = 2;
    for (const sc of state.scenes) sc.fixNote = undefined;
    for (const it of chosen) {
      if (skipped.includes(it.id)) {
        this.log(job, `⚠ Cảnh ${it.scene}: không có đoạn clip nào trong khoảng cần cắt — bỏ qua đề xuất này.`);
        continue;
      }
      const sc = state.scenes[it.scene - 1]!;
      sc.fixNote = `${FIX_KINDS[it.kind]}: ${it.fix}`;
      if (it.kind === "image_edit" || it.kind === "image_redraw") Object.assign(sc, { redo: it.fix, redoEdit: it.kind === "image_edit" || undefined });
      else if (it.kind === "clip") Object.assign(sc, { clipNote: it.fix, clipKey: undefined, motions: undefined, motion: undefined, angles: undefined, angleImages: undefined, parts: [], clip: undefined });
      else if (it.kind === "edit") {
        const note = `Cảnh ${it.scene}: ${it.fix}`;
        if (!(state.editNotes ??= []).includes(note)) state.editNotes.push(note);
      } else if (it.kind === "cut") {
        for (const { clip, flag } of computedCuts.get(it.id)!) ((sc.clipFlags ??= [])[clip] ??= []).push(flag);
      }
      earliest = Math.min(earliest, order[it.kind]);
    }
    Object.assign(fix, { status: "applying", applied: applied.map((i) => i.id), after: undefined, error: undefined, at: now() });
    const stage = (["producing", "animating", "editing"] as const)[earliest];
    this.setStage(job, stage, `Áp dụng ${applied.length} đề xuất sửa lộ AI (${applied.map((i) => `cảnh ${i.scene}: ${FIX_KINDS[i.kind].toLowerCase()}`).join("; ")}).`);
    await this.save();
    this.enqueue(job.id);
  }

  /** One recheck of the changed scenes on the new render; its result is only shown, never applied. */
  private async aiFixRecheck(job: JobWithSource): Promise<void> {
    const fix = job.aiFix!;
    const scenes = Object.keys(fix.before ?? {}).map(Number);
    const { ac, done } = this.trackBg(`aifix:${job.id}`);
    try {
      const numbers = job.aiLook!.shots.map((s, k) => (s.scene && scenes.includes(s.scene) ? k + 1 : 0)).filter(Boolean);
      this.log(job, `Kiểm tra lại cảnh đã sửa (${scenes.join(", ")}) bằng Gemini ${this.deps.aiFixModels!.review}…`);
      const review = numbers.length ? await this.reviewShots(job, numbers, ac.signal) : [];
      if (ac.signal.aborted || !this.jobs.includes(job)) return;
      const rank = { ok: 0, minor: 1, major: 2 } as const;
      fix.after = {};
      for (const n of scenes) {
        const shots = job.aiLook!.shots.filter((s) => s.scene === n);
        const reviews = review.filter((r) => r.scene === n);
        const worst = reviews.reduce<ShotReview | undefined>((a, b) => (!a || rank[b.verdict] > rank[a.verdict] ? b : a), undefined);
        fix.after[n] = { image: job.collab?.scenes[n - 1]?.image, ai: shots.length ? Math.max(...shots.map((s) => s.ai)) : undefined, verdict: worst?.verdict, tells: reviews.flatMap((r) => r.tells).slice(0, 4) };
      }
      fix.status = "done";
      this.log(job, `Kiểm tra lại xong: ${scenes.map((n) => `cảnh ${n} ${fix.before?.[n]?.verdict ?? "?"} → ${fix.after?.[n]?.verdict ?? "?"}`).join(", ")}.`);
    } catch (e) {
      if (ac.signal.aborted || !this.jobs.includes(job)) return;
      Object.assign(fix, { status: "done", error: `Không kiểm tra lại được: ${(e as Error).message}` });
    } finally {
      done();
      if (this.jobs.includes(job)) {
        await this.save();
        this.emit("change");
      }
    }
  }

  /** A file of the AI-look report (report.html and its pictures), never outside that folder. */
  aiLookFile(id: string, rel: string): string | undefined {
    if (!/^[\w-]+$/.test(id) || !this.jobs.some((j) => j.id === id)) return undefined;
    const root = path.resolve(this.jobDir(id), "ai-look");
    const file = path.resolve(root, rel);
    return file.startsWith(root + path.sep) ? file : undefined;
  }

  // ---------------- snapshot ----------------

  snapshot() {
    const cap = videoCapabilities(this.deps);
    return {
      config: {
        writer: this.deps.claude && this.deps.gemini ? "real" : "mock",
        tts: this.deps.tts.kind,
        youtube: cap.youtube,
        facebook: cap.facebook,
        defaultPrivacy: this.deps.defaultPrivacy ?? "private",
        defaultVoice: this.deps.defaultVoice,
        publishEn: { youtube: cap.youtubeEn, facebook: cap.facebookEn },
        defaultVoiceEn: this.defaultVoiceOf("en"),
        english: cap.english,
        lumreels: cap.lumreels,
        collab: cap.collab,
        hyperframes: cap.hyperframes,
        styled: cap.styled,
        reaVideo: Boolean(this.deps.reaVideo),
        aiFix: cap.aiFix ? this.deps.aiFixModels : null,
        imageFix: Boolean(this.deps.imageFix),
        promptLibrary: this.library?.count ?? 0,
        models: this.deps.models ?? [],
        collabModels: this.deps.collab ? { claude: this.deps.collab.claudeModel, gemini: this.deps.collab.geminiModel } : null,
        music: this.musicCache,
        musicSources: { ai: Boolean(this.deps.music?.ai), stock: Boolean(this.deps.music?.stock) },
        musicDir: this.musicDir(),
      },
      running: this.running?.id ?? null,
      queued: [...this.queue],
      eta: estimates(this.jobs, this.running?.id ?? null, this.queue, { parallel: this.deps.geminiWeb ? 1 : this.deps.muse?.parallel, seo: cap.publishAnyVi || cap.english }),
      voiceFx: this.voiceFx,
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

  /** The steps this video goes through: SEO only when it will run. */
  private flowOf(j: JobWithSource): VideoStage[] {
    return FLOW[j.engine ?? "collab"].filter((st) => st !== "seo" || j.seo || j.stage === "seo" || this.seoWanted(j));
  }

  private publishReady(job?: { language?: Language }): boolean {
    const p = this.publisherOf(job);
    return p.youtubeReady || p.facebookReady;
  }

  /** The publishing pack is written when there is somewhere to post — and always for an English video, whose channel may be connected later. */
  private seoWanted(job?: { language?: Language }): boolean {
    return this.publishReady(job) || langOf(job) === "en";
  }

  /** The channel and page of the video's language. */
  private publisherOf(job?: { language?: Language }): Publisher {
    return langOf(job) === "en" ? (this.deps.publisherEn ?? NO_PUBLISHER) : this.deps.publisher;
  }

  voices(): Promise<Voice[]> {
    return this.deps.tts.voices();
  }

  /** A cloned voice from a 3–8 s clip of someone who agreed to it — usually the owner's own voice. */
  async addVoice(name: string, clip: Buffer, ext: string, language?: string): Promise<void> {
    const tts = this.deps.tts;
    const lang = this.parseLanguage(language);
    if (!tts.addVoice) throw new UserError("Chỉ VieNeu-TTS nhái được giọng (VIDEO_TTS=vieneu).");
    const clean = safeVoiceName(name);
    if (!clean) throw new UserError("Tên giọng: 1–64 chữ, số, dấu cách, '.', '-' hoặc '_'.");
    if (!["wav", "mp3", "m4a", "flac", "ogg"].includes(ext)) throw new UserError("File ghi âm phải là wav, mp3, m4a, flac hoặc ogg.");
    if (clip.length < 20_000) throw new UserError("File ghi âm quá ngắn — cần 3–8 giây nói rõ.");
    const existing = await tts.voices().catch(() => [] as Voice[]);
    if (existing.some((v) => v.name === clean && v.label !== "Giọng nhái")) throw new UserError(`"${clean}" trùng tên một giọng có sẵn.`);
    // One name, one voice: the name alone decides who reads a line. Replacing a clone goes through removing it, which is refused while a video still reads with it.
    if (existing.some((v) => v.name === clean)) throw new UserError(`Đã có giọng nhái tên "${clean}" — xoá giọng đó trước (Cài đặt → Giọng đọc), hoặc đặt tên khác.`);
    await tts.addVoice(clean, clip, ext, lang);
    this.emit("change");
  }

  /** Deletes a cloned voice; refused while a series or an unfinished video still reads with it. */
  async removeVoice(name: string): Promise<void> {
    const tts = this.deps.tts;
    if (!tts.removeVoice || !tts.clipPath) throw new UserError("Chỉ VieNeu-TTS có giọng nhái.");
    const clean = safeVoiceName(name);
    if (!clean) throw new UserError("Tên giọng không hợp lệ.");
    if (!(await tts.clipPath(clean))) throw new UserError("Chỉ xoá được giọng nhái bạn đã thêm, không xoá giọng có sẵn.");
    if (clean === this.deps.defaultVoice || clean === this.deps.defaultVoiceEn) throw new UserError("Không xoá được giọng đang đặt làm mặc định.");
    const series = this.series.filter((s) => s.narratorVoice === clean || s.characters.some((c) => c.voice === clean));
    if (series.length) throw new UserError(`Phim "${series.map((s) => s.title).join('", "')}" còn dùng giọng này — đổi giọng trong phim trước.`);
    const busy = this.jobs.filter((j) => j.voice === clean && !["published", "stopped"].includes(j.stage));
    if (busy.length) throw new UserError(`${busy.length} video chưa xong còn dùng giọng này — dừng hoặc làm xong chúng trước.`);
    await tts.removeVoice(clean);
    delete this.voiceFx[clean];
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
  async previewVoice(name: string, language?: string): Promise<string> {
    // A named voice is sampled in the language it reads, whatever the page sent.
    const lang = name.trim() ? ((await this.deps.tts.langOfVoice?.(name.trim())) ?? "vi") : this.parseLanguage(language);
    const voice = name.trim() || this.defaultVoiceOf(lang);
    const fx = this.fxFor(voice);
    const dir = path.join(this.dataDir, "previews");
    const text = lang === "en" ? PREVIEW_TEXT_EN : PREVIEW_TEXT;
    // The Vietnamese sample of a preset keeps its old file name.
    const file = path.join(dir, `preview-${hash(this.deps.tts.kind, voice, String(fx.speed), String(fx.pitch), String(fx.expr ?? ""), ...(lang === "en" ? ["en"] : []), ...(await this.voiceStamp(voice)))}.wav`);
    if (!(await exists(file))) {
      await mkdir(dir, { recursive: true });
      await this.deps.tts.synthesize(text, voice, file, { temperature: fx.expr });
      await applyFx(file, fx, this.deps.ffmpeg);
    }
    return file;
  }

  async voiceClip(name: string): Promise<string> {
    const clean = safeVoiceName(name);
    if (!clean) throw new UserError("Tên giọng không hợp lệ.");
    const p = await this.deps.tts.clipPath?.(clean);
    if (!p) throw new UserError("Không có file mẫu của giọng này.");
    return p;
  }

  // ---------------- series ----------------

  async createSeries(input: { premise?: string; genre?: string; style?: string; format?: string; duration?: string; language?: string }): Promise<Series> {
    const language = this.parseLanguage(input.language);
    const premise = (input.premise ?? "").trim();
    const genre = (input.genre ?? "").trim() || "phiêu lưu";
    if (premise.length < 20) throw new UserError("Mô tả ý tưởng phim ít nhất vài câu (từ 20 ký tự).");
    const format = parseFormat(input.format);
    const voices = (await this.voices().catch(() => [] as Voice[])).filter((v) => (v.lang ?? "vi") === language);
    const draft = this.deps.claude
      ? await this.askJson(this.deps.claude, biblePrompt({ language, premise, genre, style: input.style?.trim(), voices: voices.map((v) => `${v.name} — ${v.gender}`) }), "Series bible", parseBible)
      : mockWriter.bible(premise);
    const known = new Set(voices.map((v) => v.name));
    const pick = (v?: string) => (v && known.has(v) ? v : undefined);
    const series: Series = {
      id: `series-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      language: language === "en" ? "en" : undefined,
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
    if (this.busySeries.has(id)) throw new UserError("Đang tạo ảnh nhân vật cho phim này — đợi xong rồi sửa.");
    const oldStyle = s.style;
    // Before anything changes: every voice given must read the series' language.
    const given = [patch.narratorVoice, ...(Array.isArray(patch.characters) ? patch.characters.map((c: Partial<Character>) => c?.voice) : [])];
    for (const v of given) if (typeof v === "string") await this.checkVoice(v, langOf(s));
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
    if (s.style !== oldStyle) {
      for (const c of s.characters) c.refImage = undefined;
    }
    if (patch.format) s.format = parseFormat(patch.format);
    if (patch.duration) s.duration = parseDuration(patch.duration, s.format);
    await this.save();
    return s;
  }

  /**
   * One reference portrait per character, attached to every scene picture
   * they appear in: drawn like the episode pictures.
   */
  async makePortraits(id: string): Promise<Series> {
    const s = this.needSeries(id);
    if (!this.deps.geminiWeb && !this.deps.muse?.media) throw new UserError("Vẽ ảnh nhân vật cần Gemini (VIDEO_COLLAB_IMAGES=iphone hoặc gemini-web) hoặc Muse thật (MUSE_PROVIDER=real).");
    if (this.busySeries.has(id)) throw new UserError("Đang tạo ảnh nhân vật cho phim này.");
    this.busySeries.add(id);
    this.emit("change");
    const { ac, done } = this.trackBg(`portraits:${id}`);
    const out: Out = { dir: this.seriesDir(id), log: (text) => console.warn(`[${s.title}] ${text}`) };
    try {
      await mkdir(out.dir, { recursive: true });
      if (s.characters.some((c) => !c.refImage)) await this.checkDrawer();
      for (const c of s.characters) {
        if (ac.signal.aborted) break;
        if (c.refImage && (await exists(path.join(out.dir, c.refImage)))) continue;
        const prompt = `Tạo đúng 1 ảnh tham chiếu nhân vật, tỉ lệ 9:16.\nNhân vật ${c.name}: ${c.look}.\nChính diện, từ đầu đến hông, nét mặt bình thường, nền sáng trơn.\nPhong cách: ${s.style}.\nKhông có chữ, số, chữ ký hay watermark trong ảnh. Không hỏi lại, tạo luôn.`;
        c.refImage = await this.drawPicture(out, prompt, ac.signal, []);
        await this.save();
      }
    } catch (e) {
      if (e instanceof DrawerDown) throw new UserError(e.message);
      throw e;
    } finally {
      done();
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
    /** "all" = a Muse clip for every scene; default: only for scenes that must be seen moving. */
    clips?: string;
    style?: string;
    language?: string;
    /** Styled films: approve the script by itself and run on to the final review. */
    autoApprove?: boolean | string;
    /** Styled films: real photographs and logos from the sources and Wikimedia Commons. */
    sourcePhotos?: boolean | string;
  }): Promise<VideoJob> {
    const topic = (input.topic ?? "").trim();
    if (topic.length < 4) throw new UserError("Nhập chủ đề cần giải thích.");
    const lang = this.parseLanguage(input.language);
    const language = lang === "en" ? ("en" as const) : undefined;
    await this.checkVoice(input.voice, lang);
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
    // Diagrams drawn by code are the default wherever they can be made: a comparison or a process is clearer drawn than photographed.
    const sceneGraphics = input.graphics === "hyperframes" || (input.graphics !== "none" && input.engine === "collab" && this.hyperframesReady()) ? ("hyperframes" as const) : undefined;
    if (sceneGraphics && !this.hyperframesReady()) throw new UserError("HyperFrames chưa sẵn sàng (cần HYPERFRAMES_DIR, lệnh hyperframes và Claude CLI).");
    const controls = { audience: parseAudience(input.audience), hook: parseHook(input.hook), sources: sources || undefined, music, musicMood: musicMood || undefined, reference, sceneGraphics };
    if (input.engine === "lumreels") {
      const lr = this.deps.lumreels;
      if (!lr) throw new UserError("LumReels chưa cấu hình (LUMREELS_DIR).");
      if (language) throw new UserError("LumReels tự đọc bằng VieNeu nên chỉ làm video tiếng Việt — chọn AI phối hợp hoặc phim phong cách cho video tiếng Anh.");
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
        voice,
        engine: "lumreels",
        lumreels: { templateId: tpl.id, templateName: tpl.name, model },
        ...controls,
        sceneGraphics: undefined,
      });
    }
    if (input.engine === "styled") {
      if (!this.styledReady()) throw new UserError("Phim phong cách cần Lemo-Opuscar (LEMO_OPUSCAR_DIR, đã cài phần lõi), Claude CLI, Gemini và Muse thật.");
      // No style = Claude and Gemini choose one after the research.
      const auto = !input.style || input.style === "auto";
      const style = auto ? undefined : (await this.filmStyles()).find((s) => s.slug === input.style);
      if (!auto && !style) throw new UserError("Chọn một phong cách phim, hoặc để AI chọn.");
      return this.addJob({
        niche: "explainer",
        topic,
        format: parseFormat(input.format),
        duration: parseDuration(input.duration, parseFormat(input.format)),
        notes: input.notes,
        voice: input.voice?.trim() || undefined,
        language,
        engine: "styled",
        styled: { ...(style ? { slug: style.slug, name: style.name, by: "ceo" as const } : { slug: "", name: "", by: "ai" as const }), ...(input.autoApprove === true || String(input.autoApprove) === "true" ? { autoApprove: true } : {}) },
        ...(input.sourcePhotos === true || String(input.sourcePhotos) === "true" ? { sourcePhotos: { on: true as const } } : {}),
        collab: { scenes: [], debate: [] },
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
        voice: input.voice?.trim() || undefined,
        language,
        engine: "collab",
        collab: { scenes: [], debate: [] },
        ...controls,
        clipScenes: input.clips === "all" ? undefined : "motion",
      });
    }
    throw new UserError("Chọn kiểu dựng: LumReels, AI phối hợp hoặc phim phong cách.");
  }

  /** A new explainer on one of the follow-up topics of a finished one, with the same settings. */
  async createFollowUp(id: string, index: number): Promise<VideoJob> {
    const job = this.needJob(id);
    const topic = job.seo?.followUps?.[index];
    if (!topic) throw new UserError("Không có gợi ý chủ đề này.");
    const from = job.seo?.title ?? job.script?.title ?? job.topic;
    if (job.seriesId) throw new UserError("Tập phim không có gợi ý video tiếp theo: tạo tập mới trong phim.");
    return this.createExplainer({
      topic,
      format: job.format,
      duration: job.duration,
      voice: job.voice,
      language: job.language,
      engine: job.engine,
      templateId: job.lumreels?.templateId,
      model: job.lumreels?.model,
      audience: job.audience,
      hook: job.hook,
      music: job.music,
      musicMood: job.musicMood,
      graphics: job.sceneGraphics ?? "none",
      clips: job.clipScenes ? undefined : "all",
      style: job.styled?.by === "ai" ? "auto" : job.styled?.slug,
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
    if (!job.collab) throw new UserError("Video này không có bước duyệt ảnh.");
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

  async createEpisode(seriesId: string, input: { topic?: string; notes?: string; format?: string; duration?: string }): Promise<VideoJob> {
    const s = this.needSeries(seriesId);
    const episodes = this.jobs.filter((j) => j.seriesId === s.id && j.stage !== "stopped");
    const episode = Math.max(0, ...episodes.map((j) => j.episode ?? 0)) + 1;
    if (!this.collabReady()) throw new UserError("Phim dài tập chạy bằng AI phối hợp: cần Claude, Gemini và Muse thật (VIDEO_WRITER=real, MUSE_PROVIDER=real).");
    const epFormat = input.format ? parseFormat(input.format) : s.format;
    return this.addJob({
      niche: "series",
      seriesId: s.id,
      language: s.language,
      episode,
      topic: (input.topic ?? "").trim(),
      notes: input.notes,
      format: epFormat,
      duration: input.duration ? parseDuration(input.duration, epFormat) : (s.duration ?? parseDuration(undefined, epFormat)),
      engine: "collab",
      collab: { scenes: [], debate: [] },
    });
  }

  private async addJob(fields: Pick<JobWithSource, "niche" | "topic" | "format" | "engine"> & Partial<JobWithSource>): Promise<VideoJob> {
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
      if (job.styled?.autoApprove) job.styled.autoApprove = false;
      job.feedback.push(this.withReviewerNotes(job, note));
      this.setStage(job, "writing", `Yêu cầu sửa: ${note}`);
    } else if (action === "reject") {
      this.setStage(job, "stopped", "Bạn đã bỏ kịch bản này.");
    } else throw new UserError("action phải là approve, revise hoặc reject");
    await this.save();
    if (action !== "reject") this.enqueue(id);
  }

  /**
   * CEO's call on the rendered video: revise → back to the script with the note; revise_film (styled films) → Claude
   * fixes the built film to the note, script and voice kept; reject → stop. Publishing is publish().
   */
  async decideFinal(id: string, action: string, feedback?: string): Promise<void> {
    const job = this.needJob(id);
    if (job.stage !== "final_review") throw new UserError("Video này không ở bước duyệt video.");
    if (action === "revise_film") {
      if (job.engine !== "styled" || !job.styled?.builtKey) throw new UserError("Chỉ sửa được bản dựng của phim phong cách đã dựng xong.");
      const note = (feedback ?? "").trim();
      if (!note) throw new UserError("Ghi rõ cần sửa gì ở hình, chữ hoặc âm thanh.");
      job.styled.ceoFix = note.slice(0, 4000);
      this.setStage(job, "producing", `Yêu cầu sửa bản dựng (giữ kịch bản và giọng): ${note}`);
      await this.save();
      this.enqueue(id);
    } else if (action === "revise") {
      const note = (feedback ?? "").trim();
      if (!note) throw new UserError("Ghi rõ cần sửa gì.");
      this.cancelBg(`ailook:${job.id}`);
      this.cancelBg(`aifix:${job.id}`);
      if (job.styled?.autoApprove) job.styled.autoApprove = false;
      job.feedback.push(this.withReviewerNotes(job, note));
      this.setStage(job, "writing", `Yêu cầu sửa sau khi xem: ${note}`);
      await this.save();
      this.enqueue(id);
    } else if (action === "reject") {
      this.cancelBg(`ailook:${job.id}`);
      this.cancelBg(`aifix:${job.id}`);
      this.setStage(job, "stopped", "Bạn đã bỏ video này.");
      await this.save();
    } else throw new UserError("action phải là revise, revise_film hoặc reject");
  }

  async publish(id: string, opts: { youtube?: boolean; facebook?: boolean; privacy?: string; publishAt?: string }): Promise<void> {
    const job = this.needJob(id);
    const again = job.stage === "published" || (job.stage === "failed" && job.failedStage === "publishing");
    if (job.stage !== "final_review" && !again) throw new UserError("Chỉ đăng được video đã dựng xong và bạn đã xem.");
    const targets = { youtube: Boolean(opts.youtube) && !job.publish.youtube?.id, facebook: Boolean(opts.facebook) && !job.publish.facebook?.id };
    if (!targets.youtube && !targets.facebook) throw new UserError("Chọn ít nhất một nơi đăng chưa đăng.");
    const en = langOf(job) === "en";
    if (targets.youtube && !this.publisherOf(job).youtubeReady) throw new UserError(en ? "Chưa nối kênh YouTube tiếng Anh: chạy npm run video:youtube-auth -- en." : "YouTube chưa cấu hình.");
    if (targets.facebook && !this.publisherOf(job).facebookReady) throw new UserError(en ? "Chưa nối trang Facebook tiếng Anh (FACEBOOK_PAGE_ID_EN, FACEBOOK_PAGE_TOKEN_EN)." : "Facebook chưa cấu hình.");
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
        // When retrying writing after a styled auto-approve style disagreement, reset the unsettled style so chooseStyle runs again.
        if (pick.stage === "writing" && job.engine === "styled" && job.styled?.agreed === false) {
          job.styled.idea = undefined;
          job.styled.agreed = undefined;
          job.styled.ruledBy = undefined;
        }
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
    // Plain Retry from a failed styled auto-approve opens script_review for manual review; turn autoApprove off so edits stay manual.
    if (job.failedStage === "script_review" && job.styled?.autoApprove) job.styled.autoApprove = false;
    this.setStage(job, job.failedStage ?? "researching", scene !== undefined ? `Chạy lại cảnh ${scene}.` : "Chạy lại.");
    job.error = undefined;
    await this.save();
    if (AUTO_STAGES.includes(job.stage)) this.enqueue(id);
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
    this.cancelBg(`ailook:${id}`);
    this.cancelBg(`aifix:${id}`);
    this.setStage(job, "stopped", "Bạn đã dừng video này.");
    await this.save();
  }

  async remove(id: string): Promise<void> {
    const job = this.needJob(id);
    if (!["stopped", "failed", "paused"].includes(job.stage)) throw new UserError("Chỉ xoá được video đã dừng, tạm dừng hoặc lỗi.");
    this.queue = this.queue.filter((q) => q !== id);
    this.cancelBg(`ailook:${id}`);
    this.cancelBg(`aifix:${id}`);
    if (this.running?.id === id) {
      this.running.abort.abort();
      await this.running.done?.catch(() => undefined);
    }
    this.jobs = this.jobs.filter((j) => j !== job);
    this.aiLookGen.delete(id);
    await this.save();
    await this.deps.endGeminiSession?.(geminiSessionOf(id)).catch(() => undefined);
    await this.store.removeJobDir(this.jobDir(id));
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
      seo?.keyPoints?.length ? `\n${keyPointsBlock(seo.keyPoints, langOf(job))}` : "",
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
    const pauses = this.beatPauses(job);
    const file = path.join(dir, `narration-${hash(...job.scenes.map((a) => a.audio), ...(pauses.some(Boolean) ? pauses.map(String) : []))}.wav`);
    if (!(await exists(file))) {
      const clips = await Promise.all(job.scenes.map(async (a) => parseWav(await readFile(path.join(dir, a.audio)))));
      await writeFile(file, encodeWav(concatPcm(clips, pauses).pcm));
    }
    return { name: `${fileSlug(job.script?.title ?? job.topic)}-giong-doc.wav`, path: file };
  }

  /** Seconds of silence before each scene of the narration: a styled film pauses before its turn and its peak, every other video nowhere. */
  private beatPauses(job: JobWithSource): number[] {
    return (job.scenes ?? []).map((_, i) => (job.engine === "styled" && i > 0 && job.script?.scenes[i]?.beat ? BEAT_PAUSE_SEC : 0));
  }

  private recordViews(post: { views?: number; statsAt?: string; viewsLog?: { at: string; views: number }[] }, views: number | undefined): void {
    post.views = views;
    post.statsAt = now();
    // One point a day is enough for the chart: a second refresh the same day replaces the first.
    if (typeof post.views === "number") {
      const log = (post.viewsLog ??= []);
      if (log.length && log[log.length - 1].at.slice(0, 10) === post.statsAt.slice(0, 10)) log.pop();
      log.push({ at: post.statsAt, views: post.views });
      if (log.length > 90) log.splice(0, log.length - 90);
    }
  }

  async refreshStats(id: string): Promise<void> {
    const job = this.needJob(id);
    const p = this.publisherOf(job);
    const yt = job.publish.youtube;
    const fb = job.publish.facebook;
    const errors: string[] = [];
    let updated = false;
    if (yt?.id) {
      try {
        this.recordViews(yt, await p.youtubeViews(yt.id));
        updated = true;
      } catch (e) {
        errors.push(String((e as Error).message));
      }
    }
    if (fb?.id) {
      try {
        this.recordViews(fb, await p.facebookViews(fb.id));
        updated = true;
      } catch (e) {
        errors.push(String((e as Error).message));
      }
    }
    if (updated) await this.save();
    if (errors.length) throw new UserError(errors.join(" · "));
  }

  /** Videos waiting for you: a review gate or a failure to deal with. */
  waitingCount(): number {
    return this.jobs.filter((j) => j.stage.endsWith("_review") || j.stage === "failed").length;
  }

  /** Views of every published video (batching YouTube up to 50 IDs/request, saving once). */
  async refreshAllStats(): Promise<{ refreshed: number; errors: string[] }> {
    const published = this.jobs.filter((j) => j.publish.youtube?.id || j.publish.facebook?.id);
    if (!published.length) throw new UserError("Chưa có video nào đã đăng.");
    const errors: string[] = [];
    const refreshedJobs = new Set<string>();
    // Batch YouTube stats per language channel (up to 50 IDs per request) to save 98% API quota.
    for (const lang of ["vi", "en"] as const) {
      const group = published.filter((j) => langOf(j) === lang && j.publish.youtube?.id);
      if (!group.length) continue;
      const p = this.publisherOf({ language: lang });
      if (p.youtubeViewsBatch) {
        try {
          const map = await p.youtubeViewsBatch(group.map((j) => j.publish.youtube!.id!));
          for (const j of group) {
            const vid = j.publish.youtube!.id!;
            if (vid in map) {
              this.recordViews(j.publish.youtube!, map[vid]);
              refreshedJobs.add(j.id);
            }
          }
        } catch (e) {
          errors.push(`YouTube (${lang}): ${(e as Error).message}`);
        }
      } else {
        for (const j of group) {
          try {
            this.recordViews(j.publish.youtube!, await p.youtubeViews(j.publish.youtube!.id!));
            refreshedJobs.add(j.id);
          } catch (e) {
            errors.push(`${j.script?.title ?? j.topic}: ${(e as Error).message}`);
          }
        }
      }
    }
    for (const j of published) {
      if (!j.publish.facebook?.id) continue;
      try {
        this.recordViews(j.publish.facebook, await this.publisherOf(j).facebookViews(j.publish.facebook.id));
        refreshedJobs.add(j.id);
      } catch (e) {
        errors.push(`${j.script?.title ?? j.topic}: ${(e as Error).message}`);
      }
    }
    if (refreshedJobs.size) await this.save();
    return { refreshed: refreshedJobs.size, errors };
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
    let resolveDone!: () => void;
    const done = new Promise<void>((r) => (resolveDone = r));
    this.running = { id, abort, done };
    this.emit("change");
    try {
      while (AUTO_STAGES.includes(job.stage) && !abort.signal.aborted && this.jobs.includes(job)) {
        await this.step(job, abort.signal);
        if (this.jobs.includes(job)) await this.save();
      }
    } catch (err) {
      if (!abort.signal.aborted && this.jobs.includes(job)) {
        job.failedStage = job.stage;
        job.error = (err as Error).message;
        this.setStage(job, "failed", `Lỗi ở bước ${job.failedStage}: ${job.error}`);
        this.emit("finished", job);
        await this.save().catch(() => {});
      }
    } finally {
      this.running = null;
      resolveDone();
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
        return this.publishJob(job, signal);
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
    if (job.engine === "styled" && job.sourcePhotos?.on && !job.sourcePhotos.fetched && job.sourceDocs?.some((d) => d.photos?.length)) {
      job.sourcePhotos.items = await downloadSourcePhotos(job.sourceDocs, path.join(this.jobDir(job.id), "film", "sources"), { fetchImpl: this.deps.fetch, signal, log: (t) => this.log(job, t) });
      if (signal.aborted) return;
      job.sourcePhotos.fetched = true;
      await this.save();
      this.log(job, `Đã lấy ${job.sourcePhotos.items.length} ảnh từ các trang nguồn (giữ cả logo).`);
    }
    // An episode's outline needs no fact-check debate: Gemini writes it from the bible and the episodes before.
    if ((job.engine === "collab" && !series) || job.engine === "styled") {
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
    if (job.engine === "collab" || job.engine === "styled") {
      // The script of a styled film is written for its style: that is settled first.
      if (job.engine === "styled") await this.chooseStyle(job, signal);
      if (signal.aborted) return;
      // Notes on the cut name scenes of the old script.
      if (job.collab) job.collab.editNotes = undefined;
      // A rewrite the owner asked for starts from Claude's last notes, so the new round does not undo them.
      const res = await scriptDebate(job, job.research ?? "", this.collabCtx(job, signal), job.script, job.feedback.length ? job.collab?.claudeNotes : undefined, series);
      if (signal.aborted) return;
      job.script = res.script;
      Object.assign(job.collab!, { scriptAgreed: res.agreed, claudeApproved: res.approved, claudeNotes: res.claudeNotes });
      if (series) {
        this.setStage(job, "script_review", `Kịch bản tập ${job.episode} xong: ${job.script.scenes.length} cảnh, ${spokenWords(job.script)} từ${res.approved ? ", Claude đã duyệt" : ", Claude CHƯA duyệt"}. Chờ bạn duyệt.`);
        this.emit("finished", job);
        return;
      }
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
      if (job.engine === "styled" && job.styled?.autoApprove) {
        // Auto-approve: only a script both Claude and Gemini stand behind goes on; anything else stops here for the owner.
        const doubts = [ok ? "" : "Claude chưa duyệt kịch bản", job.styled.agreed === false ? "Claude và Gemini chưa thống nhất phong cách (Gemini phải quyết)" : ""].filter(Boolean);
        if (!doubts.length) {
          this.setStage(job, "producing", `Chế độ tự duyệt: kịch bản xong (${job.script!.scenes.length} cảnh, ${spokenWords(job.script!)} từ, Claude đã duyệt) — tự duyệt, làm tiếp.`);
          return;
        }
        job.failedStage = "script_review";
        job.error = `Tự duyệt dừng lại: ${doubts.join("; ")}.`;
        job.retryFrom = [{ stage: "writing", label: job.styled.agreed === false ? "Bàn lại phong cách và viết lại kịch bản" : "Viết lại kịch bản" }];
        this.log(job, `⚠ LỖI — ${job.error} Video dừng ở đây, chờ bạn xem. Chạy lại để tới màn duyệt kịch bản.`);
        this.setStage(job, "failed");
        this.emit("finished", job);
        return;
      }
      this.setStage(job, "script_review", `Kịch bản xong: ${job.script!.scenes.length} cảnh, ${spokenWords(job.script!)} từ${ok ? ", Claude đã duyệt" : ", Claude CHƯA duyệt"}. Chờ bạn duyệt.`);
      this.emit("finished", job);
      return;
    }
    this.log(job, job.script ? "Claude đang viết lại kịch bản theo yêu cầu…" : "Claude đang viết kịch bản…");
    const speakers = series?.characters.map((c) => c.name);
    const script = this.deps.claude
      ? await this.askJson(
          this.deps.claude,
          scriptPrompt({ job, series, brief: job.research ?? "", previousScript: job.script }),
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
        const res = await this.askJson(this.claudeFor(job), polishPrompt(job, before, job.research ?? "", issues, reviewerNotes), job.topic, (t) => parsePolish(t, speakers), signal, model);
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
    if (left.length) this.log(job, `⚠ Còn ${left.length} điểm cần xem ở kịch bản (câu mở, cụm sáo rỗng, câu dài, chỗ thiếu dấu câu).`);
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
      // Only discard the remote LumReels job when LumReels itself failed or timed out — keep jobId on transient poll errors.
      if ((e as Error & { resetLumreelsJob?: boolean }).resetLumreelsJob) ref.jobId = undefined;
      throw e;
    }
    const dir = this.jobDir(job.id);
    await mkdir(dir, { recursive: true });
    const name = `lumreels-${ref.jobId}.mp4`; // a new name per build, so the browser never shows a cached old cut
    await lr.download(ref.jobId!, path.join(dir, name), signal);
    if (signal.aborted) return;
    const loud = this.clipTools().loudnorm;
    if (loud) {
      // LumReels masters its own mix; bringing it to platform loudness is a courtesy, not a gate.
      await loud(path.join(dir, name), signal).then(
        (l) => this.log(job, `Chuẩn hoá âm lượng: ${l.before.toFixed(1)} → ${l.after} LUFS.`),
        (e) => {
          if (!signal.aborted) this.log(job, `⚠ Không chuẩn hoá được âm lượng (${(e as Error).message}).`);
        },
      );
    }
    if (signal.aborted) return;
    job.output = name;
    job.thumbnail = (await this.frameAt(path.join(dir, name), path.join(dir, `thumb-${ref.jobId}.png`), durationS * 0.3, signal)) ? `thumb-${ref.jobId}.png` : undefined;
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
    let transientErrors = 0;
    const fatal = (msg: string) => Object.assign(new Error(msg), { resetLumreelsJob: true });
    for (;;) {
      if (signal.aborted) return false;
      let j: Awaited<ReturnType<LumreelsClient["job"]>>;
      try {
        j = await lr.job(lrJobId, signal);
        transientErrors = 0;
      } catch (e) {
        if (signal.aborted) return false;
        if (++transientErrors >= 3) throw e;
        this.log(job, `⚠ Mất liên lạc tạm thời với LumReels (${(e as Error).message.slice(0, 120)}) — thử hỏi lại (${transientErrors}/3)…`);
        await sleep(5000, signal);
        continue;
      }
      if (j.status !== last) {
        last = j.status;
        if (STATUS[j.status]) this.log(job, `LumReels${label ? ` ${label}` : ""}: ${STATUS[j.status]}…`);
      }
      if (j.status === "done") return true;
      if (j.status === "error") throw fatal(`LumReels báo lỗi: ${j.error ?? "không rõ"}`);
      if (j.status === "waiting_agent") throw fatal("LumReels không tìm thấy Claude Code để viết cảnh (chế độ agent).");
      if (Date.now() > until) throw fatal("LumReels chạy quá 90 phút — xem nhật ký trong thư mục lumreels/jobs.");
      await sleep(5000, signal);
    }
  }

  /** With YouTube or Facebook connected, the AI writes the publishing pack before the CEO watches. */
  private afterRender(job: JobWithSource, note: string, keepSeo = false): void {
    // A cut fixed with the script unchanged keeps its publishing pack (and the owner's edits to it): only the thumbnail is drawn again.
    job.seoMode = keepSeo && job.seo ? "thumb" : undefined;
    job.aiLook = undefined;
    if (job.aiFix?.status === "applying") {
      if (this.deps.reaVideo) job.aiFix.status = "rechecking";
      else Object.assign(job.aiFix, { status: "done", error: "Không kiểm tra lại được: rea-video đang tắt." });
    } else job.aiFix = undefined; // an analysis of an earlier render does not fit this one
    // When SEO will run, start rea-video AFTER seo finishes so rea-video's heavy lock never stalls SEO thumbnail rendering.
    if (this.seoWanted(job)) return this.setStage(job, "seo", job.seoMode === "thumb" ? `${note} Vẽ lại ảnh bìa, gói xuất bản giữ nguyên…` : `${note} AI viết tiêu đề, mô tả, hashtag và ảnh bìa…`);
    // A styled film is drawn in code: there is no AI picture for rea-video to find.
    if (job.engine !== "styled") void this.aiLookCheck(job);
    this.setStage(job, "final_review", `${note} Chờ bạn xem và quyết định đăng.`);
    this.emit("finished", job);
  }

  /** One frame as a PNG (the thumbnail of a LumReels video); false when ffmpeg is missing, fails, or times out. */
  private frameAt(video: string, out: string, sec: number, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const p = spawn(this.deps.ffmpeg ?? "ffmpeg", ["-v", "error", "-y", "-ss", String(Math.max(0, sec)), "-i", video, "-frames:v", "1", out], { stdio: "ignore" });
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (killTimer) clearTimeout(killTimer);
        signal?.removeEventListener("abort", onAbort);
        resolve(ok);
      };
      const kill = () => {
        p.kill("SIGTERM");
        killTimer = setTimeout(() => p.kill("SIGKILL"), 3000);
      };
      const onAbort = () => (kill(), done(false));
      const timer = setTimeout(() => (kill(), done(false)), 30_000);
      signal?.addEventListener("abort", onAbort, { once: true });
      p.on("error", () => done(false));
      p.on("close", (code) => done(code === 0));
    });
  }

  /**
   * Voice of one scene: one clip per line, joined with pauses; captions
   * timed over where the voice really is (local acoustic alignment when real
   * voice energy exists, weighted spread fallback for flat mock audio).
   */
  private async voiceScene(job: JobWithSource, scene: Script["scenes"][number], i: number, dir: string, series?: Series, signal?: AbortSignal): Promise<Omit<SceneAsset, "image">> {
    const clips: Pcm[] = [];
    const gaps: number[] = [];
    const takeaway = (scene.onScreenText ?? "").toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}%]/gu, "")).filter((w) => w.length >= 3);
    const stamps = new Map<string, string[]>();
    for (const [k, line] of scene.lines.entries()) {
      if (signal?.aborted) throw new Error("Đã huỷ đọc giọng.");
      const voice = series ? this.voiceFor(line.speaker, series) : this.voiceOf(job);
      if (!stamps.has(voice)) stamps.set(voice, await this.voiceStamp(voice));
      const stamp = stamps.get(voice)!;
      const base = this.fxFor(voice);
      const lower = line.text.toLowerCase();
      const key = /\d/.test(line.text) || takeaway.some((w) => lower.includes(w));
      const fx = key ? { ...base, speed: Math.round(base.speed * KEY_LINE_SPEED * 1000) / 1000 } : base;
      // The plain voice keeps its old name, so lines read before speed/pitch existed are reused.
      const name = `line-${isPlain(fx) && base.expr === undefined ? hash(this.deps.tts.kind, voice, line.text, ...stamp) : hash(this.deps.tts.kind, voice, line.text, String(fx.speed), String(fx.pitch), String(base.expr ?? ""), ...stamp)}.wav`;
      const file = path.join(dir, name);
      if (!(await exists(file))) {
        const tmp = `${file}.part.wav`;
        try {
          await this.deps.tts.synthesize(line.text, voice, tmp, { temperature: base.expr, signal });
          await applyFx(tmp, fx, this.deps.ffmpeg);
          await rename(tmp, file);
        } finally {
          await rm(tmp, { force: true }).catch(() => undefined);
        }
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
    // English words are longer: one fewer per chunk fills the same line.
    const perChunk = (job.format === "short" ? 5 : job.format === "square" ? 6 : 8) - (langOf(job) === "en" ? 1 : 0);
    const captions = scene.lines.flatMap((l, k) => {
      const v = voicedRange(clips[k]);
      return captionChunksAligned(l.text, starts[k] + v.start, Math.max(0.3, v.end - v.start), perChunk, sceneAudio);
    });
    return { audio, durationSec: Math.round(wavDurationSec(sceneAudio) * 1000) / 1000, captions };
  }

  private async produce(job: JobWithSource, signal: AbortSignal): Promise<void> {
    if (job.engine === "lumreels") return this.produceLumreels(job, signal);
    if (job.engine === "styled") return this.produceStyled(job, signal);
    if (job.engine === "collab") return this.produceCollab(job, signal);
    throw new Error(`Kiểu dựng "${job.engine}" không còn được hỗ trợ.`);
  }

  styledReady(): boolean {
    return videoCapabilities(this.deps).styled;
  }

  /** The Lemo-Opuscar styles a film can be made in (those needing an outside image generator are left out). */
  async filmStyles(): Promise<FilmStyle[]> {
    return this.deps.styledFilm ? listStyles(this.deps.styledFilm.lib) : [];
  }

  /**
   * Before the script of a styled film: Claude (the film's model) and Gemini
   * settle the style — or only the look, when the owner chose the style — in
   * at most STYLE_TURNS turns each (styledFilm.ts). Done once per style.
   */
  private async chooseStyle(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const st = job.styled!;
    if (st.idea) return;
    const styles = await this.filmStyles();
    const fixed = st.slug ? styles.find((s) => s.slug === st.slug) : undefined;
    if (st.slug && !fixed) throw new Error(`Không còn phong cách "${st.name}" trong Lemo-Opuscar.`);
    const pick = await styleDebate({ job, brief: job.research ?? "", styles, lib: this.deps.styledFilm!.lib, fixed, model: this.deps.styledFilm!.model, ctx: this.collabCtx(job, signal) });
    if (signal.aborted) return;
    job.styled = { ...st, ...pick, by: st.by ?? (fixed ? "ceo" : "ai") };
    this.log(job, `Phong cách phim: "${pick.name}"${fixed ? " (bạn chọn)" : ""} — ${pick.agreed ? `Claude và Gemini thống nhất sau ${pick.rounds} lượt` : "Claude và Gemini chưa cùng ý, Gemini quyết định"}.`);
    this.emit("change");
  }

  /** CEO's change of style at the script review: the look is settled again for it and the script's pictures rewritten. */
  async setFilmStyle(id: string, slug: string): Promise<void> {
    const job = this.needJob(id);
    if (job.engine !== "styled" || job.stage !== "script_review") throw new UserError("Chỉ đổi phong cách được ở bước duyệt kịch bản của phim phong cách.");
    const style = (await this.filmStyles()).find((s) => s.slug === slug);
    // Re-check stage after async disk read to close TOCTOU with concurrent decideScript.
    if (job.stage !== "script_review") throw new UserError("Video này không còn ở bước duyệt kịch bản.");
    if (!style) throw new UserError("Chọn một phong cách phim.");
    if (style.slug === job.styled?.slug) throw new UserError("Phim đang dùng phong cách này.");
    job.styled = { slug: style.slug, name: style.name, by: "ceo", autoApprove: job.styled?.autoApprove, usage: job.styled?.usage };
    // Only the last change of style stands: an earlier one would tell the writers to draw for a style the film no longer has.
    job.feedback = job.feedback.filter((f) => !isStyleChange(f));
    job.feedback.push(`${STYLE_CHANGE}"${style.name}": giữ lời đọc, viết lại phần hình ("visual") của từng cảnh cho hợp phong cách và hướng hình mới.`);
    this.setStage(job, "writing", `Bạn đổi phong cách sang "${style.name}".`);
    await this.save();
    this.enqueue(id);
  }

  /**
   * A styled film: our voice for every scene, joined into one narration with
   * line and word timings and its subtitles already grouped; then Claude builds
   * the whole film in the style (styledFilm.ts) in the job's film/ folder. Code
   * measures what it can on the build (text against the safe zone, black frames,
   * the mix), Gemini looks at it, and Claude fixes what both found, round after
   * round until a look finds nothing (at most FILM_REVIEW_ROUNDS). A retry
   * repeats neither a finished build nor a finished round. The owner's note at
   * the final review (`ceoFix`) is fixed in the built film, script and voice kept.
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
        const a = await this.voiceScene(job, scene, i, dir, undefined, signal);
        const said = saidAt(a.captions, scene.triggerWord);
        voiced.push({ ...a, image: "", triggerMs: said === undefined ? undefined : Math.round(said * 1000) });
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
    // Line and word timings over the whole narration, so the film needs no speech recognition;
    // per scene, its stretch, the silence put before it and the second its trigger words are said.
    const pauses = this.beatPauses(job);
    let at = 0;
    const lines: { scene: number; text: string; start: number; end: number }[] = [];
    const words: { text: string; start: number; end: number }[] = [];
    const spans: FilmSpan[] = [];
    for (const [i, a] of voiced.entries()) {
      if (pauses[i]) {
        // The silence closes the scene before it, so the stretches stay end to end.
        at += pauses[i];
        spans[i - 1].end = +at.toFixed(3);
      }
      for (const c of a.captions) {
        lines.push({ scene: i + 1, text: c.text, start: +(at + c.start).toFixed(3), end: +(at + c.end).toFixed(3) });
        for (const w of c.words ?? []) words.push({ text: w.text, start: +(at + w.start).toFixed(3), end: +(at + w.end).toFixed(3) });
      }
      const word = script.scenes[i].triggerWord;
      spans.push({ scene: i + 1, start: +at.toFixed(3), end: +(at + a.durationSec).toFixed(3), ...(pauses[i] ? { pauseBefore: pauses[i] } : {}), ...(word && a.triggerMs !== undefined ? { trigger: { words: word, at: +(at + a.triggerMs / 1000).toFixed(3) } } : {}) });
      at += a.durationSec;
    }
    const cues = filmCues(lines, at, job.format);
    await writeFile(path.join(project, "narration.json"), JSON.stringify({ seconds: +at.toFixed(3), scenes: spans, cues, lines, words }, null, 1));
    const st = job.styled!;
    st.spans = spans.map(({ scene, start, end }) => ({ scene, start, end }));
    const style = (await this.filmStyles()).find((s) => s.slug === st.slug);
    if (!style) throw new Error(`Không còn phong cách "${st.name}" trong Lemo-Opuscar.`);
    const film = path.join(project, "film.mp4");
    // A change of style is a request to the writers: the script that followed it is what the film is built from.
    const requests = job.feedback.filter((f) => !isStyleChange(f));
    const key = hash("film", style.slug, job.format, langOf(job), job.sourcePhotos?.on ? "photos" : "", script.title, st.idea ?? "", at.toFixed(2), requests.join("\n"), JSON.stringify(script.scenes.map((sc) => [sc.lines.map((l) => l.text), sc.visual, sc.onScreenText ?? "", sc.triggerWord ?? ""])));
    const built = st.builtKey === key && (await exists(film));
    // The subtitles of a built film are the builder's: ours are only its starting point.
    if (!built) await writeFile(path.join(project, langOf(job) === "en" ? "subtitles_en.srt" : "subtitles_vi.srt"), cuesSrt(cues));
    // A note waiting to be fixed in place goes into a build from scratch as one more note.
    if (!built && st.ceoFix) {
      st.filmNotes = [...(st.filmNotes ?? []), st.ceoFix];
      st.ceoFix = undefined;
    }
    const check = await copyFile(FILM_CHECK_SRC, path.join(project, FILM_CHECK)).then(() => true, () => false);
    const brief: FilmBrief & { model?: string } = {
      language: job.language,
      lib: this.deps.styledFilm!.lib,
      style,
      project,
      script,
      format: job.format,
      seconds: at,
      idea: st.idea,
      notes: [...requests, ...(st.filmNotes ?? [])],
      ownerNotes: job.notes,
      audience: job.audience,
      referenceBrief: job.referenceBrief,
      musicMood: job.musicMood || script.music,
      reality: realitySection(job.research ?? "") || undefined,
      fontsDir: await this.filmFonts(),
      check,
      library: this.library,
      model: this.deps.styledFilm!.model,
      photos: job.sourcePhotos?.on ? { items: job.sourcePhotos.items ?? [], commons: true } : undefined,
    };
    if (brief.photos) await copyFile(COMMONS_PHOTO_SRC, path.join(project, "commons-photo.mjs")).catch(() => {});
    if (!built) {
      const resumed = st.buildingKey === key;
      // What an earlier version of the film rendered is not this film: without these, an old cut would pass for the new build and an old poster for its thumbnail.
      if (!resumed) await Promise.all(["film.mp4", "poster.jpg"].map((f) => rm(path.join(project, f), { force: true })));
      st.buildingKey = key;
      await this.save();
      this.log(job, `Claude dựng phim phong cách "${style.name}" bằng code (vẽ, nhạc, phụ đề)${resumed ? ", làm tiếp từ phần lần chạy trước đã xong" : ""} — thường 30–90 phút, tốn nhiều hạn mức Claude…`);
      await buildStyledFilm(this.claudeFor(job, "film"), { ...brief, resumed }, signal);
      if (signal.aborted) return;
      st.builtKey = key;
      await this.save();
    } else if (st.ceoFix) {
      const asked = st.ceoFix.split("\n").map((l) => l.trim()).filter(Boolean);
      this.log(job, "Claude sửa bản dựng theo yêu cầu của bạn, giữ kịch bản và giọng — thường 5–10 phút…");
      const answer = await fixStyledFilm(this.claudeFor(job, "ceofix"), { ...brief, mode: "ceo", issues: asked.map((problem) => ({ scene: 1, at: 0, problem, fix: "" })) }, signal);
      if (signal.aborted) return;
      if (answer) this.log(job, `Claude: ${answer.slice(-1200)}`);
      st.filmNotes = [...(st.filmNotes ?? []), st.ceoFix];
      st.ceoFix = undefined;
      // The cut changed: one more look at it, and one more fix at most.
      st.review = { key, at: now(), rounds: [], clean: false, done: false, maxRounds: 1 };
      await this.save();
    }
    if ((this.deps.collab?.reviewRounds ?? 0) > 0) {
      if (st.review?.key !== key) st.review = { key, at: now(), rounds: [], clean: false, done: false };
      const rv = st.review;
      const cap = rv.maxRounds ?? FILM_REVIEW_ROUNDS;
      // Measure and look, fix, look again: until a look finds nothing, at most `cap` rounds. Finished rounds survive a retry.
      while (!rv.done) {
        const round = rv.rounds.length + 1;
        // What code can measure joins the first round: Gemini sees a frame or two a scene, code reads every text box of the page.
        const measured = round === 1 ? await this.measureStyledFilm(job, film, brief, spans, signal) : [];
        if (signal.aborted) return;
        const look = await this.reviewStyledFilm(job, film, style, spans, cues, rv.rounds, cap, signal);
        if (signal.aborted) return;
        if (!look && !measured.length) {
          // Gemini could not look (or is not set up): leave rv.done false for a later retry, and go on with the film as built.
          rv.at = now();
          await this.save();
          break;
        }
        const issues = [...measured, ...(look?.issues ?? [])].sort((a, b) => a.at - b.at);
        if (!issues.length) Object.assign(rv, { clean: true, done: true });
        else {
          for (const x of issues) this.log(job, `${x.source === "check" ? "Máy đo" : "Gemini"} · vòng ${round} · cảnh ${x.scene} (${x.at.toFixed(1)} giây): ${x.problem}${x.fix ? ` → ${x.fix}` : ""}`);
          this.log(job, `Vòng ${round}/${cap}: Claude sửa ${issues.length} lỗi${measured.length ? ` (${measured.length} do máy đo, ${issues.length - measured.length} do Gemini thấy)` : " Gemini tìm thấy"} rồi dựng lại phim…`);
          const answer = await fixStyledFilm(this.claudeFor(job, "fix"), { ...brief, issues, mode: look?.via ?? "frames", earlier: rv.rounds.map((r) => r.answer) }, signal);
          if (signal.aborted) return;
          if (answer) this.log(job, `Claude: ${answer.slice(-1200)}`);
          rv.rounds.push({ issues, answer });
          if (rv.rounds.length >= cap) {
            rv.done = true;
            this.log(job, `⚠ Đã đủ ${cap} vòng xem và sửa — lần sửa cuối chưa được Gemini xem lại, bạn kiểm tra các giây được ghi ở màn xem video.`);
          }
        }
        rv.at = now();
        await this.save();
      }
    }
    // Gemini judges the picture and cannot judge the mix: the first round measured it for the fix; this is the film as it now stands.
    const mix = await measureMix(film, this.deps.ffmpeg).catch(() => undefined);
    const mixBad = mixProblem(mix);
    st.mix = mix;
    if (mix) this.log(job, mixBad ? `⚠ Âm thanh phim lệch mục tiêu: ${mixBad}. Bấm "Sửa bản dựng" ở màn xem video để Claude chỉnh mix.` : `Âm thanh phim đạt: ${mix.lufs.toFixed(1)} LUFS, đỉnh ${mix.truePeak.toFixed(1)} dBTP.`);
    const name = `film-${hash(String(Date.now()))}.mp4`; // a new name per build, so the browser never shows a cached old cut
    await copyFile(film, path.join(dir, name));
    job.output = name;
    const sec = (await this.clipTools().duration(path.join(dir, name))) ?? at;
    // The builder's poster is a frame without subtitles; a frame cut from the film always carries the burned-in subtitle.
    const poster = path.join(project, "poster.jpg");
    if (((await stat(poster).catch(() => undefined))?.size ?? 0) > 5000) {
      const thumb = `thumb-${name}.jpg`;
      await copyFile(poster, path.join(dir, thumb));
      job.thumbnail = thumb;
    } else job.thumbnail = (await this.frameAt(path.join(dir, name), path.join(dir, `thumb-${name}.png`), sec * 0.3, signal)) ? `thumb-${name}.png` : undefined;
    if (signal.aborted) return;
    job.thumbFrame = job.thumbnail;
    // maxRounds marks a cut the owner had fixed in place: its script, and so its publishing pack, did not change.
    this.afterRender(job, `Phim phong cách "${style.name}" đã xong (${Math.round(sec)} giây).`, st.review?.key === key && st.review.maxRounds !== undefined);
  }

  /** The shared fonts a styled film may copy from (data/video/fonts), or undefined when the folder holds none. */
  private async filmFonts(): Promise<string | undefined> {
    const dir = path.join(this.dataDir, "fonts");
    return (await readdir(dir).catch(() => [] as string[])).some((f) => /\.(ttf|otf|woff2?)$/i.test(f)) ? dir : undefined;
  }

  /**
   * What code can tell about a built film without a model: text outside the safe zone, under the
   * subtitle box or over other text (the page's own window.TEXTS, read by filmCheck.mjs in the
   * library's headless browser), wholly black stretches, and a mix off its target. Each becomes a
   * note for the builder. Anything that cannot be measured is skipped with a line in the log.
   */
  private async measureStyledFilm(job: JobWithSource, film: string, brief: FilmBrief, spans: FilmSpan[], signal: AbortSignal): Promise<FilmIssue[]> {
    const issues: FilmIssue[] = [];
    const sceneAt = (t: number) => Math.max(1, spans.findIndex((sp) => t >= sp.start && t < sp.end) + 1 || spans.length);
    if ((await exists(path.join(brief.lib, "core", "render", "page.mjs"))) && (await exists(path.join(brief.project, "index.html")))) {
      const { w, h } = FRAME[job.format];
      const out = await this.outputOf(process.execPath, [FILM_CHECK_SRC, brief.project, "--lib", brief.lib, "--size", `${w}x${h}`, "--safe", safeArg(job.format), "--json"], signal, 900_000);
      if (signal.aborted) return [];
      const report = parseFilmCheck(out);
      if (!report) this.log(job, "⚠ Máy chưa đo được vị trí chữ của phim (trang không khai báo window.TEXTS hoặc không mở được) — phần này chỉ còn Gemini xem.");
      else {
        if (!report.subtitleSeen) this.log(job, "⚠ Trang phim không khai báo hộp phụ đề trong window.TEXTS: máy không đo được phụ đề đè hình.");
        const found = checkIssues(report.defects, spans);
        this.log(job, found.length ? `Máy đo vị trí chữ suốt phim: ${report.defects.length} chỗ chữ ra ngoài vùng an toàn, bị phụ đề đè hoặc đè nhau.` : "Máy đo vị trí chữ suốt phim: không chỗ nào ra ngoài vùng an toàn hay đè nhau.");
        issues.push(...found);
      }
    }
    const seconds = spans[spans.length - 1]?.end ?? 0;
    const black = await run(this.deps.ffmpeg ?? "ffmpeg", ["-hide_banner", "-nostats", "-i", film, "-vf", "blackdetect=d=1:pic_th=0.995:pix_th=0.06", "-an", "-f", "null", "-"], 20_000, { signal, timeoutMs: 600_000 }).catch(() => "");
    if (signal.aborted) return [];
    // A fade from black at the very start, or to black at the very end, is a choice; a black second in between is a break.
    for (const b of parseBlack(black).filter((x) => x.start > 0.5 && x.end < seconds - 0.5).slice(0, 4)) {
      issues.push({ scene: sceneAt(b.start), at: +b.start.toFixed(1), problem: `Khung hình đen hoàn toàn từ giây ${b.start.toFixed(1)} tới ${b.end.toFixed(1)}`, fix: "Nối liền hai cảnh; chỉ giữ nếu khung đen là chủ ý của phong cách", source: "check" });
    }
    const mixBad = mixProblem(await measureMix(film, this.deps.ffmpeg).catch(() => undefined));
    if (mixBad) issues.push({ scene: 1, at: 0, problem: `Âm thanh cả phim lệch mục tiêu: ${mixBad}`, fix: "Hạ hoặc nâng bản mix, xử lý đỉnh âm, rồi mux lại bằng mux.sh", source: "check" });
    issues.push(...(await this.measureStems(job, brief.project, sceneAt)));
    return issues;
  }

  /** The layers the builder wrote to out/stems against the voice: notes for the builder when the pen, chalk or music sits too close to it. */
  private async measureStems(job: JobWithSource, project: string, sceneAt: (t: number) => number): Promise<FilmIssue[]> {
    const dir = path.join(project, "out", "stems");
    const ff = this.deps.ffmpeg ?? "ffmpeg";
    const hasVoice = await exists(path.join(dir, "voice.wav"));
    const hasFoley = await exists(path.join(dir, "foley.wav"));
    const level = (n: string) => shortTermLoudness(path.join(dir, `${n}.wav`), ff).catch(() => undefined);
    if (!hasVoice || !hasFoley) {
      return [{ scene: 1, at: 0, problem: `Thiếu ${[!hasVoice && "out/stems/voice.wav", !hasFoley && "out/stems/foley.wav"].filter(Boolean).join(", ")} nên máy không đo được tiếng động dưới giọng`, fix: "Ghi các lớp âm thanh ra out/stems như mục Sound craft, rồi mux lại", source: "check" }];
    }
    const [voice, foley, music] = await Promise.all([level("voice"), level("foley"), exists(path.join(dir, "music.wav")).then((ok) => (ok ? level("music") : undefined))]);
    if (!voice || !foley) {
      this.log(job, "⚠ Máy chưa đo được tiếng động dưới giọng (ffmpeg không đọc được stems).");
      return [];
    }
    const issues: FilmIssue[] = [];
    const f = stemProblems(voice, foley, STEM_RULES.foleyUnder, "Tiếng động chất liệu", STEM_RULES.foleyClosest);
    const m = music ? stemProblems(voice, music, STEM_RULES.musicUnder, "Nhạc nền") : undefined;
    const fix = "Hạ tiếng chất liệu/nhạc, cho nó nhỏ xuống dưới mỗi câu nói và khoét 2–4 kHz; ghi lại stems rồi mux lại";
    if (f.problem) issues.push({ scene: sceneAt(f.closestAt), at: +f.closestAt.toFixed(1), problem: f.problem, fix, source: "check" });
    if (m?.problem) issues.push({ scene: sceneAt(m.closestAt), at: +m.closestAt.toFixed(1), problem: m.problem, fix, source: "check" });
    this.log(job, `Máy đo tiếng dưới giọng: tiếng động thấp hơn giọng ${Number.isFinite(f.median) ? f.median.toFixed(1) : "?"} LU (gần nhất ${Number.isFinite(f.closestGap) ? f.closestGap.toFixed(1) : "?"})${m ? `, nhạc ${Number.isFinite(m.median) ? m.median.toFixed(1) : "?"} LU` : ""}.`);
    return issues;
  }

  /** What a command printed on stdout, whatever its exit code ("" when it could not run): a check that finds defects exits non-zero. */
  private outputOf(bin: string, args: string[], signal: AbortSignal, timeoutMs: number): Promise<string> {
    if (signal.aborted) return Promise.resolve("");
    return new Promise((resolve) => {
      const p = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], env: childEnv() });
      let out = "";
      const stop = () => p.kill("SIGKILL");
      const timer = setTimeout(stop, timeoutMs);
      signal.addEventListener("abort", stop, { once: true });
      const done = (text: string) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        resolve(text);
      };
      p.stdout!.on("data", (c) => (out = (out + c).slice(-2_000_000)));
      p.on("error", () => done(""));
      p.on("close", () => done(out));
    });
  }

  /**
   * Gemini looks at the built film for what its builder cannot see in its
   * own work: wrong Vietnamese on screen, text cut off, subtitles over the
   * action, a picture that does not show what is said. The whole film as a
   * video when Gemini web is set up (`via: "video"`), else frames of it — per
   * scene, just after its trigger words and near its end. undefined = it could
   * not look (the film is used as built); a lost sign-in stops the video.
   */
  private async reviewStyledFilm(
    job: JobWithSource,
    film: string,
    style: FilmStyle,
    spans: FilmSpan[],
    cues: FilmCue[],
    earlier: { issues: FilmIssue[]; answer: string }[],
    cap: number,
    signal: AbortSignal,
  ): Promise<{ issues: FilmIssue[]; via: FixMode } | undefined> {
    if (this.deps.filmWatch) {
      try {
        return { issues: await this.watchStyledFilm(job, film, style, spans, cues, earlier, cap, signal), via: "video" };
      } catch (e) {
        if (signal.aborted) return undefined;
        const canFrames = Boolean(this.deps.strong && this.deps.aiFixModels);
        this.log(job, `⚠ Gemini web không xem được cả phim (${(e as Error).message.slice(0, 200)}) — ${canFrames ? "xem từng khung hình qua agy." : "dùng phim như Claude đã dựng."}`);
        if (!canFrames) return undefined;
      }
    }
    if (!this.deps.strong || !this.deps.aiFixModels) return undefined;
    const model = this.deps.aiFixModels.review;
    const out = path.join(this.jobDir(job.id), "film-review");
    try {
      await rm(out, { recursive: true, force: true });
      await mkdir(out, { recursive: true });
      const frames: FilmFrame[] = [];
      for (const [k, t] of reviewTimes(spans.map((s) => ({ start: s.start, end: s.end, triggerAt: s.trigger?.at }))).entries()) {
        if (signal.aborted) return undefined;
        const file = path.join(out, `frame-${String(k + 1).padStart(2, "0")}.jpg`);
        if (!(await this.frameAt(film, file, t.at, signal))) continue;
        // The whole subtitle on screen then, not the three or four words being said.
        const heard = cues.find((c) => t.at >= c.start && t.at <= c.end) ?? cues.filter((c) => c.start <= t.at).pop();
        frames.push({ file, scene: t.scene, at: t.at, said: heard?.text ?? "", trigger: t.trigger ? spans[t.scene - 1].trigger?.words : undefined, picture: job.script!.scenes[t.scene - 1].visual });
      }
      if (!frames.length) throw new Error("không lấy được khung hình nào từ film.mp4");
      this.log(job, `Vòng ${earlier.length + 1}/${cap}: Gemini ${model} xem ${frames.length} khung hình của phim${earlier.length ? " sau khi Claude sửa" : ""}: chữ tiếng Việt, phụ đề, hình có khớp lời…`);
      // The groups go to agy together; its own queue (ANTIGRAVITY_CONCURRENCY) decides how many run at once.
      const groups: FilmFrame[][] = [];
      for (let k = 0; k < frames.length; k += 6) groups.push(frames.slice(k, k + 6));
      const settled = await Promise.allSettled(
        groups.map(async (group) => {
          const groupScenes = new Set(group.map((f) => f.scene));
          // Only include earlier round notes relevant to this 6-frame group to keep prompt focused and compact.
          const scopedEarlier = earlier
            .map((r) => ({ issues: r.issues.filter((it) => groupScenes.has(it.scene)), answer: r.answer }))
            .filter((r) => r.issues.length > 0);
          const prompt = filmReviewPrompt({ language: job.language, photos: !!job.sourcePhotos?.on, title: job.script!.title, style, format: job.format, idea: job.styled?.idea, frames: group, earlier: scopedEarlier });
          const extra = { model, files: group.map((f) => f.file) };
          const res = await this.deps.strong!.ask(prompt, signal, undefined, extra);
          try {
            return parseFilmReview(res.text, group);
          } catch (err) {
            if (signal.aborted) throw err;
            const again = await this.deps.strong!.ask(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, signal, undefined, extra);
            return parseFilmReview(again.text, group);
          }
        }),
      );
      const found: FilmIssue[][] = [];
      let failedGroups = 0;
      for (const r of settled) {
        if (r.status === "fulfilled") found.push(r.value);
        else {
          if ((r.reason as Error)?.name === "AntigravitySignedOut") throw r.reason;
          failedGroups++;
          if (!signal.aborted) this.log(job, `⚠ Một nhóm khung hình không xem được (${(r.reason as Error)?.message?.slice(0, 160) ?? "lỗi"}) — tiếp tục với các nhóm còn lại.`);
        }
      }
      if (!found.length && failedGroups > 0) throw new Error("mọi nhóm khung hình đều không xem được");
      const issues = found.flat().sort((a, b) => a.at - b.at);
      if (!issues.length) this.log(job, "Gemini xem xong: không thấy lỗi nào trong các khung hình.");
      return { issues, via: "frames" };
    } catch (e) {
      if (signal.aborted) return undefined;
      if ((e as Error).name === "AntigravitySignedOut") throw e;
      this.log(job, `⚠ Gemini không xem được bản dựng (${(e as Error).message.slice(0, 200)}) — dùng phim như Claude đã dựng.`);
      return undefined;
    }
  }

  /**
   * The look of reviewStyledFilm with the whole film handed over as a video (a 720-pixel copy
   * with its sound) to Gemini on gemini.google.com, so it sees motion and hears the narration it reads
   * the subtitles against. Throws when it could not look; the caller then falls back to frames.
   */
  private async watchStyledFilm(
    job: JobWithSource,
    film: string,
    style: FilmStyle,
    spans: FilmSpan[],
    cues: FilmCue[],
    earlier: { issues: FilmIssue[]; answer: string }[],
    cap: number,
    signal: AbortSignal,
  ): Promise<FilmIssue[]> {
    const { model, watch } = this.deps.filmWatch!;
    const out = path.join(this.jobDir(job.id), "film-review");
    await rm(out, { recursive: true, force: true });
    await mkdir(out, { recursive: true });
    // Text must stay readable on a phone (Vietnamese diacritics), so the short side keeps 720 pixels; the rest is squeezed to upload fast.
    const small = path.join(out, "film-watch.mp4");
    await run(this.deps.ffmpeg ?? "ffmpeg", ["-v", "error", "-y", "-i", film, "-vf", "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "64k", "-ac", "1", "-movflags", "+faststart", small], 800, { signal, timeoutMs: 600_000 });
    const seconds = (await this.clipTools().duration(small)) ?? spans[spans.length - 1]?.end ?? 0;
    const scenes = spans.map((sp, i) => ({
      scene: sp.scene,
      start: sp.start,
      end: sp.end,
      said: cues.filter((c) => c.scene === sp.scene).map((c) => c.text).join(" "),
      picture: job.script!.scenes[i].visual,
      trigger: sp.trigger,
    }));
    const prompt = filmWatchPrompt({ language: job.language, photos: !!job.sourcePhotos?.on, title: job.script!.title, style, format: job.format, idea: job.styled?.idea, seconds, scenes, earlier });
    this.log(job, `Vòng ${earlier.length + 1}/${cap}: Gemini ${model} xem cả phim (${Math.round(seconds)} giây) trên gemini.google.com${earlier.length ? " sau khi Claude sửa" : ""}: chữ tiếng Việt, phụ đề, hình khớp lời, chuyển động và âm thanh…`);
    const text = await watch(prompt, [small], signal);
    let issues: FilmIssue[];
    try {
      issues = parseFilmWatch(text, scenes, seconds);
    } catch (err) {
      if (signal.aborted) throw err;
      const again = await watch(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, [small], signal);
      issues = parseFilmWatch(again, scenes, seconds);
    }
    issues.sort((a, b) => a.at - b.at);
    if (!issues.length) this.log(job, "Gemini xem xong cả phim: không thấy lỗi nào.");
    return issues;
  }

  hyperframesReady(): boolean {
    return videoCapabilities(this.deps).hyperframes;
  }

  /**
   * A compare/process scene as HyperFrames motion graphics written by Claude
   * (hyperframes.ts), kept under a key of what it shows; a still frame of it
   * stands for the scene in the picture review and the thumbnail.
   */
  private async hyperframesSceneClip(job: JobWithSource, scene: Script["scenes"][number], i: number, seconds: number, dir: string, signal: AbortSignal, note?: string): Promise<{ image: string; clip: string; clipSec: number }> {
    const sec = Math.ceil((seconds + 0.6) * 10) / 10;
    const key = hash("hf", job.format, langOf(job), scene.kind ?? "", scene.visual, String(sec), scene.lines.map((l) => l.text).join(" "), scene.onScreenText ?? "", "null", note ?? "");
    const media = (job.sceneMedia ??= {});
    const cur = media[i]?.key === key ? media[i] : (media[i] = { key });
    if (!cur.clip || !(await exists(path.join(dir, cur.clip)))) {
      const clip = `hf-scene-${i + 1}-${key}.mp4`;
      this.log(job, `Cảnh ${i + 1}: Claude dựng sơ đồ bằng HyperFrames (${sec} giây) — vài phút…`);
      await renderHyperframesScene(
        this.deps.claude!,
        { language: job.language, scene: i + 1, seconds: sec, format: job.format, kind: scene.kind ?? "process", narration: scene.lines.map((l) => l.text).join(" "), onScreenText: scene.onScreenText, visual: scene.visual, videoTitle: job.script?.title ?? job.topic ?? "", note },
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
        const paths = await this.clipTools().frames(path.join(this.jobDir(job.id), file), todo, reviewDir, `chk-${hash(file)}`, signal);
        const runCheck = limiter(3);
        await Promise.all(
          todo.map((t, k) =>
            runCheck(async () => {
              if (signal.aborted) return;
              seen[key(t)] = await check(paths[k], undefined, signal);
            }),
          ),
        );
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
    if (!check) return [];
    const dir = this.jobDir(job.id);
    const seen = (job.checkedImages ??= {});
    // A HyperFrames clip covers the picture.
    const todo = scenes.map((a, i) => ({ a, i })).filter(({ a }) => a.clipFit !== "contain");
    const fresh = todo.filter(({ a }) => !seen[a.image]);
    if (fresh.length) this.log(job, `Gemini kiểm tra chữ/số trong ${fresh.length} ảnh…`);
    const runCheck = limiter(3);
    await Promise.all(
      fresh.map(({ a, i }) =>
        runCheck(async () => {
          if (signal.aborted) return;
          try {
            seen[a.image] = await check(path.join(dir, a.image), job.script?.scenes[i]?.lines.map((l) => l.text).join(" "), signal);
          } catch (e) {
            if (!signal.aborted) this.log(job, `⚠ Cảnh ${i + 1}: không kiểm tra được chữ trong ảnh (${(e as Error).message}) — bỏ qua ảnh này.`);
          }
        }),
      ),
    );
    await this.paintOutText(job, todo, seen, signal);
    if (signal.aborted) return [];
    job.imageChecks = todo.filter(({ a }) => seen[a.image]).map(({ a, i }) => ({ scene: i + 1, ok: seen[a.image].ok, note: seen[a.image].note, ...(issueOf(seen[a.image]) ? { mismatch: issueOf(seen[a.image]) } : {}) }));
    const flagged = job.imageChecks.filter((c) => !c.ok);
    const off = job.imageChecks.filter((c) => c.mismatch);
    if (fresh.length && off.length) this.log(job, `⚠ ${off.length} ảnh cần xem lại: ${off.map((c) => `cảnh ${c.scene} (${c.mismatch})`).join("; ")}.`);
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
        // The cleaned copy shows the same thing: what the first look said about the narration still holds.
        seen[clean] ??= { ...(await check(path.join(dir, clean))), ...(v.mismatch ? { mismatch: v.mismatch } : {}), ...(v.split ? { split: true } : {}) };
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
    // Scenes nobody cut get the automatic cut; every cut is then checked once more:
    // no shot too long, cuts on the voice's pauses, no clip window with text in it.
    job.scenes = job.scenes!.map((a) => {
      if (a.clipFit === "contain") return a.shots?.length ? a : { ...a, shots: autoShots(a, job.format) };
      const shots = a.shots?.length ? a.shots : autoShots(a, job.format);
      return { ...a, shots: normalizeShots(shots, a.durationSec, clipsOf(a), { format: job.format, breaks: speechBreaks(a.captions) }) };
    });
    job.scenes = job.scenes.map((a, i) => {
      if (!a.shots?.some((s) => s.mark)) return a;
      const card = job.collab?.edit?.scenes[i];
      const hasCard = job.collab?.edit ? Boolean(card?.onScreenText) : Boolean(script.scenes[i]?.onScreenText);
      const from = i === 0 ? 0 : (card?.textAt ?? 0.2);
      const cardDur = card?.key ? CARD_SEC : 3.0;
      return { ...a, shots: timeMarks(a.shots, a.captions, hasCard ? { from, to: from + cardDur } : undefined) };
    });
    const scenes = job.scenes;
    const hd = await this.sharpen(job, signal);
    if (signal.aborted) return false;
    const sfx = "sfx-whoosh.wav";
    if (!(await exists(path.join(dir, sfx)))) await writeFile(path.join(dir, sfx), whooshWav());
    const music = await this.musicFor(job, signal);
    if (signal.aborted) return false;
    const heard = await this.soundsFor(job, scenes, dir, signal);
    if (signal.aborted) return false;
    job.musicUsed = music?.name;
    if (!music) job.musicCredit = undefined;
    let musicVolume = MUSIC_VOLUME;
    if (music) {
      this.log(job, `Nhạc nền: ${music.name}.`);
      // Level music dynamically against voice loudness when real LUFS can be measured (graceful fallback to MUSIC_VOLUME).
      const trackLufs = await measureLufs(path.join(dir, music.file), this.deps.ffmpeg).catch(() => undefined);
      if (trackLufs !== undefined) {
        const voices: Pcm[] = [];
        for (const a of scenes) {
          const buf = await readFile(path.join(dir, a.audio)).catch(() => undefined);
          if (buf) try { voices.push(parseWav(buf)); } catch {}
        }
        const vdb = voiceDb(voices);
        if (vdb !== undefined) {
          // Place music ~20 dB below voice, clamped safely to [0.04, 0.25].
          musicVolume = Math.max(0.04, Math.min(0.25, Math.round(gainUnder(vdb, trackLufs, 20) * 1000) / 1000));
        }
      }
    }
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
        scenes: scenes.map((a, i) => ({ ...a, ...heard[i], image: hd.get(a.image) ?? a.image, onScreenText: job.collab?.edit ? job.collab.edit.scenes[i]?.onScreenText : script.scenes[i]?.onScreenText })),
        music: music ? { file: music.file, volume: musicVolume } : undefined,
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
   * The sounds the cut asks for, per scene: each found in the sound library,
   * copied into the job folder (the render reads from there) and given the
   * gain that puts it under this video's voice. A sound that cannot be found
   * is left out and logged; nothing here can fail the render.
   */
  private async soundsFor(job: JobWithSource, scenes: SceneAsset[], dir: string, signal: AbortSignal): Promise<{ bed?: { file: string; volume: number }; spots?: { file: string; at: number; volume: number }[] }[]> {
    const lib = this.deps.sfx;
    const none = scenes.map(() => ({}));
    if (!lib || !scenes.some((a) => a.ambience || a.sounds?.length)) return none;
    try {
      const voices: Pcm[] = [];
      for (const a of scenes) voices.push(parseWav(await readFile(path.join(dir, a.audio))));
      const voice = voiceDb(voices);
      if (voice === undefined) return none;
      const missing = new Set<string>();
      const place = async (sound: string, kind: SfxKind): Promise<string | undefined> => {
        const src = await lib.find(sound, kind, signal);
        if (!src) return void missing.add(sound);
        const name = `sfx-${path.basename(src)}`;
        if (!(await exists(path.join(dir, name)))) await copyFile(src, path.join(dir, name));
        return name;
      };
      const out: Awaited<ReturnType<VideoService["soundsFor"]>> = [];
      for (const a of scenes) {
        if (signal.aborted) return none;
        const bed = a.ambience ? await place(a.ambience, "bed") : undefined;
        const spots: { file: string; at: number; volume: number }[] = [];
        for (const s of a.sounds ?? []) {
          const file = await place(s.sound, "spot");
          if (file) spots.push({ file, at: s.at, volume: gainUnder(voice, SPOT_MEAN_DB, SPOT_UNDER_VOICE_DB) });
        }
        out.push({ ...(bed ? { bed: { file: bed, volume: gainUnder(voice, BED_LUFS, BED_UNDER_VOICE_DB) } } : {}), ...(spots.length ? { spots } : {}) });
      }
      const used = out.reduce((n, s) => n + (s.bed ? 1 : 0) + (s.spots?.length ?? 0), 0);
      this.log(job, `Tiếng động: ${used} tiếng trong ${out.filter((s) => s.bed || s.spots).length}/${scenes.length} cảnh${missing.size ? ` · không tìm được: ${[...missing].join(", ")}` : ""}.`);
      return out;
    } catch (e) {
      if (!signal.aborted) this.log(job, `⚠ Không thêm được tiếng động (${(e as Error).message.slice(0, 200)}) — dựng không có tiếng động.`);
      return none;
    }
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
      if (a.clipFit === "contain" || !a.image || out.has(a.image)) continue;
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
      this.keepCallouts(job, revised);
      await this.locateMarks(job, revised, signal);
      if (signal.aborted) return;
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
      const ready = [this.publisherOf(job).youtubeReady && "YouTube", this.publisherOf(job).facebookReady && "Facebook"].filter(Boolean) as string[];
      // No channel connected yet (an English video): written for both, to post by hand or later.
      const platforms = ready.length ? ready : ["YouTube", "Facebook"];
      const agent = this.deps.gemini ?? (this.deps.claude ? this.claudeFor(job, "seo") : null);
      const name = agent === this.deps.gemini ? "Gemini" : "Claude";
      const what = { all: "tiêu đề, mô tả, 3 ý chính, hashtag, gợi ý tập tiếp", titles: "3 phương án tiêu đề", points: "3 ý chính", followups: "gợi ý tập tiếp theo" }[mode];
      this.log(job, `${agent ? name : "Bản sao kịch bản"}: ${what}…`);
      let by = agent ? name : "bản sao kịch bản";
      let draft = mockSeo(script, langOf(job));
      // YouTube chapters only for a long styled film: its scene timings are exact, and the AI only names the chapters.
      const plan = job.engine === "styled" && job.styled?.spans ? planChapters(job.styled.spans, job.format) : undefined;
      if (agent) {
        // The pack is a convenience: when the AI fails, the script's own text is used and the video goes on.
        try {
          draft = await this.askJson(agent, seoPrompt(job, script, platforms.length ? platforms : ["YouTube", "Facebook"], plan ? chapterBriefs(plan, script) : undefined), job.topic || script.title, parseSeo, signal);
          const chapters = buildChapters(plan, draft.chapterTitles);
          if (chapters) draft.chapters = chapters;
        } catch (e) {
          if (signal.aborted) return;
          by = "bản sao kịch bản";
          this.log(job, `⚠ ${name} không viết được gói xuất bản (${(e as Error).message}) — dùng chữ của kịch bản; bấm tạo lại để thử lại.`);
        }
      }
      if (signal.aborted) return;
      const merged = job.seo && mode !== "all" ? mergeSeo(job.seo, draft, mode) : draft;
      const series = job.seriesId ? this.series.find((x) => x.id === job.seriesId) : undefined;
      const voicesUsed = series ? [...new Set(script.scenes.flatMap((sc) => sc.lines.map((l) => this.voiceFor(l.speaker, series))))] : [this.voiceOf(job)];
      const cloned = (await this.voices().catch(() => [] as Voice[])).filter((v) => v.label === "Giọng nhái").map((v) => v.name);
      const sfxCount = (job.scenes ?? []).reduce((n, s) => n + (s.ambience ? 1 : 0) + (s.sounds?.length ?? 0), 0);
      const filmCredits = job.engine === "styled" ? await readFile(path.join(this.jobDir(job.id), "film", "CREDITS"), "utf8").catch(() => "") : undefined;
      const checks = [...rightsChecks(job, { music: job.musicUsed ? job.musicCredit : undefined, clonedVoices: cloned, voicesUsed, sfxCount, filmCredits }), ...seoChecks(merged, merged.thumbnailText || script.thumbnailText)];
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
    if (back === "final_review") {
      // Start rea-video AFTER seo finishes so it never contends with thumbnail rendering on the heavy lock.
      if (job.engine !== "styled" && !job.aiLook && !job.aiLookRunning) void this.aiLookCheck(job);
      this.emit("finished", job);
    }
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
      const seo = job.seo ?? { ...mockSeo(job.script, langOf(job)), checks: [], by: "bạn", at: now() };
      const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, max) : undefined);
      const list = (v: unknown) => (typeof v === "string" ? v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : undefined);
      const title = text(body.title, 100);
      if (title === "") throw new UserError("Tiêu đề không được trống.");
      const oldThumb = seo.thumbnailText;
      const rawTags = list(body.tags);
      Object.assign(seo, {
        title: title ?? seo.title,
        description: text(body.description, 4500) ?? seo.description,
        hashtags: list(body.hashtags)?.map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/[\s<>]/g, "")).filter(Boolean).slice(0, 8) ?? seo.hashtags,
        tags: rawTags ? sanitizeYoutubeTags(rawTags) : seo.tags,
        keyPoints: typeof body.keyPoints === "string" ? body.keyPoints.split("\n").map((x) => x.replace(/^[\s•\-*]+/, "").replace(/[<>]/g, "").trim()).filter(Boolean).slice(0, 5) : seo.keyPoints,
        thumbnailText: text(body.thumbnailText, 60) ?? seo.thumbnailText,
        at: now(),
      });
      seo.checks = [...seo.checks.filter((c) => c.tag !== "seo"), ...seoChecks(seo, seo.thumbnailText)];
      job.seo = seo;
      if (seo.thumbnailText === oldThumb || job.stage === "published") return void (await this.save());
      job.seoMode = "thumb";
      job.seoBack = "final_review";
      this.setStage(job, "seo", `Vẽ lại ảnh bìa với chữ "${seo.thumbnailText}".`);
    }
    await this.save();
    this.enqueue(id);
  }

  private async publishJob(job: JobWithSource, signal: AbortSignal): Promise<void> {
    if (signal.aborted || !this.jobs.includes(job)) return;
    const pending = (job as any).pendingPublish as { youtube: boolean; facebook: boolean; privacy: "public" | "unlisted" | "private"; publishAt?: string } | undefined;
    if (!pending) throw new Error("Không rõ cần đăng lên đâu.");
    // Re-validate scheduled publish time at actual upload time (it may have drifted while queued behind another video).
    if (pending.publishAt) {
      const targetMs = new Date(pending.publishAt).getTime();
      const minLeadMs = pending.facebook ? 11 * 60_000 : 2 * 60_000;
      if (!Number.isFinite(targetMs) || targetMs < Date.now() + minLeadMs) {
        throw new Error("Giờ hẹn đăng đã quá gần hoặc qua rồi trong lúc chờ hàng đợi — hãy chọn lại giờ hẹn đăng mới rồi bấm Đăng lại.");
      }
    }
    const video = path.join(this.jobDir(job.id), job.output!);
    const thumb = job.thumbnail ? path.join(this.jobDir(job.id), job.thumbnail) : undefined;
    const photoLines = job.engine === "styled" ? photoCreditLines(await readFile(path.join(this.jobDir(job.id), "film", "CREDITS"), "utf8").catch(() => "")) : [];
    const meta = { script: publishText(job.script!, job.seo, job.musicCredit, langOf(job), photoLines), niche: job.niche, privacy: pending.privacy, publishAt: pending.publishAt, language: langOf(job) };
    const errors: string[] = [];
    if (pending.youtube && !job.publish.youtube?.id) {
      if (signal.aborted || !this.jobs.includes(job)) return;
      this.log(job, "Đang tải lên YouTube…");
      try {
        job.publish.youtube = { ...(await this.publisherOf(job).youtube(video, thumb, meta, signal)), ...(meta.publishAt ? { scheduledAt: meta.publishAt } : {}) };
        this.log(job, `YouTube: ${job.publish.youtube.url}${job.publish.youtube.error ? ` (${job.publish.youtube.error})` : ""}`);
      } catch (e) {
        if (signal.aborted) return;
        errors.push((e as Error).message);
      }
      if (this.jobs.includes(job)) await this.save();
    }
    if (signal.aborted || !this.jobs.includes(job)) return;
    if (pending.facebook && !job.publish.facebook?.id) {
      this.log(job, "Đang tải lên Facebook…");
      try {
        job.publish.facebook = { ...(await this.publisherOf(job).facebook(video, meta, signal)), ...(meta.publishAt ? { scheduledAt: meta.publishAt } : {}) };
        this.log(job, `Facebook: ${job.publish.facebook.url}`);
      } catch (e) {
        if (signal.aborted) return;
        errors.push((e as Error).message);
      }
      if (this.jobs.includes(job)) await this.save();
    }
    if (signal.aborted || !this.jobs.includes(job)) return;
    // What went up stays up; a retry only sends what failed.
    if (errors.length) throw new Error(errors.join(" · "));
    delete (job as any).pendingPublish;
    this.setStage(job, "published", "Đã đăng.");
    this.emit("finished", job);
    await this.deps.endGeminiSession?.(geminiSessionOf(job.id)).catch(() => undefined);
  }

  // ---------------- collab engine ----------------

  private collabCtx(job: JobWithSource, signal: AbortSignal): CollabCtx {
    const { gemini, muse, collab } = this.deps;
    const claude = this.deps.claude && this.claudeFor(job);
    if (!claude || !gemini || !muse?.media || !collab) throw new Error("Kiểu AI phối hợp cần Claude, Gemini và Muse thật (VIDEO_WRITER=real, MUSE_PROVIDER=real).");
    const state = (job.collab ??= { scenes: [], debate: [] });
    return {
      claude,
      gemini,
      muse: { ...muse, send: (prompt, context, opts) => muse.send(prompt, context, { ...opts, talkOnly: true }) },
      ...collab,
      geminiSession: geminiSessionOf(job.id),
      visual: this.deps.strong && collab.visualModel ? async (prompt) => (await this.deps.strong!.ask(prompt, signal, undefined, { model: collab.visualModel })).text : undefined,
      signal,
      log: (text) => this.log(job, text),
      record: (e) => {
        state.debate.push({ ...e, text: e.text.slice(0, 6000), at: now() });
        if (state.debate.length > MAX_DEBATE) state.debate.splice(0, state.debate.length - MAX_DEBATE);
        this.emit("change");
      },
    };
  }

  /**
   * Claude for this video. A styled film's calls ask for their tokens and are
   * added to `job.styled.usage` under the step they were made in (the stage,
   * or `step` for the build and its fixes); every other video gets the plain agent.
   */
  private claudeFor(job: JobWithSource, step?: string): Agent {
    const claude = this.deps.claude!;
    if (job.engine !== "styled") return claude;
    return countingClaude(claude, () => job.styled, () => step ?? job.stage, () => this.emit("change"));
  }

  private outOf(job: JobWithSource): Out {
    return { dir: this.jobDir(job.id), log: (text) => this.log(job, text) };
  }

  /** An AI-collab picture: the Gemini drawer (iPhone app or gemini.google.com) when one is set, else Muse. */
  private collabImage(job: JobWithSource, prompt: string, signal: AbortSignal, refs: string[]): Promise<string> {
    return this.drawPicture(this.outOf(job), prompt, signal, refs);
  }

  private drawerDown(e: Error): DrawerDown {
    const who = this.deps.geminiWeb!.name;
    const fix = e.name === "GeminiWebSignedOut" ? "Gemini web chưa đăng nhập (phiên Google trong profile đã mất): tắt dashboard, chạy `npm run gemini-web:login`, đăng nhập lại rồi bật lại dashboard" : `${who} không dùng được: ${e.message.slice(0, 300)}`;
    return new DrawerDown(`${fix}. Đã ngưng vẽ ảnh, Muse không vẽ thay — xử lý xong bấm Chạy lại, ảnh đã vẽ được giữ nguyên.`);
  }

  /** Asks the drawer whether it can run at all, before a batch of pictures is sent to it. */
  private async checkDrawer(): Promise<void> {
    try {
      await this.deps.geminiWeb?.check?.();
    } catch (e) {
      throw this.drawerDown(e as Error);
    }
  }

  /**
   * With a Gemini drawer set, only it draws: a picture that fails every try
   * fails its scene, and a drawer that can't run stops the stage (`DrawerDown`).
   */
  private async drawPicture(out: Out, prompt: string, signal: AbortSignal, refs: string[]): Promise<string> {
    const id = hash(prompt, String(Date.now()));
    const drawer = this.deps.geminiWeb;
    if (!drawer) return this.museFile(out, "image", prompt, `muse-img-${id}`, signal, refs);
    const tries = Math.max(1, this.deps.geminiWebAttempts ?? 5);
    for (let n = 1; ; n++) {
      try {
        const file = await drawer.draw(prompt, out.dir, `gw-img-${id}`, refs, signal);
        await this.eraseDrawerLogo(out, file, signal);
        return file;
      } catch (e) {
        if (signal.aborted) throw e;
        const { name, message } = e as Error;
        // Every further try, on any scene, would fail the same way.
        if (name === "GeminiWebSignedOut" || name === "DrawerUnavailable") throw this.drawerDown(e as Error);
        const why = message.slice(0, 200);
        if (n >= tries) throw new Error(`${drawer.name} lỗi ${tries} lần liên tiếp (lần cuối: ${why}).`);
        const wait = (this.deps.geminiWebRetrySec ?? 10) * n;
        out.log(`⚠ ${drawer.name} lỗi lần ${n}/${tries}: ${why} — vẽ lại sau ${wait} giây.`);
        await sleep(wait * 1000, signal);
      }
    }
  }

  /**
   * The Gemini app's mark is painted out of a new picture in place, before
   * anything looks at it: the review, the second-camera picture drawn from
   * it and Muse's clips all start from this file.
   */
  private async eraseDrawerLogo(out: Out, file: string, signal: AbortSignal): Promise<void> {
    const fix = this.deps.imageFix;
    if (!fix) return;
    const src = path.join(out.dir, file);
    const tmp = path.join(out.dir, `nologo-${file}`);
    try {
      const size = await imageSize(src);
      const box = size && drawerLogoBox(size.width, size.height);
      if (!box) return;
      await fix.inpaint(src, tmp, [box], signal);
      await rename(tmp, src);
    } catch (e) {
      if (!signal.aborted) out.log(`⚠ Không xoá được logo Gemini ở góc ảnh (${(e as Error).message.slice(0, 160)}) — bước dò chữ kiểm tiếp.`);
    } finally {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  /** Asks Muse for one image or video and moves it into the job folder under a name made from what produced it. */
  private async museFile(to: JobWithSource | Out, kind: "image" | "video", prompt: string, baseName: string, signal: AbortSignal, attach?: string | string[]): Promise<string> {
    const out = "id" in to ? this.outOf(to) : to;
    const dir = out.dir;
    // One folder per request: requests run side by side on different accounts.
    const tmp = path.join(dir, `muse-tmp-${Math.random().toString(36).slice(2, 10)}`);
    await mkdir(tmp, { recursive: true });
    try {
      const files = (Array.isArray(attach) ? attach : attach ? [attach] : []).filter(Boolean);
      const timeoutSec = kind === "video" ? CLIP_WAIT_SEC : undefined;
      let res = await this.deps.muse!.media!(prompt, { dir: tmp, files: files.length ? files : undefined, signal, want: kind, timeoutSec });
      // Muse sometimes answers in words (repeating the request) instead of making the file: ask once more.
      if (!res.files.some((f) => f.kind === kind) && !signal.aborted) {
        out.log(`Muse trả lời bằng chữ thay vì ${kind === "image" ? "ảnh" : "video"} — gửi lại một lần.`);
        res = await this.deps.muse!.media!(`${prompt}\nChỉ cần trả về ${kind === "image" ? "ảnh" : "video"}, không trả lời bằng chữ.`, { dir: tmp, files: files.length ? files : undefined, signal, want: kind, timeoutSec });
      }
      const pick = res.files.find((f) => f.kind === kind);
      if (!pick) throw new Error(`Muse không trả về ${kind === "image" ? "ảnh" : "video"}. Muse trả lời: ${res.reply.slice(0, 300) || "(trống)"}`);
      const name = `${baseName}.${pick.ext}`;
      await rename(pick.path, path.join(dir, name));
      return name;
    } catch (e) {
      if ((e as Error).name !== "MuseVideoBlocked") throw e;
      throw new DrawerDown(`Muse không làm được video — mọi tài khoản đều báo: "${(e as Error).message}". Đã ngưng làm clip; xử lý xong bấm Chạy lại, clip đã làm được giữ nguyên.`);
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
   * (1-based) so each can be retried on its own. Only a drawer that can't
   * run stops them all: no new scene starts, and the error is thrown.
   */
  private async eachMuse(job: JobWithSource, scenes: number[], signal: AbortSignal, run: (i: number) => Promise<void>, accounts = this.deps.muse?.parallel ?? 1): Promise<{ scene: number; error: string }[]> {
    const limit = Math.max(1, Math.min(accounts, scenes.length));
    if (limit > 1) this.log(job, `Gửi Muse ${limit} cảnh cùng lúc (${accounts} tài khoản).`);
    let next = 0;
    const errors: { scene: number; error: string }[] = [];
    let down: DrawerDown | undefined;
    job.work = { done: 0, total: scenes.length };
    const worker = async () => {
      while (next < scenes.length && !signal.aborted && !down) {
        const i = scenes[next++];
        try {
          await run(i);
        } catch (err) {
          if (signal.aborted) return;
          if (err instanceof DrawerDown) return void (down ??= err);
          errors.push({ scene: i + 1, error: (err as Error).message });
          this.log(job, `⚠ Cảnh ${i + 1} lỗi: ${(err as Error).message}`);
        }
        job.work = { done: (job.work?.done ?? 0) + 1, total: scenes.length };
        this.emit("change");
      }
    };
    await Promise.all(Array.from({ length: limit }, worker));
    if (down && !signal.aborted) {
      // The scene list of an earlier run would sit under an error that is not about scenes.
      job.sceneErrors = undefined;
      throw down;
    }
    return errors;
  }

  /** Voice as usual; pictures: Gemini writes the requests from Claude's brief, Muse draws them; then the CEO looks. */
  private async produceCollab(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const ctx = this.collabCtx(job, signal);
    const state = job.collab!;
    const script = job.script!;
    const series = job.seriesId ? this.needSeries(job.seriesId) : undefined;
    const dir = this.jobDir(job.id);
    await mkdir(dir, { recursive: true });
    const skip = this.takeRetryScope(job);
    const voiced: Omit<SceneAsset, "image">[] = [];
    const voiceErrors: { scene: number; error: string }[] = [];
    for (const [i, scene] of script.scenes.entries()) {
      if (signal.aborted) return;
      this.log(job, `Cảnh ${i + 1}/${script.scenes.length}: giọng đọc…`);
      try {
        voiced.push(await this.voiceScene(job, scene, i, dir, series, signal));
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
    // A script that names each scene's shotType says which are diagrams; an older one is read by kind.
    const asGraphic = (i: number) => job.sceneGraphics === "hyperframes" && this.hyperframesReady() && (script.scenes[i].shotType ? script.scenes[i].shotType === "diagram" : ["compare", "process"].includes(script.scenes[i].kind ?? ""));
    const graphics: number[] = [];
    for (const [i, sc] of state.scenes.entries()) {
      if (!(sc.redo || !sc.image || !(await exists(path.join(dir, sc.image))) || Boolean(sc.graphic) !== asGraphic(i))) continue;
      const old = skip(i);
      old ? kept.push(old) : asGraphic(i) ? graphics.push(i) : missing.push(i);
    }
    // No use writing requests for a drawer that can't run: stop before the first picture.
    if (missing.length) await this.checkDrawer();
    if (signal.aborted) return;
    // A series keeps its art style, and its characters are the cast from the start (their portraits are the references).
    if (series) {
      state.style ||= series.style;
      const cast = (state.cast ??= []);
      for (const c of series.characters) if (!cast.some((x) => x.id === castIdOf(c.name))) cast.push({ id: castIdOf(c.name), what: `${c.name}: ${c.look}` });
    }
    // A picture being edited keeps its request: the note goes with the old picture instead.
    const toWrite = missing.filter((i) => !state.scenes[i].request || (state.scenes[i].redo && !state.scenes[i].redoEdit));
    if (toWrite.length) {
      const res = await imageRequests(job, job.research ?? "", script, toWrite.map((i) => ({ scene: i + 1, previous: state.scenes[i].request, note: state.scenes[i].redo })), ctx, state.style, state.cast ?? [], series);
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
    // Child abort so a DrawerDown (unplugged iPhone) cancels in-flight HyperFrames immediately instead of waiting up to 90 min.
    const hfAbort = new AbortController();
    const onParentAbort = () => hfAbort.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });
    const building = (async () => {
      for (const i of graphics) {
        if (hfAbort.signal.aborted) return;
        const sc = state.scenes[i];
        try {
          const hf = await this.hyperframesSceneClip(job, script.scenes[i], i, voiced[i].durationSec, dir, hfAbort.signal, sc.redo);
          Object.assign(sc, { image: hf.image, clip: hf.clip, clipSec: hf.clipSec, clipKey: hf.image, parts: [hf.clip], clipLens: [hf.clipSec], motions: [], motion: undefined, angles: undefined, angleImages: undefined, graphic: true, redo: undefined });
          await this.save();
        } catch (e) {
          if (!hfAbort.signal.aborted) graphicErrors.push({ scene: i + 1, error: `Sơ đồ HyperFrames: ${(e as Error).message}` });
        }
      }
    })();
    let drawn = 0;
    // A series character's reference is its portrait; any other recurring subject's is the scene that first showed it.
    const portraitOf = (id: string) => {
      const c = series?.characters.find((x) => x.refImage && castIdOf(x.name) === id);
      return c ? path.join(this.seriesDir(series!.id), c.refImage!) : undefined;
    };
    const draw = async (i: number) => {
      const sc = state.scenes[i];
      const refs: { item: CastItem; file: string; from: string }[] = [];
      for (const id of sc.uses ?? []) {
        const item = (state.cast ?? []).find((c) => c.id === id);
        if (!item || refs.length >= 3) continue;
        const at = anchorOf(id);
        const portrait = portraitOf(id);
        const file = portrait ?? (at >= 0 && at !== i && state.scenes[at].image ? path.join(dir, state.scenes[at].image!) : undefined);
        if (file && (await exists(file))) refs.push({ item, file, from: portrait ? "ảnh nhân vật" : `ảnh cảnh ${at + 1}` });
      }
      this.log(job, `${this.deps.geminiWeb ? `Gemini ${this.deps.geminiWeb.mode}` : "Muse"} vẽ ảnh cảnh ${i + 1}${refs.length ? ` (giữ đúng ${refs.map((r) => `${r.item.id} theo ${r.from}`).join(", ")})` : ""}…`);
      // An edit sends the current picture first, with the note; everything else in it stays.
      const old = sc.redoEdit && sc.redo && sc.image && (await exists(path.join(dir, sc.image))) ? path.join(dir, sc.image) : undefined;
      const request = old ? `${sc.request}\nĐây là bản sửa ảnh đính kèm thứ nhất: ${sc.redo}. Giữ nguyên bố cục, góc máy, ánh sáng, nhân vật, đồ vật và mọi chi tiết khác; chỉ đổi đúng chỗ được yêu cầu.` : sc.request!;
      const prompt = museImagePrompt(this.clean(job, request, this.spoken(job, i)), state.style, job.format, refs.map((r) => r.item), !series, Boolean(old));
      const files = [...(old ? [old] : []), ...refs.map((r) => r.file)];
      sc.image = await this.collabImage(job, prompt, signal, files);
      // A split frame or collage is plain to see and never usable: draw it once more before anyone has to look.
      const check = this.deps.textCheck;
      if (check) {
        const said = script.scenes[i].lines.map((l) => l.text).join(" ");
        const seen = (job.checkedImages ??= {});
        const first = await check(path.join(dir, sc.image), said, signal).catch(() => undefined);
        if (first?.split && !signal.aborted) {
          this.log(job, `Cảnh ${i + 1}: ảnh bị chia khung/ghép nhiều ảnh — vẽ lại một lần.`);
          sc.image = await this.collabImage(job, `${prompt}\nMột ảnh duy nhất phủ kín khung hình, một góc máy, một khoảnh khắc.`, signal, files);
        } else if (first) seen[sc.image] = first;
      }
      sc.redo = undefined;
      sc.redoEdit = undefined;
      sc.graphic = undefined;
      sc.clip = sc.clipKey = sc.motion = undefined;
      this.log(job, `Xong ảnh cảnh ${i + 1} (${++drawn}/${missing.length}).`);
      await this.save();
    };
    const drawAccounts = this.deps.geminiWeb ? 1 : (this.deps.muse?.parallel ?? 1);
    const drawErrors: { scene: number; error: string }[] = [];
    try {
      drawErrors.push(...(await this.eachMuse(job, missing.filter(isAnchor), signal, draw, drawAccounts)));
      if (signal.aborted) return;
      drawErrors.push(...(await this.eachMuse(job, missing.filter((i) => !isAnchor(i)), signal, draw, drawAccounts)));
    } catch (e) {
      hfAbort.abort();
      throw e;
    } finally {
      signal.removeEventListener("abort", onParentAbort);
      // Also when the drawer stopped the stage: the diagrams being built must not go on under a video that reads "failed".
      await building;
    }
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
    const stills: number[] = [];
    for (const [i, sc] of state.scenes.entries()) {
      // A diagram scene is its own finished clip.
      if (sc.graphic) continue;
      if (!this.wantsClip(job, i)) {
        stills.push(i + 1);
        continue;
      }
      if (!(sc.clipKey !== sc.image || !sc.clip || !(await exists(path.join(dir, sc.clip))))) continue;
      const old = skip(i);
      old ? kept.push(old) : need.push(i);
    }
    if (stills.length) this.log(job, `Cảnh ${stills.join(", ")} là vật tĩnh: giữ ảnh nét, không làm clip — Claude cắt cận và chú thích trên ảnh.`);
    // Motions are written once per picture; a retry keeps them and the clips already made.
    const toPlan = need.filter((i) => !state.scenes[i].motions?.length || state.scenes[i].clipKey !== state.scenes[i].image);
    if (toPlan.length) {
      const plans = await motionRequests(job, job.research ?? "", job.script!, toPlan.map((i) => ({ scene: i + 1, image: state.scenes[i].request ?? "", seconds: job.scenes![i].durationSec, note: state.scenes[i].clipNote })), ctx, Boolean(this.deps.geminiWeb));
      if (signal.aborted) return;
      for (const p of plans) Object.assign(state.scenes[p.scene - 1], { motions: p.motions, motion: p.motions[0], angles: p.angles, angleImages: undefined, parts: [], clipLens: [], clip: undefined, clipSec: undefined });
      await this.save();
    }
    let made = 0;
    // The checks of a finished clip run beside Muse, two calls at a time: the account
    // goes on to its next clip instead of waiting for them, and a slow or failing check holds nothing up.
    const checkAbort = new AbortController();
    const onAnimAbort = () => checkAbort.abort();
    signal.addEventListener("abort", onAnimAbort, { once: true });
    const gate = limiter(CLIP_CHECKS);
    const looked = (file: string, sec: number, motion: string, label: string): Promise<ClipFlag[]> =>
      Promise.all([gate(() => this.checkClip(job, file, sec, label, checkAbort.signal)), gate(() => this.watchClip(job, file, motion, label, checkAbort.signal))]).then((found) => found.flat());
    const looking = new Map<number, Promise<ClipFlag[] | Error>[]>();
    const labelOf = (i: number, k: number, n: number) => `cảnh ${i + 1}${n > 1 ? ` góc ${k + 1}` : ""}`;
    try {
    const clipErrors = await this.eachMuse(job, need, signal, async (i) => {
      const sc = state.scenes[i];
      const motions = sc.motions?.length ? sc.motions : (sc.motions = [sc.motion ?? "Chuyển động tự nhiên"]);
      const parts = (sc.parts ??= []);
      const lens = (sc.clipLens ??= []);
      const checks: Promise<ClipFlag[] | Error>[] = [];
      looking.set(i, checks);
      const look = (k: number) => void (checks[k] = looked(parts[k], lens[k], motions[k], labelOf(i, k, motions.length)).catch((e: Error) => e));
      for (let k = 0; k < motions.length; k++) {
        const motion = motions[k];
        if (parts[k] && (await exists(path.join(dir, parts[k])))) {
          look(k);
          continue;
        }
        // A clip from a second camera starts from that camera's own picture; without the picture there is no such clip.
        const start = await this.clipStart(job, i, k, signal);
        if (signal.aborted) return;
        if (!start) {
          removeClipSlot(sc, k);
          if (checks.length > k) checks.splice(k, 1);
          k--;
          await this.save();
          continue;
        }
        this.log(job, `Muse dựng clip cảnh ${i + 1}${motions.length > 1 ? ` (góc ${k + 1}/${motions.length})` : ""} — vài phút…`);
        const face = await this.faceRef(job, i, motion);
        const attach = face ? [path.join(dir, start), face.file] : path.join(dir, start);
        const prompt = museClipPrompt(this.clean(job, motion, this.spoken(job, i)), job.format, face?.who);
        parts[k] = await this.museFile(job, "video", prompt, `muse-clip-${hash(start, motion)}`, signal, attach);
        // Muse always makes 10 s, but trust the file, not the promise.
        lens[k] = (await tools.duration(path.join(dir, parts[k]))) ?? CLIP_SEC;
        // A clip where nothing moves reads as a slideshow: Muse gets one more try with the motion spelt out.
        const still = (sc.clipStill ??= []);
        still[k] = await this.isStill(tools, path.join(dir, parts[k]), motion);
        if (still[k] && !signal.aborted) {
          this.log(job, `Clip cảnh ${i + 1}${motions.length > 1 ? ` góc ${k + 1}` : ""} gần như đứng yên — Muse làm lại với chuyển động rõ hơn…`);
          const again = await this.museFile(job, "video", museClipPrompt(`${this.clean(job, motion, this.spoken(job, i))} ${MORE_MOTION}`, job.format, face?.who), `muse-clip-${hash(start, motion, "more")}`, signal, attach);
          const sec = (await tools.duration(path.join(dir, again))) ?? CLIP_SEC;
          const stillAgain = await this.isStill(tools, path.join(dir, again), motion);
          if (!stillAgain) [parts[k], lens[k], still[k]] = [again, sec, false];
          else this.log(job, `⚠ Clip cảnh ${i + 1} vẫn gần như đứng yên — Claude chỉ dùng một đoạn ngắn, còn lại cắt khung ảnh.`);
        }
        look(k);
        await this.save();
      }
      if (signal.aborted) return;
      parts.length = lens.length = checks.length = motions.length;
      if (sc.clipStill) sc.clipStill.length = parts.length;
    }, this.deps.muse?.clipParallel ?? this.deps.muse?.parallel ?? 1);
    if (signal.aborted) return;

    // What the checks found, scene by scene; only a scene with a clip to remake goes back to Muse.
    const failed = new Set(clipErrors.map((e) => e.scene - 1));
    const found = new Map<number, ClipFlag[][]>();
    for (const i of need.filter((n) => !failed.has(n))) {
      const res = await Promise.all(looking.get(i) ?? []);
      if (signal.aborted) return;
      const broke = res.find((r): r is Error => r instanceof Error);
      if (broke instanceof DrawerDown) throw broke;
      if (broke) {
        failed.add(i);
        clipErrors.push({ scene: i + 1, error: broke.message });
        this.log(job, `⚠ Cảnh ${i + 1} lỗi: ${broke.message}`);
      } else found.set(i, res as ClipFlag[][]);
    }
    const settle = async (i: number) => {
      const sc = state.scenes[i];
      const motions = sc.motions?.length ? sc.motions : (sc.motions = [sc.motion ?? "Chuyển động tự nhiên"]);
      const parts = sc.parts!;
      const lens = sc.clipLens!;
      const flags = (sc.clipFlags = found.get(i)!);
      sc.degraded = undefined;
      let why = "";
      for (let k = 0; k < parts.length; k++) {
        const label = labelOf(i, k, parts.length);
        if (cleanStretch(flags[k], lens[k]) >= USABLE_SEC || signal.aborted) continue;
        // No stretch long enough for one shot: Muse gets one more try, then the scene does without this clip.
        why = flags[k].map((f) => f.note).join("; ").slice(0, 200);
        this.log(job, `Clip ${label} không còn đoạn sạch nào đủ một đoạn quay — Muse làm lại một lần…`);
        let kept = false;
        try {
          const start = await this.clipStart(job, i, k, signal);
          if (signal.aborted) return;
          if (!start) throw new Error("không có ảnh bắt đầu cho góc máy này");
          const face = await this.faceRef(job, i, motions[k]);
          const again = await this.museFile(job, "video", museClipPrompt(this.clean(job, motions[k], this.spoken(job, i)), job.format, face?.who), `muse-clip-${hash(start, motions[k], "again")}`, signal, face ? [path.join(dir, start), face.file] : path.join(dir, start));
          const sec = (await tools.duration(path.join(dir, again))) ?? CLIP_SEC;
          const seen = await looked(again, sec, motions[k], label);
          if (cleanStretch(seen, sec) >= USABLE_SEC) {
            [parts[k], lens[k], flags[k]] = [again, sec, seen];
            kept = true;
          } else why = seen.map((f) => f.note).join("; ").slice(0, 200) || why;
        } catch (e) {
          if (signal.aborted || e instanceof DrawerDown) throw e;
          this.log(job, `⚠ Không làm lại được clip ${label} (${(e as Error).message.slice(0, 160)}).`);
        }
        if (signal.aborted) return;
        if (kept) continue;
        this.log(job, `⚠ Clip ${label} vẫn lộ AI sau hai lần làm — bỏ clip này.`);
        removeClipSlot(sc, k);
        k--;
      }
      flags.length = parts.length;
      if (!parts.length) {
        // The fallback every clip scene has: its own approved picture, cropped and pointed at like a still scene.
        clearClipSlots(sc, why || "clip lộ AI");
        sc.clipSec = undefined;
        sc.clipNote = undefined;
        this.log(job, `Cảnh ${i + 1}: không clip nào dùng được (${sc.degraded}) — hạ xuống ảnh tĩnh, Claude cắt cận trên ảnh đã duyệt.`);
        made++;
        await this.save();
        return;
      }
      sc.clip = parts[0];
      sc.clipSec = lens[0];
      sc.clipKey = sc.image;
      sc.clipNote = undefined;
      this.log(job, `Xong clip cảnh ${i + 1}: ${parts.length} góc, ${lens.map((l) => `${l.toFixed(1)} s`).join(" + ")} (${++made}/${need.length}).`);
      await this.save();
    };
    const bad = (i: number) => found.get(i)!.some((f, k) => cleanStretch(f, state.scenes[i].clipLens![k]) < USABLE_SEC);
    for (const i of found.keys()) if (!bad(i)) await settle(i);
    const again = [...found.keys()].filter(bad);
    if (again.length) clipErrors.push(...(await this.eachMuse(job, again, signal, settle, this.deps.muse?.clipParallel ?? this.deps.muse?.parallel ?? 1)));
    if (signal.aborted) return;
    this.failScenes(job, [...kept, ...clipErrors]);
    const drawn = state.scenes.filter((sc) => sc.graphic).length;
    this.setStage(job, "editing", `Muse đã dựng xong clip của ${state.scenes.length - stills.length - drawn} cảnh${stills.length ? `; ${stills.length} cảnh giữ ảnh tĩnh` : ""}${drawn ? `; ${drawn} cảnh là sơ đồ` : ""}.`);
    } finally {
      checkAbort.abort();
      signal.removeEventListener("abort", onAnimAbort);
    }
  }

  /** Claude plans the cut; Remotion then renders it with the voice and captions. */
  private async edit(job: JobWithSource, signal: AbortSignal): Promise<void> {
    const ctx = this.collabCtx(job, signal);
    const state = job.collab!;
    // When each scene's trigger word is said: the editor cuts to it and the pointer appears with it.
    job.scenes = job.scenes!.map((a, i) => {
      const at = saidAt(a.captions, job.script!.scenes[i]?.triggerWord);
      return { ...a, triggerMs: at === undefined ? undefined : Math.round(at * 1000) };
    });
    const plan = await editPlan(job, job.script!, this.editScenes(job), ctx);
    if (signal.aborted) return;
    state.reviewRound = 0;
    state.reviewLog = [];
    this.keepCallouts(job, plan);
    await this.locateMarks(job, plan, signal);
    if (signal.aborted) return;
    this.applyPlan(job, plan);
    this.setStage(job, "rendering", `Claude lên xong kế hoạch dựng; thumbnail lấy cảnh ${plan.thumbnail.scene}.`);
  }

  /** What Claude edits from: narration and the measured clip of each scene. */
  private editScenes(job: JobWithSource): EditScene[] {
    const state = job.collab!;
    return job.scenes!.map((a, i) => ({
      seconds: a.durationSec,
      breaks: speechBreaks(a.captions),
      clips: this.sceneClips(job, i).map((c) => ({ sec: c.sec, motion: c.motion, bad: c.bad, still: c.still, angle: c.angle })),
      picture: state.scenes[i]?.graphic ? undefined : state.scenes[i]?.request,
      unfound: state.unfound?.[i]?.length ? state.unfound[i] : undefined,
      ...this.sceneCue(job, i),
    }));
  }

  /** What ties a scene's picture to its voice, from the script: the trigger word with its time, and the pointer of a scene shown as a picture. */
  private sceneCue(job: JobWithSource, i: number): { trigger?: { word: string; at?: number }; callout?: Callout } {
    const scene = job.script?.scenes[i];
    const a = job.scenes?.[i];
    if (!scene?.triggerWord || job.collab?.scenes[i]?.graphic) return {};
    const still = !this.sceneClips(job, i).length;
    return { trigger: { word: scene.triggerWord, at: a?.triggerMs !== undefined ? a.triggerMs / 1000 : undefined }, ...(still && scene.callout ? { callout: scene.callout } : {}) };
  }

  /** The script's callouts the plan left out are put on the cut, so a still scene never loses its pointer to an editor's oversight. */
  private keepCallouts(job: JobWithSource, plan: EditPlan): void {
    for (const [i, sc] of plan.scenes.entries()) {
      const cue = this.sceneCue(job, i);
      if (cue.callout) sc.shots = addCallout(sc.shots, cue.callout, cue.trigger?.word, cue.trigger?.at);
    }
  }

  /**
   * Which scenes get Muse clips. A job made with clipScenes = "motion" keeps a
   * still object as a sharp picture: a generated clip adds drift and warping
   * to a thing that does not move, and takes away the one frame a pointer
   * can be drawn on. The opening always moves (it has to stop a thumb), and
   * a clip the owner asked for by a note is made.
   */
  private wantsClip(job: JobWithSource, i: number): boolean {
    const sc = job.collab?.scenes[i];
    if (sc?.clipNote) return true;
    // Its clips gave the AI away twice: the scene stays its picture until the picture changes (for explainers and series alike).
    if (sc?.degraded && sc.clipKey === sc.image) return false;
    if (job.clipScenes !== "motion" || job.seriesId) return true;
    const scene = job.script?.scenes[i];
    return scene?.shotType ? scene.shotType === "video_ai" : i === 0 || scene?.kind === "motion";
  }

  /**
   * The plan names what each mark points at; the locator finds it in the
   * scene's picture (once per picture and name). A thing that is not found
   * loses its mark and is listed for the next review. Nothing here can fail
   * the edit: without a locator, or when it errs, the cut simply has no marks.
   */
  private async locateMarks(job: JobWithSource, plan: EditPlan, signal: AbortSignal): Promise<void> {
    const state = job.collab!;
    const dir = this.jobDir(job.id);
    const known = (state.markBoxes ??= {});
    state.unfound = [];
    let asked = 0;
    let found = 0;
    let announced = false;
    const runLocate = limiter(3);
    await Promise.all(
      plan.scenes.map(async (sc, i) => {
        const marked = sc.shots.filter((s) => s.mark);
        const image = job.scenes?.[i]?.image;
        if (!marked.length || !image || !this.deps.locate || state.scenes[i]?.graphic) return;
        const key = (what: string) => `${image}|${what.toLowerCase()}`;
        const todo = [...new Set(marked.map((s) => s.mark!.what).filter((w) => known[key(w)] === undefined))];
        if (!todo.length) return;
        await runLocate(async () => {
          if (signal.aborted) return;
          try {
            if (!announced) {
              announced = true;
              this.log(job, "Gemini định vị các vật được chú thích trong ảnh…");
            }
            const boxes = await this.deps.locate!(path.join(dir, image), todo, signal);
            todo.forEach((w, k) => (known[key(w)] = boxes[k] ?? null));
          } catch (e) {
            if (!signal.aborted) this.log(job, `⚠ Cảnh ${i + 1}: không định vị được vật cần chú thích (${(e as Error).message.slice(0, 160)}) — cảnh này dựng không chú thích.`);
          }
        });
      }),
    );
    if (signal.aborted) return;
    for (const [i, sc] of plan.scenes.entries()) {
      const marked = sc.shots.filter((s) => s.mark);
      const image = job.scenes?.[i]?.image;
      if (!marked.length) continue;
      const key = (what: string) => `${image}|${what.toLowerCase()}`;
      for (const s of marked) {
        asked++;
        const box = known[key(s.mark!.what)];
        if (box) {
          s.mark!.box = box;
          found++;
        } else {
          (state.unfound[i] ??= []).push(s.mark!.what);
          delete s.mark;
        }
      }
    }
    if (asked) this.log(job, `Chú thích trên ảnh: ${found}/${asked} vật tìm thấy trong ảnh${found < asked ? " (vật không thấy thì bỏ chú thích)" : ""}.`);
  }

  /** The video watch of one clip (once per file); what it finds is avoided like a stretch with text in it. */
  private async watchClip(job: JobWithSource, file: string, request: string | undefined, label: string, signal: AbortSignal): Promise<ClipFlag[]> {
    const watch = this.deps.clipWatch;
    if (!watch || signal.aborted) return [];
    const seen = (job.watchedClips ??= {});
    if (!seen[file]) {
      try {
        seen[file] = await watch(path.join(this.jobDir(job.id), file), request, signal);
      } catch (e) {
        // Unwatched clips must not reach the cut unnoticed: the stage stops, and a retry watches the clips still unseen.
        if ((e as Error).name === "AntigravitySignedOut") throw new DrawerDown(`${(e as Error).message}. Đã ngưng ở bước xem clip — clip đã làm được giữ nguyên.`);
        if (!signal.aborted) this.log(job, `⚠ Gemini không xem được clip ${label} (${(e as Error).message.slice(0, 160)}) — clip vẫn dùng, chỉ kiểm theo khung hình.`);
        return [];
      }
      if (seen[file].length) this.log(job, `⚠ Clip ${label}: ${seen[file].map((f) => `giây ${f.from}–${f.to} ${f.note.replace(/^Chuyển động lộ AI: /, "")}`).join("; ")} — các đoạn này không được dùng, chỗ đó hiện ảnh tĩnh.`);
    }
    return seen[file];
  }

  /** A collab scene's clips (one per camera move) with their measured length. */
  private sceneClips(job: JobWithSource, i: number): { file: string; sec: number; motion?: string; bad?: ClipFlag[]; still?: boolean; angle?: string }[] {
    const sc = job.collab!.scenes[i];
    const parts = sc?.parts?.length ? sc.parts : sc?.clip ? [sc.clip] : [];
    return parts.map((file, k) => ({ file, sec: sc.clipLens?.[k] ?? CLIP_SEC, motion: sc.motions?.[k] ?? (k === 0 ? sc.motion : undefined), bad: sc.clipFlags?.[k]?.length ? sc.clipFlags[k] : undefined, still: sc.clipStill?.[k] || undefined, angle: sc.angleImages?.[k] ? sc.angles?.[k] : undefined }));
  }

  /**
   * The picture clip `k` of a scene starts from: the approved one, or — when
   * the clip was planned from a second camera position — that position's own
   * picture, drawn from the approved one (attached, so people, things and
   * light stay) and cleaned of text like any other. Undefined = the second
   * picture could not be made, so that clip is left out: its request
   * describes a frame the approved picture does not show.
   */
  private async clipStart(job: JobWithSource, i: number, k: number, signal: AbortSignal): Promise<string | undefined> {
    const sc = job.collab!.scenes[i];
    const dir = this.jobDir(job.id);
    const angle = sc.angles?.[k];
    if (!angle) return sc.image!;
    const have = sc.angleImages?.[k];
    if (have && (await exists(path.join(dir, have)))) return have;
    if (!this.deps.geminiWeb) return undefined;
    try {
      this.log(job, `Gemini ${this.deps.geminiWeb.mode} vẽ góc máy thứ hai cho cảnh ${i + 1} (clip ${k + 1}) từ ảnh đã duyệt…`);
      let file = await this.collabImage(job, anglePicturePrompt(this.clean(job, angle, this.spoken(job, i)), job.collab!.style, job.format), signal, [path.join(dir, sc.image!)]);
      const check = this.deps.textCheck;
      let seen = check ? await check(path.join(dir, file)) : undefined;
      if (seen && !seen.ok && seen.boxes?.length && this.deps.imageFix && !seen.split) {
        const clean = `clean-${file.replace(/\.[a-z0-9]+$/i, "")}.png`;
        await this.deps.imageFix.inpaint(path.join(dir, file), path.join(dir, clean), seen.boxes, signal);
        seen = await check!(path.join(dir, clean));
        file = clean;
      }
      if (seen && (!seen.ok || seen.split)) throw new Error(seen.split ? "ảnh bị chia khung" : `ảnh còn chữ/logo (${seen.note})`);
      (sc.angleImages ??= [])[k] = file;
      await this.save();
      return file;
    } catch (e) {
      if (signal.aborted) return undefined;
      if (e instanceof DrawerDown) throw e;
      this.log(job, `⚠ Cảnh ${i + 1}: không có ảnh góc máy thứ hai (${(e as Error).message.slice(0, 200)}) — bỏ clip đó, cảnh dùng các clip còn lại và khung cắt ảnh.`);
      return undefined;
    }
  }

  /** A series character's portrait, for a clip that turns that character's face: Muse keeps a face it is shown better than one it has to guess. */
  private async faceRef(job: JobWithSource, i: number, motion: string): Promise<{ who: string; file: string } | undefined> {
    if (!job.seriesId || !turnsFace(motion)) return undefined;
    const series = this.series.find((x) => x.id === job.seriesId);
    const uses = job.collab!.scenes[i].uses ?? [];
    const people = (series?.characters ?? []).filter((c) => c.refImage && uses.includes(castIdOf(c.name)));
    // With two characters in the frame one portrait cannot say whose face it is.
    if (people.length !== 1) return undefined;
    const file = path.join(this.seriesDir(series!.id), people[0].refImage!);
    return (await exists(file)) ? { who: people[0].name, file } : undefined;
  }

  /** `request` = what the clip was asked to do: a locked-off camera moves little by design. */
  private async isStill(tools: ClipTools, file: string, request: string): Promise<boolean> {
    const m = await tools.motion?.(file);
    return m !== undefined && m < (lockedOff(request) ? STILL_SCORE_LOCKED : STILL_SCORE);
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
  /** What a scene is about, for the prompt cleaner: a glossy word the topic or the narration uses is the subject. */
  private spoken(job: JobWithSource, scene: number): string {
    return [job.topic, ...(job.script?.scenes[scene]?.lines.map((l) => l.text) ?? [])].join(" ");
  }

  private clean(job: JobWithSource, text: string, about = ""): string {
    const { text: out, removed } = sanitizePrompt(text, about);
    if (removed.length) this.log(job, `Bỏ từ làm ảnh trông "AI" khỏi yêu cầu: ${removed.join(", ")}.`);
    return out;
  }

  // ---------------- helpers ----------------

  private voiceFor(speaker: string, series?: Series): string {
    const fallback = this.defaultVoiceOf(langOf(series));
    if (!series || speaker === "narrator") return series?.narratorVoice || fallback;
    return series.characters.find((c) => c.name === speaker)?.voice || fallback;
  }

  /**
   * Which recording a cloned voice is: a voice removed and added again under
   * the same name is another voice, and what the old one read (samples, lines
   * of a video) must not be played as the new one. Empty for a preset.
   */
  private async voiceStamp(voice: string): Promise<string[]> {
    const clip = await this.deps.tts.clipPath?.(voice).catch(() => undefined);
    const st = clip ? await stat(clip).catch(() => null) : null;
    return st ? [`clip:${st.size}:${Math.round(st.mtimeMs)}`] : [];
  }

  private englishReady(): boolean {
    return Boolean(this.deps.tts.langs?.().includes("en"));
  }

  private defaultVoiceOf(lang: Language): string {
    return lang === "en" ? this.deps.defaultVoiceEn || "af_heart" : this.deps.defaultVoice;
  }

  /** The voice that reads an explainer. */
  private voiceOf(job: JobWithSource): string {
    return job.voice || this.defaultVoiceOf(langOf(job));
  }

  private parseLanguage(raw?: string): Language {
    if (raw !== "en") return "vi";
    if (!this.englishReady()) throw new UserError("Giọng tiếng Anh chưa bật (VIDEO_TTS_EN=mlx trong .env, cần uv và máy Apple Silicon).");
    return "en";
  }

  /** A chosen voice must read the video's language: a Vietnamese voice reading English is not understandable. */
  private async checkVoice(name: string | undefined, lang: Language): Promise<void> {
    const voice = name?.trim();
    if (!voice) return;
    const reads = (await this.deps.tts.langOfVoice?.(voice)) ?? "vi";
    if (reads !== lang) throw new UserError(`Giọng "${voice}" đọc ${reads === "en" ? "tiếng Anh" : "tiếng Việt"}, video này là ${lang === "en" ? "tiếng Anh" : "tiếng Việt"} — chọn giọng khác.`);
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
    if (stage !== "failed") {
      job.retryFrom = undefined;
      job.failedStage = undefined;
      job.error = undefined;
      if (!job.retryOnly) job.sceneErrors = undefined;
    }
    (job.stageLog ??= []).push({ stage, at: now() });
    if (job.stageLog.length > MAX_STAGE_LOG) job.stageLog.splice(0, job.stageLog.length - MAX_STAGE_LOG);
    if (note) this.log(job, note);
    job.updatedAt = now();
  }

  private log(job: VideoJob, text: string): void {
    job.progress.push({ at: now(), text });
    if (job.progress.length > MAX_PROGRESS) job.progress.splice(0, job.progress.length - MAX_PROGRESS);
    job.updatedAt = now();
    this.emit("change");
  }

  /** Resolves once Chrome (gemini.google.com) has closed and all JSON writes have flushed. */
  async close(): Promise<void> {
    this.running?.abort.abort();
    for (const key of [...this.bgTasks.keys()]) this.cancelBg(key);
    this.deps.tts.close?.();
    this.deps.lumreels?.close();
    this.deps.music?.ai?.close?.();
    await this.deps.imageFix?.close?.().catch(() => undefined);
    await this.deps.renderer.close?.().catch(() => undefined);
    await this.deps.geminiWeb?.close();
    await this.deps.filmWatch?.close?.();
    await this.store.flush();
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
/** How many checks of finished clips run at once: enough to keep up with two Muse accounts without crowding the free keys of the text check. */
const CLIP_CHECKS = 2;

/** Runs at most `n` of the given tasks at a time. */
function limiter(n: number): <T>(run: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (run) => {
    // A finished task hands its place straight to the next in line, so a newcomer cannot slip in between.
    if (active >= n) await new Promise<void>((go) => waiting.push(go));
    else active++;
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

/** The shortest clean stretch a clip must have to give the cut one shot. */
const USABLE_SEC = 2.5;

/** The longest stretch of a clip no check flagged. */
export function cleanStretch(flags: ClipFlag[], sec: number): number {
  let best = 0;
  let at = 0;
  for (const f of [...flags].sort((x, y) => x.from - y.from)) {
    best = Math.max(best, f.from - at);
    at = Math.max(at, f.to);
  }
  return Math.max(best, sec - at);
}

/** And at most this many frames of marks. */
const REVIEW_MARKS = 8;
/** The longest a takeaway card stays up (the key one, Video.tsx): no mark shares the screen with it. */
const CARD_SEC = 3.5;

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
  // Each mark while it is fully drawn: only a frame shows whether it sits on the right thing.
  start = 0;
  const marks: typeof picks = [];
  for (const [i, a] of scenes.entries()) {
    let at = 0;
    for (const sh of a.shots ?? []) {
      if (sh.mark?.box) marks.push({ scene: i + 1, at: at + (sh.mark.at ?? 0.3) + 0.9, t: start + at + (sh.mark.at ?? 0.3) + 0.9, label: `Cảnh ${i + 1}: chú thích ${sh.mark.kind} vào "${sh.mark.what}"${sh.mark.label ? `, nhãn "${sh.mark.label}"` : ""}` });
      at += sh.sec;
    }
    start += a.durationSec;
  }
  picks.push(...marks.slice(0, REVIEW_MARKS));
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
  if (v === "30s" || v === "60s" || v === "1-2m" || v === "2-3m" || v === "3-5m") return v;
  return format === "long" ? "3-5m" : "60s";
}
