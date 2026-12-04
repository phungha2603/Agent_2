import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { HttpStatusError, withRetry } from "../../agents/retry.js";
import { UserError } from "../../orchestrator/scheduler.js";
import { childEnv, safeVoiceName } from "./env.js";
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
  synthesize(text: string, voice: string, outPath: string, opts?: { temperature?: number; signal?: AbortSignal }): Promise<void>;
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
  const safeExt = ext.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const dir = await mkdtemp(path.join(os.tmpdir(), "voice-clip-"));
  try {
    const src = path.join(dir, `in.${safeExt}`);
    const out = path.join(dir, "out.wav");
    await writeFile(src, clip);
    await new Promise<void>((resolve, reject) => {
      const p = spawn(ffmpeg, ["-v", "error", "-y", "-i", src, "-vn", "-c:a", "pcm_s16le", out], {
        stdio: ["ignore", "ignore", "pipe"],
        env: childEnv(),
      });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.on("error", (e) => reject(new Error(`Đổi file ghi âm sang WAV cần ffmpeg (${e.message}) — cài: brew install ffmpeg.`)));
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Không đọc được file ghi âm .${safeExt}: ${err.trim().slice(0, 200) || "ffmpeg lỗi"}`))));
    });
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Verifies that a buffer is a well-formed 16-bit PCM RIFF/WAVE file with non-empty audio data. */
function isPcm16Wav(buf: Buffer): boolean {
  try {
    if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return false;
    let off = 12;
    let pcm16 = false;
    while (off + 8 <= buf.length) {
      const id = buf.toString("ascii", off, off + 4);
      const size = buf.readUInt32LE(off + 4);
      const body = off + 8;
      if (id === "fmt " && size >= 16 && body + 16 <= buf.length) {
        const audioFormat = buf.readUInt16LE(body);
        const channels = buf.readUInt16LE(body + 2);
        const sampleRate = buf.readUInt32LE(body + 4);
        const bits = buf.readUInt16LE(body + 14);
        pcm16 = audioFormat === 1 && channels >= 1 && channels <= 8 && sampleRate >= 8000 && sampleRate <= 192000 && bits === 16;
      }
      off = body + size + (size % 2);
    }
    if (!pcm16) return false;
    return parseWav(buf).data.length > 0;
  } catch {
    return false;
  }
}

function killGroup(c: ChildProcess, sig: NodeJS.Signals): void {
  if (c.pid) {
    try {
      process.kill(-c.pid, sig);
      return;
    } catch {
      // Process group already exited or child is not a group leader; fall back to direct kill.
    }
  }
  try {
    c.kill(sig);
  } catch {
    // Already exited.
  }
}

function terminateChild(c: ChildProcess, graceMs = 5000): Promise<void> {
  if (c.exitCode !== null || c.signalCode !== null) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(escalate);
      clearTimeout(giveUp);
      resolve();
    };
    c.once("exit", done);
    killGroup(c, "SIGTERM");
    const escalate = setTimeout(() => {
      killGroup(c, "SIGKILL");
    }, graceMs);
    escalate.unref();
    const giveUp = setTimeout(done, graceMs + 5000);
    giveUp.unref();
  });
}

const withTimeout = (ms: number, signal?: AbortSignal) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

export function createVieneuTts(opts: { baseUrl?: string; dir?: string; voicesDir: string; apiKey?: string; startTimeoutSec?: number; idleSec?: number; ffmpeg?: string }): TtsProvider {
  const base = (opts.baseUrl ?? "http://127.0.0.1:8765").replace(/\/$/, "");
  const voicesRoot = path.resolve(opts.voicesDir);
  const auth: Record<string, string> = opts.apiKey ? { Authorization: `Bearer ${opts.apiKey}` } : {};
  let child: ChildProcess | null = null;
  let starting: Promise<void> | null = null;
  const enrolled = new Set<string>();
  // Removed this session: the running server still knows them until it restarts.
  const removed = new Set<string>();

  const healthy = () => fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
  const contained = (p: string) => path.resolve(p).startsWith(voicesRoot + path.sep);

  // The server this provider started is stopped after a while unused (it held 1.4 GB for hours between videos).
  const idleMs = (opts.idleSec ?? 600) * 1000;
  let busy = 0;
  let idleTimer: NodeJS.Timeout | undefined;
  let stopping: Promise<void> | null = null;

  function stopIdle(): void {
    const c = child;
    if (busy || !c) return;
    stopping = terminateChild(c, 5000).finally(() => (stopping = null));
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
      let spawnErr: Error | null = null;
      const spawned = spawn("uv", ["run", "python", "-m", "apps.openai_speech"], {
        cwd: opts.dir,
        env: childEnv({ HOST: url.hostname, PORT: url.port || "8765", VIENEU_BACKEND: process.env.VIENEU_BACKEND ?? "onnx" }),
        stdio: "ignore",
        detached: true,
      });
      child = spawned;
      spawned.on("error", (e) => {
        spawnErr = new Error(`Không chạy được uv để bật VieNeu-TTS (${e.message}) — cài: brew install uv.`);
        if (child === spawned) child = null;
      });
      spawned.on("exit", () => {
        if (child === spawned) child = null;
        enrolled.clear();
      });
      const until = Date.now() + (opts.startTimeoutSec ?? 300) * 1000;
      while (Date.now() < until) {
        if (spawnErr) throw spawnErr;
        if (await healthy()) return;
        if (spawnErr) throw spawnErr;
        if (!child) throw new Error("VieNeu-TTS thoát ngay khi khởi động — chạy tay lệnh trong thư mục VieNeu-TTS để xem lỗi.");
        await new Promise((r) => setTimeout(r, 2000));
      }
      await terminateChild(spawned, 3000);
      if (child === spawned) child = null;
      throw new Error("VieNeu-TTS không sẵn sàng sau thời gian chờ.");
    })().finally(() => (starting = null));
    await starting;
  }

  const clipFor = async (name: string) => {
    const clean = safeVoiceName(name);
    if (!clean) return undefined;
    for (const ext of ["wav", "mp3", "m4a", "flac", "ogg"]) {
      const p = path.join(voicesRoot, `${clean}.${ext}`);
      if (!contained(p)) continue;
      if (await stat(p).then((s) => s.isFile(), () => false)) return p;
    }
    return undefined;
  };

  async function enroll(name: string, clip: Buffer, ext: string, signal?: AbortSignal): Promise<void> {
    const form = new FormData();
    form.set("name", name);
    form.set("file", new Blob([new Uint8Array(clip)]), `clip.${ext}`);
    const res = await fetch(`${base}/v1/voices`, { method: "POST", headers: auth, body: form, signal: withTimeout(30_000, signal) });
    if (!res.ok) throw new Error(`VieNeu không nhận được giọng mẫu (${res.status}): ${(await res.text()).slice(0, 300)}`);
    enrolled.add(name);
  }

  async function speak(text: string, voice: string, temperature?: number, signal?: AbortSignal): Promise<Response> {
    return fetch(`${base}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      body: JSON.stringify({ input: text, voice: voice || undefined, response_format: "wav", sample_rate: 48000, ...(temperature !== undefined ? { temperature } : {}) }),
      signal: withTimeout(120_000, signal),
    });
  }

  return {
    kind: "vieneu",
    synthesize: (text, voice, outPath, sopts) => use(async () => {
      const clip = voice ? await clipFor(voice) : undefined;
      if (clip && !enrolled.has(voice)) await enroll(voice, await readFile(clip), path.extname(clip).slice(1), sopts?.signal);
      let res = await withRetry(async () => {
        const r = await speak(text, voice, sopts?.temperature, sopts?.signal);
        if (r.status === 429) throw new HttpStatusError(429, "VieNeu đang bận");
        return r;
      });
      if (res.status === 400 && clip) {
        // The server restarted since we enrolled: enroll again, once.
        await enroll(voice, await readFile(clip), path.extname(clip).slice(1), sopts?.signal);
        res = await speak(text, voice, sopts?.temperature, sopts?.signal);
      }
      if (!res.ok) throw new Error(`VieNeu lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
      // The streamed WAV header claims an unknown length; rewrite it with the real one.
      const pcm = parseWav(Buffer.from(await res.arrayBuffer()));
      if (!pcm.data.length) throw new Error("VieNeu trả về âm thanh rỗng");
      await mkdir(path.dirname(outPath), { recursive: true });
      await writeFile(outPath, encodeWav(pcm));
    }),
    voices: () => use(async () => {
      const res = await fetch(`${base}/v1/voices`, { headers: auth, signal: withTimeout(30_000) });
      if (!res.ok) throw new Error(`VieNeu voices lỗi ${res.status}`);
      const body = (await res.json()) as { data?: { id: string; gender?: string; description?: string }[] };
      const own = new Set(
        (await readdir(voicesRoot).catch(() => [] as string[]))
          .filter((f) => !f.startsWith(".") && !f.endsWith(".part.wav") && /\.(wav|mp3|m4a|flac|ogg)$/.test(f))
          .map((f) => f.replace(/\.\w+$/, "")),
      );
      // An enrolled clone is listed by the server too; it is still a clone.
      const preset = (body.data ?? [])
        .filter((v) => !own.has(v.id) && !removed.has(v.id))
        .map((v) => ({ name: v.id, gender: (v.gender ?? "").toUpperCase(), label: v.description || undefined }));
      return [...[...own].map((name) => ({ name, gender: "", label: "Giọng nhái" })), ...preset];
    }),
    addVoice: async (name, clip, ext) => {
      const clean = safeVoiceName(name);
      if (!clean) throw new UserError(`Tên giọng "${name}" không hợp lệ.`);
      const cleanExt = ext.toLowerCase().replace(/[^a-z0-9]/g, "") || "wav";
      const wav = cleanExt === "wav" && isPcm16Wav(clip) ? clip : await toWav(clip, cleanExt, opts.ffmpeg ?? "ffmpeg");
      await use(async () => {
        await enroll(clean, wav, "wav");
        await mkdir(voicesRoot, { recursive: true });
        const dest = path.join(voicesRoot, `${clean}.wav`);
        if (!contained(dest)) throw new UserError(`Tên giọng "${name}" không hợp lệ.`);
        const part = `${dest}.part.wav`;
        try {
          await writeFile(part, wav);
          await rename(part, dest);
        } finally {
          await rm(part, { force: true }).catch(() => {});
        }
        removed.delete(clean);
      });
    },
    async removeVoice(name) {
      const clean = safeVoiceName(name);
      if (!clean) throw new UserError(`Tên giọng "${name}" không hợp lệ.`);
      const clip = await clipFor(clean);
      if (!clip || !contained(clip)) throw new UserError(`"${name}" không phải giọng nhái.`);
      await rm(clip, { force: true });
      enrolled.delete(clean);
      removed.add(clean);
    },
    clipPath: clipFor,
    close() {
      clearTimeout(idleTimer);
      const c = child;
      if (!c) return;
      void terminateChild(c, 3000);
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
