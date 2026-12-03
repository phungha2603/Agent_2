import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TtsProvider, Voice, VoiceLang } from "./providers.js";

/**
 * English voices, on this machine through mlx-audio (MIT):
 * - Kokoro (Apache-2.0): the preset voices — fast, and it reads every word as written;
 * - Chatterbox (MIT): cloned voices, with an expression dial.
 * english_tts_worker.py keeps both loaded while lines are being read and is
 * stopped after a while unused (~4 GB with Chatterbox loaded).
 */

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), "english_tts_worker.py");

/** Kokoro's American and British voices, the better-rated ones first. */
const PRESETS: [id: string, gender: "FEMALE" | "MALE", accent: "Mỹ" | "Anh"][] = [
  ["af_heart", "FEMALE", "Mỹ"],
  ["af_bella", "FEMALE", "Mỹ"],
  ["af_nicole", "FEMALE", "Mỹ"],
  ["af_aoede", "FEMALE", "Mỹ"],
  ["af_kore", "FEMALE", "Mỹ"],
  ["af_sarah", "FEMALE", "Mỹ"],
  ["af_nova", "FEMALE", "Mỹ"],
  ["af_sky", "FEMALE", "Mỹ"],
  ["af_alloy", "FEMALE", "Mỹ"],
  ["af_jessica", "FEMALE", "Mỹ"],
  ["af_river", "FEMALE", "Mỹ"],
  ["am_michael", "MALE", "Mỹ"],
  ["am_fenrir", "MALE", "Mỹ"],
  ["am_puck", "MALE", "Mỹ"],
  ["am_echo", "MALE", "Mỹ"],
  ["am_eric", "MALE", "Mỹ"],
  ["am_liam", "MALE", "Mỹ"],
  ["am_onyx", "MALE", "Mỹ"],
  ["am_adam", "MALE", "Mỹ"],
  ["bf_emma", "FEMALE", "Anh"],
  ["bf_isabella", "FEMALE", "Anh"],
  ["bf_alice", "FEMALE", "Anh"],
  ["bf_lily", "FEMALE", "Anh"],
  ["bm_george", "MALE", "Anh"],
  ["bm_fable", "MALE", "Anh"],
  ["bm_lewis", "MALE", "Anh"],
  ["bm_daniel", "MALE", "Anh"],
];
const PRESET_IDS = new Set(PRESETS.map(([id]) => id));

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    let err = "";
    const p = spawn(cmd, ["-v", "error", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    p.stderr.on("data", (c) => (err = (err + c).slice(-400)));
    p.on("error", (e) => reject(new Error(`Không chạy được ${cmd} (${e.message}).`)));
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} không đọc được file ghi âm: ${err.trim()}`))));
  });
}

export const ENGLISH_CLONE_LABEL = "Giọng nhái";

/** The dashboard's 0.5–1.2 expression dial (0.8 = default) as Chatterbox's exaggeration (0.5 = default). */
export const exaggerationOf = (expr?: number) => Math.round(Math.min(1.2, Math.max(0.1, (expr ?? 0.8) - 0.3)) * 100) / 100;

export interface SpeakRequest {
  text: string;
  out: string;
  voice?: string;
  ref?: string;
  expr?: number;
}

export interface EnglishTtsOptions {
  /** Reference clips of cloned voices: `<name>.wav`. */
  voicesDir: string;
  ffmpeg?: string;
  uv?: string;
  idleSec?: number;
  lineTimeoutSec?: number;
  /** The lock heavy local jobs share (heavy.ts): cloned-voice lines wait their turn. */
  heavy?: <T>(run: () => Promise<T>) => Promise<T>;
  /** Replaces the Python worker (tests). */
  speak?: (req: SpeakRequest) => Promise<void>;
}

export function createEnglishTts(opts: EnglishTtsOptions): TtsProvider & { has(voice: string): Promise<boolean> } {
  type Waiting = Map<number, { resolve: () => void; reject: (e: Error) => void }>;
  // The running worker with its own waiting list: a worker on its way out cannot fail the next one's lines.
  let worker: { child: ChildProcess; ready: Promise<void>; waiting: Waiting } | null = null;
  let seq = 0;
  let idleTimer: NodeJS.Timeout | undefined;
  // One line at a time: the worker reads its requests in order anyway.
  let chain: Promise<unknown> = Promise.resolve();

  function start() {
    if (worker) return worker;
    const child = spawn(opts.uv ?? "uv", ["run", "--quiet", "--script", WORKER], { stdio: ["pipe", "pipe", "pipe"] });
    const waiting: Waiting = new Map();
    let tail = "";
    child.stderr!.on("data", (d) => (tail = (tail + d).slice(-600)));
    // A write to a worker that just died must not take the dashboard down: its exit already fails the line.
    child.stdin!.on("error", () => {});
    const fail = (why: string) => {
      if (worker?.child === child) worker = null;
      for (const w of waiting.values()) w.reject(new Error(why));
      waiting.clear();
    };
    const ready = new Promise<void>((resolve, reject) => {
      child.on("error", (e) => {
        const why = `Không chạy được uv (${e.message}) — cài: brew install uv.`;
        fail(why);
        reject(new Error(why));
      });
      child.on("exit", (code) => {
        const why = `Bộ đọc tiếng Anh dừng (mã ${code}): ${tail.trim().split("\n").slice(-3).join(" | ") || "không có thông báo"}`;
        fail(why);
        reject(new Error(why));
      });
      createInterface({ input: child.stdout! }).on("line", (line) => {
        let msg: { ready?: boolean; id?: number; ok?: boolean; error?: string };
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (msg.ready) return resolve();
        const w = waiting.get(Number(msg.id));
        if (!w) return;
        waiting.delete(Number(msg.id));
        if (msg.ok) w.resolve();
        else w.reject(new Error(`Bộ đọc tiếng Anh lỗi: ${msg.error ?? "không rõ"}`));
      });
    });
    ready.catch(() => {});
    worker = { child, ready, waiting };
    return worker;
  }

  /** Stops the worker; the next line starts a fresh one instead of writing to this one. */
  function stop(): void {
    const w = worker;
    worker = null;
    w?.child.kill("SIGTERM");
  }

  async function viaWorker(req: SpeakRequest): Promise<void> {
    const w = start();
    await w.ready;
    const id = ++seq;
    await new Promise<void>((resolve, reject) => {
      // The first line after a start also loads the model.
      const timer = setTimeout(() => {
        w.waiting.delete(id);
        if (worker === w) worker = null;
        w.child.kill("SIGTERM");
        reject(new Error("Bộ đọc tiếng Anh không trả lời trong thời gian chờ."));
      }, (opts.lineTimeoutSec ?? 300) * 1000);
      w.waiting.set(id, { resolve: () => (clearTimeout(timer), resolve()), reject: (e) => (clearTimeout(timer), reject(e)) });
      w.child.stdin!.write(`${JSON.stringify({ id, ...req })}\n`);
    });
  }

  const speak = opts.speak ?? viaWorker;

  function queued<T>(job: () => Promise<T>): Promise<T> {
    clearTimeout(idleTimer);
    const next = chain.then(job);
    chain = next.catch(() => {}).finally(() => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stop, (opts.idleSec ?? 300) * 1000);
      idleTimer.unref();
    });
    return next;
  }

  const clipOf = (name: string) => path.join(opts.voicesDir, `${name}.wav`);
  const clipFor = async (name: string) => (name && !PRESET_IDS.has(name) && (await stat(clipOf(name)).then((s) => s.isFile(), () => false)) ? clipOf(name) : undefined);

  return {
    kind: "english",
    langs: () => ["en"],
    has: async (voice) => PRESET_IDS.has(voice) || !!(await clipFor(voice)),
    async synthesize(text, voice, outPath, sopts) {
      const ref = await clipFor(voice);
      if (!ref && !PRESET_IDS.has(voice)) throw new Error(`Không có giọng tiếng Anh "${voice}".`);
      await mkdir(path.dirname(outPath), { recursive: true });
      if (!ref) return queued(() => speak({ text, out: outPath, voice }));
      // Chatterbox fills ~4 GB: it takes its turn with the other heavy local jobs. Kokoro is small and does not wait.
      const read = () => queued(() => speak({ text, out: outPath, ref, expr: exaggerationOf(sopts?.temperature) }));
      await (opts.heavy ? opts.heavy(read) : read());
    },
    async voices() {
      const own = (await readdir(opts.voicesDir).catch(() => [] as string[])).filter((f) => f.endsWith(".wav") && !f.startsWith(".")).map((f) => f.slice(0, -4));
      return [
        ...own.map((name): Voice => ({ name, gender: "", label: ENGLISH_CLONE_LABEL, lang: "en" })),
        ...PRESETS.map(([name, gender, accent]): Voice => ({ name, gender, label: `${gender === "FEMALE" ? "Nữ" : "Nam"} · giọng ${accent}`, lang: "en" })),
      ];
    },
    async addVoice(name, clip, ext) {
      if (PRESET_IDS.has(name)) throw new Error(`"${name}" trùng tên một giọng có sẵn.`);
      await mkdir(opts.voicesDir, { recursive: true });
      const raw = path.join(opts.voicesDir, `.upload-${Date.now()}.${ext}`);
      await writeFile(raw, clip);
      try {
        // Chatterbox takes its reference as mono WAV; 20 seconds is more than it uses.
        await run(opts.ffmpeg ?? "ffmpeg", ["-y", "-i", raw, "-ac", "1", "-ar", "24000", "-t", "20", clipOf(name)]);
      } finally {
        await rm(raw, { force: true });
      }
    },
    async removeVoice(name) {
      const clip = await clipFor(name);
      if (!clip) throw new Error(`"${name}" không phải giọng nhái.`);
      await rm(clip, { force: true });
    },
    clipPath: clipFor,
    close() {
      clearTimeout(idleTimer);
      stop();
    },
  };
}

/** One provider for both languages: a voice is read by whoever owns its name. */
export function createBilingualTts(vi: TtsProvider, en: ReturnType<typeof createEnglishTts>): TtsProvider {
  return {
    kind: vi.kind,
    langs: () => ["vi", "en"],
    langOfVoice: async (voice) => ((await en.has(voice)) ? "en" : "vi"),
    synthesize: async (text, voice, outPath, sopts) => ((await en.has(voice)) ? en : vi).synthesize(text, voice, outPath, sopts),
    async voices() {
      const [a, b] = await Promise.all([vi.voices(), en.voices()]);
      return [...a.map((v): Voice => ({ ...v, lang: "vi" })), ...b];
    },
    addVoice: vi.addVoice || en.addVoice ? async (name, clip, ext, lang?: VoiceLang) => {
      const to = lang === "en" ? en : vi;
      if (!to.addVoice) throw new Error("Máy đọc này không nhái được giọng.");
      await to.addVoice(name, clip, ext);
    } : undefined,
    removeVoice: async (name) => {
      const to = (await en.clipPath?.(name)) ? en : vi;
      if (!to.removeVoice) throw new Error(`"${name}" không phải giọng nhái.`);
      await to.removeVoice(name);
    },
    clipPath: async (name) => (await en.clipPath?.(name)) ?? (await vi.clipPath?.(name)),
    close() {
      vi.close?.();
      en.close?.();
    },
  };
}
