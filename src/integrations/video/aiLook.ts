import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { childEnv } from "./env.js";

/**
 * rea-video (github.com/JuneYaooo/rea-video, Apache-2.0) breaks a video
 * down shot by shot: how each shot was made (filmed, AI video, code…),
 * with the evidence, plus cuts, captions, music and sound effects.
 *
 * Auto Video uses it twice:
 * - on its own render, before the CEO sees it: which shots give the AI
 *   away and why (warping, fake text, frame-rate patterns);
 * - on a reference video the CEO likes: its pacing and structure, written
 *   into the script and the cut (the content is never copied).
 *
 * Without a vision model it judges from pixels, frame timing, OCR and
 * metadata (about 1.5 min a minute of video); with Gemini (GEMINI_API_KEY)
 * it also watches each shot, which uploads the clips to Google.
 */

export interface AiLookShot {
  start: number;
  end: number;
  /** 1-based scene of our video the shot starts in, when known. */
  scene?: number;
  /** rea-video's best label: ai_video, live_action, still_motion, code_render… */
  label: string;
  /** How sure it is that the shot is AI video (0–1). */
  ai: number;
  evidence: string[];
}

export interface AiLookReport {
  at: string;
  /** Share of the running time judged AI video (duration-weighted). */
  aiShare: number;
  confidence: number;
  verdict: string;
  vlm: boolean;
  shots: AiLookShot[];
  /** Evidence found in most shots: a pattern of the whole video rather than one shot. */
  common: string[];
  /** The report file copied into the job folder. */
  report?: string;
}

export interface ReaVideo {
  /** Runs a breakdown into `outDir` (breakdown.json, VIDEO.md, report.html…). */
  decompose(video: string, outDir: string, opts?: { signal?: AbortSignal }): Promise<void>;
}

export function createReaVideo(opts: { bin?: string; geminiKey?: string; geminiModel?: string; vlm?: boolean; timeoutSec?: number }): ReaVideo {
  const bin = opts.bin ?? "rea-video";
  const vlm = Boolean(opts.vlm && opts.geminiKey);
  return {
    decompose(video, outDir, o = {}) {
      return new Promise((resolve, reject) => {
        // Stopped while waiting for its turn: the listener below would never fire.
        if (o.signal?.aborted) return reject(new Error("đã dừng"));
        let err = "";
        let timedOut = false;
        let aborted = false;
        const args = ["decompose", video, "-o", outDir, "--lang", "en", ...(vlm ? ["--vlm"] : [])];
        const env = childEnv(
          vlm ? { GEMINI_API_KEY: opts.geminiKey, ...(opts.geminiModel ? { REA_GEMINI_MODEL: opts.geminiModel } : {}) } : {},
          { keep: ["REA_GEMINI_API_KEY"] },
        );
        const p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], env });
        let killTimer: ReturnType<typeof setTimeout> | undefined;
        const terminate = () => {
          p.kill("SIGTERM");
          killTimer ??= setTimeout(() => p.kill("SIGKILL"), 5000);
          killTimer.unref();
        };
        const timeoutMs = (opts.timeoutSec ?? 1800) * 1000;
        const timer = setTimeout(() => {
          timedOut = true;
          terminate();
        }, timeoutMs);
        const stop = () => {
          aborted = true;
          terminate();
        };
        const cleanup = () => {
          clearTimeout(timer);
          if (killTimer) clearTimeout(killTimer);
          o.signal?.removeEventListener("abort", stop);
        };
        o.signal?.addEventListener("abort", stop, { once: true });
        p.stderr.on("data", (c) => (err = (err + c).slice(-1500)));
        p.on("error", (e) => {
          cleanup();
          reject(new Error(`Không chạy được rea-video (${e.message}) — cài: uv tool install "<thư mục rea-video>[ocr]".`));
        });
        p.on("close", (code) => {
          cleanup();
          if (aborted) reject(new Error("đã dừng"));
          else if (timedOut) reject(new Error(`rea-video quá thời gian sau ${Math.round(timeoutMs / 1000)}s`));
          else if (code === 0) resolve();
          else reject(new Error(`rea-video lỗi: ${err.trim().split("\n").slice(-2).join(" ")}`));
        });
      });
    },
  };
}

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** The AI-look report from rea-video's breakdown.json; `sceneStarts` maps shots to our scenes. */
export function parseBreakdown(b: any, sceneStarts: number[] = []): Omit<AiLookReport, "at" | "report"> {
  const raw: any[] = Array.isArray(b?.shots) ? b.shots : [];
  const shots: AiLookShot[] = raw.map((s) => {
    const base = s.base ?? {};
    const probs = base.probs ?? s.deterministic?.probs ?? {};
    const evidence = [...(s.vlm?.evidence ?? []), ...(s.deterministic?.evidence ?? [])].filter((e: unknown): e is string => typeof e === "string");
    const start = num(s.start);
    let scene: number | undefined;
    sceneStarts.forEach((t, i) => {
      if (start + 0.05 >= t) scene = i + 1;
    });
    return { start, end: num(s.end, start), scene, label: String(base.label ?? "unknown"), ai: num(probs.ai_video), evidence: [...new Set(evidence)].slice(0, 6) };
  });
  const total = shots.reduce((n, s) => n + (s.end - s.start), 0) || 1;
  const aiShare = shots.filter((s) => s.label === "ai_video").reduce((n, s) => n + (s.end - s.start), 0) / total;
  // Evidence that shows up in most shots describes the whole video (a frame-rate pattern, a grade), not one shot.
  const counts = new Map<string, number>();
  for (const s of shots) for (const e of new Set(s.evidence.map((x) => x.replace(/[\d.]+%?/g, "#")))) counts.set(e, (counts.get(e) ?? 0) + 1);
  const commonKeys = [...counts].filter(([, n]) => shots.length >= 3 && n >= shots.length * 0.6).map(([k]) => k);
  const common = commonKeys.map((k) => shots.flatMap((s) => s.evidence).find((e) => e.replace(/[\d.]+%?/g, "#") === k)!).filter(Boolean);
  for (const s of shots) s.evidence = s.evidence.filter((e) => !commonKeys.includes(e.replace(/[\d.]+%?/g, "#")));
  return {
    aiShare: Math.round(aiShare * 1000) / 1000,
    confidence: num(b?.summary?.confidence ?? b?.confidence),
    verdict: String(b?.summary?.verdict ?? b?.summary?.text ?? ""),
    vlm: raw.some((s) => s.vlm) || (typeof b?.summary?.vlm === "string" && !/^no vlm/i.test(b.summary.vlm)),
    shots,
    common: common.slice(0, 6),
  };
}

/**
 * A reference video's breakdown, short enough for a prompt: the VIDEO.md
 * card and overview, then the shot timeline and the packaging (captions,
 * text, sound) — what pacing and structure to follow.
 */
export async function referenceBrief(outDir: string, maxChars = 9000): Promise<string> {
  const read = (p: string) => readFile(path.join(outDir, p), "utf8").catch(() => "");
  const parts = [
    ["Overview", await read("VIDEO.md")],
    ["Narrative", await read("video/content.md")],
    ["Shot timeline", await read("video/timeline.md")],
    ["Captions, on-screen text and sound", await read("video/packaging.md")],
  ].filter(([, t]) => t.trim());
  if (!parts.length) throw new Error("rea-video không tạo ra bản mổ xẻ nào.");
  let out = "";
  for (const [title, text] of parts) {
    const room = maxChars - out.length;
    if (room < 400) break;
    out += `## ${title}\n${text.trim().slice(0, Math.min(room - 40, 3500))}\n\n`;
  }
  return out.trim();
}
