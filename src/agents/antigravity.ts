import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../store/atomicWrite.js";
import type { AgyQuota, AgyTurn, Usage } from "../types.js";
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
  ask(prompt: string, signal?: AbortSignal, session?: string, extra?: AskExtra): Promise<{ text: string; usage?: Usage }>;
  /** Deletes a session's conversation (the video is done). */
  end(session: string): Promise<void>;
}

/** `agy` has no Google sign-in left: only the CEO can fix it (run `agy`, sign in). The message is shown on the dashboard. */
export class AntigravitySignedOut extends Error {
  constructor() {
    super("Antigravity (agy) đã mất đăng nhập Google — mở Terminal, chạy `agy`, đăng nhập lại rồi bấm Chạy lại");
    this.name = "AntigravitySignedOut";
  }
}

// At the start of a line: the JSON result is one line starting with "{", so a reply that quotes these words does not match.
const SIGNED_OUT = /^\s*Authentication required\. Please visit/m;
/** After a sign-out is seen, calls fail at once for this long instead of each starting an OAuth prompt that nobody answers. */
const SIGNED_OUT_HOLD_MS = 60_000;
/** agy renews its token when under ~5 minutes are left (seen: kept at 7.5, renewed at 3.9); calls go one at a time from here on. */
const RENEW_MARGIN_MS = 10 * 60_000;

/** The latest token expiry agy's log tells of (the one loaded, or the new one after a renewal), in ms. */
export function tokenExpiry(log: string): number | undefined {
  let latest: number | undefined;
  for (const m of log.matchAll(/expiry=(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? ([+-]\d\d)(\d\d)/g)) {
    const t = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
    if (Number.isFinite(t) && (latest === undefined || t > latest)) latest = t;
  }
  return latest;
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

/** One turn's tokens: the totals after it minus those before it. */
function turnUsage(now: Totals, before: Totals): Usage {
  return {
    inputTokens: now.input - before.input,
    outputTokens: now.output - before.output,
    antigravity: { cachedTokens: now.cache - before.cache, thinkingTokens: (now.thinking ?? 0) - (before.thinking ?? 0) },
  };
}

type Bucket = AgyQuota["weekly"];

/** The Gemini group's limits from `agy -p /usage --output-format json`. */
export function parseQuota(stdout: string, at = new Date().toISOString()): AgyQuota | undefined {
  const groups: any[] = (parsePrintResult(stdout) as any)?.command?.data?.groups ?? [];
  const buckets: any[] = groups.find((g) => (g?.buckets ?? []).some((b: any) => String(b?.id).startsWith("gemini")))?.buckets ?? [];
  const pick = (w: string): Bucket | undefined => {
    const b = buckets.find((x) => x?.window === w && typeof x?.remaining_fraction === "number");
    return b ? { remaining: b.remaining_fraction, resetsAt: String(b.reset_time ?? "") } : undefined;
  };
  const weekly = pick("weekly");
  const fiveHour = pick("5h");
  return weekly && fiveHour ? { weekly, fiveHour, at } : undefined;
}

/**
 * One reading out of several: `/usage` answers from copies that lag each
 * other (seen: three values within seconds, up to ~1 % apart), and a limit
 * only goes down until its window resets — so the newest is the lowest in
 * the latest window.
 */
export function newestQuota(readings: AgyQuota[]): AgyQuota | undefined {
  if (!readings.length) return undefined;
  const newest = (key: "weekly" | "fiveHour"): Bucket => {
    const latest = readings.map((r) => r[key].resetsAt).sort().at(-1)!;
    return readings.filter((r) => r[key].resetsAt === latest).map((r) => r[key]).reduce((a, b) => (b.remaining < a.remaining ? b : a));
  };
  return { weekly: newest("weekly"), fiveHour: newest("fiveHour"), at: readings[readings.length - 1].at };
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
  /** Read `/usage` around each turn, for the share of the plan limits a video used (default on; ~2–5 s per turn). */
  trackQuota?: boolean;
  log?: (text: string) => void;
}): StrongGemini {
  const compactTokens = opts.compactTokens ?? 40_000;
  const idleMs = (opts.sessionIdleHours ?? 48) * 3_600_000;
  const log = opts.log ?? ((t: string) => console.warn(t));
  const sessionsFile = path.join(opts.workDir, "sessions.json");

  let running = 0;
  const waiting: (() => void)[] = [];
  const acquire = () =>
    new Promise<void>((resolve) => {
      if (running < opts.concurrency) {
        running++;
        resolve();
      } else waiting.push(resolve);
    });
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };

  // One call at a time per session, whatever the concurrency: two turns can't share a conversation.
  const chains = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const run = (chains.get(key) ?? Promise.resolve()).then(fn, fn);
    chains.set(key, run.catch(() => undefined));
    return run;
  };

  let sessions: Record<string, SessionState> | undefined;
  const load = async () => (sessions ??= JSON.parse(await readFile(sessionsFile, "utf8").catch(() => "{}")) as Record<string, SessionState>);
  const save = () => writeFileAtomic(sessionsFile, JSON.stringify(sessions ?? {}, null, 2));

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
  let line: Promise<unknown> = Promise.resolve();
  const settled = () => blind || (expiry !== undefined && Date.now() < expiry - RENEW_MARGIN_MS);
  const learn = async (logFile: string) => {
    const t = tokenExpiry(await readFile(logFile, "utf8").catch(() => ""));
    if (t !== undefined) expiry = t;
    return t !== undefined;
  };

  async function spawnAgy(args: string[], timeoutSec: number, signal?: AbortSignal, cwd = opts.workDir) {
    const stop = new AbortController();
    const onAbort = () => stop.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    let signedOut = false;
    const watch = (chunk: string) => {
      if (!SIGNED_OUT.test(chunk)) return;
      signedOut = true;
      stop.abort();
    };
    try {
      const proc = await runCli(opts.bin, args, "", cwd, timeoutSec * 1000, watch, stop.signal, "agy", " — set ANTIGRAVITY_CLI to the absolute path of agy", watch);
      if (SIGNED_OUT.test(proc.stdout) || SIGNED_OUT.test(proc.stderr)) signedOut = true;
      if (!signedOut) return proc;
    } catch (err) {
      if (!signedOut || signal?.aborted) throw err;
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
    signedOutAt = Date.now();
    expiry = undefined;
    throw new AntigravitySignedOut();
  }

  /** `logFile`: where this process writes its log, when it has one to learn the expiry from. */
  async function run(args: string[], timeoutSec: number, signal?: AbortSignal, cwd = opts.workDir, logFile?: string) {
    if (signal?.aborted) return spawnAgy(args, timeoutSec, signal, cwd);
    if (Date.now() - signedOutAt < SIGNED_OUT_HOLD_MS) throw new AntigravitySignedOut();
    if (settled()) return spawnAgy(args, timeoutSec, signal, cwd);
    let free!: () => void;
    const before = line;
    line = new Promise<void>((r) => (free = r));
    await before;
    try {
      if (Date.now() - signedOutAt < SIGNED_OUT_HOLD_MS) throw new AntigravitySignedOut();
      if (settled()) free();
      if (settled() || !logFile) return await spawnAgy(args, timeoutSec, signal, cwd);
      const proc = spawnAgy(args, timeoutSec, signal, cwd);
      // The token is loaded (and renewed) in the first second or two; the rest of a long turn need not hold the others.
      let done = false;
      const ended = proc.then(() => undefined, () => undefined).then(() => void (done = true));
      while (!done && !((await learn(logFile)) && settled())) await Promise.race([ended, new Promise((r) => setTimeout(r, 250))]);
      free();
      const res = await proc;
      if (!(await learn(logFile)) && expiry === undefined && !blind) {
        blind = true;
        log("Antigravity: agy's log no longer tells the token expiry; calls are not lined up around a renewal.");
      }
      return res;
    } finally {
      free();
    }
  }
  const clean = (conversationId: string) => run(["conversations", "clean", "-y", conversationId], 30).catch(() => undefined);

  /** One `agy -p` call; checks the status and (for a real turn) that the requested model served it. */
  async function call(prompt: string, conversationId: string | undefined, signal?: AbortSignal, command = false, model = opts.model, cwd = opts.workDir): Promise<PrintResult & { response: string }> {
    await mkdir(opts.workDir, { recursive: true });
    const logFile = path.join(opts.workDir, `agy-${randomUUID()}.log`);
    try {
      const args = [
        "-p",
        prompt,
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
        throw new Error(`agy failed (exit ${proc.code}, status ${result?.status ?? "none"}): ${(proc.stderr || proc.stdout).trim().slice(0, 300)}`);
      }
      if (!command && !servedModel(await readFile(logFile, "utf8").catch(() => ""), model)) {
        if (result.conversation_id && !conversationId) await clean(result.conversation_id);
        throw new Error(`agy did not confirm it ran on ${model}`);
      }
      return result as PrintResult & { response: string };
    } finally {
      await rm(logFile, { force: true });
    }
  }

  async function oneShot(prompt: string, signal?: AbortSignal, extra: AskExtra = {}) {
    // Files get a folder of their own: the agent opens them there (measured: it reads an image in its folder without approval).
    const cwd = extra.files?.length ? path.join(opts.workDir, `files-${randomUUID()}`) : opts.workDir;
    try {
      if (extra.files?.length) {
        await mkdir(cwd, { recursive: true });
        for (const f of extra.files) await copyFile(f, path.join(cwd, path.basename(f)));
      }
      const r = await call(prompt, undefined, signal, false, extra.model ?? opts.model, cwd);
      if (r.conversation_id) await clean(r.conversation_id);
      return { text: r.response, usage: turnUsage(totalsOf(r), ZERO) };
    } finally {
      if (cwd !== opts.workDir) await rm(cwd, { recursive: true, force: true });
    }
  }

  // ---- plan limits around each turn: account-wide, so other Antigravity use at the same time shows up too ----
  let last: { quota: AgyQuota; t: number } | undefined;
  const readOnce = async () => {
    await mkdir(opts.workDir, { recursive: true });
    const logFile = path.join(opts.workDir, `agy-${randomUUID()}.log`);
    try {
      return parseQuota((await run(["-p", "/usage", "--output-format", "json", "--log-file", logFile], 30, undefined, opts.workDir, logFile)).stdout);
    } finally {
      await rm(logFile, { force: true });
    }
  };
  async function readQuota(): Promise<AgyQuota | undefined> {
    if (opts.trackQuota === false) return undefined;
    try {
      // Five at once: answers come from copies that lag each other, sometimes several in a row from the same one.
      const rs = (await Promise.all([readOnce(), readOnce(), readOnce(), readOnce(), readOnce()])).filter((q): q is AgyQuota => Boolean(q));
      const q = newestQuota(rs);
      if (q) last = { quota: q, t: Date.now() };
      return q;
    } catch {
      return undefined;
    }
  }
  /** Runs one turn between two readings of the limits (the reading after the last turn serves as this one's start when it is recent). */
  async function measured(turn: () => Promise<{ text: string; usage: Usage }>) {
    const quotaBefore = last && Date.now() - last.t < 60_000 ? last.quota : await readQuota();
    const res = await turn();
    const quota = await readQuota();
    return { text: res.text, usage: { ...res.usage, antigravity: { ...res.usage.antigravity!, ...(quotaBefore && quota ? { quotaBefore, quota } : {}) } } };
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
    for (const k of stale) await forget(k);
  }

  async function inSession(key: string, prompt: string, signal?: AbortSignal) {
    const all = await load();
    let s: SessionState | undefined = all[key];
    let before: Totals = s ?? ZERO;
    if (s && s.contextTokens > compactTokens) {
      try {
        const c = await call("/compact", s.conversationId, signal, true);
        s = { ...s, ...totalsOf(c), compactions: s.compactions + 1 };
        log(`Antigravity: compacted ${key} (${s.contextTokens} tokens of context).`);
      } catch (err) {
        if (signal?.aborted || err instanceof AntigravitySignedOut) throw err;
        log(`Antigravity: /compact failed for ${key} (${(err as Error).message.slice(0, 160)}); continuing.`);
      }
    }
    let r: PrintResult & { response: string };
    try {
      r = await call(prompt, s?.conversationId, signal);
    } catch (err) {
      if (!s || signal?.aborted || err instanceof AntigravitySignedOut) throw err;
      // The conversation may be gone (deleted in the app): start this session over once.
      log(`Antigravity: ${key} could not continue (${(err as Error).message.slice(0, 160)}); starting a new conversation.`);
      await forget(key);
      s = undefined;
      before = ZERO;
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
    return { text: r.response, usage: turnUsage(now, before) };
  }

  return {
    model: opts.model,
    async ask(prompt, signal, session, extra) {
      if (!session || extra?.model || extra?.files?.length) {
        await acquire();
        try {
          return await measured(() => oneShot(prompt, signal, extra));
        } finally {
          release();
        }
      }
      return serial(session, async () => {
        await acquire();
        try {
          await pruneIdle(session);
          return await measured(() => inSession(session, prompt, signal));
        } finally {
          release();
        }
      });
    },
    end(session) {
      return serial(session, () => forget(session));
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
  return log.includes(`Resolving model ${model}`) && log.includes("Propagating selected model override to backend");
}
