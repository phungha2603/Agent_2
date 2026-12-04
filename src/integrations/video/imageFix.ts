import { spawn, type ChildProcess } from "node:child_process";
import { open, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { childEnv } from "./env.js";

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
  /** Stops the warm worker process if running. */
  close?(): Promise<void>;
}

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), "imagefix_worker.py");
const IDLE_TIMEOUT_MS = 180_000;
const KILL_GRACE_MS = 3_000;

function terminate(proc: ChildProcess | undefined): Promise<void> {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      proc.removeListener("close", done);
      proc.removeListener("exit", done);
      resolve();
    };
    proc.once("close", done);
    proc.once("exit", done);
    try {
      proc.kill("SIGTERM");
    } catch {
      done();
      return;
    }
    const killTimer = setTimeout(() => {
      try {
        if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
      } catch {
        // Process already exited.
      }
      done();
    }, KILL_GRACE_MS);
    killTimer.unref?.();
  });
}

interface PendingCall {
  resolve: (val: any) => void;
  reject: (err: Error) => void;
  cleanup: () => void;
}

export function createImageFix(opts: { uv?: string; timeoutSec?: number } = {}): ImageFix {
  const uv = opts.uv ?? "uv";
  const timeoutMs = (opts.timeoutSec ?? 600) * 1000;

  let proc: ChildProcess | undefined;
  let stdoutBuf = "";
  let stderrTail = "";
  let current: PendingCall | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const stderrMessage = () => stderrTail.trim().split("\n").slice(-2).join(" ").trim();

  function detachAndReset(child: ChildProcess) {
    if (proc === child) {
      proc = undefined;
      stdoutBuf = "";
      stderrTail = "";
    }
  }

  async function stopWorker() {
    clearTimeout(idleTimer);
    idleTimer = undefined;
    const child = proc;
    proc = undefined;
    stdoutBuf = "";
    stderrTail = "";
    if (!child) return;
    try {
      child.stdin?.end();
    } catch {
      // Ignore broken pipe when shutting down.
    }
    await terminate(child);
  }

  function ensureWorker(): ChildProcess {
    if (proc && proc.exitCode === null && proc.signalCode === null) return proc;
    stdoutBuf = "";
    stderrTail = "";
    const child = spawn(uv, ["run", "--quiet", "--script", WORKER, "serve"], {
      stdio: ["pipe", "pipe", "pipe"],
      env: childEnv(),
    });
    proc = child;
    child.stdin!.on("error", () => {});
    child.stdout!.on("data", (chunk: Buffer) => {
      if (child !== proc) return;
      stdoutBuf += chunk.toString("utf8");
      let nl: number;
      while ((nl = stdoutBuf.indexOf("\n")) >= 0) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (!line || !current) continue;
        let res: any;
        try {
          res = JSON.parse(line);
        } catch {
          // Ignore stray non-JSON library log lines on stdout.
          continue;
        }
        const active = current;
        current = undefined;
        active.cleanup();
        if (res?.ok) active.resolve(res);
        else active.reject(new Error(`Sửa ảnh lỗi: ${res?.error || stderrMessage() || "không rõ"}`));
      }
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      if (child !== proc) return;
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-800);
    });
    child.on("error", (e) => {
      if (child !== proc) return;
      detachAndReset(child);
      if (current) {
        const active = current;
        current = undefined;
        active.cleanup();
        active.reject(new Error(`Không chạy được uv (${e.message}) — cài: brew install uv.`));
      }
    });
    child.on("close", (code, sig) => {
      if (child !== proc) return;
      const tail = stderrMessage();
      detachAndReset(child);
      if (current) {
        const active = current;
        current = undefined;
        active.cleanup();
        active.reject(new Error(`Sửa ảnh lỗi: ${tail || (sig ? `tín hiệu ${sig}` : `mã ${code}`)}`));
      }
    });
    return child;
  }

  function sendOne(payload: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) return Promise.reject(new Error("đã dừng"));
    clearTimeout(idleTimer);
    idleTimer = undefined;
    return new Promise<any>((resolve, reject) => {
      const child = ensureWorker();
      stderrTail = "";
      let done = false;
      const cleanup = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const failAndRestart = (err: Error) => {
        if (current?.resolve === resolve) current = undefined;
        cleanup();
        reject(err);
        // Kill the stuck worker so the next request starts clean with a fresh pipe.
        if (proc === child) proc = undefined;
        void terminate(child);
      };
      const onAbort = () => failAndRestart(new Error("đã dừng"));
      const timer = setTimeout(() => failAndRestart(new Error(`Sửa ảnh quá thời gian (${Math.round(timeoutMs / 1000)}s)`)), timeoutMs);
      timer.unref?.();
      signal?.addEventListener("abort", onAbort, { once: true });
      current = { resolve, reject, cleanup };
      try {
        child.stdin!.write(`${JSON.stringify(payload)}\n`);
      } catch (e) {
        failAndRestart(new Error(`Sửa ảnh lỗi: ${(e as Error).message}`));
      }
    });
  }

  function call(payload: Record<string, unknown>, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) return Promise.reject(new Error("đã dừng"));
    clearTimeout(idleTimer);
    idleTimer = undefined;
    pending++;
    const job = queue.then(() => sendOne(payload, signal));
    queue = job
      .catch(() => undefined)
      .then(() => {
        if (--pending === 0 && proc) {
          idleTimer = setTimeout(() => void stopWorker(), IDLE_TIMEOUT_MS);
          idleTimer.unref?.();
        }
      });
    return job;
  }

  return {
    async inpaint(src, out, boxes, signal) {
      await call({ cmd: "inpaint", src, out, boxes }, signal);
    },
    async upscale(src, out, minWidth, signal) {
      const res = await call({ cmd: "upscale", src, out, min_width: Math.round(minWidth) }, signal);
      return { upscaled: Boolean(res.upscaled), size: res.size };
    },
    async upscaleMany(pairs, minWidth, signal) {
      if (!pairs.length) return 0;
      const res = await call({ cmd: "upscale_batch", pairs, min_width: Math.round(minWidth) }, signal);
      return Number(res.upscaled) || 0;
    },
    async close() {
      await queue.catch(() => undefined);
      await stopWorker();
    },
  };
}

/**
 * Where the Gemini app stamps its four-pointed star, as an inpaint box
 * ([ymin, xmin, ymax, xmax], 0–1000). Measured on 1536×2752 pictures
 * (03/12/2026, five out of five): a 96 px mark, 64–160 px from the right
 * and bottom edges. Extended symmetrically to 16:9 landscape and 1:1 square
 * Gemini outputs where the same corner mark sits in the bottom-right corner.
 */
export function drawerLogoBox(width: number, height: number): number[] | undefined {
  if (!(width > 0) || !(height > 0)) return undefined;
  // 9:16 portrait (e.g. 1536×2752, 768×1376)
  if (Math.abs(height / width - 2752 / 1536) <= 0.03) return [942, 896, 977, 958];
  // 16:9 landscape (e.g. 2752×1536, 1376×768)
  if (Math.abs(width / height - 2752 / 1536) <= 0.03) return [896, 942, 958, 977];
  // 1:1 square (e.g. 2048×2048, 1024×1024)
  if (Math.abs(width / height - 1) <= 0.03) return [922, 922, 969, 969];
  return undefined;
}

/** Width and height from a PNG's header. */
export function pngSize(head: Buffer): { width: number; height: number } | undefined {
  if (head.length < 24 || head.readUInt32BE(0) !== 0x89504e47 || head.toString("ascii", 12, 16) !== "IHDR") return undefined;
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

function webpSize(buf: Buffer): { width: number; height: number } | undefined {
  if (buf.length < 30 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") return undefined;
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return undefined;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : undefined;
  }
  if (chunk === "VP8L") {
    if (buf[20] !== 0x2f) return undefined;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : undefined;
  }
  if (chunk === "VP8X") {
    const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
    const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
    return width > 0 && height > 0 ? { width, height } : undefined;
  }
  return undefined;
}

function jpegSize(buf: Buffer): { width: number; height: number } | undefined {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return undefined;
  let offset = 2;
  while (offset < buf.length) {
    if (buf[offset] !== 0xff) return undefined;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) return undefined;
    const marker = buf[offset++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) return undefined;
    if (offset + 2 > buf.length) return undefined;
    const len = buf.readUInt16BE(offset);
    if (len < 2 || offset + len > buf.length) return undefined;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15 (includes baseline SOF0 0xC0 and progressive SOF2 0xC2).
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (offset + 7 > buf.length) return undefined;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return width > 0 && height > 0 ? { width, height } : undefined;
    }
    offset += len;
  }
  return undefined;
}

/** Reads width and height of a PNG, JPEG (SOF0/SOF2), or WebP (VP8/VP8L/VP8X) image file. */
export async function imageSize(file: string): Promise<{ width: number; height: number } | undefined> {
  const fh = await open(file, "r");
  const head = Buffer.alloc(65_536);
  let bytesRead = 0;
  try {
    ({ bytesRead } = await fh.read(head, 0, head.length, 0));
  } finally {
    await fh.close();
  }
  const slice = head.subarray(0, bytesRead);
  const png = pngSize(slice);
  if (png) return png;
  const webp = webpSize(slice);
  if (webp) return webp;
  if (slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xd8) {
    const jpg = jpegSize(slice);
    if (jpg) return jpg;
    if (bytesRead === head.length) {
      // Large EXIF/ICC metadata exceeded 64 KB before SOF: scan full buffer.
      return jpegSize(await readFile(file));
    }
  }
  return undefined;
}
