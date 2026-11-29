import { spawn } from "node:child_process";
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
}

function run(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    let out = "";
    let err = "";
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err = (err + c).slice(-800)));
    p.on("error", (e) => reject(new Error(`Không chạy được ${path.basename(bin)} (${e.message}) — cài: brew install ffmpeg.`)));
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${path.basename(bin)} lỗi: ${err.trim().split("\n").slice(-2).join(" ")}`))));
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
  };
}
