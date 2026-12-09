import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { childEnv } from "./env.js";

/**
 * Background music made for each video.
 *
 * ACE-Step 1.5 (github.com/ACE-Step/ACE-Step-1.5, MIT) composes a new
 * instrumental piece on this Mac (MLX), as long as the video, from a mood
 * description — original music, so nothing for Content ID to match. With
 * `dir` set its REST server is started on demand (update check off, the
 * language model off: instrumental music does not need it) and stopped as
 * soon as no piece is waiting: idle it held 17 GB, and a video needs it once.
 *
 * Openverse (api.openverse.org, no key) is the fallback: CC0 music only, so
 * no credit is owed; the source is still recorded for the rights checklist.
 */

export interface MusicTrack {
  /** Absolute path of the audio file written. */
  file: string;
  /** Where it came from, for the rights checklist. */
  credit: { source: "acestep" | "openverse"; title?: string; creator?: string; license: string; url?: string };
}

export interface MusicProvider {
  readonly kind: "acestep" | "openverse";
  /** Writes a track for the mood into `outBase` + extension. */
  make(input: { mood: string; seconds: number; outBase: string; seed?: string }, signal?: AbortSignal): Promise<MusicTrack>;
  close?(): void;
}

const MAX_MUSIC_BYTES = 50 * 1024 * 1024;

const withTimeout = (ms: number, signal?: AbortSignal) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

function killGroup(c: ChildProcess, sig: NodeJS.Signals): void {
  if (c.pid) {
    try {
      process.kill(-c.pid, sig);
      return;
    } catch {
      // Process group already gone or not a group leader; fall back to direct kill.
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

function isPrivateOrLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h.includes(":")) {
    if (h === "::1" || h === "::" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
    const v4Mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(h);
    if (v4Mapped) return isPrivateIpv4(v4Mapped[1]);
    if (h.startsWith("::ffff:")) return true;
    return false;
  }
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(h)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return isPrivateIpv4(h);
  return false;
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return !isPrivateOrLocalHost(u.hostname);
  } catch {
    return false;
  }
}

async function readCappedBuffer(res: Response, maxBytes: number): Promise<Buffer> {
  const len = Number(res.headers.get("content-length"));
  if (Number.isFinite(len) && len > maxBytes) {
    throw new Error(`File nhạc quá lớn (${Math.round(len / 1_048_576)} MB > ${Math.round(maxBytes / 1_048_576)} MB).`);
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error("File nhạc vượt quá giới hạn dung lượng.");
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
        throw new Error("File nhạc vượt quá giới hạn dung lượng.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

interface LoudnormStats {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  targetOffset: number;
}

async function measureLoudnormStats(file: string, ffmpeg = "ffmpeg", targetI = -24): Promise<LoudnormStats | undefined> {
  const stderr = await new Promise<string>((resolve, reject) => {
    let err = "";
    const p = spawn(
      ffmpeg,
      ["-hide_banner", "-nostdin", "-i", file, "-af", `loudnorm=I=${targetI}:TP=-2:LRA=11:print_format=json`, "-f", "null", "-"],
      { stdio: ["ignore", "ignore", "pipe"], env: childEnv() },
    );
    p.stderr.on("data", (c) => (err = (err + c).slice(-8000)));
    p.on("error", (e) => reject(new Error(`Không chạy được ${ffmpeg} (${e.message}).`)));
    p.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`${ffmpeg} loudnorm lỗi: ${err.trim().slice(-300)}`))));
  });
  const matches = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/g);
  const raw = matches?.[matches.length - 1];
  if (!raw) return undefined;
  try {
    const j = JSON.parse(raw) as Record<string, string>;
    const inputI = Number(j.input_i);
    if (!Number.isFinite(inputI)) return undefined;
    const inputTp = Number(j.input_tp);
    const inputLra = Number(j.input_lra);
    const inputThresh = Number(j.input_thresh);
    const targetOffset = Number(j.target_offset);
    return {
      inputI,
      inputTp: Number.isFinite(inputTp) ? inputTp : -2,
      inputLra: Number.isFinite(inputLra) ? inputLra : 7,
      inputThresh: Number.isFinite(inputThresh) ? inputThresh : -34,
      targetOffset: Number.isFinite(targetOffset) ? targetOffset : 0,
    };
  } catch {
    return undefined;
  }
}

/** Measures integrated loudness (LUFS) of an audio track via ffmpeg loudnorm pass 1, for balancing music under voice. */
export async function measureLufs(file: string, ffmpeg = "ffmpeg"): Promise<number | undefined> {
  const stats = await measureLoudnormStats(file, ffmpeg);
  return stats?.inputI;
}

/** Integrated loudness (LUFS) and true peak (dBTP) of a whole file, for checking a finished film's mix. */
export async function measureMix(file: string, ffmpeg = "ffmpeg"): Promise<{ lufs: number; truePeak: number } | undefined> {
  const stats = await measureLoudnormStats(file, ffmpeg, -14);
  return stats ? { lufs: stats.inputI, truePeak: stats.inputTp } : undefined;
}

/** The short-term loudness (LUFS, 3 s window) ffmpeg's ebur128 prints every 100 ms; silence (-inf) reads as -120. */
export function parseShortTerm(text: string): number[] {
  return [...text.matchAll(/lavfi\.r128\.S=(-?inf|-?[\d.]+)/gi)].map((m) => {
    const v = Number(m[1].replace(/^-?inf$/i, "-120"));
    return Number.isFinite(v) ? Math.max(-120, v) : -120;
  });
}

/** Short-term loudness of a file, one value per 100 ms, and its integrated loudness; undefined when ffmpeg cannot measure it. */
export async function shortTermLoudness(file: string, ffmpeg = "ffmpeg"): Promise<{ integrated: number; s: number[] } | undefined> {
  const tmp = path.join(tmpdir(), `r128-${createHash("sha1").update(`${file}${Date.now()}${Math.random()}`).digest("hex").slice(0, 12)}.txt`);
  try {
    const stderr = await new Promise<string>((resolve, reject) => {
      let err = "";
      const p = spawn(ffmpeg, ["-hide_banner", "-nostdin", "-i", file, "-af", `ebur128=metadata=1,ametadata=print:key=lavfi.r128.S:file=${tmp}`, "-f", "null", "-"], { stdio: ["ignore", "ignore", "pipe"], env: childEnv() });
      p.stderr.on("data", (c) => (err = (err + c).slice(-8000)));
      p.on("error", (e) => reject(new Error(`Không chạy được ${ffmpeg} (${e.message}).`)));
      p.on("close", (code) => (code === 0 ? resolve(err) : reject(new Error(`${ffmpeg} ebur128 lỗi: ${err.trim().slice(-300)}`))));
    });
    const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
    const integrated = Number(/\bI:\s*(-?[\d.]+)\s*LUFS/.exec(summary)?.[1]);
    const s = parseShortTerm(await readFile(tmp, "utf8").catch(() => ""));
    return Number.isFinite(integrated) && s.length ? { integrated, s } : undefined;
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

/** Two-pass EBU R128 loudness normalization of a music track, written atomically. */
export async function normalizeMusic(file: string, outFile: string, targetLufs = -24, ffmpeg = "ffmpeg"): Promise<void> {
  const stats = await measureLoudnormStats(file, ffmpeg, targetLufs);
  const filter = stats
    ? `loudnorm=I=${targetLufs}:TP=-2:LRA=11:measured_I=${stats.inputI}:measured_TP=${stats.inputTp}:measured_LRA=${stats.inputLra}:measured_thresh=${stats.inputThresh}:offset=${stats.targetOffset}:linear=true`
    : `loudnorm=I=${targetLufs}:TP=-2:LRA=11`;
  const ext = path.extname(outFile) || ".mp3";
  const part = `${outFile}.part${ext}`;
  await mkdir(path.dirname(outFile), { recursive: true });
  try {
    await new Promise<void>((resolve, reject) => {
      let err = "";
      const p = spawn(ffmpeg, ["-hide_banner", "-nostdin", "-y", "-i", file, "-af", filter, "-ar", "48000", part], {
        stdio: ["ignore", "ignore", "pipe"],
        env: childEnv(),
      });
      p.stderr.on("data", (c) => (err = (err + c).slice(-4000)));
      p.on("error", (e) => reject(new Error(`Không chạy được ${ffmpeg} (${e.message}).`)));
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${ffmpeg} chuẩn hoá nhạc lỗi: ${err.trim().slice(-300)}`))));
    });
    await rename(part, outFile);
  } finally {
    await rm(part, { force: true }).catch(() => {});
  }
}

/** The prompt ACE-Step composes from: the mood plus what keeps it under a voice. */
export function acestepCaption(mood: string): string {
  return `${mood.trim().replace(/\.$/, "")}. Instrumental background music for a spoken explainer video: steady, unobtrusive, no vocals, no lead melody fighting the voice, mixed soft.`;
}

export function createAcestepMusic(opts: { baseUrl?: string; dir?: string; startTimeoutSec?: number; fetchImpl?: typeof fetch }): MusicProvider {
  const base = (opts.baseUrl ?? "http://127.0.0.1:8001").replace(/\/$/, "");
  const f = opts.fetchImpl ?? fetch;
  let child: ChildProcess | null = null;
  let starting: Promise<void> | null = null;
  // One piece at a time: the GPU is shared with VieNeu.
  let chain: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  const healthy = (signal?: AbortSignal) => f(`${base}/health`, { signal: withTimeout(2000, signal) }).then((r) => r.ok, () => false);

  async function ensureServer(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new Error("đã dừng");
    if (await healthy(signal)) return;
    if (!opts.dir) throw new Error(`ACE-Step không chạy ở ${base}. Đặt ACESTEP_DIR để dashboard tự bật.`);
    starting ??= (async () => {
      const url = new URL(base);
      let spawnErr: Error | null = null;
      const spawned = spawn("uv", ["run", "acestep-api", "--host", url.hostname, "--port", url.port || "8001"], {
        cwd: opts.dir,
        env: childEnv({ ACESTEP_LM_BACKEND: "mlx", ACESTEP_INIT_LLM: "false", TOKENIZERS_PARALLELISM: "false" }),
        stdio: "ignore",
        detached: true,
      });
      child = spawned;
      spawned.on("error", (e) => {
        spawnErr = new Error(`Không chạy được uv để bật ACE-Step (${e.message}) — cài: brew install uv.`);
        if (child === spawned) child = null;
      });
      spawned.on("exit", () => {
        if (child === spawned) child = null;
      });
      const until = Date.now() + (opts.startTimeoutSec ?? 300) * 1000;
      while (Date.now() < until) {
        if (signal?.aborted) {
          await terminateChild(spawned, 3000);
          if (child === spawned) child = null;
          throw new Error("đã dừng");
        }
        if (spawnErr) throw spawnErr;
        if (await healthy(signal)) return;
        if (spawnErr) throw spawnErr;
        if (!child) throw new Error("ACE-Step thoát ngay khi khởi động — chạy tay `uv run acestep-api` trong thư mục ACE-Step-1.5 để xem lỗi.");
        await sleep(2000, signal);
      }
      await terminateChild(spawned, 3000);
      if (child === spawned) child = null;
      throw new Error("ACE-Step không sẵn sàng sau thời gian chờ.");
    })().finally(() => (starting = null));
    await starting;
  }

  /** Stops the server this provider started and waits until it is gone, so the next piece starts a fresh one. */
  async function stopServer(): Promise<void> {
    const c = child;
    if (!c) return;
    await terminateChild(c, 5000);
  }

  async function call<T>(p: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const res = await f(`${base}${p}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: withTimeout(30_000, signal),
    });
    const json = (await res.json().catch(() => ({}))) as { data?: T; code?: number; error?: string | null };
    if (!res.ok || (json.code && json.code !== 200) || json.error) throw new Error(`ACE-Step ${p} lỗi ${res.status}: ${json.error ?? "không rõ"}`);
    return json.data as T;
  }

  async function compose(input: { mood: string; seconds: number; outBase: string; seed?: string }, signal?: AbortSignal): Promise<MusicTrack> {
    await ensureServer(signal);
    // A seed from the job: the same video gets the same piece again.
    const seed = parseInt(createHash("sha1").update(input.seed ?? input.mood).digest("hex").slice(0, 7), 16);
    const task = await call<{ task_id: string }>("/release_task", {
      prompt: acestepCaption(input.mood),
      lyrics: "[Instrumental]",
      audio_duration: Math.min(600, Math.max(10, Math.ceil(input.seconds))),
      thinking: false,
      use_cot_caption: false,
      use_cot_language: false,
      batch_size: 1,
      inference_steps: 8,
      use_random_seed: false,
      seed,
      audio_format: "mp3",
    }, signal);
    const until = Date.now() + 20 * 60_000;
    for (;;) {
      if (signal?.aborted) throw new Error("đã dừng");
      const [row] = await call<{ task_id: string; status: number; result?: string }[]>("/query_result", { task_id_list: [task.task_id] }, signal);
      if (row?.status === 2) throw new Error(`ACE-Step không tạo được nhạc: ${row.result?.slice(0, 200) ?? "không rõ"}`);
      if (row?.status === 1) {
        const items = JSON.parse(row.result ?? "[]") as { file?: string }[];
        const link = items.find((x) => x.file)?.file;
        if (!link) throw new Error("ACE-Step xong nhưng không trả file.");
        const audio = await f(`${base}${link.startsWith("/") ? "" : "/"}${link}`, { signal: withTimeout(60_000, signal) });
        if (!audio.ok) throw new Error(`Tải nhạc từ ACE-Step lỗi ${audio.status}`);
        const file = `${input.outBase}.mp3`;
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, await readCappedBuffer(audio, MAX_MUSIC_BYTES));
        return { file, credit: { source: "acestep", license: "Sáng tác mới bằng ACE-Step 1.5 (MIT)" } };
      }
      if (Date.now() > until) throw new Error("ACE-Step chạy quá 20 phút.");
      await sleep(2500, signal);
    }
  }

  return {
    kind: "acestep",
    make(input, signal) {
      waiting++;
      const job = chain.then(() => compose(input, signal));
      chain = job.catch(() => {}).then(() => (--waiting === 0 ? stopServer() : undefined));
      return job;
    },
    close() {
      const c = child;
      if (!c) return;
      void terminateChild(c, 3000);
    },
  };
}

/** Openverse audio, CC0 only: search by mood words, take the first track long enough to loop well. */
export function createOpenverseMusic(opts: { fetchImpl?: typeof fetch } = {}): MusicProvider {
  const f = opts.fetchImpl ?? fetch;
  return {
    kind: "openverse",
    async make(input, signal) {
      const tried: string[] = [];
      // From the full mood to its first words: a long query often finds nothing.
      const words = input.mood.toLowerCase().replace(/[^a-z\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2);
      for (const q of [words.slice(0, 4).join(" "), words.slice(0, 2).join(" "), "calm ambient background"].filter(Boolean)) {
        if (signal?.aborted) throw new Error("đã dừng");
        if (tried.includes(q)) continue;
        tried.push(q);
        const params = new URLSearchParams({ q, license: "cc0", category: "music", page_size: "20", mature: "false" });
        const res = await f(`https://api.openverse.org/v1/audio/?${params}`, {
          headers: { "User-Agent": "AutoVideo/1.0" },
          signal: withTimeout(20_000, signal),
        });
        if (!res.ok) throw new Error(`Openverse audio lỗi ${res.status}`);
        const body = (await res.json()) as { results?: { id: string; title?: string; creator?: string; url?: string; foreign_landing_url?: string; license?: string; duration?: number | null; filetype?: string }[] };
        // Long enough to loop without the seam showing every few seconds; Openverse gives milliseconds.
        const candidates = (body.results ?? []).filter(
          (r) => r.url && isSafeExternalUrl(r.url) && (r.license ?? "").toLowerCase() === "cc0" && (r.duration ?? 0) >= 30_000,
        );
        for (const pick of candidates) {
          if (signal?.aborted) throw new Error("đã dừng");
          let audio: Response;
          try {
            audio = await f(pick.url!, { signal: withTimeout(60_000, signal) });
          } catch {
            if (signal?.aborted) throw new Error("đã dừng");
            continue;
          }
          if (!audio.ok) continue;
          let buf: Buffer;
          try {
            buf = await readCappedBuffer(audio, MAX_MUSIC_BYTES);
          } catch {
            if (signal?.aborted) throw new Error("đã dừng");
            continue;
          }
          if (!buf.length) continue;
          const rawExt = pick.filetype || path.extname(new URL(pick.url!).pathname).slice(1);
          const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp3";
          const file = `${input.outBase}.${ext}`;
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, buf);
          return { file, credit: { source: "openverse", title: pick.title, creator: pick.creator, license: "CC0 (Public Domain)", url: pick.foreign_landing_url ?? pick.url } };
        }
      }
      throw new Error(`Openverse không có nhạc CC0 phù hợp (đã tìm: ${tried.join(" · ")}).`);
    },
  };
}
