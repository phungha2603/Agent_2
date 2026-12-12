import type { AiLookReport } from "./aiLook.js";
/** Data model of the Auto Video tab. Plain JSON: it is stored in data/video/ and sent to the dashboard as-is. */

export type Niche = "explainer" | "series";
/** The frame: short = vertical 9:16, long = horizontal 16:9, square = 1:1. (The names predate the separate length.) */
export type VideoFormat = "short" | "long" | "square";
/** Target length, chosen apart from the frame. "6-8m" only for jobs made before the two were split. */
export type VideoDuration = "30s" | "60s" | "1-2m" | "2-3m" | "3-5m" | "6-8m";

/** The language the video speaks and shows; the working papers the owner reads stay Vietnamese. */
export type Language = "vi" | "en";
export const langOf = (x?: { language?: Language } | null): Language => (x?.language === "en" ? "en" : "vi");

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
  | "approved" // CEO accepted the final cut; not posted (posting may come later)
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
/** Styled films: the scene where the story turns, or the one that gives the answer. The narration pauses before it. */
export type SceneBeat = "turn" | "peak";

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
  /** Styled films, at most two scenes of a script: a short silence is put into the narration before this scene. */
  beat?: SceneBeat;
  /** Styled films: ids ("S1"…"S5", at most two) of the owner's sources this scene's facts come from; the film shows a small credit for them. */
  source?: string[];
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
  /** Absent = Vietnamese. Fixed when the series is made: its voices belong to it. */
  language?: Language;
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
  /** Three phrases a viewer would type to find this video: the title and the first lines of the description should hold their words. */
  queries?: string[];
  /** Chapter titles as the AI wrote them, one per planned chapter (styled long films only). */
  chapterTitles?: string[];
  /** YouTube chapters in the description: the first at 0, at least three, each at least 10 s. */
  chapters?: { at: number; title: string }[];
  /** Rights checklist: what each part of the video is made from; `tag: "seo"` marks the title/search checks recomputed on every edit. */
  checks: { ok: boolean; text: string; tag?: "seo" }[];
  by: string;
  at: string;
}

/** A photograph the owner attached to a styled film, with the caption the writers treat as fact. */
export interface OwnPhoto {
  /** File name in film/sources and in <job>/own: own-1.jpg, own-2.png… The number never changes once given. */
  file: string;
  caption: string;
  /** Shown as the credit line only when the owner wrote one. */
  credit?: string;
  /** Added after the film was made: what the owner wants it to stand in for. */
  use?: string;
  width?: number;
  height?: number;
  /** ISO time when it was added after the order; absent for photographs attached at the order. */
  added?: string;
}

/** A picture taken from a news page the owner gave as a source, or found on Wikimedia Commons, for a styled film to use. */
export interface SourcePhoto {
  /** File name inside film/sources (relative to that folder). */
  file: string;
  /** Where the picture itself was fetched from. */
  url: string;
  /** The page it appears on (the article, or the Commons file page). */
  page: string;
  /** Who published it: the news site, or "Wikimedia Commons". */
  site: string;
  caption?: string;
  alt?: string;
  kind: "og" | "figure" | "img" | "commons" | "headline" | "own";
  /** Own photographs only: the credit line the owner wrote (none when left empty) and what the photograph should stand in for. */
  credit?: string;
  use?: string;
  /** Headline screenshots only: the article's publication date as the page gives it. */
  published?: string;
  width?: number;
  height?: number;
  /** Commons only: the author, the licence ("CC BY-SA 4.0"…) and its page. */
  author?: string;
  license?: string;
  licenseUrl?: string;
}

/** What a news page says about itself: outlet, headline, publication time and author. */
export interface ArticleMeta {
  site: string;
  title?: string;
  published?: string;
  author?: string;
}

/** An image a page offers, before it is downloaded. */
export interface PhotoCandidate {
  url: string;
  caption?: string;
  alt?: string;
  kind: "og" | "figure" | "img";
}

export interface VideoJob {
  id: string;
  niche: Niche;
  /** Absent = Vietnamese (every video made before the choice existed). */
  language?: Language;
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
  sourceDocs?: { url: string; text?: string; error?: string; photos?: PhotoCandidate[]; meta?: ArticleMeta; /** The link the owner gave when `url` is the article it opened onto (a Google News link). */ via?: string }[];
  /** Styled films: unreadable links were reopened in a headless Chrome and headlines screenshotted (done once). */
  sourcesBrowsed?: true;
  /** Styled films: use real photographs and logos from the sources (and Wikimedia Commons). `items` are the ones downloaded. */
  sourcePhotos?: { on: true; fetched?: boolean; items?: SourcePhoto[]; own?: OwnPhoto[] };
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
  /** What a long stage is doing right now (styled film build: voice, Claude builds, measure, Gemini looks, Claude fixes); display only. */
  phase?: { text: string; at: string };
  /** rea-video's look at the finished render: which shots give the AI away, and why. */
  aiLook?: AiLookReport;
  /** The AI-look check is running (it runs beside the queue once the video is ready). */
  aiLookRunning?: boolean;
  aiLookError?: string;
  /** A reference video the CEO uploaded (id in data/video/refs): its pacing and structure guide the script and the cut. */
  reference?: string;
  /** rea-video's breakdown of the reference, trimmed for prompts. */
  referenceBrief?: string;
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
