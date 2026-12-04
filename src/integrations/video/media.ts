import { deflateSync } from "node:zlib";
import { alignWordsToWav } from "./align.js";

/**
 * WAV helpers for the voice track. The TTS returns LINEAR16 as a
 * complete WAV file; every line of a scene is one such file, and a scene's
 * audio is those lines joined with a short pause. Reading durations from the
 * header means no ffmpeg/ffprobe is needed.
 */
export interface Pcm {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  data: Buffer;
}

export function parseWav(buf: Buffer): Pcm {
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let off = 12;
  let fmt: Omit<Pcm, "data"> | undefined;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === "fmt ") {
      if (size < 16 || body + 16 > buf.length) throw new Error("WAV fmt chunk is truncated");
      const audioFormat = buf.readUInt16LE(body);
      if (audioFormat !== 1) throw new Error(`unsupported WAV audioFormat ${audioFormat} (expected PCM = 1)`);
      const channels = buf.readUInt16LE(body + 2);
      const sampleRate = buf.readUInt32LE(body + 4);
      const bitsPerSample = buf.readUInt16LE(body + 14);
      if (!(sampleRate > 0 && channels > 0 && bitsPerSample > 0)) throw new Error("invalid WAV fmt parameters");
      fmt = { channels, sampleRate, bitsPerSample };
    } else if (id === "data") {
      if (!fmt) throw new Error("WAV data before fmt chunk");
      // Some encoders write 0 or 0xFFFFFFFF for a streamed data size.
      const end = size === 0 || size === 0xffffffff ? buf.length : Math.min(buf.length, body + size);
      return { ...fmt, data: buf.subarray(body, end) };
    }
    off = body + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}

export function wavDurationSec(p: Pcm): number {
  return p.data.length / (p.sampleRate * p.channels * (p.bitsPerSample / 8));
}

export function encodeWav(p: Pcm): Buffer {
  const header = Buffer.alloc(44);
  const blockAlign = p.channels * (p.bitsPerSample / 8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + p.data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(p.channels, 22);
  header.writeUInt32LE(p.sampleRate, 24);
  header.writeUInt32LE(p.sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(p.bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(p.data.length, 40);
  return Buffer.concat([header, p.data]);
}

export function silence(seconds: number, like: Omit<Pcm, "data">): Pcm {
  const bytes = Math.round(seconds * like.sampleRate) * like.channels * (like.bitsPerSample / 8);
  return { ...like, data: Buffer.alloc(bytes) };
}

/** Joins clips (same format) with `gapSec` of silence between them; returns where each clip starts. */
/** Joins clips with silence between them: one gap for all, or the gap before each clip (the first is ignored). */
export function concatPcm(clips: Pcm[], gapSec: number | number[]): { pcm: Pcm; starts: number[] } {
  if (!clips.length) throw new Error("no audio to join");
  const fmt = { sampleRate: clips[0].sampleRate, channels: clips[0].channels, bitsPerSample: clips[0].bitsPerSample };
  for (const c of clips) {
    if (c.sampleRate !== fmt.sampleRate || c.channels !== fmt.channels || c.bitsPerSample !== fmt.bitsPerSample) {
      throw new Error("audio clips of one scene have different formats");
    }
  }
  const gapAt = (i: number) => (Array.isArray(gapSec) ? (gapSec[i] ?? 0) : gapSec);
  const parts: Buffer[] = [];
  const starts: number[] = [];
  let t = 0;
  clips.forEach((c, i) => {
    if (i > 0 && gapAt(i) > 0) {
      parts.push(silence(gapAt(i), fmt).data);
      t += gapAt(i);
    }
    starts.push(t);
    parts.push(c.data);
    t += wavDurationSec(c);
  });
  return { pcm: { ...fmt, data: Buffer.concat(parts) }, starts };
}

/** A solid-colour PNG: the mock image provider's output, so a render works without any image API. */
export function solidPng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/**
 * Splits one spoken line into on-screen caption chunks of at most
 * `maxWords` words, timed in proportion to their length within the line's
 * real audio duration. Each line has its own TTS clip, so the line
 * boundaries are exact; only the split inside a line is estimated.
 */
export interface CaptionWord {
  start: number;
  end: number;
  text: string;
}

export interface Caption {
  start: number;
  end: number;
  text: string;
  /** Each word's own moment, so the captions can light up the word being said. */
  words?: CaptionWord[];
}

/**
 * Splits the time of a run of words in proportion to how long each takes
 * to say: a Vietnamese word is one syllable, longer spellings take a little
 * longer, and punctuation adds the pause after it.
 */
function spread(words: string[], start: number, duration: number): CaptionWord[] {
  const weight = (w: string) => 2 + w.replace(/[^\p{L}\p{N}]/gu, "").length * 0.5 + (/[.!?…]$/.test(w) ? 3 : /[,;:]$/.test(w) ? 2 : 0);
  const total = words.reduce((n, w) => n + weight(w), 0) || 1;
  let t = start;
  return words.map((w) => {
    const d = (weight(w) / total) * duration;
    const out = { start: round(t), end: round(t + d), text: w };
    t += d;
    return out;
  });
}

/** Words a phrase can break before: Vietnamese ones that never end a compound, and English conjunctions and prepositions. */
const BREAK_BEFORE = new Set(
  "là và nhưng mà thì của cho với để vì nên khi rồi cũng vẫn đã sẽ đang chỉ không có được bị tới đến từ trong trên dưới ra vào lên xuống như hay hoặc nếu thế and but or because that which when while if then of on at for with from by into about".split(" "),
);

/**
 * Words into caption chunks people read at a glance: phrases first (split at
 * punctuation), a long phrase cut into even parts (5 words → 3 + 2, never
 * 4 + 1), and a lone word joined to a neighbour when that still fits.
 */
export function captionGroups(words: string[], maxWords: number): string[][] {
  const phrases: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    cur.push(w);
    if (/[.,!?;:…]$/.test(w)) {
      phrases.push(cur);
      cur = [];
    }
  }
  if (cur.length) phrases.push(cur);
  const groups: string[][] = [];
  for (const ph of phrases) {
    const n = Math.ceil(ph.length / maxWords);
    let from = 0;
    for (let j = 1; j < n; j++) {
      // Near the even split, prefer a break before a function word: Vietnamese compounds ("máy bay") never end there.
      const ideal = Math.round((ph.length * j) / n);
      const options = [0, -1, 1, -2, 2].map((d) => ideal + d).filter((k) => k > from && k - from <= maxWords && ph.length - k <= maxWords * (n - j));
      const at = options.find((k) => BREAK_BEFORE.has(ph[k].toLowerCase())) ?? options[0] ?? ideal;
      groups.push(ph.slice(from, at));
      from = at;
    }
    groups.push(ph.slice(from));
  }
  for (let i = 0; i < groups.length; i++) {
    if (groups[i].length !== 1 || groups.length === 1) continue;
    const prev = groups[i - 1];
    const next = groups[i + 1];
    // Into the chunk before unless that one ends a sentence; otherwise into the one after.
    if (prev && prev.length < maxWords && !/[.!?…]$/.test(prev[prev.length - 1])) {
      prev.push(...groups.splice(i--, 1)[0]);
    } else if (next && next.length < maxWords && !/[.!?…]$/.test(groups[i][0])) {
      next.unshift(...groups.splice(i--, 1)[0]);
    }
  }
  return groups;
}

export function captionChunks(text: string, start: number, duration: number, maxWords = 7): Caption[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const groups = captionGroups(words, maxWords);
  // Chunks and words share one timeline, so a word never lights up outside its chunk.
  const timed = spread(words, start, duration);
  let k = 0;
  return groups.map((g) => {
    const ws = timed.slice(k, k + g.length);
    k += g.length;
    return { start: ws[0].start, end: ws[ws.length - 1].end, text: g.join(" "), words: ws };
  });
}

/**
 * Like `captionChunks`, but aligns words against real speech pauses in `wav`
 * when available; falls back to `captionChunks` when `wav` is omitted or flat.
 */
export function captionChunksAligned(text: string, start: number, duration: number, maxWords = 7, wav?: Pcm): Caption[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (!wav) return captionChunks(text, start, duration, maxWords);
  const groups = captionGroups(words, maxWords);
  const aligned = alignWordsToWav(wav, words, start, start + duration);
  const timed: CaptionWord[] = aligned.map((w) => ({ start: w.start, end: w.end, text: w.word }));
  let k = 0;
  return groups.map((g) => {
    const ws = timed.slice(k, k + g.length);
    k += g.length;
    return { start: ws[0].start, end: ws[ws.length - 1].end, text: g.join(" "), words: ws };
  });
}

/**
 * Where the voice really is in a clip: TTS files carry silence at both
 * ends, and captions timed over the whole file run early and late. 20 ms
 * windows; voiced = louder than 6 % of the loudest window.
 */
export function voicedRange(p: Pcm): { start: number; end: number } {
  const bytes = p.bitsPerSample / 8;
  const frame = p.channels * bytes;
  const win = Math.max(1, Math.round(p.sampleRate * 0.02));
  const n = Math.floor(p.data.length / frame);
  if (bytes !== 2 || n < win) return { start: 0, end: n / p.sampleRate };
  const levels: number[] = [];
  for (let i = 0; i + win <= n; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) {
      const v = p.data.readInt16LE(j * frame) / 32768;
      sum += v * v;
    }
    levels.push(Math.sqrt(sum / win));
  }
  const peak = Math.max(...levels);
  if (peak < 0.003) return { start: 0, end: n / p.sampleRate };
  const first = levels.findIndex((l) => l > peak * 0.06);
  let last = levels.length - 1;
  while (last > first && levels[last] <= peak * 0.06) last--;
  return { start: round((first * win) / p.sampleRate), end: round(((last + 1) * win) / p.sampleRate) };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * A soft whoosh for cuts, synthesised here (filtered noise with a rising
 * sweep), so the video carries no sound effect that belongs to anyone else.
 * Seeded: every render gets the same file.
 */
export function whooshWav(sampleRate = 48000, seconds = 0.42): Buffer {
  const n = Math.round(sampleRate * seconds);
  const data = Buffer.alloc(n * 2);
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  let low = 0;
  let band = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    // Rises then falls, a little after the middle, like air passing by.
    const env = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 2);
    const cutoff = 0.02 + 0.18 * t;
    low += cutoff * (rand() - low);
    band += 0.5 * (low - band);
    const v = Math.max(-1, Math.min(1, (low - band) * 4 * env));
    data.writeInt16LE(Math.round(v * 0.6 * 32767), i * 2);
  }
  return encodeWav({ sampleRate, channels: 1, bitsPerSample: 16, data });
}
