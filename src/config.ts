import { existsSync, mkdirSync } from "node:fs";
import "dotenv/config";
import { createRoleSupport } from "./org/runtime.js";
import { ROLES, TEAMS } from "./org/roles.js";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ProjectConfig } from "./types.js";
import type { Agents } from "./orchestrator/pipeline.js";
import type { PipelineConfig, VisualConfig } from "./orchestrator/pipeline.js";
import { createMockAgent } from "./agents/mock.js";
import { createAntigravityRunner, type AntigravityBlocked, type StrongGemini } from "./agents/antigravity.js";
import { createGeminiAgent } from "./agents/gemini.js";
import { createGeminiWebImages, type GeminiWebImages } from "./integrations/video/geminiWeb.js";
import { createGeminiWebMcp } from "./integrations/video/geminiWebMcp.js";
import { createIphoneGeminiImages } from "./integrations/video/iphoneGemini.js";
import { createSfxLibrary } from "./integrations/video/sfx.js";
import { videoModelMap } from "./integrations/video/modelMap.js";
import type { TrendRadarDeps } from "./integrations/trendRadar.js";
import { LINEUP_RETRY_MIN, type FbPredictDeps } from "./integrations/fbPredict.js";
import { createGeminiImageGenerator } from "./agents/geminiImage.js";
import { createClaudeAgent } from "./agents/claude.js";
import { createClaudeCliAgent } from "./agents/claude-cli.js";
import { createMuseAgent, createMusePoolAgent, type MuseAgent } from "./agents/muse.js";
import { screenshotBuildOutput } from "./verify/screenshot.js";
import { DEFAULT_SYNC_EXCLUDE, type IsolationConfig } from "./verify/workspace.js";
import type { SchedulerSettings } from "./orchestrator/scheduler.js";
import type { Agent } from "./types.js";
import type { HighlightCutTools } from "./integrations/video/highlightCut.js";
import type { VideoDeps } from "./integrations/video/service.js";
import { createMockTts, createVieneuTts } from "./integrations/video/providers.js";
import { createBilingualTts, createEnglishTts } from "./integrations/video/englishTts.js";
import { createPublisher } from "./integrations/video/publish.js";
import { createRemotionRenderer } from "./integrations/video/render.js";
import { createGeminiTextCheck } from "./integrations/video/textCheck.js";
import { createGeminiLocate } from "./integrations/video/locate.js";
import { createAgyClipWatch } from "./integrations/video/clipWatch.js";
import { createImageFix } from "./integrations/video/imageFix.js";
import { createHeavyLock, heavy } from "./integrations/video/heavy.js";
import { createReaVideo } from "./integrations/video/aiLook.js";
import { createAcestepMusic, createOpenverseMusic } from "./integrations/video/music.js";
import { createLumreels } from "./integrations/video/lumreels.js";
import { browseSources } from "./integrations/video/newsShots.js";
import { parseSlots } from "./integrations/trendSlots.js";

function provider(name: string): "real" | "mock" {
  const v = (process.env[name] ?? "mock").toLowerCase();
  return v === "real" ? "real" : "mock";
}

function claudeProvider(): "api" | "cli" | "mock" {
  const v = (process.env.CLAUDE_PROVIDER ?? "mock").toLowerCase();
  return v === "api" || v === "cli" ? v : "mock";
}

/** GEMINI_API_KEYS="k1,k2,k3" for a key pool that auto-rotates on 429; falls back to a single GEMINI_API_KEY. These keys serve the light model (GEMINI_MODEL). */
function geminiApiKeys(): string[] {
  const pool = (process.env.GEMINI_API_KEYS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return pool.length ? pool : [requireEnv("GEMINI_API_KEY")];
}

/**
 * Who draws the AI-collab pictures in GEMINI_WEB_MODEL (mode + thinking level):
 * VIDEO_COLLAB_IMAGES=iphone — the Gemini app on a USB iPhone (WebDriverAgent);
 * =gemini-web — gemini.google.com in the profile signed in with `npm run gemini-web:login`;
 * =chrome — gemini.google.com in the CEO's own running Chrome (remote debugging on at chrome://inspect).
 * Unset (or what it needs missing) = Muse draws.
 */
function geminiWebImages(): GeminiWebImages | undefined {
  // Pictures may run a different thinking level than the text turns (measured: high draws more believable pictures).
  const model = (process.env.GEMINI_WEB_MODEL || process.env.GEMINI_MODEL_STRONG)?.trim();
  if (process.env.VIDEO_COLLAB_IMAGES === "iphone" && model) {
    const home = process.env.HOME ?? "";
    const wdaDir = process.env.IPHONE_WDA_DIR || path.join(home, "WebDriverAgent");
    if (!existsSync(path.join(wdaDir, "WebDriverAgent.xcodeproj"))) return undefined;
    const localPmd = path.join(home, ".local/bin/pymobiledevice3");
    return createIphoneGeminiImages({
      model,
      timeoutSec: num("IPHONE_TIMEOUT_SEC", 300),
      wdaDir,
      wdaBundleId: process.env.IPHONE_WDA_BUNDLE_ID || "com.agent2.wda.runner",
      teamId: process.env.IPHONE_TEAM_ID || undefined,
      udid: process.env.IPHONE_UDID || undefined,
      port: num("IPHONE_WDA_PORT", 8100),
      pmd: process.env.PYMOBILEDEVICE3 || (existsSync(localPmd) ? localPmd : "pymobiledevice3"),
    });
  }
  if (process.env.VIDEO_COLLAB_IMAGES === "chrome" && model) {
    const portFile = process.env.GEMINI_CHROME_PORT_FILE || path.join(process.env.HOME ?? "", "Library/Application Support/Google/Chrome/DevToolsActivePort");
    return createGeminiWebImages({ attach: { portFile }, model, timeoutSec: num("GEMINI_WEB_TIMEOUT_SEC", 360) });
  }
  const profileDir = path.resolve(process.env.GEMINI_WEB_PROFILE_DIR || "data/gemini-web/profile");
  if (process.env.VIDEO_COLLAB_IMAGES !== "gemini-web" || !model || !existsSync(path.join(profileDir, "Default"))) return undefined;
  return createGeminiWebImages({
    chrome: process.env.GEMINI_WEB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    profileDir,
    model,
    timeoutSec: num("GEMINI_WEB_TIMEOUT_SEC", 360),
  });
}

/**
 * The headless Chrome of the news-source step (newsShots.ts): the machine's own Chrome, a fresh temporary profile each time,
 * so it never shares a profile with the Gemini web one and can run at the same time. Unset when that Chrome is not there.
 */
function newsBrowser(): NonNullable<VideoDeps["newsBrowser"]> | undefined {
  const chrome = process.env.GEMINI_WEB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return existsSync(chrome) ? (docs, opts) => browseSources(docs, { ...opts, chrome }) : undefined;
}

/**
 * VIDEO_FILM_REVIEW_VIA=mcp|web — Gemini watches the whole styled film as a video on gemini.google.com
 * (VIDEO_FILM_WATCH_MODEL, default Hydrogen high), in the profile signed in with `npm run gemini-web:login`.
 * `mcp` drives Chrome through chrome-devtools-mcp and falls back to Playwright when that fails; `web` is Playwright alone.
 * Unset (or the profile missing) = it looks at single frames through agy.
 */
function filmWatcher(): { model: string; watch: NonNullable<GeminiWebImages["watch"]>; close(): Promise<void>; via: "mcp" | "web" } | undefined {
  const via = process.env.VIDEO_FILM_REVIEW_VIA;
  const profileDir = path.resolve(process.env.GEMINI_WEB_PROFILE_DIR || "data/gemini-web/profile");
  if ((via !== "mcp" && via !== "web") || !existsSync(path.join(profileDir, "Default"))) return undefined;
  const model = process.env.VIDEO_FILM_WATCH_MODEL?.trim() || "gemini-4-hydrogen-high";
  const chrome = process.env.GEMINI_WEB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const timeoutSec = num("VIDEO_FILM_WATCH_TIMEOUT_SEC", 600);
  const web = createGeminiWebImages({ chrome, profileDir, model, timeoutSec });
  if (via === "web") return { model, watch: web.watch!, close: () => web.close(), via };
  const mcp = createGeminiWebMcp({ chrome, profileDir, model, timeoutSec, roots: [path.resolve(process.cwd(), "data/video")], version: process.env.CHROME_DEVTOOLS_MCP_VERSION || undefined });
  return {
    model,
    via,
    async watch(prompt, files, signal) {
      try {
        return await mcp.watch(prompt, files, signal);
      } catch (err) {
        if (signal?.aborted || (err as Error).name === "GeminiWebSignedOut") throw err;
        // The two never hold the profile at once: the MCP's Chrome is closed before Playwright opens its own.
        console.warn(`[film-watch] chrome-devtools-mcp không xem được (${(err as Error).message.slice(0, 160)}) — thử Playwright.`);
        await mcp.close();
        return web.watch!(prompt, files, signal);
      }
    },
    close: async () => {
      await mcp.close();
      await web.close();
    },
  };
}

let strongGemini: StrongGemini | undefined;
let agyBlockedHandler: ((err: AntigravityBlocked) => void) | undefined;
/** Told once when Google blocks agy's account (the dashboard sends it to Telegram). */
export function onAgyBlocked(fn: (err: AntigravityBlocked) => void): void {
  agyBlockedHandler = fn;
}
/** The CEO reran something after verifying the account: agy calls are tried again. */
export function unblockAgy(): void {
  strongGemini?.unblock?.();
}
/**
 * GEMINI_MODEL_STRONG (e.g. gemini-4-neon-medium) runs through the
 * Antigravity CLI the CEO is signed into, not the API keys. One runner for
 * the whole process, so ANTIGRAVITY_CONCURRENCY caps company and video together.
 * Unset, or agy not installed = every call runs on GEMINI_MODEL.
 */
function geminiStrong(): StrongGemini | undefined {
  const model = process.env.GEMINI_MODEL_STRONG?.trim();
  const bin = process.env.ANTIGRAVITY_CLI || path.join(os.homedir(), ".local/bin/agy");
  if (!model || !existsSync(bin)) return undefined;
  strongGemini ??= createAntigravityRunner({
    bin,
    model,
    workDir: path.resolve(process.cwd(), "data/antigravity"),
    timeoutSec: num("ANTIGRAVITY_TIMEOUT_SEC", 600),
    concurrency: Math.max(1, num("ANTIGRAVITY_CONCURRENCY", 1)),
    compactTokens: num("ANTIGRAVITY_COMPACT_TOKENS", 40_000),
    sessionIdleHours: num("ANTIGRAVITY_SESSION_IDLE_HOURS", 48),
    onBlocked: (err) => agyBlockedHandler?.(err),
  });
  return strongGemini;
}

/**
 * MUSE_PROFILE_DIRS="dir1,dir2,dir3" — one Chrome profile per logged-in
 * Muse account (each created via `npm run muse:login` with that
 * MUSE_PROFILE_DIR), so that many chats run at once. Falls back to the
 * single MUSE_PROFILE_DIR (or none, the server's own default profile).
 */
export function museProfileDirs(): (string | undefined)[] {
  const pool = (process.env.MUSE_PROFILE_DIRS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return pool.length ? pool : [process.env.MUSE_PROFILE_DIR];
}

/**
 * MUSE_NO_VIDEO_PROFILES=".muse-profile-3" — profiles (full path or folder
 * name, comma-separated) whose Muse account is refused video generation:
 * never asked for a clip, still used for chat and pictures.
 */
export function museNoVideoIndexes(dirs: (string | undefined)[]): number[] {
  const listed = (process.env.MUSE_NO_VIDEO_PROFILES ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return dirs.flatMap((d, i) => (d && listed.some((l) => l === d.replace(/\/+$/, "") || l === d.replace(/\/+$/, "").split("/").pop()) ? [i] : []));
}

function verifyCwd(): string {
  return process.env.VERIFY_CWD ?? process.cwd();
}

/** Empty when unset: a placeholder command that always "passes" is how unrelated work got verified. */
function verifyCommands(): string[] {
  return (process.env.VERIFY_COMMANDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const VISUAL_DATA_DIR = path.resolve(process.cwd(), "data/visual");

/**
 * What a new task should remember about "how to build/review it", read
 * from .env at the moment it's created. Pass this to createTask() so a
 * later unrelated change to .env (a different project, a different
 * REFERENCE_IMAGE_PROMPT) doesn't retroactively change this task's rules —
 * see ProjectConfig's doc comment.
 */
export function buildProjectConfigSnapshot(): ProjectConfig {
  const referenceImagePrompt = process.env.REFERENCE_IMAGE_PROMPT;
  return {
    verifyCwd: verifyCwd(),
    verifyCommands: verifyCommands(),
    referenceImagePrompt,
    referenceImagePath: referenceImagePrompt ? path.join(VISUAL_DATA_DIR, "reference.png") : undefined,
    screenshotPath: referenceImagePrompt ? path.join(VISUAL_DATA_DIR, "screenshot.png") : undefined,
    buildDir: process.env.BUILD_OUTPUT_DIR,
    screenshotWaitMs: process.env.SCREENSHOT_WAIT_MS ? Number(process.env.SCREENSHOT_WAIT_MS) : undefined,
  };
}

export function buildAgents(): Agents {
  const gemini =
    provider("GEMINI_PROVIDER") === "real"
      ? createGeminiAgent({ apiKeys: geminiApiKeys(), model: process.env.GEMINI_MODEL, strong: geminiStrong() })
      : createMockAgent("gemini");

  const claudeMode = claudeProvider();
  const claude =
    claudeMode === "api"
      ? createClaudeAgent({ apiKey: requireEnv("ANTHROPIC_API_KEY"), model: process.env.CLAUDE_MODEL })
      : claudeMode === "cli"
        ? createClaudeCliAgent({
            command: process.env.CLAUDE_CLI_COMMAND,
            model: process.env.CLAUDE_MODEL,
            cwd: verifyCwd(),
            stream: (process.env.CLAUDE_CLI_STREAM ?? "1") !== "0",
            timeoutSec: num("CLAUDE_CLI_TIMEOUT_SEC", 900),
            // Unset/empty = no tools (lean, ~12x fewer baseline tokens per call); "Read,Grep,Glob"; or "default" for the full CLI.
            tools: process.env.CLAUDE_CLI_TOOLS ?? "",
          })
        : createMockAgent("claude");

  const muse =
    provider("MUSE_PROVIDER") === "real"
      ? createMusePoolAgent(
          museProfileDirs().map((profileDir) =>
            createMuseAgent({
              serverPath: requireEnv("MUSE_MCP_SERVER_PATH"),
              profileDir,
              timeoutSec: process.env.MUSE_TIMEOUT_SEC ? Number(process.env.MUSE_TIMEOUT_SEC) : undefined,
            }),
          ),
          { noVideo: museNoVideoIndexes(museProfileDirs()) },
        )
      : createMockAgent("muse");

  return { gemini, claude, muse };
}

export function buildPipelineConfig(): PipelineConfig {
  return {
    verify: {
      cwd: verifyCwd(),
      commands: verifyCommands(),
    },
    maxImplementationAttempts: num("MAX_IMPLEMENTATION_ATTEMPTS", 3),
    maxReviewRejections: num("MAX_REVIEW_REJECTIONS", 3),
    maxArchitectureRounds: num("MAX_ARCHITECTURE_ROUNDS", 6),
    maxAutoRecoveries: num("MAX_AUTO_RECOVERIES", 1),
    isolation: buildIsolationConfig(),
    claudeModels: {
      architecture: process.env.CLAUDE_MODEL_ARCHITECTURE || undefined,
      review: process.env.CLAUDE_MODEL_REVIEW || undefined,
    },
    // Role playbooks, role checks and per-role model routing (ROLE_PLAYBOOKS=0 turns all of it off).
    roles:
      process.env.ROLE_PLAYBOOKS === "0"
        ? undefined
        : createRoleSupport({ light: process.env.CLAUDE_MODEL_LIGHT || undefined, strong: process.env.CLAUDE_MODEL_STRONG || undefined }),
    visual: buildVisualConfig(),
  };
}

/** On unless VERIFY_ISOLATE=0: verification runs in data/workspaces, never in the project itself. */
function buildIsolationConfig(): IsolationConfig | undefined {
  if (process.env.VERIFY_ISOLATE === "0") return undefined;
  const extra = (process.env.VERIFY_SYNC_EXCLUDE ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return { root: path.resolve(process.cwd(), "data/workspaces"), exclude: [...DEFAULT_SYNC_EXCLUDE, ...extra] };
}

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return process.env[name] !== undefined && process.env[name] !== "" && Number.isFinite(v) ? v : fallback;
}

/** "AG-05:2,AG-03:2" -> { "AG-05": 2, "AG-03": 2 } */
function parseSlotParallel(raw: string | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (raw ?? "").split(",")) {
    const [id, n] = part.split(":").map((s) => s.trim());
    const value = Number(n);
    if (id && Number.isInteger(value) && value > 0) out[id] = value;
  }
  return out;
}

export function buildSchedulerSettings(): SchedulerSettings {
  const handoffOn = process.env.HANDOFF_ON === "done" ? "done" : "checkpoint_final";
  return {
    claudeConcurrency: Math.max(1, num("CLAUDE_CONCURRENCY", 2)),
    geminiConcurrency: Math.max(1, num("GEMINI_CONCURRENCY", 2)),
    museConcurrency: Math.max(1, num("MUSE_CONCURRENCY", museProfileDirs().length)),
    defaultSlotParallel: Math.max(1, num("SLOT_MAX_PARALLEL", 1)),
    slotParallel: parseSlotParallel(process.env.SLOT_PARALLEL_OVERRIDES),
    stageErrorRetries: Math.max(0, num("STAGE_ERROR_RETRIES", 2)),
    stageErrorBackoffMs: [5000, 20000, 60000],
    handoffOn,
    planMaxRounds: Math.max(1, num("PLAN_MAX_REVIEW_ROUNDS", 3)),
    planModel: process.env.CLAUDE_MODEL_PLAN || undefined,
    planReviewModel: process.env.GEMINI_MODEL_PLAN_REVIEW?.trim() || undefined,
    planLimits: { maxEpics: Math.max(1, num("PLAN_MAX_EPICS", 3)), maxSubtasks: Math.max(1, num("PLAN_MAX_SUBTASKS", 8)) },
    goalCallsPerTask: Math.max(0, num("COMPANY_GOAL_CALLS_PER_TASK", 20)),
  };
}

/**
 * Enabled by setting REFERENCE_IMAGE_PROMPT — everything else has a
 * sensible default. Needs GEMINI_API_KEY(S) regardless of GEMINI_PROVIDER,
 * since image generation is a separate use of the Gemini API. This is the
 * live/default config; which task actually uses which parts of it goes
 * through resolveVisual() in the pipeline against each task's own
 * ProjectConfig snapshot (see buildProjectConfigSnapshot above).
 */
function buildVisualConfig(): VisualConfig | undefined {
  const referenceImagePrompt = process.env.REFERENCE_IMAGE_PROMPT;
  if (!referenceImagePrompt) return undefined;

  const imageGenerator = createGeminiImageGenerator({
    apiKeys: geminiApiKeys(),
    model: process.env.GEMINI_IMAGE_MODEL,
  });

  return {
    referenceImagePrompt,
    referenceImagePath: path.join(VISUAL_DATA_DIR, "reference.png"),
    screenshotPath: path.join(VISUAL_DATA_DIR, "screenshot.png"),
    buildDir: process.env.BUILD_OUTPUT_DIR ?? "dist",
    screenshotWaitMs: process.env.SCREENSHOT_WAIT_MS ? Number(process.env.SCREENSHOT_WAIT_MS) : undefined,
    generateImage: (prompt, outPath) => imageGenerator.generate(prompt, outPath),
    captureScreenshot: (opts) => screenshotBuildOutput(opts),
  };
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name} (set it in .env, or switch that role back to mock).`);
  return v;
}

/**
 * The Auto Video tab's own agents and providers. Its Gemini and Claude are
 * separate instances from the company's (and never Muse), so a video job
 * never takes a slot in the agents' queues. Every provider falls back to a
 * mock, so the tab runs end to end before any key is set.
 */
/** `muse`: the company's Muse pool, shared so a Muse profile never has two browsers. */
const clipWatchModel = () => process.env.VIDEO_CLIP_WATCH_MODEL || "gemini-4-hydrogen-medium";

/**
 * What the cut of real goals into a styled film calls: yt-dlp, Gemini through agy (finds the goals in the highlight),
 * Claude without tools (finds the scene that tells each goal), ffmpeg and the Lemo-Opuscar python and mux.sh.
 * Undefined (the dashboard offers no cut) with VIDEO_HIGHLIGHT_CUT=0 or when any of them is missing.
 */
export function buildHighlightCutTools(video: VideoDeps): HighlightCutTools | undefined {
  const lib = video.styledFilm?.lib;
  const claude = video.claude;
  const strong = geminiStrong();
  if (process.env.VIDEO_HIGHLIGHT_CUT === "0" || !lib || !claude || !strong) return undefined;
  const model = process.env.VIDEO_HIGHLIGHT_LOCATE_MODEL?.trim() || clipWatchModel();
  return {
    lib,
    ytdlp: process.env.VIDEO_YTDLP?.trim() || "yt-dlp",
    ffmpeg: video.ffmpeg ?? "ffmpeg",
    locate: async (prompt, files, signal) => (await strong.ask(prompt, signal, undefined, { model, files })).text,
    place: async (prompt, signal) => (await claude.send(prompt, { title: "Ghép bàn thắng vào cảnh" }, { signal })).content,
    lock: video.heavyLock,
  };
}

/**
 * The "Xu hướng" tab: TRENDRADAR_DIR is the Trend Radar tool's folder (a
 * project of its own). Its topics are classified by TRENDRADAR_MODEL through
 * agy; with no strong Gemini configured they are shown unclassified.
 */
export function buildTrendRadarDeps(): TrendRadarDeps | undefined {
  const dir = process.env.TRENDRADAR_DIR?.trim();
  if (!dir) return undefined;
  const model = process.env.TRENDRADAR_MODEL?.trim() || "gemini-4-hydrogen-medium";
  const strong = geminiStrong();
  return {
    dir,
    model,
    python: process.env.TRENDRADAR_PYTHON?.trim() || undefined,
    slots: parseSlots(process.env.TRENDRADAR_SLOTS),
    youtubeApiKey: process.env.YOUTUBE_API_KEY?.trim() || undefined,
    ask: strong ? async (prompt, signal) => (await strong.ask(prompt, signal, undefined, { model })).text : undefined,
  };
}

/**
 * The "FbPredict" tab: FBPREDICT_DIR is the FootPredict Maxwell tool's folder
 * (a project of its own). One update a day by default; the tool's own `py`
 * script picks its Python unless FBPREDICT_PYTHON names another. With
 * API_FOOTBALL_KEY set, the daily run also calls the tool's `api-pull`, and
 * FBPREDICT_LINEUP_LEAD minutes (default 25) before each kickoff a short run
 * fetches the official line-ups.
 */
export function buildFbPredictDeps(): FbPredictDeps | undefined {
  const dir = process.env.FBPREDICT_DIR?.trim();
  if (!dir) return undefined;
  let slots: number[];
  try {
    slots = parseSlots(process.env.FBPREDICT_SLOTS, "08:00");
  } catch (err) {
    throw new Error((err as Error).message.replace("TRENDRADAR_SLOTS", "FBPREDICT_SLOTS").replace("09:00,21:00", "08:00"));
  }
  const raw = (process.env.FBPREDICT_LINEUP_LEAD ?? "").trim().toLowerCase();
  const lead = raw === "" ? "25" : raw;
  const lineupLeadMin = /^(off|none|0)$/.test(lead) ? undefined : Number(lead);
  if (lineupLeadMin !== undefined && !(Number.isInteger(lineupLeadMin) && lineupLeadMin > LINEUP_RETRY_MIN && lineupLeadMin <= 180)) {
    throw new Error(`FBPREDICT_LINEUP_LEAD phải là số phút từ ${LINEUP_RETRY_MIN + 1} tới 180, hoặc off.`);
  }
  return { dir, python: process.env.FBPREDICT_PYTHON?.trim() || undefined, slots, apiPull: Boolean(process.env.API_FOOTBALL_KEY?.trim()), lineupLeadMin };
}

export function buildVideoDeps(muse?: MuseAgent): VideoDeps {
  const writer = (process.env.VIDEO_WRITER ?? (provider("GEMINI_PROVIDER") === "real" && claudeProvider() !== "mock" ? "real" : "mock")).toLowerCase();
  const dataDir = path.resolve(process.cwd(), "data/video");
  // The render, rea-video, the picture fixes and the composer take turns: each fills the machine on its own.
  const lock = createHeavyLock();
  const rea = reaVideo();
  let gemini: Agent | null = null;
  let claude: Agent | null = null;
  if (writer === "real") {
    // Outside the repo: a turn run inside it is sent this project's CLAUDE.md with every prompt.
    const claudeDir = path.join(os.homedir(), ".cache", "agent2-claude");
    if (claudeProvider() !== "api") mkdirSync(claudeDir, { recursive: true });
    gemini = createGeminiAgent({ apiKeys: geminiApiKeys(), model: process.env.VIDEO_GEMINI_MODEL || process.env.GEMINI_MODEL, strong: geminiStrong(), stopWhenSignedOut: true });
    claude =
      claudeProvider() === "api"
        ? createClaudeAgent({ apiKey: requireEnv("ANTHROPIC_API_KEY"), model: process.env.VIDEO_CLAUDE_MODEL || process.env.CLAUDE_MODEL })
        : createClaudeCliAgent({
            command: process.env.CLAUDE_CLI_COMMAND,
            model: process.env.VIDEO_CLAUDE_MODEL || process.env.CLAUDE_MODEL,
            cwd: claudeDir,
            // Turns that must run in a video's folder (frames, HyperFrames, styled film) are still inside the repo.
            userSettingsOnly: true,
            stream: false,
            timeoutSec: num("CLAUDE_CLI_TIMEOUT_SEC", 900),
            tools: "", // the prompt carries everything; no file access needed
          });
  }

  const ttsKind = (process.env.VIDEO_TTS ?? (process.env.VIENEU_DIR || process.env.VIENEU_URL ? "vieneu" : "mock")).toLowerCase();
  const viTts =
    ttsKind === "vieneu"
      ? createVieneuTts({
          baseUrl: process.env.VIENEU_URL || undefined,
          dir: process.env.VIENEU_DIR || undefined,
          apiKey: process.env.VIENEU_API_KEY || undefined,
          voicesDir: path.join(dataDir, "voices"),
        })
      : createMockTts();
  // English voices (Kokoro presets, Chatterbox clones) next to the Vietnamese one; a voice's name decides who reads.
  const tts = (process.env.VIDEO_TTS_EN ?? "").toLowerCase() === "mlx" ? createBilingualTts(viTts, createEnglishTts({ voicesDir: path.join(dataDir, "voices-en"), heavy: lock })) : viTts;

  const ytId = process.env.YOUTUBE_CLIENT_ID;
  const ytSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const fbPage = process.env.FACEBOOK_PAGE_ID;
  const fbToken = process.env.FACEBOOK_PAGE_TOKEN;
  const privacy = process.env.VIDEO_DEFAULT_PRIVACY;

  const deps: VideoDeps = {
    dataDir,
    gemini,
    endGeminiSession: gemini && geminiStrong() ? (session) => geminiStrong()!.end(session) : undefined,
    strong: gemini ? geminiStrong() : undefined,
    // AI-look fix: a light model looks at the frames, the strongest plans the fixes (both on the Antigravity plan).
    aiFixModels: { review: process.env.VIDEO_AIFIX_REVIEW_MODEL || "gemini-4-hydrogen-medium", propose: process.env.VIDEO_AIFIX_MODEL || "gemini-4-neon-high" },
    geminiWeb: geminiWebImages(),
    filmWatch: filmWatcher(),
    newsBrowser: newsBrowser(),
    geminiWebAttempts: num("GEMINI_WEB_ATTEMPTS", 5),
    claude,
    tts,
    renderer: heavy(lock, createRemotionRenderer({ concurrency: Number(process.env.VIDEO_RENDER_CONCURRENCY) || undefined }), "render", "thumbnail"),
    publisher: createPublisher({
      youtube: ytId && ytSecret ? { clientId: ytId, clientSecret: ytSecret, tokenFile: youtubeTokenFile(), requireTokenFile: true } : undefined,
      facebook: fbPage && fbToken ? { pageId: fbPage, pageToken: fbToken, graphVersion: process.env.FACEBOOK_GRAPH_VERSION || undefined } : undefined,
    }),
    // English videos have their own channel and page: never the Vietnamese ones.
    publisherEn: createPublisher({
      youtube: ytId && ytSecret ? { clientId: ytId, clientSecret: ytSecret, tokenFile: youtubeTokenFile("en"), requireTokenFile: true } : undefined,
      facebook: process.env.FACEBOOK_PAGE_ID_EN && process.env.FACEBOOK_PAGE_TOKEN_EN ? { pageId: process.env.FACEBOOK_PAGE_ID_EN, pageToken: process.env.FACEBOOK_PAGE_TOKEN_EN, graphVersion: process.env.FACEBOOK_GRAPH_VERSION || undefined } : undefined,
    }),
    defaultVoiceEn: process.env.VIDEO_VOICE_EN || undefined,
    defaultVoice: process.env.VIDEO_VOICE || (ttsKind === "vieneu" ? "Hải Đăng" : "mock-female"),
    defaultPrivacy: privacy === "public" || privacy === "unlisted" ? privacy : "private",
    lumreels:
      process.env.LUMREELS_DIR || process.env.LUMREELS_URL
        ? createLumreels({
            baseUrl: process.env.LUMREELS_URL || undefined,
            dir: process.env.LUMREELS_DIR || undefined,
            // LumReels reads Vietnamese with VieNeu from its own Python; VieNeu's checkout has one with `vieneu` installed.
            python: process.env.LUMREELS_PYTHON || (process.env.VIENEU_DIR ? path.join(process.env.VIENEU_DIR, ".venv/bin/python") : undefined),
          })
        : undefined,
    lumreelsModel: process.env.LUMREELS_MODEL || "auto",
    musicDir: process.env.VIDEO_MUSIC_DIR || undefined,
    music: {
      // ACE-Step composes per video (local, MIT); Openverse CC0 is the fallback, no key.
      ai: process.env.ACESTEP_DIR || process.env.ACESTEP_URL ? heavy(lock, createAcestepMusic({ baseUrl: process.env.ACESTEP_URL || undefined, dir: process.env.ACESTEP_DIR || undefined }), "make") : undefined,
      stock: process.env.VIDEO_MUSIC_STOCK === "none" ? undefined : createOpenverseMusic(),
    },
    muse: muse?.media ? muse : undefined,
    // Gemini reads every AI picture for stray text before the render; VIDEO_IMAGE_CHECK=off skips it.
    textCheck:
      writer === "real" && provider("GEMINI_PROVIDER") === "real" && process.env.VIDEO_IMAGE_CHECK !== "off"
        ? createGeminiTextCheck({ apiKeys: geminiApiKeys(), model: process.env.VIDEO_IMAGE_CHECK_MODEL || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" })
        : undefined,
    // The cut's pointers are drawn where Gemini finds the named thing in the picture (same keys as the text check).
    locate: writer === "real" && provider("GEMINI_PROVIDER") === "real" ? createGeminiLocate({ apiKeys: geminiApiKeys(), model: process.env.VIDEO_LOCATE_MODEL || process.env.VIDEO_IMAGE_CHECK_MODEL || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" }) : undefined,
    // Each Muse clip is watched as video for motion no real footage has, by Hydrogen through Antigravity. Measured
    // 03/12/2026: flash-lite flagged whole clips for a moving camera and contradicted itself between runs; Hydrogen named
    // one thing and its seconds (24–54 s a clip through agy, the same findings as through the API).
    clipWatch:
      writer === "real" && geminiStrong() && process.env.VIDEO_CLIP_WATCH !== "off"
        ? createAgyClipWatch({ ask: async (prompt, files, signal) => (await geminiStrong()!.ask(prompt, signal, undefined, { model: clipWatchModel(), files })).text })
        : undefined,
    // LaMa paints out the text the check found; Real-ESRGAN sharpens small pictures (uv runs both). Always on: every
    // Gemini picture carries the drawer's logo, and a second-camera picture that keeps it is thrown away after two minutes of drawing.
    imageFix: heavy(lock, createImageFix(), "inpaint", "upscale", "upscaleMany"),
    // Ambience and spot sounds under the voice: data/video/sfx first, then Openverse CC0. VIDEO_SFX=off for none, =local to never search online.
    sfx: process.env.VIDEO_SFX === "off" ? undefined : createSfxLibrary({ dir: path.join(dataDir, "sfx"), online: process.env.VIDEO_SFX !== "local", log: (t) => console.warn(t) }),
    // rea-video: the AI-look check of each render and reference-video breakdowns. VIDEO_REA=off skips;
    // VIDEO_REA_VLM=on lets Gemini watch the shots too (uploads them to Google).
    reaVideo: rea ? heavy(lock, rea, "decompose") : undefined,
    // Compare/process scenes as HyperFrames motion graphics, written by Claude with tools (CLI only).
    hyperframes: hyperframesDeps(),
    // awesome-opus5-5-videos: prompts Claude can draw on when it writes a scene or a film as code.
    // Lemo-Opuscar: films in code-made styles, built by Claude with tools (CLI only); its core must be installed (setup.sh deps).
    styledFilm:
      process.env.VIDEO_STYLED === "off" || claudeProvider() !== "cli"
        ? undefined
        : (() => {
            const lib = firstDir(process.env.LEMO_OPUSCAR_DIR, path.join(os.homedir(), "lemo-opuscar"), "node_modules");
            return lib && existsSync(path.join(lib, ".venv")) ? { lib, model: process.env.VIDEO_STYLED_MODEL || "claude-opus-5-5" } : undefined;
          })(),
    heavyLock: lock,
    promptLibraryDir: firstDir(process.env.AWESOME_OPUS_DIR, path.join(os.homedir(), "awesome-opus5-5-videos"), "data/videos.json"),
    collab: {
      claudeModel: process.env.VIDEO_COLLAB_CLAUDE_MODEL || "claude-opus-5-5",
      geminiModel: process.env.VIDEO_COLLAB_GEMINI_MODEL || geminiStrong()?.model || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
      rounds: Math.max(1, num("VIDEO_COLLAB_ROUNDS", 5)),
      // Claude opens the frames with the Read tool, which only the CLI has.
      reviewRounds: Math.max(0, num("VIDEO_EDIT_REVIEW_ROUNDS", 2)),
      claudeSeesImages: claudeProvider() === "cli",
      // Field research on the web and the picture requests of explainers: one-shot turns through agy (its models search the web). VIDEO_RESEARCH_WEB=off for neither.
      visualModel: writer === "real" && geminiStrong() && process.env.VIDEO_RESEARCH_WEB !== "off" ? process.env.VIDEO_VISUAL_MODEL || "gemini-4-hydrogen-high" : undefined,
    },
  };
  const geminiWebModel = deps.geminiWeb ? (process.env.GEMINI_WEB_MODEL || process.env.GEMINI_MODEL_STRONG)?.trim() : undefined;
  const collabReady = Boolean(gemini && claude && deps.muse?.media && deps.collab);
  deps.models = videoModelMap({
    geminiLight: gemini ? process.env.VIDEO_GEMINI_MODEL || process.env.GEMINI_MODEL || "gemini-2.5-pro" : undefined,
    geminiStrong: gemini ? geminiStrong()?.model : undefined,
    geminiWeb: geminiWebModel,
    imageDrawer: deps.geminiWeb?.name,
    geminiWebAttempts: deps.geminiWebAttempts,
    collab: collabReady ? { claude: deps.collab!.claudeModel, gemini: deps.collab!.geminiModel } : undefined,
    claude: claude ? process.env.VIDEO_CLAUDE_MODEL || process.env.CLAUDE_MODEL || "" : undefined,
    claudeVia: claudeProvider() === "api" ? "api" : "cli",
    claudeFrameReview: Boolean(deps.collab?.claudeSeesImages && (deps.collab?.reviewRounds ?? 0) > 0),
    muse: Boolean(deps.muse),
    ttsEn: Boolean(tts.langs?.().includes("en")),
    textCheck: deps.textCheck ? process.env.VIDEO_IMAGE_CHECK_MODEL || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" : undefined,
    locate: deps.locate ? process.env.VIDEO_LOCATE_MODEL || process.env.VIDEO_IMAGE_CHECK_MODEL || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" : undefined,
    clipWatch: deps.clipWatch ? clipWatchModel() : undefined,
    visual: deps.strong ? deps.collab?.visualModel : undefined,
    tts: ttsKind,
    music: { ai: Boolean(deps.music?.ai), stock: Boolean(deps.music?.stock) },
    imageFix: Boolean(deps.imageFix),
    rea: deps.reaVideo ? { vlm: process.env.VIDEO_REA_VLM === "on", model: process.env.VIDEO_REA_MODEL || process.env.VIDEO_IMAGE_CHECK_MODEL || undefined } : undefined,
    hyperframes: collabReady ? deps.hyperframes?.model : undefined,
    styled: collabReady ? deps.styledFilm?.model : undefined,
    highlightCut:
      deps.styledFilm && claude && geminiStrong() && process.env.VIDEO_HIGHLIGHT_CUT !== "0" && process.env.VIDEO_HIGHLIGHTS !== "0" && process.env.YOUTUBE_API_KEY?.trim() && process.env.API_FOOTBALL_KEY?.trim()
        ? { locate: process.env.VIDEO_HIGHLIGHT_LOCATE_MODEL?.trim() || clipWatchModel() }
        : undefined,
    styledReview: collabReady && deps.styledFilm && (deps.strong || deps.filmWatch) && (deps.collab?.reviewRounds ?? 0) > 0 ? (deps.filmWatch?.model ?? deps.aiFixModels?.review) : undefined,
    styledReviewWeb: deps.filmWatch ? ((deps.filmWatch as { via?: string }).via === "mcp" ? "mcp" : "web") : undefined,
    lumreels: deps.lumreels ? deps.lumreelsModel : undefined,
    aiFix: collabReady && deps.strong ? deps.aiFixModels : undefined,
  });
  return deps;
}

/** The first of these folders that has `marker` inside. */
function firstDir(...args: (string | undefined)[]): string | undefined {
  const marker = args.pop()!;
  return args.find((d) => d && existsSync(path.join(d, marker)));
}

function hyperframesDeps() {
  if (process.env.VIDEO_HYPERFRAMES === "off" || claudeProvider() !== "cli") return undefined;
  const repo = firstDir(process.env.HYPERFRAMES_DIR, path.join(os.homedir(), "hyperframes"), "registry/blocks");
  const bins = [process.env.HYPERFRAMES_BIN, process.env.LUMREELS_DIR && path.join(process.env.LUMREELS_DIR, "node_modules/.bin/hyperframes"), path.join(os.homedir(), "lumreels/node_modules/.bin/hyperframes")];
  const bin = bins.find((b) => b && existsSync(b));
  return repo && bin ? { repo, bin, model: process.env.VIDEO_HYPERFRAMES_MODEL || "claude-sonnet-5-5" } : undefined;
}

function reaVideo() {
  if (process.env.VIDEO_REA === "off") return undefined;
  const bin = process.env.REA_VIDEO_BIN || path.join(os.homedir(), ".local/bin/rea-video");
  if (!existsSync(bin)) return undefined;
  const wantVlm = process.env.VIDEO_REA_VLM === "on";
  let geminiKey: string | undefined;
  if (wantVlm) {
    try {
      geminiKey = geminiApiKeys()[0];
    } catch {
      console.warn("[video] VIDEO_REA_VLM=on nhưng thiếu GEMINI_API_KEY/GEMINI_API_KEYS — chạy rea-video chỉ phân tích hình ảnh.");
    }
  }
  return createReaVideo({
    bin,
    vlm: Boolean(wantVlm && geminiKey),
    // Only when Gemini is to watch too: without keys (mock mode) the check runs on pixels alone.
    geminiKey,
    geminiModel: process.env.VIDEO_REA_MODEL || process.env.VIDEO_IMAGE_CHECK_MODEL || undefined,
  });
}

/** `en` = the separate channel English videos go to. */
export function youtubeTokenFile(lang?: "en"): string {
  return path.resolve(process.cwd(), lang === "en" ? "data/video/youtube-token-en.json" : "data/video/youtube-token.json");
}

export interface ModelRow {
  step: string;
  model: string;
  /** Where the call goes: "API", "Claude CLI", "agy" (Antigravity), "Muse"… */
  via: string;
}

export interface RoleModelRow {
  id: string;
  name: string;
  team: string;
  teamName: string;
  tier: "light" | "standard" | "strong";
  /** Claude model for the role's architecture call. */
  architecture: string;
  /** Claude model for the role's final review call. */
  review: string;
}

/** Model each role's Claude calls use, mirroring createRoleSupport.claudeModel: strong → both calls, light → architecture only. */
export function companyRoleModels(): RoleModelRow[] {
  const env = (k: string) => process.env[k]?.trim() || undefined;
  const claudeReal = claudeProvider() !== "mock";
  const base = (key: string): string => (claudeReal ? env(key) ?? env("CLAUDE_MODEL") ?? "mặc định" : "agent giả");
  return ROLES.map((r) => {
    const pick = (key: string, purpose: "architecture" | "review"): string => {
      if (!claudeReal) return "agent giả";
      if (r.modelTier === "strong") return env("CLAUDE_MODEL_STRONG") ?? base(key);
      if (r.modelTier === "light" && purpose === "architecture") return env("CLAUDE_MODEL_LIGHT") ?? base(key);
      return base(key);
    };
    return { id: r.id, name: r.name.replace(/^AI /, ""), team: r.team, teamName: TEAMS.find((t) => t.id === r.team)?.name ?? r.team, tier: r.modelTier, architecture: pick("CLAUDE_MODEL_ARCHITECTURE", "architecture"), review: pick("CLAUDE_MODEL_REVIEW", "review") };
  });
}

/** Which model each step of the company's pipeline runs on right now, as the dashboard's "Model đang dùng" panel shows it. */
export function companyModelMap(): ModelRow[] {
  const env = (k: string) => process.env[k]?.trim() || undefined;
  const strong = geminiStrong();
  const geminiReal = provider("GEMINI_PROVIDER") === "real";
  const claudeVia = claudeProvider() === "api" ? "API" : "Claude CLI";
  const claudeReal = claudeProvider() !== "mock";
  const claude = (...keys: string[]): string => (claudeReal ? keys.map(env).find(Boolean) ?? env("CLAUDE_MODEL") ?? "mặc định của CLI/API" : "agent giả");
  const light = env("GEMINI_MODEL") ?? "gemini (mặc định)";
  const gemini = (model: string | undefined, via?: string): { model: string; via: string } =>
    geminiReal ? { model: model ?? light, via: via ?? "API" } : { model: "agent giả", via: "mock" };
  const strongOrLight = strong ? gemini(strong.model, "agy") : gemini(undefined);
  const museCount = museProfileDirs().length;
  return [
    { step: "Lập kế hoạch (Sếp)", model: claude("CLAUDE_MODEL_PLAN"), via: claudeVia },
    { step: "Thẩm định kế hoạch", ...(env("GEMINI_MODEL_PLAN_REVIEW") ? gemini(env("GEMINI_MODEL_PLAN_REVIEW")) : strongOrLight) },
    { step: "Ý tưởng · thẩm định thiết kế · review code", ...strongOrLight },
    { step: "Thiết kế (architecture)", model: claude("CLAUDE_MODEL_ARCHITECTURE"), via: claudeVia },
    { step: "Claude chốt (review cuối)", model: claude("CLAUDE_MODEL_REVIEW"), via: claudeVia },
    { step: "Vị trí tier mạnh / tier nhẹ", model: `${env("CLAUDE_MODEL_STRONG") ?? "như mặc định"} / ${env("CLAUDE_MODEL_LIGHT") ?? "như mặc định"}`, via: claudeVia },
    { step: "Viết code (Muse)", model: provider("MUSE_PROVIDER") === "real" ? `${museCount} tài khoản` : "agent giả", via: "Muse" },
  ];
}
