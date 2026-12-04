import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { childEnv } from "./env.js";
import type { Scene, Script } from "./types.js";

/**
 * LumReels (github.com/lumtekvn/lumreels, MIT) as a second way to build an
 * explainer: Claude writes each scene as HTML/SVG/WebGL motion graphics in
 * one of ~100 styles, HyperFrames renders a 9:16 MP4 with music, sound
 * effects and a VieNeu voice. It runs as its own local server; with `dir`
 * set the dashboard starts it on demand, with self-update switched off so
 * no code arrives that nobody looked at.
 *
 * The approved script goes in as a numbered "read verbatim" block, and
 * after the render the narration LumReels actually wrote is compared with
 * it, so the CEO sees any drift before approving the video.
 */

export interface LumreelsTemplate {
  id: string;
  name: string;
  blurb: string;
  category: string;
  genre: string;
  technique: string[];
  narration: boolean;
}

export interface LumreelsJob {
  id: string;
  status: string;
  error?: string | null;
}

export interface LumreelsClient {
  readonly baseUrl: string;
  templates(signal?: AbortSignal): Promise<LumreelsTemplate[]>;
  voices(signal?: AbortSignal): Promise<string[]>;
  createJob(input: { templateId: string; content: string; durationS: number; voice: string; model: string }, signal?: AbortSignal): Promise<LumreelsJob>;
  job(id: string, signal?: AbortSignal): Promise<LumreelsJob>;
  download(id: string, outPath: string, signal?: AbortSignal): Promise<void>;
  thumb(templateId: string, signal?: AbortSignal): Promise<Response>;
  /** The narration lines LumReels wrote for a job, when its folder is on this machine. */
  narration(id: string): Promise<string[] | undefined>;
  close(): void;
}

function reqSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const t = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, t]) : t;
}

export function createLumreels(opts: { baseUrl?: string; dir?: string; python?: string; fetchImpl?: typeof fetch; startTimeoutSec?: number }): LumreelsClient {
  const base = (opts.baseUrl ?? "http://127.0.0.1:4400").replace(/\/$/, "");
  const f = opts.fetchImpl ?? fetch;
  let child: ChildProcess | null = null;
  let starting: Promise<void> | null = null;
  let cachedTemplates: LumreelsTemplate[] | undefined;

  const healthy = () => f(`${base}/api/config`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

  const killChild = (proc: ChildProcess | null) => {
    if (!proc) return;
    proc.kill("SIGTERM");
    const kt = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGKILL");
    }, 5000);
    kt.unref();
    proc.once("exit", () => clearTimeout(kt));
  };

  async function ensureServer(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new Error("đã dừng");
    if (await healthy()) return;
    if (!opts.dir) throw new Error(`LumReels không chạy ở ${base}. Đặt LUMREELS_DIR để dashboard tự bật, hoặc chạy: cd <lumreels> && LUMREELS_SKIP_UPDATE=1 node server/server.mjs`);
    starting ??= (async () => {
      const url = new URL(base);
      let stderrTail = "";
      const spawned = spawn(process.execPath, ["server/server.mjs"], {
        cwd: opts.dir,
        env: childEnv(
          {
            PORT: url.port || "4400",
            LUMREELS_SKIP_UPDATE: "1",
            ...(opts.python ? { LUMREELS_PYTHON: opts.python } : {}),
          },
          { keep: ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"] },
        ),
        stdio: ["ignore", "ignore", "pipe"],
      });
      child = spawned;
      spawned.stderr?.setEncoding("utf8");
      spawned.stderr?.on("data", (chunk: string) => {
        stderrTail = (stderrTail + chunk).slice(-1500);
      });
      spawned.on("exit", () => {
        if (child === spawned) child = null;
      });
      const until = Date.now() + (opts.startTimeoutSec ?? 60) * 1000;
      while (Date.now() < until) {
        if (await healthy()) return;
        if (!child) {
          const detail = stderrTail.trim().split("\n").slice(-3).join(" ");
          throw new Error(
            detail
              ? `LumReels thoát ngay khi khởi động: ${detail}`
              : "LumReels thoát ngay khi khởi động — chạy tay `node server/server.mjs` trong thư mục lumreels để xem lỗi.",
          );
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      killChild(spawned);
      const detail = stderrTail.trim().split("\n").slice(-3).join(" ");
      throw new Error(detail ? `LumReels không sẵn sàng sau thời gian chờ: ${detail}` : "LumReels không sẵn sàng sau thời gian chờ.");
    })().finally(() => (starting = null));
    if (signal) {
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(new Error("đã dừng"));
        const onAbort = () => reject(new Error("đã dừng"));
        signal.addEventListener("abort", onAbort, { once: true });
        starting!.then(
          () => {
            signal.removeEventListener("abort", onAbort);
            resolve();
          },
          (err) => {
            signal.removeEventListener("abort", onAbort);
            reject(err);
          },
        );
      });
    } else {
      await starting;
    }
  }

  async function json<T>(p: string, init?: RequestInit, signal?: AbortSignal, timeoutMs = 30_000): Promise<T> {
    const effSignal = signal ?? init?.signal ?? undefined;
    await ensureServer(effSignal);
    const res = await f(`${base}${p}`, { ...init, signal: reqSignal(timeoutMs, effSignal) });
    const body = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(`LumReels ${res.status}: ${body.error ?? "lỗi không rõ"}`);
    return body;
  }

  return {
    baseUrl: base,
    async templates(signal) {
      cachedTemplates ??= (await json<any[]>("/api/templates", undefined, signal))
        .filter((t) => t.hasGuidance !== false)
        .map((t) => ({ id: t.id, name: t.name, blurb: t.blurb ?? "", category: t.category ?? "", genre: t.genre ?? "", technique: t.technique ?? [], narration: Boolean(t.narration) }));
      return cachedTemplates;
    },
    async voices(signal) {
      const o = await json<{ voices?: { id: string; engine?: string }[] }>("/api/audio/options", undefined, signal);
      return (o.voices ?? []).filter((v) => v.engine === "vieneu").map((v) => v.id);
    },
    async createJob(input, signal) {
      return json<LumreelsJob>(
        "/api/jobs",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            templateId: input.templateId,
            content: input.content,
            durationS: input.durationS,
            model: input.model,
            source: "agent2",
            audio: { music: "auto", voice: input.voice, sfx: true },
          }),
        },
        signal,
      );
    },
    job(id, signal) {
      return json<LumreelsJob>(`/api/jobs/${encodeURIComponent(id)}`, undefined, signal);
    },
    async download(id, outPath, signal) {
      await ensureServer(signal);
      const sig = reqSignal(5 * 60_000, signal);
      const res = await f(`${base}/jobs/${encodeURIComponent(id)}/out.mp4`, { signal: sig });
      if (!res.ok) throw new Error(`Không tải được video từ LumReels (${res.status})`);
      await mkdir(path.dirname(outPath), { recursive: true });
      if (res.body) {
        try {
          await pipeline(Readable.fromWeb(res.body as any), createWriteStream(outPath), { signal: sig });
        } catch (err) {
          await unlink(outPath).catch(() => {});
          throw err;
        }
      } else {
        await writeFile(outPath, Buffer.from(await res.arrayBuffer()));
      }
    },
    async thumb(templateId, signal) {
      await ensureServer(signal);
      return f(`${base}/thumbs/${encodeURIComponent(templateId)}.webp`, { signal: reqSignal(15_000, signal) });
    },
    async narration(id) {
      if (!opts.dir || !/^[\w-]+$/.test(id)) return undefined;
      try {
        const a = JSON.parse(await readFile(path.join(opts.dir, "jobs", id, "scene", "audio.json"), "utf8"));
        return (a?.voice?.lines ?? []).map((l: { text?: string }) => String(l.text ?? ""));
      } catch {
        return undefined;
      }
    },
    close() {
      killChild(child);
    },
  };
}

const MAX_CONTENT_CHARS = 4000;

function trimToBoundary(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit);
  const lastNl = slice.lastIndexOf("\n");
  if (lastNl >= limit * 0.5) return slice.slice(0, lastNl).trimEnd();
  let lastSentence = -1;
  for (const m of slice.matchAll(/[.!?…](?=\s|$)/g)) {
    if (m.index !== undefined) lastSentence = m.index + 1;
  }
  if (lastSentence >= limit * 0.5) return slice.slice(0, lastSentence).trimEnd();
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace >= limit * 0.5) return slice.slice(0, lastSpace).trimEnd();
  return slice.trimEnd();
}

/** What LumReels gets: the approved lines to read verbatim, numbered, plus the on-screen words. */
export function lumreelsContent(script: Script): string {
  const lines = script.scenes.flatMap((s) => s.lines.map((l) => l.text.trim())).filter(Boolean);
  const words = script.scenes.map((s) => s.onScreenText).filter(Boolean);
  const full = [
    `Tiêu đề: ${script.title}`,
    "",
    "LỜI ĐỌC — đọc NGUYÊN VĂN từng câu dưới đây, đúng thứ tự, không thêm, không bớt, không đổi chữ. Mỗi câu là một dòng trong voice.lines. Chữ và hình trên màn hình minh hoạ đúng câu đang đọc:",
    ...lines.map((t, i) => `${i + 1}. ${t}`),
    ...(words.length ? ["", `Chữ nổi bật trên màn hình (tuỳ chọn): ${words.join(" · ")}`] : []),
  ].join("\n");
  return trimToBoundary(full, MAX_CONTENT_CHARS); // LumReels' limit
}

/**
 * Seconds of video for the narration: VieNeu reads about 4.5 syllables a
 * second, and a Vietnamese word is one syllable; each line also needs a
 * short breath, and the end a moment to land.
 */
export function lumreelsDuration(script: Script): number {
  const lines = script.scenes.flatMap((s) => s.lines.map((l) => l.text));
  const syllables = lines.reduce((n, t) => n + t.split(/\s+/).filter(Boolean).length, 0);
  return Math.max(10, Math.min(600, Math.ceil(syllables / 4.5 + lines.length * 0.5 + 2)));
}

/** Share of approved lines LumReels read word for word (punctuation and case ignored). */
export function narrationMatch(script: Script, read: string[]): number {
  const norm = (t: string) => t.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const want = script.scenes.flatMap((s) => s.lines.map((l) => norm(l.text))).filter(Boolean);
  const got = new Set(read.map(norm));
  return want.length ? want.filter((w) => got.has(w)).length / want.length : 1;
}
