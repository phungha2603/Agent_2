import { spawn } from "node:child_process";
import { access, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { encodeWav, whooshWav, type Pcm } from "./media.js";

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

const RATE = 44100;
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
export function sizzleWav(seconds = 8): Buffer {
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

const SYNTH: Record<string, () => Buffer> = { "spot-whoosh": () => whooshWav(), "spot-pop": popWav, "bed-wind": windWav, "bed-sizzle": sizzleWav };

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
    const p = spawn(bin, ["-hide_banner", "-nostdin", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    p.stderr.on("data", (c) => (err = (err + c).slice(-4000)));
    p.on("error", (e) => reject(new Error(`Không chạy được ffmpeg (${e.message}).`)));
    p.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`ffmpeg lỗi: ${err.trim().slice(-300)}`))));
  });
}

/**
 * A found or synthesised sound made fit to mix: leading silence cut (some
 * files start with seconds of nothing), cut to length, brought to one level
 * (sources differ by tens of dB), and faded at both ends so it never clicks.
 * A spot sound keeps its attack: 0.02 s in, 0.1 s out.
 */
export async function prepareSound(bin: string, src: string, out: string, kind: SfxKind): Promise<void> {
  const head = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02";
  const fades = (inSec: number) => `afade=t=in:d=${inSec},areverse,afade=t=in:d=0.1,areverse`;
  const fmt = ["-ac", "1", "-ar", String(RATE), "-c:a", "pcm_s16le"];
  if (kind === "bed") {
    await ffmpeg(bin, ["-i", src, "-af", `${head},atrim=0:${BED_KEEP_SEC},loudnorm=I=${BED_LUFS}:TP=-2:LRA=7,${fades(0.1)}`, ...fmt, out]);
    return;
  }
  // loudnorm cannot measure a sound this short: level it by its mean volume instead, held back where that would clip the peak.
  const tmp = `${out}.tmp.wav`;
  try {
    await ffmpeg(bin, ["-i", src, "-af", `${head},atrim=0:${SPOT_MAX_SEC}`, ...fmt, tmp]);
    const stats = await ffmpeg(bin, ["-i", tmp, "-af", "volumedetect", "-f", "null", "-"]);
    const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(stats)?.[1]);
    const peak = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(stats)?.[1]);
    if (!Number.isFinite(mean) || !Number.isFinite(peak)) throw new Error("không đo được âm lượng (file rỗng sau khi cắt lặng)");
    const gain = Math.max(-30, Math.min(40, SPOT_MEAN_DB - mean, -2 - peak));
    await ffmpeg(bin, ["-i", tmp, "-af", `volume=${gain.toFixed(1)}dB,${fades(0.02)}`, ...fmt, out]);
  } finally {
    await rm(tmp, { force: true });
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
    if (!r.url || (r.license ?? "").toLowerCase() !== "cc0") return false;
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
    return files.filter((n) => n.startsWith(`${kind}-`) && n.endsWith(".wav") && !n.endsWith(".tmp.wav")).map((n) => n.slice(kind.length + 1, -4));
  }

  async function synth(key: string, out: string): Promise<void> {
    const raw = `${out}.raw.wav`;
    try {
      await writeFile(raw, SYNTH[key]());
      await prepareSound(bin, raw, out, key.startsWith("bed-") ? "bed" : "spot");
      await writeFile(out.replace(/\.wav$/, ".license.txt"), "Tổng hợp bằng code của dự án này (sfx.ts): không thuộc về ai khác.\n");
    } finally {
      await rm(raw, { force: true });
    }
  }

  async function search(sound: string, kind: SfxKind, out: string, signal?: AbortSignal): Promise<boolean> {
    const params = new URLSearchParams({ q: sound, license: "cc0", source: "freesound", page_size: "20", mature: "false", ...(kind === "spot" ? { length: "shortest" } : {}) });
    const res = await f(`https://api.openverse.org/v1/audio/?${params}`, { headers: { "User-Agent": "AutoVideo/1.0" }, signal: signal ?? AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Openverse audio lỗi ${res.status}`);
    const pick = pickSound(((await res.json()) as { results?: Found[] }).results ?? [], sound, kind);
    if (!pick) return false;
    const audio = await f(pick.url!, { signal: signal ?? AbortSignal.timeout(60_000) });
    if (!audio.ok) return false;
    const raw = `${out}.src${path.extname(new URL(pick.url!).pathname) || ".mp3"}`;
    try {
      await writeFile(raw, Buffer.from(await audio.arrayBuffer()));
      await prepareSound(bin, raw, out, kind);
    } finally {
      await rm(raw, { force: true });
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
    } catch (e) {
      if (signal?.aborted) return undefined;
      opts.log?.(`Tiếng động "${sound}": ${(e as Error).message.slice(0, 200)}`);
    }
    missing.add(`${kind}-${slug}`);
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
