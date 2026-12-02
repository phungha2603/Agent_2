import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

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

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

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

  const healthy = () => f(`${base}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

  async function ensureServer(): Promise<void> {
    if (await healthy()) return;
    if (!opts.dir) throw new Error(`ACE-Step không chạy ở ${base}. Đặt ACESTEP_DIR để dashboard tự bật.`);
    starting ??= (async () => {
      const url = new URL(base);
      child = spawn("uv", ["run", "acestep-api", "--host", url.hostname, "--port", url.port || "8001"], {
        cwd: opts.dir,
        env: { ...process.env, ACESTEP_LM_BACKEND: "mlx", ACESTEP_INIT_LLM: "false", TOKENIZERS_PARALLELISM: "false" },
        stdio: "ignore",
      });
      child.on("exit", () => (child = null));
      const until = Date.now() + (opts.startTimeoutSec ?? 300) * 1000;
      while (Date.now() < until) {
        if (await healthy()) return;
        if (!child) throw new Error("ACE-Step thoát ngay khi khởi động — chạy tay `uv run acestep-api` trong thư mục ACE-Step-1.5 để xem lỗi.");
        await sleep(2000);
      }
      throw new Error("ACE-Step không sẵn sàng sau thời gian chờ.");
    })().finally(() => (starting = null));
    await starting;
  }

  /** Stops the server this provider started and waits until it is gone, so the next piece starts a fresh one. */
  async function stopServer(): Promise<void> {
    const c = child;
    if (!c) return;
    await new Promise<void>((resolve) => {
      const giveUp = setTimeout(resolve, 20_000);
      c.once("exit", () => (clearTimeout(giveUp), resolve()));
      c.kill("SIGTERM");
    });
  }

  async function call<T>(p: string, body: unknown): Promise<T> {
    const res = await f(`${base}${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { data?: T; code?: number; error?: string | null };
    if (!res.ok || (json.code && json.code !== 200) || json.error) throw new Error(`ACE-Step ${p} lỗi ${res.status}: ${json.error ?? "không rõ"}`);
    return json.data as T;
  }

  async function compose(input: { mood: string; seconds: number; outBase: string; seed?: string }, signal?: AbortSignal): Promise<MusicTrack> {
    await ensureServer();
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
    });
    const until = Date.now() + 20 * 60_000;
    for (;;) {
      if (signal?.aborted) throw new Error("đã dừng");
      const [row] = await call<{ task_id: string; status: number; result?: string }[]>("/query_result", { task_id_list: [task.task_id] });
      if (row?.status === 2) throw new Error(`ACE-Step không tạo được nhạc: ${row.result?.slice(0, 200) ?? "không rõ"}`);
      if (row?.status === 1) {
        const items = JSON.parse(row.result ?? "[]") as { file?: string }[];
        const link = items.find((x) => x.file)?.file;
        if (!link) throw new Error("ACE-Step xong nhưng không trả file.");
        const audio = await f(`${base}${link.startsWith("/") ? "" : "/"}${link}`);
        if (!audio.ok) throw new Error(`Tải nhạc từ ACE-Step lỗi ${audio.status}`);
        const file = `${input.outBase}.mp3`;
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, Buffer.from(await audio.arrayBuffer()));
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
      child?.kill("SIGTERM");
    },
  };
}

/** Openverse audio, CC0 only: search by mood words, take the first track long enough to loop well. */
export function createOpenverseMusic(opts: { fetchImpl?: typeof fetch } = {}): MusicProvider {
  const f = opts.fetchImpl ?? fetch;
  return {
    kind: "openverse",
    async make(input) {
      const tried: string[] = [];
      // From the full mood to its first words: a long query often finds nothing.
      const words = input.mood.toLowerCase().replace(/[^a-z\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2);
      for (const q of [words.slice(0, 4).join(" "), words.slice(0, 2).join(" "), "calm ambient background"].filter(Boolean)) {
        if (tried.includes(q)) continue;
        tried.push(q);
        const params = new URLSearchParams({ q, license: "cc0", category: "music", page_size: "20", mature: "false" });
        const res = await f(`https://api.openverse.org/v1/audio/?${params}`, { headers: { "User-Agent": "AutoVideo/1.0" }, signal: AbortSignal.timeout(20_000) });
        if (!res.ok) throw new Error(`Openverse audio lỗi ${res.status}`);
        const body = (await res.json()) as { results?: { id: string; title?: string; creator?: string; url?: string; foreign_landing_url?: string; license?: string; duration?: number | null; filetype?: string }[] };
        // Long enough to loop without the seam showing every few seconds; Openverse gives milliseconds.
        const pick = (body.results ?? []).find((r) => r.url && (r.license ?? "").toLowerCase() === "cc0" && (r.duration ?? 0) >= 30_000);
        if (!pick) continue;
        const audio = await f(pick.url!, { signal: AbortSignal.timeout(60_000) });
        if (!audio.ok) continue;
        const ext = (pick.filetype || path.extname(new URL(pick.url!).pathname).slice(1) || "mp3").toLowerCase().replace(/[^a-z0-9]/g, "");
        const file = `${input.outBase}.${ext}`;
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, Buffer.from(await audio.arrayBuffer()));
        return { file, credit: { source: "openverse", title: pick.title, creator: pick.creator, license: "CC0 (miền công cộng)", url: pick.foreign_landing_url ?? pick.url } };
      }
      throw new Error(`Openverse không có nhạc CC0 phù hợp (đã tìm: ${tried.join(" · ")}).`);
    },
  };
}
