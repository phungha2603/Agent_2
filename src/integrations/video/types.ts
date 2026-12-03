import type { AiLookReport } from "./aiLook.js";
/** Data model of the Auto Video tab. Plain JSON: it is stored in data/video/ and sent to the dashboard as-is. */

export type Niche = "explainer" | "series";
/** The frame: short = vertical 9:16, long = horizontal 16:9, square = 1:1. (The names predate the separate length.) */
export type VideoFormat = "short" | "long" | "square";
/** Target length, chosen apart from the frame. "6-8m" only for jobs made before the two were split. */
export type VideoDuration = "30s" | "60s" | "3-5m" | "6-8m";

export type VideoStage =
  | "researching" // Gemini: research brief (explainer) or episode outline (series)
  | "writing" // Claude: the scene-by-scene script
  | "script_review" // CEO reads the script
  | "producing" // voice + images per scene
  | "image_review" // CEO looks at Muse's pictures (collab engine)
  | "animating" // Muse turns each approved picture into a clip (collab engine)
  | "editing" // Claude plans the cut from the clips, voice and captions (collab engine)
  | "rendering" // Remotion → final.mp4 + thumbnail.png
  | "polishing" // collab engine: Claude looks at frames of the render, fixes the cut, renders again
  | "seo" // AI writes title, description, hashtags and the thumbnail text (only when YouTube/Facebook is connected)
  | "final_review" // CEO watches the video
  | "publishing"
  | "published"
  | "failed"
  | "paused" // CEO paused it; resumes at pausedStage
  | "stopped";

export interface ScriptLine {
  /** "narrator" or one of the series' character names. */
  speaker: string;
  text: string;
}

/**
 * What a scene's picture does (explainers): concept = illustrate an idea,
 * compare = side by side, process = diagram or steps, example = a real-world
 * case, motion = something that has to move to be understood.
 */
export type SceneKind = "concept" | "compare" | "process" | "example" | "motion";

/** Who the explainer is for: sets the words and the depth. */
export type Audience = "general" | "student" | "expert";
/** How the explainer opens. auto = the writer picks. */
export type Hook = "auto" | "question" | "myth" | "result";

/** How a scene is made: a generated clip, one sharp picture with crops and a pointer, or a diagram drawn by code. */
export type ShotType = "video_ai" | "still" | "diagram";

/** The pointer a still scene carries: an outline, an arrow or a magnifier on one named thing. */
export interface Callout {
  /** The thing, named in Vietnamese as the picture shows it. */
  what: string;
  kind: Mark["kind"];
  /** At most three Vietnamese words written next to it. */
  label?: string;
}

export interface Scene {
  lines: ScriptLine[];
  /** English image prompt for this scene's picture. */
  visual: string;
  /** Short text shown big on screen (a key number, a term), optional. */
  onScreenText?: string;
  kind?: SceneKind;
  /** Explainers: how the scene is made. Unset (scripts written before 03/12/2026) = decided from `kind`. */
  shotType?: ShotType;
  /** The words of this scene's narration the picture has to match: when they are said, the thing is on screen and the pointer appears. */
  triggerWord?: string;
  /** What is true of the thing shown and where it is, from the research: the picture is drawn to this, not to a figure of speech. */
  realityAnchor?: { truth: string; setting?: string };
  /** still scenes: what to point at when the trigger word is said. */
  callout?: Callout;
}

export interface Script {
  title: string;
  description: string;
  tags: string[];
  /** Text on the thumbnail: a few words, not the title again. */
  thumbnailText: string;
  scenes: Scene[];
  /** 2–4 sentences of what happened, for the next episode's continuity (series only). */
  summary?: string;
  /** English: the mood and instruments of the background music (explainers), for the music AI. */
  music?: string;
}

export interface Character {
  name: string;
  /** Looks, for every image prompt: age, face, hair, clothes — stable across episodes. */
  look: string;
  personality: string;
  /** TTS voice name, e.g. vi-VN-Wavenet-B. Empty = the default voice. */
  voice?: string;
  /** Reference portrait under the series folder, passed to the image model for consistency. */
  refImage?: string;
}

export interface Series {
  id: string;
  title: string;
  premise: string;
  genre: string;
  /** One visual style for every image of the series, e.g. "2D anime, soft light, muted palette". */
  style: string;
  format: VideoFormat;
  duration?: VideoDuration;
  characters: Character[];
  narratorVoice?: string;
  createdAt: string;
}

/**
 * One piece of a scene on screen. Scenes are cut into shots of a few
 * seconds — windows of the scene's clips and crops of its picture — so no
 * AI clip plays long enough to show its drift.
 */
export interface Shot {
  /** Seconds on screen. */
  sec: number;
  /** clip = a window of one of the scene's clips; still = the picture, cropped. */
  source: "clip" | "still";
  /** clip: which of the scene's clips (0-based), from which second, at what speed. */
  clip?: number;
  from?: number;
  rate?: number;
  /** Crop: 1 = the whole frame, up to 1.6 = a close-up around focus. */
  zoom?: number;
  focus?: { x: number; y: number };
  /** punch = a quick zoom-in cut onto a detail; cut = a plain cut. */
  cut?: "cut" | "punch";
  /** clip only: one continuous action worth watching whole — may run past the usual shot length (a few per video). */
  hold?: boolean;
  /** still only: one thing in the picture pointed out while the narration names it. */
  mark?: Mark;
}

/** A pointer drawn over a still shot: an outline, an arrow or a magnifier on one thing, with a short label. */
export interface Mark {
  /** The thing, named in Vietnamese as the picture shows it: what the locator is asked to find. */
  what: string;
  /** ring = an outline around it; arrow = an arrow to it; loupe = it shown magnified beside itself. */
  kind: "ring" | "arrow" | "loupe";
  /** At most three Vietnamese words next to it; none = the outline alone. */
  label?: string;
  /** Words of the narration the mark appears with. */
  say?: string;
  /** Seconds into the shot when it appears. */
  at?: number;
  /** Where the thing is, in percent of the picture; a mark without it was never located and is not drawn. */
  box?: { x: number; y: number; w: number; h: number };
}

/** A stretch of a clip the text check flagged (letters, numbers, logos). */
export interface ClipFlag {
  from: number;
  to: number;
  note: string;
}

export interface SceneAsset {
  audio: string; // file name in the job folder
  image: string;
  durationSec: number;
  /** Caption chunks, seconds from the scene start; each word timed for word-by-word captions. */
  captions: { start: number; end: number; text: string; words?: { start: number; end: number; text: string }[] }[];
  /** Collab engine: Muse's clip of this scene, and how Claude cut it. */
  clip?: string;
  clipStart?: number;
  rate?: number;
  transition?: "cut" | "fade" | "slide" | "zoom";
  captionPosition?: "bottom" | "top";
  /** Point of interest, percent from left/top: the crop and the push-in center on it. */
  focus?: { x: number; y: number };
  /** Push on the still picture: in (default), out or none. */
  still?: "in" | "out" | "none";
  /** Seconds into the scene when onScreenText appears. */
  textAt?: number;
  /** Words of the narration the captions highlight. */
  emphasis?: string[];
  /** The video's main takeaway: its onScreenText is shown as a bigger card. */
  key?: boolean;
  /** Length of the clip; default 10 s (Muse). */
  clipSec?: number;
  /** All the scene's clips with their measured length (several camera moves of one picture); `bad` = stretches with text or logos, never shown. */
  clips?: { file: string; sec: number; bad?: ClipFlag[] }[];
  /** How the scene is cut on screen; unset = one shot (old jobs). */
  shots?: Shot[];
  /** contain = show the whole clip over the blurred picture (a 9:16 LumReels clip in another frame). */
  clipFit?: "cover" | "contain";
  /** The sound of the place under the voice, as an English keyword ("wind", "street traffic"). */
  ambience?: string;
  /** Sounds of things happening in the picture: an English keyword and the second of the scene it is heard at. */
  sounds?: { at: number; sound: string }[];
  /** When the scene's trigger word is said, in milliseconds from the scene start (from the caption timing). */
  triggerMs?: number;
}

export interface PlatformPost {
  id: string;
  url: string;
  views?: number;
  statsAt?: string;
  /** Views at each refresh (latest last), for the performance chart. */
  viewsLog?: { at: string; views: number }[];
  /** Scheduled to go public at this time (ISO) instead of right away. */
  scheduledAt?: string;
  error?: string;
}

export interface SeoPack {
  title: string;
  description: string;
  /** "#tag" words appended to the description. */
  hashtags: string[];
  /** YouTube keywords. */
  tags: string[];
  thumbnailText: string;
  /** Title variants (curiosity, number, plain) with any over-the-top wording flagged. */
  titleOptions?: { title: string; issues: string[] }[];
  /** Three key points: for the description or a companion post. */
  keyPoints?: string[];
  /** Next topics that follow from this one, for a running knowledge series. */
  followUps?: string[];
  /** Rights checklist: what each part of the video is made from. */
  checks: { ok: boolean; text: string }[];
  by: string;
  at: string;
}

export interface UsageTotals {
  calls: number;
  /** Input tokens including the CLI's cache reads and writes. */
  inputTokens: number;
  outputTokens: number;
  /** What the same calls would cost at API prices, as the Claude CLI reports it (a subscription is not billed per call). */
  costUsd: number;
}

export interface ClaudeUsage extends UsageTotals {
  /** Per stage the call was made in (researching, writing, editing, polishing…). */
  byStage: Partial<Record<VideoStage, UsageTotals>>;
  /**
   * The weekly limit (0–1) at this video's first and latest Claude call; `carried`
   * keeps what was used before a weekly reset. Share of the week = carried + last − start.
   * Account-wide: other Claude use in the same hours is included.
   */
  week?: { start: number; last: number; resetsAt: number; carried: number };
}

/** Strong-Gemini turns through Antigravity (`agy`) of one video. */
export interface AgyTotals extends UsageTotals {
  /** Read from the prompt cache, on top of inputTokens (which is the new input only); cheaper on the limits. */
  cachedTokens: number;
  /** Inside outputTokens: the model's thinking. */
  thinkingTokens: number;
}

/** A plan limit's use (0–1) before this video's first Antigravity turn and after its latest; `carried` keeps what was used before a reset. */
export interface AgyWindow {
  start: number;
  last: number;
  resetsAt: string;
  carried: number;
}

export interface AgyUsage extends AgyTotals {
  byStage: Partial<Record<VideoStage, AgyTotals>>;
  /** Account-wide: other Antigravity use in the same hours (the app, the company's reviews) is included. */
  week?: AgyWindow;
  fiveHour?: AgyWindow;
}

export interface VideoJob {
  id: string;
  niche: Niche;
  format: VideoFormat;
  duration?: VideoDuration;
  /** Explainer: the topic. Series: what this episode should be about (may be empty: continue the story). */
  topic: string;
  /** Extra instructions from the CEO when creating the job. */
  notes?: string;
  audience?: Audience;
  hook?: Hook;
  /** Reference material pasted by the CEO: text, notes or links. */
  sources?: string;
  /** Text read from the links in `sources` (once, at research). */
  sourceDocs?: { url: string; text?: string; error?: string }[];
  /** The CEO's wish for the background music's mood (any language); the writer must follow it. */
  musicMood?: string;
  /** Background music: "auto" (a track from the music folder), "none", or a file name there. */
  music?: string;
  /** The track the last render used. */
  musicUsed?: string;
  /** Where the music of the last render came from, for the rights checklist and the description. */
  musicCredit?: { source: "acestep" | "openverse" | "folder"; title?: string; creator?: string; license: string; url?: string };
  /** What the retention editor (Claude) found and changed in the script. */
  scriptNotes?: string;
  /** What the script checker still finds after the retention edit (shown at the script review). */
  scriptIssues?: { scene: number; text: string }[];
  /** AI pictures checked for text/numbers they should not contain (1-based scene). */
  /** `mismatch`: what else the check saw (a split frame, another thing than the narration names). */
  imageChecks?: { scene: number; ok: boolean; note: string; mismatch?: string }[];
  seriesId?: string;
  episode?: number;
  stage: VideoStage;
  research?: string;
  script?: Script;
  /** CEO revision requests, kept for every later rewrite. */
  feedback: string[];
  scenes?: SceneAsset[];
  output?: string;
  thumbnail?: string;
  publish: { youtube?: PlatformPost; facebook?: PlatformPost };
  progress: { at: string; text: string }[];
  /** When each stage began: drives the time estimates. */
  stageLog?: { stage: VideoStage; at: string }[];
  /** Scenes done in the current per-scene stage. */
  work?: { done: number; total: number };
  /** rea-video's look at the finished render: which shots give the AI away, and why. */
  aiLook?: AiLookReport;
  /** The AI-look check is running (it runs beside the queue once the video is ready). */
  aiLookRunning?: boolean;
  aiLookError?: string;
  /** A reference video the CEO uploaded (id in data/video/refs): its pacing and structure guide the script and the cut. */
  reference?: string;
  /** rea-video's breakdown of the reference, trimmed for prompts. */
  referenceBrief?: string;
  /** Claude tokens spent on this video, all runs and retries included (Gemini and Muse are not counted). */
  claudeUsage?: ClaudeUsage;
  /** Strong-Gemini (Antigravity) tokens and plan-limit share of this video, all runs and retries included. */
  agyUsage?: AgyUsage;
  /** Pictures drawn on gemini.google.com for this video; it reports no tokens, so these are estimates. */
  webUsage?: { images: number; failed: number; seconds: number; inputTokens: number; outputTokens: number; estimated: true; /** "Gemini web" or "Gemini iPhone" (last one used). */ via?: string };
  /** Scenes that failed in the last run (1-based), each retryable on its own. */
  sceneErrors?: { scene: number; error: string }[];
  pausedStage?: VideoStage;
  /** After a failure: the earlier stages it can be run again from ("skip" = go on without the failed step), with what each does. */
  retryFrom?: { stage: VideoStage | "skip"; label: string }[];
  seo?: SeoPack;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RenderInput {
  format: VideoFormat;
  fps: number;
  title: string;
  thumbnailText: string;
  /** Scene whose picture is the thumbnail; default 0. */
  thumbnailScene?: number;
  scenes: (Omit<SceneAsset, "durationSec"> & {
    durationSec: number;
    onScreenText?: string;
    /** The scene's ambience, found and levelled: a file in the job folder, looped for the scene. */
    bed?: { file: string; volume: number };
    /** The scene's spot sounds, found and levelled. */
    spots?: { file: string; at: number; volume: number }[];
  })[];
  /** Licensed background music in the job folder, looped under the voice. */
  music?: { file: string; volume: number };
  /** A short whoosh played on scene changes and punch cuts. */
  sfx?: string;
}
