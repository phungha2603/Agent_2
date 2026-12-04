import { spawn } from "node:child_process";
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { childEnv } from "./env.js";
import { encodeWav, parseWav, whooshWav, type Pcm } from "./media.js";

/**
 * Sounds of the world under the voice: a bed per scene (wind, a street) and
 * a few spot sounds (brakes squealing, a cap opening). A video with only a
 * voice and music is mute where the picture is loud, and reads as generated.
 *
 * Sounds live in one folder, `data/video/sfx/`, named `<kind>-<slug>.wav`
 * (kind = "spot" or "bed") with a `.license.txt` beside each. The folder is
 * looked in first; a sound it lacks is searched on Openverse (CC0 only,
 * Freesound's part of it), cleaned with ffmpeg and kept there, so the next
 * video finds it locally. A few are synthesised here and belong to no one.
 * Delete a file to be rid of a bad find.
 */

export type SfxKind = "spot" | "bed";

export interface SfxLibrary {
  /** The sound's file (absolute), or undefined when neither the folder nor Openverse has it. */
  find(sound: string, kind: SfxKind, signal?: AbortSignal): Promise<string | undefined>;
  /** Names the folder already holds, per kind. */
  names(): Promise<Record<SfxKind, string[]>>;
}

/** Synthesised sounds, always there; Claude may name any of them. */
export const SFX_BUILTIN: Record<SfxKind, string[]> = { spot: ["whoosh", "pop"], bed: ["wind", "sizzle"] };

/** A spot sound is short; a bed is long enough to loop without its seam coming round every few seconds. */
export const SPOT_MAX_SEC = 5;
/** A slightly longer find is still taken for a spot sound and cut to SPOT_MAX_SEC (its silence at the start goes first). */
const SPOT_SOURCE_MAX_SEC = 8;
export const BED_MIN_SEC = 10;
const BED_KEEP_SEC = 20;

/** What every file in the folder is brought to, so one mixing rule fits them all. */
export const BED_LUFS = -23;
export const SPOT_MEAN_DB = -20;
/** How far under the voice each kind sits in the mix. */
export const BED_UNDER_VOICE_DB = 22;
export const SPOT_UNDER_VOICE_DB = 12;

export const sfxSlug = (sound: string) =>
  sound
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

const RATE = 48_000;
const LOOP_XFADE_SEC = 1.5;
const MAX_SFX_BYTES = 30 * 1024 * 1024;

const withTimeout = (ms: number, signal?: AbortSignal) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (h.includes(":")) {
      if (h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return false;
      const v4Mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(h);
      if (v4Mapped) return !isPrivateIpv4(v4Mapped[1]);
      if (h.startsWith("::ffff:")) return false;
      return true;
    }
    if (/^(?:0x[0-9a-f]+|\d+)$/i.test(h)) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return !isPrivateIpv4(h);
    return true;
  } catch {
    return false;
  }
}

async function readCappedBuffer(res: Response, maxBytes: number): Promise<Buffer> {
  const len = Number(res.headers.get("content-length"));
  if (Number.isFinite(len) && len > maxBytes) {
    throw new Error(`File tiếng động quá lớn (${Math.round(len / 1_048_576)} MB > ${Math.round(maxBytes / 1_048_576)} MB).`);
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error("File tiếng động vượt quá giới hạn dung lượng.");
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("File tiếng động vượt quá giới hạn dung lượng.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
const noise = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
const mono = (samples: Float64Array): Buffer => {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
  return encodeWav({ sampleRate: RATE, channels: 1, bitsPerSample: 16, data });
};

/** A soft pop: a short falling tone, for a point appearing or a cap coming off. */
export function popWav(): Buffer {
  const n = Math.round(RATE * 0.11);
  const out = new Float64Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    phase += (2 * Math.PI * (520 - 300 * t)) / RATE;
    out[i] = Math.sin(phase) * Math.exp(-6 * t) * Math.min(1, i / 60) * 0.7;
  }
  return mono(out);
}

/** Wind: low noise swelling and easing in slow gusts. */
export function windWav(seconds = 14): Buffer {
  const n = Math.round(RATE * seconds);
  const out = new Float64Array(n);
  const rand = noise(11);
  let low = 0;
  let lower = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const gust = 0.55 + 0.3 * Math.sin(t * 0.9) + 0.15 * Math.sin(t * 2.3 + 1);
    low += (0.02 + 0.015 * gust) * (rand() - low);
    lower += 0.2 * (low - lower);
    out[i] = lower * 5 * gust;
  }
  return mono(out);
}

/** Sizzle: bright hiss with small random crackles, for something hot (a brake smoking, oil in a pan). */
export function sizzleWav(seconds = 15): Buffer {
  const n = Math.round(RATE * seconds);
  const out = new Float64Array(n);
  const rand = noise(23);
  let prev = 0;
  let crack = 0;
  for (let i = 0; i < n; i++) {
    const x = rand();
    const high = x - prev;
    prev = x;
    if (rand() > 0.9992) crack = 1;
    crack *= 0.995;
    out[i] = high * (0.16 + 0.5 * crack) * (0.8 + 0.2 * Math.sin((i / RATE) * 5));
  }
  return mono(out);
}

const SYNTH: Record<string, () => Buffer> = { "spot-whoosh": () => whooshWav(RATE), "spot-pop": popWav, "bed-wind": windWav, "bed-sizzle": sizzleWav };

/** The voice's level in dBFS (RMS over the parts that are not silence), for placing the other sounds under it. */
export function voiceDb(clips: Pcm[]): number | undefined {
  let sum = 0;
  let count = 0;
  for (const p of clips) {
    if (p.bitsPerSample !== 16) continue;
    for (let i = 0; i + 1 < p.data.length; i += 2 * p.channels) {
      const v = p.data.readInt16LE(i) / 32768;
      // Pauses between lines are silence: leaving them in would make the voice look quieter than it sounds.
      if (Math.abs(v) < 0.01) continue;
      sum += v * v;
      count++;
    }
  }
  return count > RATE / 10 ? 10 * Math.log10(sum / count) : undefined;
}

/** The gain (0–1) that puts a sound normalised to `levelDb` at `underDb` below the voice. */
export const gainUnder = (voice: number, levelDb: number, underDb: number) => Math.min(1, Math.round(Math.pow(10, (voice - underDb - levelDb) / 20) * 1000) / 1000);

function ffmpeg(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    let err = "";
    const p = spawn(bin, ["-hide_banner", "-nostdin", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"], env: childEnv() });
    p.stderr.on("data", (c) => (err = (err + c).slice(-4000)));
    p.on("error", (e) => reject(new Error(`Không chạy được ffmpeg (${e.message}).`)));
    p.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`ffmpeg lỗi: ${err.trim().slice(-300)}`))));
  });
}

/**
 * Turns a mono 16-bit PCM bed into a seamless loop by equal-power crossfading
 * its tail over its head so the loop seam stays continuous without dipping to silence.
 */
function makeSeamlessLoop(pcm: Pcm, xfadeSec = LOOP_XFADE_SEC): Pcm {
  if (pcm.channels !== 1 || pcm.bitsPerSample !== 16) return pcm;
  const totalSamples = Math.floor(pcm.data.length / 2);
  const xfadeSamples = Math.min(Math.round(xfadeSec * pcm.sampleRate), Math.floor(totalSamples / 3));
  if (xfadeSamples < Math.round(0.2 * pcm.sampleRate)) return pcm;
  const outSamples = totalSamples - xfadeSamples;
  const outData = Buffer.alloc(outSamples * 2);
  for (let i = 0; i < xfadeSamples; i++) {
    const t = i / xfadeSamples;
    const gainHead = Math.sin(t * Math.PI * 0.5);
    const gainTail = Math.cos(t * Math.PI * 0.5);
    const head = pcm.data.readInt16LE(i * 2);
    const tail = pcm.data.readInt16LE((outSamples + i) * 2);
    outData.writeInt16LE(Math.round(Math.max(-32768, Math.min(32767, head * gainHead + tail * gainTail))), i * 2);
  }
  pcm.data.copy(outData, xfadeSamples * 2, xfadeSamples * 2, outSamples * 2);
  return { ...pcm, data: outData };
}

/**
 * A found or synthesised sound made fit to mix: leading silence cut (some
 * files start with seconds of nothing), cut to length, brought to one level
 * (sources differ by tens of dB). Spot sounds fade gently at both ends
 * (0.02 s in, 0.1 s out); ambient beds are crossfaded tail-over-head so they
 * loop seamlessly without dipping to silence.
 */
export async function prepareSound(bin: string, src: string, out: string, kind: SfxKind): Promise<void> {
  const head = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02";
  const fades = (inSec: number) => `afade=t=in:d=${inSec},areverse,afade=t=in:d=0.1,areverse`;
  const fmt = ["-ac", "1", "-ar", String(RATE), "-c:a", "pcm_s16le"];
  const tmp = `${out}.tmp.wav`;
  if (kind === "bed") {
    try {
      await ffmpeg(bin, ["-i", src, "-af", `${head},atrim=0:${BED_KEEP_SEC + LOOP_XFADE_SEC},loudnorm=I=${BED_LUFS}:TP=-2:LRA=7`, ...fmt, tmp]);
      const pcm = parseWav(await readFile(tmp));
      if (!pcm.data.length) throw new Error("file nền rỗng sau khi cắt lặng");
      await writeFile(out, encodeWav(makeSeamlessLoop(pcm)));
    } finally {
      await rm(tmp, { force: true }).catch(() => {});
    }
    return;
  }
  // loudnorm cannot measure a sound this short: level it by its mean volume instead, held back where that would clip the peak.
  try {
    await ffmpeg(bin, ["-i", src, "-af", `${head},atrim=0:${SPOT_MAX_SEC}`, ...fmt, tmp]);
    const stats = await ffmpeg(bin, ["-i", tmp, "-af", "volumedetect", "-f", "null", "-"]);
    const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(stats)?.[1]);
    const peak = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(stats)?.[1]);
    if (!Number.isFinite(mean) || !Number.isFinite(peak)) throw new Error("không đo được âm lượng (file rỗng sau khi cắt lặng)");
    const gain = Math.max(-30, Math.min(40, SPOT_MEAN_DB - mean, -2 - peak));
    await ffmpeg(bin, ["-i", tmp, "-af", `volume=${gain.toFixed(1)}dB,${fades(0.02)}`, ...fmt, out]);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

interface Found {
  title?: string;
  creator?: string;
  url?: string;
  foreign_landing_url?: string;
  license?: string;
  duration?: number | null;
}

/** Titles that are music or a mix, not the plain sound asked for (unless the query itself asks for one). */
const NOT_A_SOUND = /\b(music|song|melody|remix|beat|loop|chime|chimes|jingle|theme|track|synth|drum|guitar|piano)\b/i;

/**
 * The best of Openverse's answers for a sound: CC0, the right length for its
 * kind, and a title that carries the words asked for — the search itself
 * matches descriptions and tags, and returns wind chimes for "wind".
 */
export function pickSound(results: Found[], sound: string, kind: SfxKind): Found | undefined {
  // "brakes" answers "brake": compare words without a plural s.
  const stem = (w: string) => w.replace(/s$/, "");
  const want = sfxSlug(sound).split("-").filter((w) => w.length > 2).map(stem);
  const fits = results.filter((r) => {
    const ms = r.duration ?? 0;
    if (!r.url || !isSafeExternalUrl(r.url) || (r.license ?? "").toLowerCase() !== "cc0") return false;
    if (kind === "spot" ? ms < 150 || ms > SPOT_SOURCE_MAX_SEC * 1000 : ms < BED_MIN_SEC * 1000 || ms > 240_000) return false;
    return !NOT_A_SOUND.test(r.title ?? "") || NOT_A_SOUND.test(sound);
  });
  const hits = (r: Found) => want.filter((w) => sfxSlug(r.title ?? "").split("-").map(stem).includes(w)).length;
  const best = fits.map((r) => ({ r, n: hits(r) })).sort((a, b) => b.n - a.n)[0];
  return best && best.n > 0 && best.n >= Math.ceil(want.length / 2) ? best.r : undefined;
}

export function createSfxLibrary(opts: { dir: string; ffmpeg?: string; online?: boolean; fetchImpl?: typeof fetch; log?: (text: string) => void }): SfxLibrary {
  const bin = opts.ffmpeg ?? "ffmpeg";
  const f = opts.fetchImpl ?? fetch;
  const exists = (p: string) => access(p).then(() => true, () => false);
  const fileOf = (kind: SfxKind, slug: string) => path.join(opts.dir, `${kind}-${slug}.wav`);
  // Sounds that could not be found are not searched again by every video of this run.
  const missing = new Set<string>();
  const pending = new Map<string, Promise<string | undefined>>();

  async function listed(kind: SfxKind): Promise<string[]> {
    const files = await readdir(opts.dir).catch(() => [] as string[]);
    return files
      .filter((n) => n.startsWith(`${kind}-`) && n.endsWith(".wav") && !n.endsWith(".tmp.wav") && !n.endsWith(".part.wav"))
      .map((n) => n.slice(kind.length + 1, -4));
  }

  async function synth(key: string, out: string): Promise<void> {
    const raw = `${out}.raw.wav`;
    const part = `${out}.part.wav`;
    try {
      await writeFile(raw, SYNTH[key]());
      await prepareSound(bin, raw, part, key.startsWith("bed-") ? "bed" : "spot");
      await rename(part, out);
      await writeFile(out.replace(/\.wav$/, ".license.txt"), "Tổng hợp bằng code của dự án này (sfx.ts): không thuộc về ai khác.\n");
    } finally {
      await rm(raw, { force: true }).catch(() => {});
      await rm(part, { force: true }).catch(() => {});
    }
  }

  async function search(sound: string, kind: SfxKind, out: string, signal?: AbortSignal): Promise<boolean> {
    const params = new URLSearchParams({ q: sound, license: "cc0", source: "freesound", page_size: "20", mature: "false", ...(kind === "spot" ? { length: "shortest" } : {}) });
    const res = await f(`https://api.openverse.org/v1/audio/?${params}`, {
      headers: { "User-Agent": "AutoVideo/1.0" },
      signal: withTimeout(20_000, signal),
    });
    if (!res.ok) throw new Error(`Openverse audio lỗi ${res.status}`);
    const pick = pickSound(((await res.json()) as { results?: Found[] }).results ?? [], sound, kind);
    if (!pick) return false;
    const audio = await f(pick.url!, { signal: withTimeout(60_000, signal) });
    if (!audio.ok) throw new Error(`Tải tiếng động từ Openverse lỗi ${audio.status}`);
    const rawExt = path.extname(new URL(pick.url!).pathname).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".mp3";
    const raw = `${out}.src${rawExt}`;
    const part = `${out}.part.wav`;
    try {
      const buf = await readCappedBuffer(audio, MAX_SFX_BYTES);
      if (!buf.length) throw new Error("File tiếng động rỗng.");
      await writeFile(raw, buf);
      await prepareSound(bin, raw, part, kind);
      await rename(part, out);
    } finally {
      await rm(raw, { force: true }).catch(() => {});
      await rm(part, { force: true }).catch(() => {});
    }
    await writeFile(
      out.replace(/\.wav$/, ".license.txt"),
      `CC0 (miền công cộng), lấy qua Openverse.\nTên: ${pick.title ?? ""}\nTác giả: ${pick.creator ?? ""}\nNguồn: ${pick.foreign_landing_url ?? pick.url}\nTừ khoá tìm: ${sound}\nĐã cắt lặng đầu, cắt độ dài và chuẩn hoá âm lượng.\n`,
    );
    return true;
  }

  async function find(sound: string, kind: SfxKind, signal?: AbortSignal): Promise<string | undefined> {
    const slug = sfxSlug(sound);
    if (!slug) return undefined;
    await mkdir(opts.dir, { recursive: true });
    const exact = fileOf(kind, slug);
    if (await exists(exact)) return exact;
    if (SYNTH[`${kind}-${slug}`]) {
      await synth(`${kind}-${slug}`, exact);
      return exact;
    }
    // A sound already kept under a close name ("wind" for "strong wind") serves.
    const words = slug.split("-");
    const near = (await listed(kind)).find((n) => n.split("-").every((w) => words.includes(w)));
    if (near) return fileOf(kind, near);
    if (opts.online === false || missing.has(`${kind}-${slug}`)) return undefined;
    try {
      if (await search(sound, kind, exact, signal)) return exact;
      opts.log?.(`Tiếng động "${sound}": Openverse không có bản CC0 phù hợp.`);
      missing.add(`${kind}-${slug}`);
    } catch (e) {
      if (signal?.aborted) return undefined;
      opts.log?.(`Tiếng động "${sound}": ${(e as Error).message.slice(0, 200)}`);
    }
    return undefined;
  }

  return {
    // One search per sound at a time: two scenes asking for the same new sound share it.
    find(sound, kind, signal) {
      const key = `${kind}-${sfxSlug(sound)}`;
      let job = pending.get(key);
      if (!job) {
        job = find(sound, kind, signal).finally(() => pending.delete(key));
        pending.set(key, job);
      }
      return job;
    },
    async names() {
      return { spot: [...new Set([...SFX_BUILTIN.spot, ...(await listed("spot"))])], bed: [...new Set([...SFX_BUILTIN.bed, ...(await listed("bed"))])] };
    },
  };
}
