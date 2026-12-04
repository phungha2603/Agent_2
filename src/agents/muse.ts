import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { childEnv } from "../integrations/video/env.js";
import type { Agent, AgentResponse, SendOptions, TaskContext } from "../types.js";
import { formatContext } from "./context.js";

/**
 * Drives the Muse-Chat-MCP server (github.com/duclm1x1/Muse-Chat-MCP) over
 * stdio. That server automates a locally logged-in Chrome session, so this
 * only works on a machine that has already logged in once to create its
 * .muse-profile session — via `npm run muse:login` here, not that repo's
 * own `npm run selftest` (which, despite what its README claims, never
 * actually waits for login: it launches, checks status once, and closes
 * immediately).
 *
 * Create ONE of these per process and reuse it: each instance spawns its own
 * muse-server.mjs, and two of those would fight over the same Chrome
 * profile. Muse-Chat-MCP has no streaming over MCP (only its HTTP shim
 * streams), so onChunk is never called — the dashboard shows elapsed time
 * instead.
 */
/**
 * Muse answered that it cannot make videos for this account (its region):
 * asking again on the same account gets the same answer, so nothing waits.
 */
export class MuseVideoBlocked extends Error {
  constructor(reply: string) {
    super(reply);
    this.name = "MuseVideoBlocked";
  }
}
// Measured 02/12/2026: "tính năng tạo video hiện không khả dụng cho tài khoản ở khu vực của bạn"; in a later turn "Video vẫn bị chặn".
// Read before any file is looked for, so only words that cannot be a description of a finished clip.
const VIDEO_BLOCKED = /video[^.\n]{0,80}(không khả dụng|bị chặn|isn['’]t available|not available|unavailable)|không tạo được video|khu vực của bạn|in your region/i;

export function createMuseAgent(opts: { serverPath: string; profileDir?: string; timeoutSec?: number }): PoolAccount {
  let clientPromise: Promise<Client> | null = null;
  // A previous dead client's close() in flight — Chrome's user-data-dir
  // carries a lock file, so spawning the next muse-server.mjs for the same
  // profile before the old one has actually exited gets rejected as "already
  // in use" and falls back to a throwaway (logged-out) profile instead of
  // erroring. getClient() below waits on this so the handoff is sequential.
  let closing: Promise<void> = Promise.resolve();

  function scheduleClose(pending: Promise<Client> | null): Promise<void> {
    if (!pending) return closing;
    // A hung close() must not block every later connect (they wait on `closing`).
    const next = pending.then((old) => Promise.race([old.close(), new Promise<void>((r) => setTimeout(r, 10_000).unref?.())])).catch(() => {});
    closing = closing.then(() => next);
    return closing;
  }

  function getClient(): Promise<Client> {
    if (!clientPromise) {
      clientPromise = closing
        .then(async () => {
          const transport = new StdioClientTransport({
            command: "node",
            args: [opts.serverPath],
            // MUSE_SHIM_PORT=0: muse-server.mjs otherwise also opens an
            // OpenAI-compatible HTTP shim on fixed port 8787, which this
            // orchestrator never uses — and with an account pool, every
            // server after the first failed to bind it and crashed, so all
            // but one account answered "Connection closed".
            env: museChildEnv({
              MUSE_SHIM_PORT: "0",
              ...(opts.profileDir ? { MUSE_PROFILE_DIR: opts.profileDir } : {}),
            }),
          });
          const c = new Client({ name: "ai-company-orchestrator", version: "0.1.0" });
          await c.connect(transport);
          return c;
        })
        .catch((err) => {
          clientPromise = null; // let the next call try to connect again
          throw err;
        });
    }
    return clientPromise;
  }

  return {
    role: "muse",
    label: opts.profileDir ? path.basename(opts.profileDir) : "default profile",
    /** Opens this account's browser if needed and asks muse.ai who is logged in. */
    async identity(): Promise<MuseIdentity> {
      const clientRef = getClient();
      try {
        const c = await clientRef;
        const res = await c.callTool({ name: "muse_status", arguments: { launch: true } }, undefined, { timeout: 120_000 });
        const raw = Array.isArray(res.content) ? res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n") : "";
        if (res.isError) throw new Error(toolError(raw));
        let parsed: any;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new Error(`muse_status did not answer with JSON: ${raw.slice(0, 200)}`);
        }
        return { loggedIn: Boolean(parsed.loggedIn), viewerId: parsed.viewerId ?? null };
      } catch (err) {
        // A broken status check leaves a dead or stuck browser cached: the next call must start a fresh one.
        if (clientPromise === clientRef) {
          clientPromise = null;
          scheduleClose(clientRef);
        }
        throw err;
      }
    },
    async close(): Promise<void> {
      const pending = clientPromise;
      clientPromise = null;
      await scheduleClose(pending);
    },
    async media(prompt: string, mopts: MuseMediaOptions): Promise<MuseMediaResult> {
      const clientRef = getClient();
      const c = await clientRef;
      const timeoutSec = mopts.timeoutSec ?? 900;
      const call = async (name: string, args: Record<string, unknown>, sec: number): Promise<any> => {
        const res = await c.callTool({ name, arguments: args }, undefined, { timeout: (sec + 60) * 1000, signal: mopts.signal });
        const raw = Array.isArray(res.content) ? res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n") : "";
        if (res.isError) throw new Error(toolError(raw));
        try {
          return JSON.parse(raw);
        } catch {
          throw new Error(`Muse-Chat-MCP ${name}: ${raw.slice(0, 300)}`);
        }
      };
      const began = Date.now();
      const left = () => Math.max(MEDIA_WAIT_MS, timeoutSec * 1000 - (Date.now() - began));
      // muse_chat only counts a message with text as the reply, so a reply that
      // is just the picture keeps it waiting to its timeout. Its wait is kept
      // short; when it runs out, the page is watched for the media instead.
      const chatSec = Math.min(timeoutSec, CHAT_WAIT_SEC);
      try {
        let chat = await call("muse_chat", { prompt, new_thread: true, files: mopts.files, timeout_sec: chatSec }, chatSec);
        const thread = String(chat.threadUrl ?? "");
        if (mopts.want === "video" && !chat.timedOut && VIDEO_BLOCKED.test(String(chat.reply ?? ""))) throw new MuseVideoBlocked(String(chat.reply).split("\n")[0].slice(0, 300));
        const marker: string | undefined = typeof chat.marker === "string" ? chat.marker : undefined;
        let files = await collectMedia(call, prompt, thread, mopts.dir, mopts.signal, { totalMs: chat.timedOut ? left() : MEDIA_WAIT_MS, want: mopts.want, wantMs: left(), marker });
        if (!files.length && !chat.timedOut && Date.now() - began < timeoutSec * 500) {
          // Muse sometimes asks to confirm before generating: confirm once (not when most of the wait is already spent).
          chat = await call("muse_chat", { prompt: "Đồng ý. Tạo ngay đúng như mô tả trên, không cần hỏi thêm.", timeout_sec: chatSec }, chatSec);
          if (mopts.want === "video" && !chat.timedOut && VIDEO_BLOCKED.test(String(chat.reply ?? ""))) throw new MuseVideoBlocked(String(chat.reply).split("\n")[0].slice(0, 300));
          files = await collectMedia(call, prompt, thread, mopts.dir, mopts.signal, { totalMs: chat.timedOut ? left() : MEDIA_WAIT_MS, want: mopts.want, wantMs: left(), marker });
        }
        if (!files.length && chat.timedOut) throw new Error(`Muse chưa tạo xong sau ${Math.round((Date.now() - began) / 1000)} giây.`);
        const reply = String(chat.reply ?? "");
        if (!files.length) throw new Error(`Muse không trả về ảnh/video. Muse trả lời: ${reply.slice(0, 300) || "(trống)"}`);
        return { reply, files, threadUrl: thread };
      } catch (err) {
        if (clientPromise === clientRef && !(err instanceof MuseVideoBlocked)) {
          clientPromise = null;
          scheduleClose(clientRef);
        }
        throw err;
      }
    },
    async send(prompt: string, context: TaskContext, sendOpts?: SendOptions): Promise<AgentResponse> {
      const clientRef = getClient();
      const c = await clientRef;
      const timeoutSec = opts.timeoutSec ?? 300;
      let result: Awaited<ReturnType<Client["callTool"]>>;
      try {
        result = await c.callTool(
          {
            name: "muse_chat",
            arguments: {
              prompt: `${prompt}\n\n${formatContext(context)}`,
              timeout_sec: timeoutSec,
            },
          },
          undefined,
          // The MCP client's own request timeout is separate from muse_chat's
          // timeout_sec argument above — give it extra headroom so a long
          // reply (Muse typing a real answer in the browser) isn't cut off
          // first by the transport layer.
          { timeout: (timeoutSec + 60) * 1000, signal: sendOpts?.signal },
        );
      } catch (err) {
        // The connection can die mid-session (muse-server.mjs's child
        // process crashing, its browser session dropping, ...) — if we kept
        // the now-dead client cached, every later call (including the CEO's
        // own "Retry") would reuse the same broken connection and fail
        // identically forever instead of reconnecting. Only drop it if it's
        // still the same client this call started with (another concurrent
        // failure may already have replaced it).
        if (clientPromise === clientRef) {
          clientPromise = null;
          scheduleClose(clientRef);
        }
        throw err;
      }
      const rawText = Array.isArray(result.content)
        ? result.content
            .filter((b: any) => b.type === "text")
            .map((b: any) => b.text)
            .join("\n")
        : "";
      if (result.isError) {
        // The browser is stuck (e.g. the composer never became clickable): a
        // fresh server and browser on the next call is what clears it.
        if (clientPromise === clientRef) {
          clientPromise = null;
          scheduleClose(clientRef);
        }
        throw new Error(toolError(rawText));
      }
      // muse-server.mjs wraps muse_chat's whole result object
      // ({ reply, messages, threadUrl, ... }) as one JSON-stringified text
      // block, so the actual chat reply is nested inside it — unwrap it,
      // falling back to the raw text if it isn't JSON shaped that way.
      let parsed: any;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // Not JSON (e.g. an error string) — use rawText as-is.
      }
      // Text that is not the {reply, replyFormat} object cannot be shown to be Markdown, so it is never used as code.
      if (!parsed || typeof parsed.reply !== "string") {
        throw new Error(`Muse-Chat-MCP did not return a {reply, replyFormat} object — refusing to use its raw text as code: ${rawText.slice(0, 200)}`);
      }
      try {
        return { role: "muse", content: museReplyOrThrow(parsed, timeoutSec) };
      } catch (err) {
        // A timed-out chat leaves the browser mid-reply: reconnect fresh next time instead of reusing it.
        if (parsed.timedOut && clientPromise === clientRef) {
          clientPromise = null;
          scheduleClose(clientRef);
        }
        throw err;
      }
    },
  };
}

/**
 * The reply text, only if it is the Markdown Muse wrote. Text read off the
 * rendered chat page ("rendered-text", or an older Muse-Chat-MCP that
 * doesn't say) has already lost `#` comments, indentation and `__names__`,
 * and writing it to disk as code is how projects got corrupted — so that is
 * an error, never a reply. A timed-out reply is cut off mid-file, so it is
 * one too.
 */
export function museReplyOrThrow(parsed: { reply: string; replyFormat?: string; timedOut?: boolean; error?: string }, timeoutSec: number): string {
  if (parsed.timedOut) {
    throw new Error(`Muse did not finish replying within ${timeoutSec}s (MUSE_TIMEOUT_SEC) — the partial reply was discarded.`);
  }
  if (!parsed.reply.trim() && parsed.error) throw new Error(`Muse reported an error: ${parsed.error}`);
  if (parsed.replyFormat !== "markdown-copy" && parsed.replyFormat !== "markdown-dom") {
    throw new Error(
      parsed.replyFormat
        ? `Muse-Chat-MCP could only read the reply as rendered page text (${parsed.replyFormat}), not as Markdown — refusing to use it as code.`
        : "Muse-Chat-MCP did not say how it read the reply (no replyFormat) — it is an older version that returns rendered page text, which corrupts code. Update it to the branch that reads replies as Markdown.",
    );
  }
  return parsed.reply;
}

/**
 * Pools several Muse agents — typically one createMuseAgent per logged-in
 * account (each its own Chrome profile, created via `npm run muse:login`
 * with a distinct MUSE_PROFILE_DIR) — so up to `pool.length` chats run at
 * once, one per account, instead of the single-browser "always one at a
 * time" limit of a lone createMuseAgent. Pairs with Company's
 * `museConcurrency` setting, which should match the pool size so the
 * scheduler actually lets that many calls through.
 */
/** What a pooled Muse account is: logged in or not, and which Muse user (viewer) it is. */
export interface MuseIdentity {
  loggedIn: boolean;
  viewerId?: string | null;
}

export interface MuseMediaOptions {
  /** Absolute paths of images/videos to attach (image → video). */
  files?: string[];
  /** Where the generated files are saved. */
  dir: string;
  timeoutSec?: number;
  signal?: AbortSignal;
  /** Keep watching until a file of this kind is there, not just any media. */
  want?: "image" | "video";
}

export interface MuseMediaFile {
  path: string;
  kind: "image" | "video";
  ext: string;
  bytes: number;
}

export interface MuseMediaResult {
  reply: string;
  files: MuseMediaFile[];
  threadUrl: string;
}

/** Asks Muse to generate images or video in a new chat and downloads what its reply carries. */
export type MuseMedia = (prompt: string, opts: MuseMediaOptions) => Promise<MuseMediaResult>;

/** `parallel`: how many media requests can usefully run at once (the pool's account count). */
/** `parallel`: accounts that work at once; `clipParallel`: how many of them make clips. */
export type MuseAgent = Agent & { media?: MuseMedia; parallel?: number; clipParallel?: number };

export type PoolAccount = MuseAgent & { identity?: () => Promise<MuseIdentity>; label?: string };

/**
 * A Muse-Chat-MCP tool error ("Muse error: …" with Playwright's call log)
 * as one readable line. Before this was checked, the error text came back
 * as if it were Muse's reply.
 */
export function toolError(raw: string): string {
  const text = raw.replace(/\u001b\[\d+m/g, "").trim();
  const first = text.split("\n")[0] || "lỗi không rõ";
  const why = /element is not stable/.test(text)
    ? " (ô nhập tin nhắn của Muse không ổn định — trang Muse chưa tải xong hoặc bị treo)"
    : /intercepts pointer events/.test(text)
      ? " (có hộp thoại che ô nhập tin nhắn của Muse)"
      : "";
  return `${first.startsWith("Muse error") ? first : `Muse error: ${first}`}${why}`.slice(0, 400);
}

/** What the bytes are: blob: downloads often come without a content type. */
export function sniffMedia(head: Buffer): { kind: "image" | "video"; ext: string } | undefined {
  if (head.length < 12) return undefined;
  if (head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WEBP") return { kind: "image", ext: "webp" };
  if (head[0] === 0x89 && head.toString("ascii", 1, 4) === "PNG") return { kind: "image", ext: "png" };
  if (head[0] === 0xff && head[1] === 0xd8) return { kind: "image", ext: "jpg" };
  if (head.toString("ascii", 4, 8) === "ftyp") return { kind: "video", ext: "mp4" };
  return undefined;
}

// A finished clip is ~11 MB that the page fetches before it shows a <video>: through a slow proxy
// (100–300 KB/s measured) that alone is 40–115 s, on top of a page that takes a minute to load.
const MEDIA_WAIT_MS = 240_000;
const CHAT_WAIT_SEC = 180;
const MEDIA_POLL_MS = 3_000;
const MEDIA_RETRY_MS = 20_000;
const OBVIOUS_IMAGE_URL = /\.(?:webp|png|jpe?g|gif)(?:[?#]|$)/i;
const squash = (t: string) => t.replace(/\s+/g, " ").trim();

function abortError(): Error {
  const err = new Error("stopped by the CEO");
  err.name = "AbortError";
  return err;
}

/**
 * The media Muse attached after `prompt`. Muse keeps one conversation per
 * account (new_thread does not start another), so the thread also holds
 * earlier requests' pictures: only assistant messages after the last user
 * message carrying this prompt count. The reply text arrives before its
 * pictures, so the page is read again until they show up. The live page
 * only ever shows a small preview of a new picture (498×885 for 1152×2048);
 * the full one is there after a reload, again some seconds late. Attachments
 * we sent and small icons are dropped.
 *
 * A clip shows up first as a picture while Muse is still making it, so with
 * `want` the page is reloaded and read again until that kind is there, up to
 * `wantMs`.
 */
export async function collectMedia(
  call: (name: string, args: Record<string, unknown>, sec: number) => Promise<any>,
  prompt: string,
  thread: string,
  dir: string,
  signal?: AbortSignal,
  wait: { totalMs?: number; pollMs?: number; want?: "image" | "video"; wantMs?: number; retryMs?: number; marker?: string } = {},
): Promise<MuseMediaFile[]> {
  const { open, unlink } = await import("node:fs/promises");
  const head = squash(prompt).slice(0, 120);
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      const t = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(t);
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  const ownMedia = async () => {
    const chat = await call("muse_read_chat", { max: 60 }, 120);
    const msgs: { role?: string; text?: string; media?: string[] }[] = Array.isArray(chat?.messages) ? chat.messages : [];
    let at = -1;
    // The bridge's own tag on the message is exact. The prompt's first words are not: every clip request
    // opens with the same fixed sentence, so they only tell "the last such request" — another clip's, when ours never arrived.
    const mine = (m: { role?: string; text?: string }) => m.role === "user" && (wait.marker ? (m.text ?? "").includes(wait.marker) : squash(m.text ?? "").startsWith(head));
    msgs.forEach((m, i) => {
      if (mine(m)) at = i;
    });
    return new Set(at === -1 ? [] : msgs.slice(at + 1).filter((m) => m.role === "assistant").flatMap((m) => m.media ?? []));
  };
  const until = async (enough: (n: number) => boolean) => {
    const deadline = Date.now() + (wait.totalMs ?? MEDIA_WAIT_MS);
    for (;;) {
      const found = await ownMedia();
      if (enough(found.size) || Date.now() >= deadline || signal?.aborted) return found;
      await sleep(wait.pollMs ?? MEDIA_POLL_MS);
    }
  };
  // Track URLs and filenames already inspected and confirmed not to match `wait.want`
  // so subsequent poll passes skip re-downloading the whole thread when nothing new appeared.
  const checkedNonMatchUrls = new Set<string>();
  const seenOnPage = new Set<string>();
  const seenFileNames = new Set<string>();
  const download = async (ours: Set<string>) => {
    const res = await call("muse_media", { download: true, dir }, 300);
    const urls: string[] = Array.isArray(res?.urls) ? res.urls : [];
    const saved: { file?: string; bytes?: number }[] = res?.downloads?.saved ?? [];
    const out: MuseMediaFile[] = [];
    // saved[i] is the download of urls[i].
    for (const [i, s] of saved.entries()) {
      if (!s.file) continue;
      const url = urls[i];
      if (!url || !ours.has(url)) {
        await unlink(s.file).catch(() => {});
        continue;
      }
      const base = path.basename(s.file);
      if (wait.want && seenFileNames.has(base)) {
        await unlink(s.file).catch(() => {});
        continue;
      }
      // Only the first bytes decide the type: never read a whole video into memory for them.
      const hdr = await open(s.file, "r").then(
        async (fh) => {
          try {
            const buf = Buffer.alloc(16);
            const { bytesRead } = await fh.read(buf, 0, 16, 0);
            return buf.subarray(0, bytesRead);
          } finally {
            await fh.close();
          }
        },
        () => Buffer.alloc(0),
      );
      const type = sniffMedia(hdr);
      if (type && (s.bytes ?? 0) > 10_000) {
        if (wait.want && type.kind !== wait.want) {
          if (url.startsWith("blob:")) seenOnPage.add(url);
          else checkedNonMatchUrls.add(url);
          seenFileNames.add(base);
        }
        out.push({ path: s.file, bytes: s.bytes ?? 0, ...type });
      } else {
        await unlink(s.file).catch(() => {});
      }
    }
    return out;
  };
  const previews = await until((n) => n > 0);
  // Stop is not "Muse made nothing": the caller must not count it as a failure of this account.
  if (signal?.aborted) throw abortError();
  if (!previews.size) return [];
  const wantBy = Date.now() + (wait.wantMs ?? 0);
  for (let pass = 0; ; pass++) {
    // A reloaded page shows a clip's poster some seconds before the clip itself: every other pass reads the
    // page as it stands instead of reloading, or each look would come just too early again.
    if (pass % 2 === 0) {
      await call("muse_open_chat", { target: thread || "https://muse.ai/" }, 120);
      seenOnPage.clear();
    }
    const ours = pass % 2 === 0 ? await until((n) => n >= previews.size) : await ownMedia();
    const hasCandidate = [...ours].some((u) => {
      if (checkedNonMatchUrls.has(u) || seenOnPage.has(u)) return false;
      if (wait.want === "video" && !u.startsWith("blob:") && OBVIOUS_IMAGE_URL.test(u)) return false;
      return true;
    });
    const out = hasCandidate ? await download(ours) : [];
    if (signal?.aborted) {
      await Promise.all(out.map((f) => unlink(f.path).catch(() => {})));
      throw abortError();
    }
    if (!wait.want || out.some((f) => f.kind === wait.want) || Date.now() >= wantBy) return out;
    await Promise.all(out.map((f) => unlink(f.path).catch(() => {})));
    await sleep(wait.retryMs ?? MEDIA_RETRY_MS);
  }
}

export function createMusePoolAgent(pool: PoolAccount[], opts: { cooldownMs?: number; now?: () => number; warn?: (msg: string) => void; noVideo?: number[] } = {}): MuseAgent {
  if (pool.length === 0) throw new Error("createMusePoolAgent requires at least one agent");
  const cooldownMs = opts.cooldownMs ?? 10 * 60_000;
  const now = opts.now ?? Date.now;
  const warn = opts.warn ?? ((m: string) => console.warn(m));
  // An account whose last call failed (stuck chat, dead session) is passed
  // over while another is free — otherwise the retry lands on the same
  // stuck account every time, since the first idle one is always picked.
  const failedAt = new Map<number, number>();
  const cooling = (i: number) => (failedAt.get(i) ?? -Infinity) > now() - cooldownMs;

  // Two browser profiles logged in to the same Muse user share one chat
  // thread: running them at once mixes the two tasks' conversations. So
  // profiles are grouped by viewer and only one per viewer runs at a time;
  // a profile that isn't logged in is left out.
  const viewerOf = new Map<number, string>();
  const excluded = new Set<number>();
  // Only the accounts a request may use are checked, so a browser nobody needs is never opened.
  const probes = new Map<string, Promise<void>>();
  const probe = (ids: number[] = pool.map((_, i) => i)) => {
    const key = ids.join(",");
    if (!probes.has(key)) probes.set(key, check(ids));
    return probes.get(key)!;
  };
  const checked = new Set<number>();
  let checking: Promise<void> = Promise.resolve();
  const check = (ids: number[]) =>
    (checking = checking.then(async () => {
      for (const i of ids) {
        if (checked.has(i)) continue;
        checked.add(i);
        const name = pool[i].label ?? `account ${i + 1}`;
        try {
          const id = await pool[i].identity?.();
          if (id && !id.loggedIn) {
            excluded.add(i);
            warn(`Muse ${name} is not logged in — left out of the pool (log it in with npm run muse:login).`);
          } else {
            viewerOf.set(i, id?.viewerId ? String(id.viewerId) : `#${i}`);
          }
        } catch (err) {
          viewerOf.set(i, `#${i}`);
          warn(`Muse ${name}: could not check its login (${(err as Error).message.slice(0, 120)}) — kept, treated as its own account.`);
        }
      }
      const byViewer = new Map<string, number[]>();
      for (const [i, v] of viewerOf) byViewer.set(v, [...(byViewer.get(v) ?? []), i]);
      for (const ids of byViewer.values()) {
        if (ids.length > 1) {
          warn(`Muse ${ids.map((i) => pool[i].label ?? `account ${i + 1}`).join(" and ")} are the same Muse user — they will never run at the same time.`);
        }
      }
    }));

  const busy = new Set<number>();
  const busyViewers = new Set<string>();
  const waiters: (() => void)[] = [];

  // Accounts Muse refuses videos to whatever the network (opts.noVideo, by pool index): never asked for a clip.
  // Ignored when it would leave no account for clips.
  const listed = new Set((opts.noVideo ?? []).filter((i) => i >= 0 && i < pool.length));
  const neverVideo = listed.size < pool.length ? listed : new Set<number>();
  // Accounts that answered "no video for your region": passed over for clips for a while, still used for everything else.
  const noVideoAt = new Map<number, number>();
  const noVideo = { has: (i: number) => (noVideoAt.get(i) ?? -Infinity) > now() - 30 * 60_000, add: (i: number) => void noVideoAt.set(i, now()), clear: () => noVideoAt.clear() };

  function tryTake(usable?: (i: number) => boolean): number | undefined {
    const allowed = pool.map((_, i) => i).filter((i) => usable?.(i) ?? true);
    // Every allowed account is logged out: use them anyway so the real error surfaces — for this request only, never by
    // forgetting the exclusion (another request with different accounts still needs it).
    const live = allowed.filter((i) => !excluded.has(i));
    const free = (live.length ? live : allowed).filter((i) => !busy.has(i) && !busyViewers.has(viewerOf.get(i) ?? `#${i}`));
    if (!free.length) return undefined;
    const pick = free.find((i) => !cooling(i)) ?? free[0];
    busy.add(pick);
    busyViewers.add(viewerOf.get(pick) ?? `#${pick}`);
    return pick;
  }
  async function acquire(usable?: (i: number) => boolean, signal?: AbortSignal): Promise<number> {
    if (signal?.aborted) throw abortError();
    const waitProbe = probe(pool.map((_, i) => i).filter((i) => usable?.(i) ?? true));
    if (signal) {
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(abortError());
        const onAbort = () => reject(abortError());
        signal.addEventListener("abort", onAbort, { once: true });
        waitProbe.then(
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
      await waitProbe;
    }
    for (;;) {
      if (signal?.aborted) throw abortError();
      const i = tryTake(usable);
      if (i !== undefined) return i;
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(abortError());
        const onAbort = () => {
          const idx = waiters.indexOf(wake);
          if (idx !== -1) waiters.splice(idx, 1);
          reject(abortError());
        };
        const wake = () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        };
        waiters.push(wake);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
  }
  function wakeWaiters(): void {
    for (const wake of waiters.splice(0)) wake();
  }
  function release(index: number): void {
    busy.delete(index);
    busyViewers.delete(viewerOf.get(index) ?? `#${index}`);
    wakeWaiters();
  }

  async function onAccount<T>(run: (account: PoolAccount) => Promise<T>, usable?: (i: number) => boolean, signal?: AbortSignal): Promise<T> {
    const index = await acquire(usable, signal);
    try {
      const res = await run(pool[index]);
      failedAt.delete(index);
      return res;
    } catch (err) {
      if (err instanceof MuseVideoBlocked) {
        noVideo.add(index);
        warn(`Muse ${pool[index].label ?? `account ${index + 1}`}: ${err.message}`);
      } else if ((err as Error).name !== "AbortError") failedAt.set(index, now());
      throw err;
    } finally {
      release(index);
    }
  }

  // With accounts set aside as unable to make videos, a video's work is split: those hold its script discussion
  // (send with talkOnly), the others make pictures and clips — each request opens only the browsers of its own side.
  // Other chat (the company's code) may use any account.
  const talks = (i: number) => !neverVideo.size || neverVideo.has(i);
  const makes = (i: number) => !neverVideo.has(i);

  /** A clip goes to the next account when one says it can't make videos; when none can, that answer is thrown — and all are asked afresh next time. */
  async function media(prompt: string, mopts: MuseMediaOptions): Promise<MuseMediaResult> {
    if (mopts.want !== "video") return onAccount((a) => a.media!(prompt, mopts), makes, mopts.signal);
    for (;;) {
      // Every account was recently told "no video": ask them afresh instead of waiting for one that will never be picked.
      if (pool.every((_, i) => neverVideo.has(i) || noVideo.has(i))) noVideo.clear();
      try {
        return await onAccount((a) => a.media!(prompt, mopts), (i) => !neverVideo.has(i) && !noVideo.has(i), mopts.signal);
      } catch (err) {
        if (!(err instanceof MuseVideoBlocked)) throw err;
        if (pool.every((_, i) => excluded.has(i) || neverVideo.has(i) || noVideo.has(i))) {
          noVideo.clear();
          // Callers parked in acquire() were skipped over while every account looked blocked; they must look again now.
          wakeWaiters();
          throw err;
        }
      }
    }
  }

  return {
    role: "muse",
    send: (prompt: string, context: TaskContext, sendOpts?: SendOptions) => onAccount((a) => a.send(prompt, context, sendOpts), sendOpts?.talkOnly ? talks : undefined, sendOpts?.signal),
    ...(pool.every((a) => a.media) ? { media, parallel: pool.length - neverVideo.size, clipParallel: pool.length - neverVideo.size } : {}),
    async close(): Promise<void> {
      await Promise.all(pool.map((account) => account.close?.()));
    },
  };
}

function museChildEnv(extra: Record<string, string>): Record<string, string> {
  const raw = childEnv(extra, { keep: ["MUSE_PROXY", "MUSE_PROXY_USER", "MUSE_PROXY_PASS"] });
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) env[k] = v;
  }
  return env;
}
