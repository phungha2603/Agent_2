import { spawn, type ChildProcess } from "node:child_process";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import { childEnv } from "./env.js";

/**
 * ffmpeg/ffprobe work on Muse's clips and on the rendered video: measure a
 * clip (Muse always answers with 10 s, whatever the prompt asks) and cut
 * frames of the render for Claude to look at.
 */

export interface ClipTools {
  /** Seconds, or undefined when the file cannot be read as video. */
  duration(file: string, signal?: AbortSignal): Promise<number | undefined>;
  /** One PNG per time (seconds) into outDir; returns the paths. */
  frames(video: string, times: number[], outDir: string, prefix: string, signal?: AbortSignal): Promise<string[]>;
  /** Brings the video's sound to the loudness platforms play at (-14 LUFS), in place; video stream copied. */
  loudnorm?(video: string, signal?: AbortSignal): Promise<{ before: number; after: number }>;
  /** How much the picture changes frame to frame (mean scene score, 0–1); undefined when unreadable. */
  motion?(file: string, signal?: AbortSignal): Promise<number | undefined>;
}

/**
 * Below this mean scene score a clip is a still with a drift: measured on
 * Muse clips, a landscape or an hourglass scored 0.001–0.002, steam, hands
 * or a moving camera 0.003–0.011.
 */
export const STILL_SCORE = 0.0022;
/**
 * The same for a clip asked for with the camera locked off: only things in the
 * picture move, so it scores low by design (measured 02/12/2026: heat haze
 * over a parked bike, clearly alive, 0.0007–0.0010).
 */
export const STILL_SCORE_LOCKED = 0.0005;

/** YouTube, Facebook and most players normalise to about -14 LUFS; quieter videos simply play quieter. */
export const TARGET_LUFS = -14;

const DEFAULT_TIMEOUT_MS = 120_000;
const KILL_GRACE_MS = 3_000;
const FRAME_CONCURRENCY = 4;

export function run(
  bin: string,
  args: string[],
  keepErr = 800,
  opts: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new Error("đã dừng"));
      return;
    }
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let out = "";
    let err = "";
    let settled = false;
    let aborted = false;
    let timedOut = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const p: ChildProcess = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"], env: childEnv() });

    const escalateKill = () => {
      if (p.exitCode !== null || p.signalCode !== null) return;
      try {
        p.kill("SIGTERM");
      } catch {
        return;
      }
      if (!killTimer) {
        killTimer = setTimeout(() => {
          try {
            if (p.exitCode === null && p.signalCode === null) p.kill("SIGKILL");
          } catch {
            // Process already exited.
          }
        }, KILL_GRACE_MS);
        killTimer.unref?.();
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      opts.signal?.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      aborted = true;
      escalateKill();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      escalateKill();
    }, timeoutMs);
    timer.unref?.();
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    p.stdout!.on("data", (c) => (out += c));
    p.stderr!.on("data", (c) => (err = (err + c).slice(-keepErr)));
    p.on("error", (e) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Không chạy được ${path.basename(bin)} (${e.message}) — cài: brew install ffmpeg.`));
    });
    // loudnorm's measurement is printed on stderr: hand it back when asked for.
    p.on("close", (code, sig) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (aborted) return reject(new Error("đã dừng"));
      if (timedOut) return reject(new Error(`${path.basename(bin)} quá thời gian (${Math.round(timeoutMs / 1000)}s)`));
      if (code === 0) return resolve(keepErr > 800 ? err : out);
      const tail = err.trim().split("\n").slice(-2).join(" ").trim();
      reject(new Error(`${path.basename(bin)} lỗi: ${tail || (sig ? `tín hiệu ${sig}` : `mã ${code}`)}`));
    });
  });
}

export function createClipTools(ffmpeg = "ffmpeg"): ClipTools {
  // ffprobe sits next to ffmpeg (Homebrew, static builds).
  const ffprobe = ffmpeg.includes("/") ? path.join(path.dirname(ffmpeg), "ffprobe") : "ffprobe";
  return {
    async duration(file, signal) {
      try {
        const sec = Number((await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], 800, { signal })).trim());
        return Number.isFinite(sec) && sec > 0 ? sec : undefined;
      } catch {
        return undefined;
      }
    },
    async frames(video, times, outDir, prefix, signal) {
      if (!times.length) return [];
      const paths = new Array<string>(times.length);
      const workers = Math.min(FRAME_CONCURRENCY, times.length);
      let next = 0;
      const take = async () => {
        while (next < times.length) {
          if (signal?.aborted) throw new Error("đã dừng");
          const i = next++;
          const out = path.join(outDir, `${prefix}-${String(i + 1).padStart(2, "0")}.png`);
          await run(ffmpeg, ["-v", "error", "-y", "-ss", times[i].toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale='min(960,iw)':-2", out], 800, { signal });
          paths[i] = out;
        }
      };
      await Promise.all(Array.from({ length: workers }, take));
      return paths;
    },
    async motion(file, signal) {
      try {
        const out = await run(ffmpeg, ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", "scale=160:-2,select='gte(scene,0)',metadata=print:key=lavfi.scene_score:file=-", "-f", "null", "-"], 800, { signal });
        const scores = [...out.matchAll(/scene_score=([\d.]+)/g)].map((m) => Number(m[1]));
        return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined;
      } catch {
        return undefined;
      }
    },
    async loudnorm(video, signal) {
      // Two passes: measure, then correct with the measurement (linear gain, no pumping).
      const filter = `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`;
      const log = await run(ffmpeg, ["-hide_banner", "-nostats", "-i", video, "-vn", "-af", `${filter}:print_format=json`, "-f", "null", "-"], 20_000, { signal });
      const start = log.lastIndexOf("{");
      const end = log.lastIndexOf("}");
      if (start < 0 || end <= start) throw new Error("ffmpeg loudnorm không trả số đo JSON");
      const m = JSON.parse(log.slice(start, end + 1)) as Record<string, string>;
      const inputI = Number(m.input_i);
      const inputTp = Number(m.input_tp);
      const inputLra = Number(m.input_lra);
      const inputThresh = Number(m.input_thresh);
      const targetOffset = Number(m.target_offset);
      // Silence (a mock voice, no music) measures -inf: nothing to bring up, and the second pass would fail on it.
      if (!Number.isFinite(inputI) || inputI < -60) return { before: inputI, after: inputI };
      if (![inputTp, inputLra, inputThresh, targetOffset].every(Number.isFinite)) {
        return { before: inputI, after: inputI };
      }
      const tmp = `${video}.loud.mp4`;
      const measured = `measured_I=${inputI}:measured_TP=${inputTp}:measured_LRA=${inputLra}:measured_thresh=${inputThresh}:offset=${targetOffset}:linear=true`;
      let moved = false;
      try {
        await run(ffmpeg, ["-v", "error", "-y", "-i", video, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", `${filter}:${measured}`, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", tmp], 800, { signal });
        await rename(tmp, video);
        moved = true;
      } finally {
        if (!moved) await rm(tmp, { force: true }).catch(() => undefined);
      }
      return { before: inputI, after: TARGET_LUFS };
    },
  };
}
