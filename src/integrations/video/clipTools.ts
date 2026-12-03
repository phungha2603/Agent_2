import { spawn } from "node:child_process";
import { rename } from "node:fs/promises";
import path from "node:path";

/**
 * ffmpeg/ffprobe work on Muse's clips and on the rendered video: measure a
 * clip (Muse always answers with 10 s, whatever the prompt asks) and cut
 * frames of the render for Claude to look at.
 */

export interface ClipTools {
  /** Seconds, or undefined when the file cannot be read as video. */
  duration(file: string): Promise<number | undefined>;
  /** One PNG per time (seconds) into outDir; returns the paths. */
  frames(video: string, times: number[], outDir: string, prefix: string): Promise<string[]>;
  /** Brings the video's sound to the loudness platforms play at (-14 LUFS), in place; video stream copied. */
  loudnorm?(video: string): Promise<{ before: number; after: number }>;
  /** How much the picture changes frame to frame (mean scene score, 0–1); undefined when unreadable. */
  motion?(file: string): Promise<number | undefined>;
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

export function run(bin: string, args: string[], keepErr = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    let out = "";
    let err = "";
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err = (err + c).slice(-keepErr)));
    p.on("error", (e) => reject(new Error(`Không chạy được ${path.basename(bin)} (${e.message}) — cài: brew install ffmpeg.`)));
    // loudnorm's measurement is printed on stderr: hand it back when asked for.
    p.on("close", (code) => (code === 0 ? resolve(keepErr > 800 ? err : out) : reject(new Error(`${path.basename(bin)} lỗi: ${err.trim().split("\n").slice(-2).join(" ")}`))));
  });
}

export function createClipTools(ffmpeg = "ffmpeg"): ClipTools {
  // ffprobe sits next to ffmpeg (Homebrew, static builds).
  const ffprobe = ffmpeg.includes("/") ? path.join(path.dirname(ffmpeg), "ffprobe") : "ffprobe";
  return {
    async duration(file) {
      try {
        const sec = Number((await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])).trim());
        return Number.isFinite(sec) && sec > 0 ? sec : undefined;
      } catch {
        return undefined;
      }
    },
    async frames(video, times, outDir, prefix) {
      const paths: string[] = [];
      for (const [i, t] of times.entries()) {
        const out = path.join(outDir, `${prefix}-${String(i + 1).padStart(2, "0")}.png`);
        await run(ffmpeg, ["-v", "error", "-y", "-ss", t.toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale='min(960,iw)':-2", out]);
        paths.push(out);
      }
      return paths;
    },
    async motion(file) {
      try {
        const out = await run(ffmpeg, ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", "scale=160:-2,select='gte(scene,0)',metadata=print:key=lavfi.scene_score:file=-", "-f", "null", "-"]);
        const scores = [...out.matchAll(/scene_score=([\d.]+)/g)].map((m) => Number(m[1]));
        return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined;
      } catch {
        return undefined;
      }
    },
    async loudnorm(video) {
      // Two passes: measure, then correct with the measurement (linear gain, no pumping).
      const filter = `loudnorm=I=${TARGET_LUFS}:TP=-1.5:LRA=11`;
      const log = await run(ffmpeg, ["-hide_banner", "-nostats", "-i", video, "-vn", "-af", `${filter}:print_format=json`, "-f", "null", "-"], 20_000);
      const m = JSON.parse(log.slice(log.lastIndexOf("{"), log.lastIndexOf("}") + 1)) as Record<string, string>;
      const before = Number(m.input_i);
      // Silence (a mock voice, no music) measures -inf: nothing to bring up, and the second pass would fail on it.
      if (!Number.isFinite(before) || before < -60) return { before, after: before };
      const tmp = `${video}.loud.mp4`;
      const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
      await run(ffmpeg, ["-v", "error", "-y", "-i", video, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", `${filter}:${measured}`, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", tmp]);
      await rename(tmp, video);
      return { before, after: TARGET_LUFS };
    },
  };
}
