import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { HttpStatusError, withRetry } from "../../agents/retry.js";
import { encodeWav, parseWav } from "./media.js";
import type { VideoFormat } from "./types.js";

// ---------------- voice ----------------

export interface Voice {
  name: string;
  gender: string;
  /** e.g. "Nam · Bắc · Phong cách kể chuyện"; "Giọng nhái" for a cloned voice. */
  label?: string;
  /** The language it reads; absent = Vietnamese. */
  lang?: VoiceLang;
}

export type VoiceLang = "vi" | "en";

export interface TtsProvider {
  readonly kind: "vieneu" | "mock" | "english";
  /** Synthesises one line to a WAV file (LINEAR16). */
  synthesize(text: string, voice: string, outPath: string, opts?: { temperature?: number }): Promise<void>;
  voices(): Promise<Voice[]>;
  /** Registers a cloned voice from a 3–8 s reference clip, for the language it will read. */
  addVoice?(name: string, clip: Buffer, ext: string, lang?: VoiceLang): Promise<void>;
  /** The languages it can read (absent = Vietnamese only). */
  langs?(): VoiceLang[];
  /** The language a voice reads, without asking a server for its list. */
  langOfVoice?(voice: string): Promise<VoiceLang>;
  /** Forgets a cloned voice: its clip is deleted; the server drops it on its next restart. */
  removeVoice?(name: string): Promise<void>;
  /** The uploaded clip of a cloned voice. */
  clipPath?(name: string): Promise<string | undefined>;
  close?(): void;
}

/**
 * VieNeu-TTS v3 Turbo (github.com/pnnbao97/VieNeu-TTS, Apache-2.0), run on
 * this machine through its OpenAI-compatible server — no key, no fee.
 * With `dir` set, the server is started on demand from that checkout and
 * stopped with the dashboard.
 *
 * Cloned voices live only in the server's memory, so their clips are kept in
 * `voicesDir` and enrolled again whenever the server doesn't know the name
 * (first use after a restart).
 */
/** An uploaded recording decoded to 16-bit WAV (phone recordings are m4a, which VieNeu's reader, libsndfile, cannot open). */
async function toWav(clip: Buffer, ext: string, ffmpeg: string): Promise<Buffer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "voice-clip-"));
  try {
    const src = path.join(dir, `in.${ext}`);
    const out = path.join(dir, "out.wav");
    await writeFile(src, clip);
    await new Promise<void>((resolve, reject) => {
      const p = spawn(ffmpeg, ["-v", "error", "-y", "-i", src, "-vn", "-c:a", "pcm_s16le", out], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.on("error", (e) => reject(new Error(`Đổi file ghi âm sang WAV cần ffmpeg (${e.message}) — cài: brew install ffmpeg.`)));
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Không đọc được file ghi âm .${ext}: ${err.trim().slice(0, 200) || "ffmpeg lỗi"}`))));
    });
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function createVieneuTts(opts: { baseUrl?: string; dir?: string; voicesDir: string; apiKey?: string; startTimeoutSec?: number; idleSec?: number; ffmpeg?: string }): TtsProvider {
  const base = (opts.baseUrl ?? "http://127.0.0.1:8765").replace(/\/$/, "");
  const auth: Record<string, string> = opts.apiKey ? { Authorization: `Bearer ${opts.apiKey}` } : {};
  let child: ChildProcess | null = null;
  let starting: Promise<void> | null = null;
  const enrolled = new Set<string>();
  // Removed this session: the running server still knows them until it restarts.
  const removed = new Set<string>();

  const healthy = () => fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

  // The server this provider started is stopped after a while unused (it held 1.4 GB for hours between videos).
  const idleMs = (opts.idleSec ?? 600) * 1000;
  let busy = 0;
  let idleTimer: NodeJS.Timeout | undefined;
  let stopping: Promise<void> | null = null;

  function stopIdle(): void {
    const c = child;
    if (busy || !c) return;
    stopping = new Promise<void>((resolve) => {
      const giveUp = setTimeout(resolve, 20_000);
      c.once("exit", () => (clearTimeout(giveUp), resolve()));
      c.kill("SIGTERM");
    }).finally(() => (stopping = null));
  }

  /** Runs one request against the server; the idle clock starts when the last one ends. */
  async function use<T>(run: () => Promise<T>): Promise<T> {
    busy++;
    clearTimeout(idleTimer);
    try {
      // A server on its way out still answers /health: wait until it is gone, then start a fresh one.
      await stopping;
      await ensureServer();
      return await run();
    } finally {
      if (--busy === 0 && child) {
        idleTimer = setTimeout(stopIdle, idleMs);
        idleTimer.unref();
      }
    }
  }

  async function ensureServer(): Promise<void> {
    if (await healthy()) return;
    if (!opts.dir) throw new Error(`VieNeu-TTS không chạy ở ${base}. Bật nó: cd <thư mục VieNeu-TTS> && PORT=${new URL(base).port} uv run python -m apps.openai_speech — hoặc đặt VIENEU_DIR để dashboard tự bật.`);
    starting ??= (async () => {
      const url = new URL(base);
      child = spawn("uv", ["run", "python", "-m", "apps.openai_speech"], {
        cwd: opts.dir,
        env: { ...process.env, HOST: url.hostname, PORT: url.port || "8765", VIENEU_BACKEND: process.env.VIENEU_BACKEND ?? "onnx" },
        stdio: "ignore",
      });
      child.on("exit", () => {
        child = null;
        enrolled.clear();
      });
      const until = Date.now() + (opts.startTimeoutSec ?? 300) * 1000;
      while (Date.now() < until) {
        if (await healthy()) return;
        if (!child) throw new Error("VieNeu-TTS thoát ngay khi khởi động — chạy tay lệnh trong thư mục VieNeu-TTS để xem lỗi.");
        await new Promise((r) => setTimeout(r, 2000));
      }
      throw new Error("VieNeu-TTS không sẵn sàng sau thời gian chờ.");
    })().finally(() => (starting = null));
    await starting;
  }

  const clipFor = async (name: string) => {
    for (const ext of ["wav", "mp3", "m4a", "flac", "ogg"]) {
      const p = path.join(opts.voicesDir, `${name}.${ext}`);
      if (await readFile(p).then(() => true, () => false)) return p;
    }
    return undefined;
  };

  async function enroll(name: string, clip: Buffer, ext: string): Promise<void> {
    const form = new FormData();
    form.set("name", name);
    form.set("file", new Blob([new Uint8Array(clip)]), `clip.${ext}`);
    const res = await fetch(`${base}/v1/voices`, { method: "POST", headers: auth, body: form });
    if (!res.ok) throw new Error(`VieNeu không nhận được giọng mẫu (${res.status}): ${(await res.text()).slice(0, 300)}`);
    enrolled.add(name);
  }

  async function speak(text: string, voice: string, temperature?: number): Promise<Response> {
    return fetch(`${base}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ input: text, voice: voice || undefined, response_format: "wav", sample_rate: 48000, ...(temperature !== undefined ? { temperature } : {}) }),
    });
  }

  return {
    kind: "vieneu",
    synthesize: (text, voice, outPath, sopts) => use(async () => {
      const clip = voice ? await clipFor(voice) : undefined;
      if (clip && !enrolled.has(voice)) await enroll(voice, await readFile(clip), path.extname(clip).slice(1));
      let res = await withRetry(async () => {
        const r = await speak(text, voice, sopts?.temperature);
        if (r.status === 429) throw new HttpStatusError(429, "VieNeu đang bận");
        return r;
      });
      if (res.status === 400 && clip) {
        // The server restarted since we enrolled: enroll again, once.
        await enroll(voice, await readFile(clip), path.extname(clip).slice(1));
        res = await speak(text, voice, sopts?.temperature);
      }
      if (!res.ok) throw new Error(`VieNeu lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
      // The streamed WAV header claims an unknown length; rewrite it with the real one.
      const pcm = parseWav(Buffer.from(await res.arrayBuffer()));
      if (!pcm.data.length) throw new Error("VieNeu trả về âm thanh rỗng");
      await mkdir(path.dirname(outPath), { recursive: true });
      await writeFile(outPath, encodeWav(pcm));
    }),
    voices: () => use(async () => {
      const res = await fetch(`${base}/v1/voices`, { headers: auth });
      if (!res.ok) throw new Error(`VieNeu voices lỗi ${res.status}`);
      const body = (await res.json()) as { data?: { id: string; gender?: string; description?: string }[] };
      const own = new Set((await readdir(opts.voicesDir).catch(() => [] as string[])).filter((f) => /\.(wav|mp3|m4a|flac|ogg)$/.test(f)).map((f) => f.replace(/\.\w+$/, "")));
      // An enrolled clone is listed by the server too; it is still a clone.
      const preset = (body.data ?? [])
        .filter((v) => !own.has(v.id) && !removed.has(v.id))
        .map((v) => ({ name: v.id, gender: (v.gender ?? "").toUpperCase(), label: v.description || undefined }));
      return [...[...own].map((name) => ({ name, gender: "", label: "Giọng nhái" })), ...preset];
    }),
    addVoice: async (name, clip, ext) => {
      const wav = ext === "wav" ? clip : await toWav(clip, ext, opts.ffmpeg ?? "ffmpeg");
      await use(async () => {
        await enroll(name, wav, "wav");
        await mkdir(opts.voicesDir, { recursive: true });
        await writeFile(path.join(opts.voicesDir, `${name}.wav`), wav);
        removed.delete(name);
      });
    },
    async removeVoice(name) {
      const clip = await clipFor(name);
      if (!clip) throw new Error(`"${name}" không phải giọng nhái.`);
      await rm(clip, { force: true });
      enrolled.delete(name);
      removed.add(name);
    },
    clipPath: clipFor,
    close() {
      clearTimeout(idleTimer);
      child?.kill("SIGTERM");
    },
  };
}

/** Silent clips as long as the line would take to say (~14 characters a second): the flow and the render run end to end. */
export function createMockTts(): TtsProvider {
  return {
    kind: "mock",
    async synthesize(text, _voice, outPath) {
      const seconds = Math.max(1.2, text.length / 14);
      const sampleRate = 24000;
      const data = Buffer.alloc(Math.round(seconds * sampleRate) * 2);
      await mkdir(path.dirname(outPath), { recursive: true });
      await writeFile(outPath, encodeWav({ sampleRate, channels: 1, bitsPerSample: 16, data }));
    },
    async voices() {
      return [
        { name: "mock-female", gender: "FEMALE" },
        { name: "mock-male", gender: "MALE" },
      ];
    },
  };
}
