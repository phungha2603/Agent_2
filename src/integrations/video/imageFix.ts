import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Local fixes for AI pictures (imagefix_worker.py, run with `uv run --script`,
 * which keeps its own Python environment):
 * - inpaint: paints over the text/logo boxes Gemini found, with LaMa
 *   (Apache-2.0), instead of waiting minutes for a new picture;
 * - upscale: Real-ESRGAN x2 (BSD-3) for pictures too small for a close crop.
 * Models download once into ~/.cache/imagefix.
 */

export interface ImageFix {
  /** Boxes are [ymin, xmin, ymax, xmax] on a 0–1000 scale. */
  inpaint(src: string, out: string, boxes: number[][], signal?: AbortSignal): Promise<void>;
  /** Writes `out` at least `minWidth` wide (a copy when already wide enough). */
  upscale(src: string, out: string, minWidth: number, signal?: AbortSignal): Promise<{ upscaled: boolean; size: [number, number] }>;
  /** Several pictures with one model load; returns how many needed upscaling. */
  upscaleMany(pairs: [string, string][], minWidth: number, signal?: AbortSignal): Promise<number>;
}

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), "imagefix_worker.py");

export function createImageFix(opts: { uv?: string; timeoutSec?: number } = {}): ImageFix {
  const uv = opts.uv ?? "uv";
  const run = (args: string[], signal?: AbortSignal) =>
    new Promise<any>((resolve, reject) => {
      // Stopped while waiting for its turn: the listener below would never fire.
      if (signal?.aborted) return reject(new Error("đã dừng"));
      let out = "";
      let err = "";
      const p = spawn(uv, ["run", "--quiet", "--script", WORKER, ...args], { stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => p.kill("SIGTERM"), (opts.timeoutSec ?? 600) * 1000);
      const stop = () => p.kill("SIGTERM");
      signal?.addEventListener("abort", stop, { once: true });
      p.stdout.on("data", (c) => (out += c));
      p.stderr.on("data", (c) => (err = (err + c).slice(-800)));
      p.on("error", (e) => reject(new Error(`Không chạy được uv (${e.message}) — cài: brew install uv.`)));
      p.on("close", (code) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stop);
        const line = out.trim().split("\n").pop() ?? "";
        let res: any;
        try {
          res = JSON.parse(line);
        } catch {
          res = undefined;
        }
        if (code === 0 && res?.ok) resolve(res);
        else reject(new Error(`Sửa ảnh lỗi: ${res?.error ?? err.trim().split("\n").slice(-2).join(" ") ?? `mã ${code}`}`));
      });
    });
  return {
    async inpaint(src, out, boxes, signal) {
      await run(["inpaint", src, out, JSON.stringify(boxes)], signal);
    },
    async upscale(src, out, minWidth, signal) {
      const res = await run(["upscale", src, out, String(Math.round(minWidth))], signal);
      return { upscaled: Boolean(res.upscaled), size: res.size };
    },
    async upscaleMany(pairs, minWidth, signal) {
      if (!pairs.length) return 0;
      return Number((await run(["upscale-batch", JSON.stringify(pairs), String(Math.round(minWidth))], signal)).upscaled) || 0;
    },
  };
}

/**
 * Where the Gemini app stamps its four-pointed star, as an inpaint box
 * ([ymin, xmin, ymax, xmax], 0–1000). Measured on 1536×2752 pictures
 * (03/12/2026, five out of five): a 96 px mark, 64–160 px from the right
 * and bottom edges. The text check called every one of them clean, so the
 * mark is painted out by position. Another shape of picture is left to the
 * text check: the mark's place there has not been measured.
 */
export function drawerLogoBox(width: number, height: number): number[] | undefined {
  if (!(width > 0) || Math.abs(height / width - 2752 / 1536) > 0.03) return undefined;
  return [942, 896, 977, 958];
}

/** Width and height from a PNG's header. */
export function pngSize(head: Buffer): { width: number; height: number } | undefined {
  if (head.length < 24 || head.readUInt32BE(0) !== 0x89504e47 || head.toString("ascii", 12, 16) !== "IHDR") return undefined;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}
