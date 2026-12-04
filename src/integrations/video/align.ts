import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Pcm } from "./media.js";

const execFileAsync = promisify(execFile);

export type Wav = Pcm;

export interface AlignedWord {
  word: string;
  start: number;
  end: number;
}

const FRAME_SEC = 0.01; // 10 ms short-time RMS window
const MIN_GAP_FRAMES = 12; // >= 120 ms internal silence splits speech into islands
const MIN_ISLAND_FRAMES = 4; // >= 40 ms to ignore transient clicks
const ALIGNER_TIMEOUT_MS = 30_000;

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Classic character + punctuation weight used when no acoustic islands exist (keeps tests deterministic). */
function fallbackWeight(w: string): number {
  return 2 + w.replace(/[^\p{L}\p{N}]/gu, "").length * 0.5 + (/[.!?…]$/.test(w) ? 3 : /[,;:]$/.test(w) ? 2 : 0);
}

/** Syllable-aware weight for acoustic island partitioning and intra-island distribution. */
function syllableWeight(w: string): number {
  const clean = w.replace(/[^\p{L}\p{N}]/gu, "");
  if (!clean) return 1;
  if (/^\d+$/.test(clean)) return Math.max(1.5, clean.length * 1.1);
  if (/^[a-zA-Z]+$/.test(clean)) {
    const clusters = clean.toLowerCase().match(/[aeiouy]+/g) ?? [];
    let syl = clusters.length || 1;
    if (syl > 1 && /[a-z]e$/i.test(clean) && !/[^aeiouy]le$/i.test(clean)) syl--;
    return 1.6 * Math.max(1, syl) + clean.length * 0.25;
  }
  // Vietnamese tokens are one syllable each; longer spellings take slightly longer.
  return 2 + clean.length * 0.5;
}

function spreadWith(words: string[], startSec: number, endSec: number, weightFn: (w: string, isLast: boolean) => number): AlignedWord[] {
  const dur = Math.max(0, endSec - startSec);
  const weights = words.map((w, i) => Math.max(0.1, weightFn(w, i === words.length - 1)));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let t = startSec;
  return words.map((word, i) => {
    const d = (weights[i] / total) * dur;
    const s = i === 0 ? startSec : t;
    const e = i === words.length - 1 ? endSec : t + d;
    t += d;
    return { word, start: round(s), end: round(Math.max(s, e)) };
  });
}

function enforceBounds(out: AlignedWord[], startSec: number, endSec: number): AlignedWord[] {
  if (!out.length) return out;
  const lo = round(startSec);
  const hi = round(Math.max(startSec, endSec));
  out[0].start = lo;
  for (let i = 0; i < out.length; i++) {
    if (i > 0 && out[i].start < out[i - 1].end) out[i].start = out[i - 1].end;
    if (out[i].start > hi) out[i].start = hi;
    if (out[i].end < out[i].start) out[i].end = out[i].start;
    if (out[i].end > hi) out[i].end = hi;
  }
  out[out.length - 1].end = hi;
  return out;
}

/**
 * Computes 10 ms short-time RMS energy frames over `[sliceStart, sliceEnd]` of a 16-bit PCM WAV.
 */
function computeRmsEnvelope(wav: Wav, sliceStart: number, sliceEnd: number): { rms: number[]; frameSec: number } {
  const bytesPerSample = wav.bitsPerSample / 8;
  const stride = wav.channels * bytesPerSample;
  const totalSamples = Math.floor(wav.data.length / stride);
  const s0 = Math.max(0, Math.min(totalSamples, Math.floor(sliceStart * wav.sampleRate)));
  const s1 = Math.max(s0, Math.min(totalSamples, Math.ceil(sliceEnd * wav.sampleRate)));
  const win = Math.max(1, Math.round(wav.sampleRate * FRAME_SEC));
  const rms: number[] = [];
  for (let i = s0; i + win <= s1; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) {
      const v = wav.data.readInt16LE(j * stride) / 32768;
      sum += v * v;
    }
    rms.push(Math.sqrt(sum / win));
  }
  return { rms, frameSec: win / wav.sampleRate };
}

/**
 * Fast, offline local acoustic forced alignment for one spoken line.
 * Detects actual internal silence pauses (>= 120 ms) in the WAV energy envelope,
 * partitions words across voiced islands preferring punctuation boundaries,
 * and distributes words within each island by syllable-aware weight.
 * Falls back to deterministic weighted spread when the WAV has no clear islands.
 */
export function alignWordsToWav(wav: Wav, words: string[], startSec: number, endSec: number): AlignedWord[] {
  if (!words.length) return [];
  if (words.length === 1 || endSec <= startSec) {
    return enforceBounds(
      words.map((word) => ({ word, start: round(startSec), end: round(Math.max(startSec, endSec)) })),
      startSec,
      endSec,
    );
  }
  const fallback = () => enforceBounds(spreadWith(words, startSec, endSec, (w) => fallbackWeight(w)), startSec, endSec);

  if (wav.bitsPerSample !== 16 || wav.sampleRate <= 0 || wav.channels <= 0 || wav.data.length < 4) {
    return fallback();
  }

  const bytesPerSample = wav.bitsPerSample / 8;
  const wavDur = wav.data.length / (wav.sampleRate * wav.channels * bytesPerSample);
  if (!(wavDur > 0)) return fallback();

  // Support both full-scene WAVs (startSec..endSec lies inside wav) and standalone per-line WAV clips.
  let audioStart: number;
  let audioEnd: number;
  if (startSec >= 0 && endSec <= wavDur + 0.05) {
    audioStart = startSec;
    audioEnd = Math.min(endSec, wavDur);
  } else {
    // Standalone clip: trim leading/trailing silence before aligning onto [startSec, endSec].
    const full = computeRmsEnvelope(wav, 0, wavDur);
    const fullPeak = full.rms.reduce((m, x) => (x > m ? x : m), 0);
    if (fullPeak < 0.003 || full.rms.length < MIN_GAP_FRAMES) return fallback();
    const first = full.rms.findIndex((x) => x > fullPeak * 0.06);
    let last = full.rms.length - 1;
    while (last > first && full.rms[last] <= fullPeak * 0.06) last--;
    audioStart = Math.max(0, first) * full.frameSec;
    audioEnd = Math.min(wavDur, (last + 1) * full.frameSec);
  }

  const audioSpan = audioEnd - audioStart;
  if (audioSpan < 0.25) return fallback();

  const { rms, frameSec } = computeRmsEnvelope(wav, audioStart, audioEnd);
  if (rms.length < MIN_GAP_FRAMES + 2 * MIN_ISLAND_FRAMES) return fallback();

  let peak = 0;
  for (const v of rms) if (v > peak) peak = v;
  if (peak < 0.003) return fallback();

  const sorted = [...rms].sort((a, b) => a - b);
  const p15 = sorted[Math.floor(sorted.length * 0.15)];
  const p90 = sorted[Math.floor(sorted.length * 0.9)];
  // Flat signals (constant sine wave / steady tone / noise) have no real speech dynamics.
  if (p90 <= 0 || p15 / p90 > 0.65) return fallback();

  const thresh = Math.min(peak * 0.25, Math.max(peak * 0.055, p15 * 2.2));

  // Build voiced runs, then bridge short dips (< 120 ms) inside words.
  const rawRuns: { s: number; e: number }[] = [];
  let inRun = false;
  let runStart = 0;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i] > thresh) {
      if (!inRun) {
        inRun = true;
        runStart = i;
      }
    } else if (inRun) {
      rawRuns.push({ s: runStart, e: i });
      inRun = false;
    }
  }
  if (inRun) rawRuns.push({ s: runStart, e: rms.length });

  const merged: { s: number; e: number }[] = [];
  for (const r of rawRuns) {
    const prev = merged[merged.length - 1];
    if (prev && r.s - prev.e < MIN_GAP_FRAMES) {
      prev.e = r.e;
    } else {
      merged.push({ ...r });
    }
  }

  const islands = merged.filter((r) => r.e - r.s >= MIN_ISLAND_FRAMES);
  if (islands.length < 2) return fallback();

  // Never have more islands than words: merge adjacent pairs with the shortest silence gap.
  while (islands.length > words.length) {
    let bestIdx = 0;
    let bestGap = Infinity;
    for (let i = 0; i < islands.length - 1; i++) {
      const gap = islands[i + 1].s - islands[i].e;
      if (gap < bestGap) {
        bestGap = gap;
        bestIdx = i;
      }
    }
    islands[bestIdx].e = islands[bestIdx + 1].e;
    islands.splice(bestIdx + 1, 1);
  }

  // Map island intervals onto [startSec, endSec], pinning outer boundaries strictly.
  const scale = (endSec - startSec) / audioSpan;
  const spans = islands.map((isl, idx) => {
    const s = idx === 0 ? startSec : startSec + isl.s * frameSec * scale;
    const e = idx === islands.length - 1 ? endSec : startSec + isl.e * frameSec * scale;
    return { start: Math.max(startSec, Math.min(endSec, s)), end: Math.max(startSec, Math.min(endSec, e)) };
  });
  for (let j = 0; j < spans.length; j++) {
    if (j > 0 && spans[j].start < spans[j - 1].end) spans[j].start = spans[j - 1].end;
    if (spans[j].end <= spans[j].start) return fallback();
  }

  // DP partition of N words across M speech islands.
  const N = words.length;
  const M = spans.length;
  const wWeights = words.map((w) => syllableWeight(w));
  const prefix = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) prefix[i + 1] = prefix[i] + wWeights[i];
  const totalWordWeight = prefix[N] || 1;

  const totalIslandDur = spans.reduce((sum, sp) => sum + (sp.end - sp.start), 0) || 1;
  const dShares = spans.map((sp) => (sp.end - sp.start) / totalIslandDur);

  const boundaryBonus = (wordIdx: number): number => {
    const w = words[wordIdx];
    if (/[.!?…]$/.test(w)) return -1.6;
    if (/[,;:]$/.test(w)) return -1.0;
    return 0;
  };

  const dp: number[][] = Array.from({ length: M + 1 }, () => Array(N + 1).fill(Infinity));
  const back: number[][] = Array.from({ length: M + 1 }, () => Array(N + 1).fill(0));
  dp[0][0] = 0;

  for (let j = 1; j <= M; j++) {
    const dShare = dShares[j - 1];
    for (let i = j; i <= N - (M - j); i++) {
      for (let k = j - 1; k < i; k++) {
        if (!Number.isFinite(dp[j - 1][k])) continue;
        const wShare = (prefix[i] - prefix[k]) / totalWordWeight;
        const diff = Math.abs(wShare - dShare);
        const bonus = j < M ? boundaryBonus(i - 1) : 0;
        const cost = dp[j - 1][k] + diff * diff * 40 + diff * 4 + bonus;
        if (cost < dp[j][i]) {
          dp[j][i] = cost;
          back[j][i] = k;
        }
      }
    }
  }

  // Reconstruct word ranges for each island.
  const ranges: [number, number][] = Array(M);
  let cur = N;
  for (let j = M; j >= 1; j--) {
    const prev = back[j][cur];
    ranges[j - 1] = [prev, cur];
    cur = prev;
  }

  const out: AlignedWord[] = [];
  for (let j = 0; j < M; j++) {
    const [a, b] = ranges[j];
    const groupWords = words.slice(a, b);
    const sp = spans[j];
    const alignedGroup = spreadWith(groupWords, sp.start, sp.end, (w, isLast) => {
      const base = syllableWeight(w);
      const punct = isLast ? 0 : /[.!?…]$/.test(w) ? 1.5 : /[,;:]$/.test(w) ? 1.0 : 0;
      return base + punct;
    });
    out.push(...alignedGroup);
  }

  return enforceBounds(out, startSec, endSec);
}

/**
 * Optional external aligner hook (e.g. mlx-whisper script configured via VIDEO_ALIGNER_CMD).
 * Returns undefined whenever unset, timed out, or producing invalid output.
 */
export async function externalAlignWords(wavFile: string, text: string, lang: "vi" | "en"): Promise<AlignedWord[] | undefined> {
  const raw = process.env.VIDEO_ALIGNER_CMD?.trim();
  if (!raw) return undefined;
  const parts = raw.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((p) => p.replace(/^["']|["']$/g, "")) ?? [];
  if (!parts.length) return undefined;
  try {
    const { stdout } = await execFileAsync(parts[0], [...parts.slice(1), wavFile, text, lang], {
      timeout: ALIGNER_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout);
    if (!Array.isArray(parsed) || !parsed.length) return undefined;
    const out: AlignedWord[] = [];
    for (const item of parsed) {
      if (!item || typeof item.word !== "string" || typeof item.start !== "number" || typeof item.end !== "number") return undefined;
      if (!Number.isFinite(item.start) || !Number.isFinite(item.end) || item.end < item.start) return undefined;
      out.push({ word: item.word, start: round(item.start), end: round(item.end) });
    }
    return out;
  } catch {
    return undefined;
  }
}
