const TRANSIENT_NETWORK_CODES = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND"]);

/**
 * True for errors worth retrying: transient server overload/rate limiting,
 * or a lower-level network blip (connection timeout, DNS hiccup, reset)
 * from fetch itself rather than a response from the server at all —
 * Node's fetch wraps those as TypeError("fetch failed") with a `cause`.
 */
export function isTransientApiError(err: unknown): boolean {
  const status = (err as { status?: number } | undefined)?.status;
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 529) return true;

  if (err instanceof TypeError && /fetch failed/i.test(err.message)) return true;

  const cause = (err as { cause?: unknown } | undefined)?.cause as
    | { code?: string; errors?: { code?: string }[] }
    | undefined;
  if (cause?.code && TRANSIENT_NETWORK_CODES.has(cause.code)) return true;
  if (cause?.errors?.some((e) => e.code && TRANSIENT_NETWORK_CODES.has(e.code))) return true;

  return false;
}

function abortError(): Error {
  return Object.assign(new Error("stopped by the CEO"), { name: "AbortError" });
}

/** A sleep that ends at once — rejecting with AbortError — when the signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Retries `fn` with exponential backoff while `shouldRetry` says so. A `signal` ends the backoff wait (and the retrying) the moment it aborts. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; shouldRetry?: (err: unknown) => boolean; baseDelayMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const retries = opts.retries ?? 8;
  const shouldRetry = opts.shouldRetry ?? isTransientApiError;
  const baseDelayMs = opts.baseDelayMs ?? 2000;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (opts.signal?.aborted || attempt === retries || !shouldRetry(err)) throw err;
      // A rate-limit response often names exactly how long to wait
      // (e.g. Gemini's RetryInfo.retryDelay) — that's authoritative and
      // can be longer than our own backoff schedule, so honor it instead
      // of retrying too early into the same still-closed window.
      // +3s buffer: a rate-limit window reported as clear at exactly T
      // can still reject a request that lands right at T, since the
      // server's clock and ours aren't perfectly in sync.
      const hinted = (err as { retryAfterMs?: number } | undefined)?.retryAfterMs;
      const delayMs = hinted ? hinted + 3000 : baseDelayMs * 2 ** attempt;
      await sleep(delayMs, opts.signal);
    }
  }
  throw lastErr;
}

/** An error carrying an HTTP status, so isTransientApiError can see it. */
export class HttpStatusError extends Error {
  status: number;
  /** Milliseconds the server explicitly asked callers to wait before retrying, if it said so. */
  retryAfterMs?: number;
  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Rotates through a pool of API keys, remembering which one is "current" across calls. */
export interface KeyPool {
  readonly size: number;
  current(): string;
  /**
   * Advances to the next key (wraps around) — call this after a 429 on `from`.
   * With `from`, it only moves if `from` is still the current key: a concurrent call may already have moved on.
   */
  rotate(from?: string): void;
  /** Removes `badKey` (default: the current key) for good (it was rejected as invalid); false if it was the last one or is already gone. */
  drop(badKey?: string): boolean;
}

export function createKeyPool(initialKeys: string[]): KeyPool {
  if (initialKeys.length === 0) throw new Error("createKeyPool requires at least one key");
  const keys = [...initialKeys];
  let i = 0;
  return {
    get size() {
      return keys.length;
    },
    current() {
      return keys[i];
    },
    rotate(from) {
      if (from !== undefined && keys[i] !== from) return;
      i = (i + 1) % keys.length;
    },
    drop(badKey) {
      if (keys.length <= 1) return false;
      // By value, not by position: the pointer may have moved while the request that got the 401 was in flight.
      const at = badKey === undefined ? i : keys.indexOf(badKey);
      if (at === -1) return false;
      const [gone] = keys.splice(at, 1);
      if (at < i) i -= 1;
      i = i % keys.length;
      console.warn(`Gemini key …${gone.slice(-4)} was rejected (401/403) and is removed from the rotation until the server restarts.`);
      return true;
    },
  };
}

/**
 * Runs `fn` with the pool's current key. On a 429 it rotates to the next key
 * and retries immediately (no backoff — a sibling key's quota is unrelated),
 * once per key in the pool for this call. If every key is rate-limited,
 * rethrows the last error so the caller's own retry/backoff (e.g. withRetry)
 * takes over.
 */
export async function withKeyRotation<T>(pool: KeyPool, fn: (apiKey: string) => Promise<T>): Promise<T> {
  let lastErr: unknown;
  const tried = new Set<string>();
  for (let guard = 0; tried.size < pool.size && guard < pool.size * 3 + 3; guard++) {
    const apiKey = pool.current();
    if (tried.has(apiKey)) {
      pool.rotate(apiKey); // another call moved the pointer onto a key this call already used
      continue;
    }
    tried.add(apiKey);
    try {
      return await fn(apiKey);
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number } | undefined)?.status;
      if (status === 429 && pool.size > 1) {
        pool.rotate(apiKey);
        continue;
      }
      // An invalid key never starts working: drop it and try the next one
      // now, instead of failing every call that lands on it.
      if ((status === 401 || status === 403) && pool.drop(apiKey)) {
        tried.delete(apiKey);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/** Pulls RetryInfo.retryDelay (e.g. "45s") out of a Gemini 429 error body, if present. */
export function parseGoogleRetryDelayMs(errorBodyText: string): number | undefined {
  try {
    const body = JSON.parse(errorBodyText);
    const details: any[] = body?.error?.details ?? [];
    const retryInfo = details.find((d) => typeof d?.["@type"] === "string" && d["@type"].includes("RetryInfo"));
    const match = /^([\d.]+)s$/.exec(retryInfo?.retryDelay ?? "");
    if (!match) return undefined;
    const seconds = Number(match[1]);
    return Number.isFinite(seconds) ? Math.ceil(seconds * 1000) : undefined;
  } catch {
    return undefined;
  }
}
