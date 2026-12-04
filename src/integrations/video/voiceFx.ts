import { spawn } from "node:child_process";
import { readFile, rename, rm } from "node:fs/promises";
import { childEnv } from "./env.js";
import { parseWav } from "./media.js";

/**
 * Speed and pitch for a voice. VieNeu's server ignores `speed` and has no
 * pitch, so both are applied afterwards with ffmpeg: rubberband with preserved
 * formants when available, otherwise pitch by resampling + atempo.
 */

export interface VoiceFx {
  /** 0.7–1.5, 1 = as spoken. */
  speed: number;
  /** Semitones, -4…4, 0 = as spoken. */
  pitch: number;
  /** Expressiveness: VieNeu's sampling temperature, 0.5–1.2; unset = the server's default (0.8). */
  expr?: number;
}

export const NO_FX: VoiceFx = { speed: 1, pitch: 0 };
export const SPEED_RANGE = [0.7, 1.5] as const;
export const PITCH_RANGE = [-4, 4] as const;
export const EXPR_RANGE = [0.5, 1.2] as const;

/** No ffmpeg pass needed (expressiveness is applied while reading, not after). */
export const isPlain = (fx: VoiceFx) => fx.speed === 1 && fx.pitch === 0;

export function cleanFx(raw: { speed?: unknown; pitch?: unknown; expr?: unknown }): VoiceFx {
  const speed = Number(raw.speed ?? 1);
  const pitch = Number(raw.pitch ?? 0);
  if (!Number.isFinite(speed) || speed < SPEED_RANGE[0] || speed > SPEED_RANGE[1]) throw new Error(`Tốc độ đọc phải từ ${SPEED_RANGE[0]} đến ${SPEED_RANGE[1]}.`);
  if (!Number.isFinite(pitch) || pitch < PITCH_RANGE[0] || pitch > PITCH_RANGE[1]) throw new Error(`Cao độ phải từ ${PITCH_RANGE[0]} đến ${PITCH_RANGE[1]} nửa cung.`);
  const expr = raw.expr === undefined || raw.expr === null || raw.expr === "" ? undefined : Number(raw.expr);
  if (expr !== undefined && (!Number.isFinite(expr) || expr < EXPR_RANGE[0] || expr > EXPR_RANGE[1])) throw new Error(`Biểu cảm phải từ ${EXPR_RANGE[0]} đến ${EXPR_RANGE[1]}.`);
  return { speed: Math.round(speed * 100) / 100, pitch: Math.round(pitch * 2) / 2, ...(expr !== undefined && expr !== 0.8 ? { expr: Math.round(expr * 100) / 100 } : {}) };
}

const rubberbandCache = new Map<string, Promise<boolean>>();

/** Probes once per ffmpeg binary whether the formant-preserving `rubberband` filter is compiled in. */
export function hasRubberband(ffmpeg = "ffmpeg"): Promise<boolean> {
  let cached = rubberbandCache.get(ffmpeg);
  if (!cached) {
    cached = new Promise<boolean>((resolve) => {
      let out = "";
      const p = spawn(ffmpeg, ["-hide_banner", "-filters"], { stdio: ["ignore", "pipe", "ignore"], env: childEnv() });
      p.stdout.on("data", (c) => (out += c));
      p.on("error", () => resolve(false));
      p.on("close", (code) => resolve(code === 0 && /\brubberband\b/.test(out)));
    });
    rubberbandCache.set(ffmpeg, cached);
  }
  return cached;
}

export function fxFilter(fx: VoiceFx, sampleRate: number, useRubberband = false): string {
  const f = Math.pow(2, fx.pitch / 12);
  if (useRubberband && fx.pitch !== 0) {
    return `rubberband=tempo=${fx.speed.toFixed(4)}:pitch=${f.toFixed(6)}:formant=preserved`;
  }
  const parts = fx.pitch ? [`asetrate=${Math.round(sampleRate * f)}`, `aresample=${sampleRate}`] : [];
  parts.push(`atempo=${(fx.speed / f).toFixed(4)}`);
  return parts.join(",");
}

/** Rewrites a WAV file in place with the voice's speed and pitch; does nothing for the plain voice. */
export async function applyFx(file: string, fx: VoiceFx, ffmpeg = "ffmpeg"): Promise<void> {
  if (isPlain(fx)) return;
  const { sampleRate } = parseWav(await readFile(file));
  const useRubberband = fx.pitch !== 0 && (await hasRubberband(ffmpeg));
  const tmp = `${file}.fx.wav`;
  try {
    await new Promise<void>((resolve, reject) => {
      let err = "";
      const p = spawn(ffmpeg, ["-v", "error", "-y", "-i", file, "-af", fxFilter(fx, sampleRate, useRubberband), "-c:a", "pcm_s16le", tmp], {
        stdio: ["ignore", "ignore", "pipe"],
        env: childEnv(),
      });
      p.stderr.on("data", (c) => (err = (err + c).slice(-500)));
      p.on("error", (e) => reject(new Error(`Chỉnh tốc độ/cao độ cần ffmpeg (${e.message}) — cài: brew install ffmpeg.`)));
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg không chỉnh được giọng: ${err.trim()}`))));
    });
    await rename(tmp, file);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}
