import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../store/atomicWrite.js";
import { childEnv } from "../integrations/video/env.js";
import { runCli } from "./claude-cli.js";

/** A one-shot turn on another model of the plan, and files (e.g. frames) the agent opens from its folder. */
export interface AskExtra {
  model?: string;
  /** Copied into an empty folder of their own that the turn runs in; listed in the prompt by file name. */
  files?: string[];
}

/** The strong Gemini model, reached some other way than the API key pool. */
export interface StrongGemini {
  readonly model: string;
  /** `session`: calls with the same key continue one conversation (e.g. one per video); none = a fresh one, deleted after. */
  ask(prompt: string, signal?: AbortSignal, session?: string, extra?: AskExtra): Promise<{ text: string }>;
  /** Deletes a session's conversation (the video is done). */
  end(session: string): Promise<void>;
  /** The block Google put on the account, while every call fails with it (see AntigravityBlocked). */
  blocked?(): AntigravityBlocked | undefined;
  /** The CEO says the account is verified: calls try agy again. */
  unblock?(): void;
}

/** `agy` has no Google sign-in left: only the CEO can fix it (run `agy`, sign in). The message is shown on the dashboard. */
export class AntigravitySignedOut extends Error {
  constructor() {
    super("Antigravity (agy) đã mất đăng nhập Google — mở Terminal, chạy `agy`, đăng nhập lại rồi bấm Chạy lại");
    this.name = "AntigravitySignedOut";
  }
}

/** agy's model quota is used up. `resetInMs`: what agy says is left until it resets ("resets in 2h14m"), when it says so. */
export class AntigravityQuotaExhausted extends Error {
  constructor(
    detail: string,
    readonly resetInMs?: number,
  ) {
    super(`Antigravity (agy) đã hết hạn mức: ${detail}`);
    this.name = "AntigravityQuotaExhausted";
  }
}

/**
 * Google stopped the account from using Antigravity until it is verified
 * ("Verify your account to continue", "not eligible for Antigravity"). Only
 * the CEO can lift it in a browser, so every agy call stops (no light-model
 * answer) until they say so with a rerun. `verifyUrl`: the link agy printed, whole.
 */
export class AntigravityBlocked extends Error {
  constructor(readonly verifyUrl?: string) {
    super(
      "Google đã chặn tài khoản của Antigravity (agy): cần xác minh tài khoản. Mọi lượt agy đã dừng, không chạy model Gemini nhẹ thay.\n" +
        "Cách xử lý:\n" +
        "1. Mở Terminal, chạy `agy -p hi` để lấy link xác minh đầy đủ (link trên dashboard có thể đã cũ).\n" +
        "2. Mở link bằng cửa sổ ẩn danh, đăng nhập đúng tài khoản Google mà agy dùng, làm các bước Google yêu cầu (số điện thoại, ngày sinh).\n" +
        "3. Chạy lại `agy -p hi` tới khi nó trả lời bình thường.\n" +
        "4. Bấm Chạy lại trên dashboard.\n" +
        "Vẫn báo \"not eligible\": kiểm gói Google AI Pro còn hạn, tắt VPN/proxy, hoặc đăng nhập agy bằng tài khoản Google cá nhân khác." +
        (verifyUrl ? `\nLink agy đưa: ${verifyUrl}` : ""),
    );
    this.name = "AntigravityBlocked";
  }
}

/** A stop only the CEO can fix (sign-in lost, account blocked): the video stops instead of going on without agy. */
export function agyNeedsCeo(err: unknown): boolean {
  const name = (err as Error | undefined)?.name;
  return name === "AntigravitySignedOut" || name === "AntigravityBlocked";
}

/** Reads Google's block on the account out of a failed call's output; undefined for any other failure. */
export function agyBlockedFailure(text: string): { verifyUrl?: string } | undefined {
  if (!/Verify your account|not eligible for Antigravity|Eligibility check failed|Verification Required/i.test(text)) return undefined;
  const url = text.match(/https:\/\/accounts\.google\.com\/\S+/)?.[0];
  return url ? { verifyUrl: url } : {};
}

const UNIT_MS: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

/**
 * Reads a quota-exhausted failure out of agy's output: undefined for any other
 * failure; otherwise the time left until the reset, when the text names one
 * ("resets in 2h14m", "reset sau 3h 5m"). Nothing else about the quota is read.
 */
export function agyQuotaFailure(text: string): { resetInMs?: number } | undefined {
  // A bare "429" is not enough: it shows up in ports, ids and file contents the agent quotes.
  if (!/RESOURCE_EXHAUSTED|quota|rate.?limit|(?:status|code|http|error)\D{0,20}\b429\b|\b429\b\D{0,20}(?:too many|exhaust)|out of credits|resets?\s+(?:in|sau)\b/i.test(text)) return undefined;
  const m = text.match(/resets?\s+(?:in|sau)\s+((?:\d+\s*[dhms][a-z]*[\s,]*)+)/i);
  if (!m) return {};
  let ms = 0;
  // [a-z]* rather than \w*: in "2h14m" the unit "h" must not swallow the "14".
  for (const [, n, unit] of m[1].matchAll(/(\d+)\s*([dhms])[a-z]*/gi)) ms += Number(n) * UNIT_MS[unit.toLowerCase()];
  return ms > 0 ? { resetInMs: ms } : {};
}

// At the start of a line: the JSON result is one line starting with "{", so a reply that quotes these words does not match.
const SIGNED_OUT = /^\s*Authentication required\. Please visit/m;
/** After a sign-out is seen, calls fail at once for this long instead of each starting an OAuth prompt that nobody answers. */
const SIGNED_OUT_HOLD_MS = 60_000;
/** agy renews its token when under ~5 minutes are left (seen: kept at 7.5, renewed at 3.9); calls go one at a time from here on. */
const RENEW_MARGIN_MS = 6 * 60_000;
/** A prompt this long goes in a file the agent reads: one argv entry that big hits E2BIG (and shows in `ps`). */
const ARGV_PROMPT_LIMIT = 100_000;

/** The latest token expiry agy's log tells of (the one loaded, or the new one after a renewal), in ms. */
export function tokenExpiry(log: string): number | undefined {
  let latest: number | undefined;
  for (const m of log.matchAll(/expiry=(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.\d+)?\s*(Z|UTC|([+-]\d\d):?(\d\d))/g)) {
    const tz = m[3] === "Z" || m[3] === "UTC" ? "Z" : `${m[4]}:${m[5]}`;
    const t = Date.parse(`${m[1]}T${m[2]}${tz}`);
    if (Number.isFinite(t) && (latest === undefined || t > latest)) latest = t;
  }
  return latest;
}

function abortError(): Error {
  const err = new Error("stopped by the CEO");
  err.name = "AbortError";
  return err;
}

interface PrintResult {
  conversation_id?: string;
  status?: string;
  response?: string;
  /** For a continued conversation these are totals over all its turns, not this turn's. Input is the new part (the cached part is separate); output includes the thinking. */
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_tokens?: number; thinking_tokens?: number };
}

interface Totals {
  input: number;
  output: number;
  cache: number;
  thinking?: number;
}

export interface SessionState extends Totals {
  conversationId: string;
  /** Prompt size of the last turn (new + cached input): what the next turn starts from. */
  contextTokens: number;
  lastUsedAt: number;
  compactions: number;
}

const ZERO: Totals = { input: 0, output: 0, cache: 0, thinking: 0 };

function totalsOf(r: PrintResult): Totals {
  return { input: r.usage?.input_tokens ?? 0, output: r.usage?.output_tokens ?? 0, cache: r.usage?.cache_read_tokens ?? 0, thinking: r.usage?.thinking_tokens ?? 0 };
}

/**
 * Runs the strong model through the Antigravity CLI (`agy -p`), which uses
 * the Google account's plan instead of an API key. Every call runs in an
 * empty folder with no auto-approved tools, so the agent can only answer.
 * A call without a session is a fresh conversation, deleted afterwards
 * (each is ~0.5 MB). A session keeps one conversation across calls; once the
 * last turn's prompt passes `compactTokens`, `/compact` runs before the next.
 *
 * `agy` gives no error when it cannot serve the requested model, so its log
 * must show the model being sent to the backend, or the call counts as failed.
 * Measured: ~10–12k input tokens of fixed agent overhead per call, mostly
 * cached; `--mode plan` only prepends "/plan" and makes a one-word answer 5× slower.
 */
export function createAntigravityRunner(opts: {
  bin: string;
  model: string;
  workDir: string;
  timeoutSec: number;
  concurrency: number;
  compactTokens?: number;
  sessionIdleHours?: number;
  log?: (text: string) => void;
  /** Called once each time Google's block is first seen. */
  onBlocked?: (err: AntigravityBlocked) => void;
}): StrongGemini {
  const compactTokens = opts.compactTokens ?? 40_000;
  const idleMs = (opts.sessionIdleHours ?? 48) * 3_600_000;
  const log = opts.log ?? ((t: string) => console.warn(t));
  const sessionsFile = path.join(opts.workDir, "sessions.json");

  // A crash mid-call leaves its log, prompt file or files folder behind; nothing else ever removes them.
  void readdir(opts.workDir)
    .then((names) => Promise.all(names.filter((n) => /^(?:agy-.+\.log|prompt-.+\.md|files-.+)$/.test(n)).map((n) => rm(path.join(opts.workDir, n), { recursive: true, force: true }))))
    .catch(() => undefined);

  let running = 0;
  const waiting: { resolve: () => void }[] = [];
  const acquire = (signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(abortError());
      if (running < opts.concurrency) {
        running++;
        resolve();
        return;
      }
      const onAbort = () => {
        const idx = waiting.indexOf(entry);
        if (idx !== -1) waiting.splice(idx, 1);
        reject(abortError());
      };
      const entry = {
        resolve: () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        },
      };
      waiting.push(entry);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  const release = () => {
    const next = waiting.shift();
    if (next) next.resolve();
    else running--;
  };

  // One call at a time per session, whatever the concurrency: two turns can't share a conversation.
  const chains = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    chains.set(key, tail);
    // Without this, every session key ever used stays in the map for the life of the server.
    void tail.then(() => {
      if (chains.get(key) === tail) chains.delete(key);
    });
    return run;
  };

  let sessions: Record<string, SessionState> | undefined;
  let loadPromise: Promise<Record<string, SessionState>> | undefined;
  const load = async () => {
    if (sessions) return sessions;
    loadPromise ??= readFile(sessionsFile, "utf8")
      .then((raw) => (sessions = JSON.parse(raw) as Record<string, SessionState>))
      .catch(() => (sessions = {}));
    return loadPromise;
  };
  let saveChain: Promise<unknown> = Promise.resolve();
  const save = () => {
    const next = saveChain.then(() =>
      mkdir(opts.workDir, { recursive: true }).then(() =>
        writeFileAtomic(sessionsFile, JSON.stringify(sessions ?? {}, null, 2)),
      ),
    );
    saveChain = next.catch(() => undefined);
    return next;
  };

  /**
   * Several agy processes that start while the token is about to expire each
   * renew it, and the sign-in was lost that way (03/12/2026: five `/usage`
   * readings in one second, the next call found no token). So while the
   * expiry is unknown or near, processes start one after another; each holds
   * the line until its log tells an expiry that is far enough away.
   */
  let expiry: number | undefined;
  /** agy's log stopped telling the expiry (another version): no line to hold, calls run as before. */
  let blind = false;
  let signedOutAt = 0;
  let blocked: AntigravityBlocked | undefined;
  /** The processes running now, stopped when the account turns out blocked. */
  const live = new Set<AbortController>();
  const block = (err: AntigravityBlocked) => {
    if (blocked) return;
    blocked = err;
    log(`Antigravity: Google blocked the account (verification required); every agy call stops until the CEO reruns.`);
    for (const c of live) c.abort();
    opts.onBlocked?.(err);
  };
  let line: Promise<unknown> = Promise.resolve();
  const settled = () => blind || (expiry !== undefined && Date.now() < expiry - RENEW_MARGIN_MS);
  const learn = async (logFile: string) => {
    const t = tokenExpiry(await readFile(logFile, "utf8").catch(() => ""));
    if (t !== undefined) expiry = t;
    return t !== undefined;
  };

  async function spawnAgy(args: string[], timeoutSec: number, signal?: AbortSignal, cwd = opts.workDir) {
    if (blocked) throw blocked;
    const stop = new AbortController();
    live.add(stop);
    const onAbort = () => stop.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    let signedOut = false;
    const makeWatch = () => {
      let tail = "";
      let midLine = false;
      return (chunk: string) => {
        if (signedOut) return;
        tail += chunk;
        if (tail.length > 4096) {
          const nl = tail.indexOf("\n", tail.length - 4096);
          if (nl !== -1) {
            tail = tail.slice(nl + 1);
            midLine = false;
          } else {
            tail = tail.slice(-512);
            midLine = true;
          }
        }
        const check = midLine ? (tail.includes("\n") ? tail.slice(tail.indexOf("\n") + 1) : "") : tail;
        if (check && SIGNED_OUT.test(check)) {
          signedOut = true;
          stop.abort();
        }
      };
    };
    try {
      const proc = await runCli(opts.bin, args, "", cwd, timeoutSec * 1000, makeWatch(), stop.signal, "agy", " — set ANTIGRAVITY_CLI to the absolute path of agy", makeWatch(), childEnv());
      if (SIGNED_OUT.test(proc.stdout) || SIGNED_OUT.test(proc.stderr)) signedOut = true;
      if (!signedOut) return proc;
    } catch (err) {
      if (blocked && !signal?.aborted) throw blocked;
      if (!signedOut || signal?.aborted) throw err;
    } finally {
      live.delete(stop);
      signal?.removeEventListener("abort", onAbort);
    }
    signedOutAt = Date.now();
    expiry = undefined;
    throw new AntigravitySignedOut();
  }

  /** `logFile`: where this process writes its log, when it has one to learn the expiry from. */
  async function run(args: string[], timeoutSec: number, signal?: AbortSignal, cwd = opts.workDir, logFile?: string) {
    if (signal?.aborted) throw abortError();
    if (blocked) throw blocked;
    if (Date.now() - signedOutAt < SIGNED_OUT_HOLD_MS) throw new AntigravitySignedOut();
    if (settled()) return spawnAgy(args, timeoutSec, signal, cwd);
    let free!: () => void;
    const before = line;
    line = new Promise<void>((r) => (free = r));
    let beforeDone = false;
    try {
      if (signal) {
        await new Promise<void>((resolve, reject) => {
          if (signal.aborted) return reject(abortError());
          const onAbort = () => reject(abortError());
          signal.addEventListener("abort", onAbort, { once: true });
          before.then(
            () => {
              signal.removeEventListener("abort", onAbort);
              beforeDone = true;
              resolve();
            },
            (err) => {
              signal.removeEventListener("abort", onAbort);
              beforeDone = true;
              reject(err);
            },
          );
        });
      } else {
        await before;
        beforeDone = true;
      }
      if (blocked) throw blocked;
      if (Date.now() - signedOutAt < SIGNED_OUT_HOLD_MS) throw new AntigravitySignedOut();
      if (settled() || !logFile) {
        free();
        return await spawnAgy(args, timeoutSec, signal, cwd);
      }
      const proc = spawnAgy(args, timeoutSec, signal, cwd);
      // The token is loaded (and renewed) in the first second or two; the rest of a long turn need not hold the others.
      let done = false;
      const ended = proc.then(() => undefined, () => undefined).then(() => void (done = true));
      while (!done && !((await learn(logFile)) && settled())) await Promise.race([ended, new Promise((r) => setTimeout(r, 250))]);
      free();
      const res = await proc;
      if (res.code === 0 && !(await learn(logFile)) && expiry === undefined && !blind) {
        blind = true;
        log("Antigravity: agy's log no longer tells the token expiry; calls are not lined up around a renewal.");
      }
      return res;
    } finally {
      if (beforeDone) free();
      else void before.finally(() => free());
    }
  }
  const clean = (conversationId: string) => run(["conversations", "clean", "-y", conversationId], 30).catch(() => undefined);

  /** One `agy -p` call; checks the status and (for a real turn) that the requested model served it. */
  async function call(prompt: string, conversationId: string | undefined, signal?: AbortSignal, command = false, model = opts.model, cwd = opts.workDir): Promise<PrintResult & { response: string }> {
    await mkdir(opts.workDir, { recursive: true });
    const logFile = path.join(opts.workDir, `agy-${randomUUID()}.log`);
    let promptFile: string | undefined;
    try {
      let promptArg = prompt;
      if (!command && Buffer.byteLength(prompt) > ARGV_PROMPT_LIMIT) {
        promptFile = path.join(cwd, `prompt-${randomUUID()}.md`);
        await writeFile(promptFile, prompt, "utf8");
        promptArg = `Your full instructions are in the file ${path.basename(promptFile)} in the current folder. Read that file completely and carry out exactly what it says; reply with the answer only.`;
      }
      const args = [
        "-p",
        promptArg,
        "--model",
        model,
        // Prompts are data: a line starting with "/" must not run a slash command. Only `/compact` itself may.
        ...(command ? [] : ["--disable-slash-commands"]),
        ...(conversationId ? ["--conversation", conversationId] : []),
        "--output-format",
        "json",
        "--print-timeout",
        `${opts.timeoutSec}s`,
        "--log-file",
        logFile,
      ];
      const proc = await run(args, opts.timeoutSec + 30, signal, cwd, logFile);
      const result = parsePrintResult(proc.stdout);
      if (!result || result.status !== "SUCCESS" || typeof result.response !== "string") {
        if (result?.conversation_id && !conversationId) await clean(result.conversation_id);
        const output = (proc.stderr || proc.stdout).trim();
        const denied = agyBlockedFailure(`${proc.stderr}\n${proc.stdout}`);
        if (denied) {
          block(new AntigravityBlocked(denied.verifyUrl));
          throw blocked;
        }
        const quota = agyQuotaFailure(`${proc.stderr}\n${proc.stdout}`);
        if (quota) throw new AntigravityQuotaExhausted(output.slice(0, 300), quota.resetInMs);
        throw new Error(`agy failed (exit ${proc.code}, status ${result?.status ?? "none"}): ${output.slice(0, 300)}`);
      }
      if (!command && !servedModel(await readFile(logFile, "utf8").catch(() => ""), model)) {
        if (result.conversation_id && !conversationId) await clean(result.conversation_id);
        throw new Error(`agy did not confirm it ran on ${model}`);
      }
      return result as PrintResult & { response: string };
    } finally {
      await rm(logFile, { force: true });
      if (promptFile) await rm(promptFile, { force: true });
    }
  }

  async function oneShot(prompt: string, signal?: AbortSignal, extra: AskExtra = {}) {
    if (signal?.aborted) throw abortError();
    // Files get a folder of their own: the agent opens them there (measured: it reads an image in its folder without approval).
    const cwd = extra.files?.length ? path.join(opts.workDir, `files-${randomUUID()}`) : opts.workDir;
    try {
      if (extra.files?.length) {
        await mkdir(cwd, { recursive: true });
        const seen = new Set<string>();
        for (let i = 0; i < extra.files.length; i++) {
          if (signal?.aborted) throw abortError();
          const f = extra.files[i];
          const base = path.basename(f);
          let destName = base;
          if (seen.has(destName)) {
            let n = i;
            while (seen.has(`${n}-${base}`)) n++;
            destName = `${n}-${base}`;
          }
          seen.add(destName);
          await copyFile(f, path.join(cwd, destName));
        }
      }
      const r = await call(prompt, undefined, signal, false, extra.model ?? opts.model, cwd);
      if (r.conversation_id) await clean(r.conversation_id);
      return { text: r.response };
    } finally {
      if (cwd !== opts.workDir) await rm(cwd, { recursive: true, force: true });
    }
  }

  async function forget(key: string) {
    const all = await load();
    const s = all[key];
    if (!s) return;
    delete all[key];
    await save();
    await clean(s.conversationId);
  }

  async function pruneIdle(except: string) {
    const all = await load();
    const stale = Object.keys(all).filter((k) => k !== except && Date.now() - all[k].lastUsedAt > idleMs);
    // Through the session's own line: a call may be using that conversation right now.
    for (const k of stale) await serial(k, () => forget(k));
  }

  async function inSession(key: string, prompt: string, signal?: AbortSignal) {
    const all = await load();
    let s: SessionState | undefined = all[key];
    if (s && s.contextTokens > compactTokens) {
      try {
        const c = await call("/compact", s.conversationId, signal, true);
        const before = s.contextTokens;
        s = { ...s, ...totalsOf(c), compactions: s.compactions + 1 };
        // Saved now: if the turn below fails, the next call must not compact again from the old numbers.
        all[key] = s;
        await save();
        log(`Antigravity: compacted ${key} (${before} tokens of context).`);
      } catch (err) {
        if (signal?.aborted || err instanceof AntigravitySignedOut || err instanceof AntigravityBlocked || err instanceof AntigravityQuotaExhausted) throw err;
        log(`Antigravity: /compact failed for ${key} (${(err as Error).message.slice(0, 160)}); continuing.`);
      }
    }
    let r: PrintResult & { response: string };
    try {
      r = await call(prompt, s?.conversationId, signal);
    } catch (err) {
      if (!s || signal?.aborted || err instanceof AntigravitySignedOut || err instanceof AntigravityBlocked || err instanceof AntigravityQuotaExhausted) throw err;
      // The conversation may be gone (deleted in the app): start this session over once.
      log(`Antigravity: ${key} could not continue (${(err as Error).message.slice(0, 160)}); starting a new conversation.`);
      await forget(key);
      s = undefined;
      r = await call(prompt, undefined, signal);
    }
    const now = totalsOf(r);
    const last: Totals = s ?? ZERO;
    all[key] = {
      conversationId: r.conversation_id ?? s?.conversationId ?? "",
      ...now,
      contextTokens: now.input - last.input + (now.cache - last.cache),
      lastUsedAt: Date.now(),
      compactions: s?.compactions ?? 0,
    };
    await save();
    return { text: r.response };
  }

  return {
    model: opts.model,
    async ask(prompt, signal, session, extra) {
      if (!session || extra?.model || extra?.files?.length) {
        await acquire(signal);
        try {
          return await oneShot(prompt, signal, extra);
        } finally {
          release();
        }
      }
      return serial(session, async () => {
        await acquire(signal);
        try {
          await pruneIdle(session);
          return await inSession(session, prompt, signal);
        } finally {
          release();
        }
      });
    },
    end(session) {
      return serial(session, () => forget(session));
    },
    blocked: () => blocked,
    unblock() {
      if (blocked) log("Antigravity: the CEO reran; trying agy again.");
      blocked = undefined;
    },
  };
}

/** The JSON object `agy -p --output-format json` prints (the last line that is one). */
export function parsePrintResult(stdout: string): PrintResult | undefined {
  const lines = stdout.trim().split("\n").reverse();
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      return JSON.parse(t) as PrintResult;
    } catch {
      // not the result line
    }
  }
  return undefined;
}

/** True when agy's log shows `model` resolved and sent to the backend. */
export function servedModel(log: string, model: string): boolean {
  // Followed by a non-name character, so asking for "gemini-3" is not confirmed by a log that resolved "gemini-3-pro".
  const resolved = new RegExp(`Resolving model ${model.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w.-])`);
  return resolved.test(log) && log.includes("Propagating selected model override to backend");
}
