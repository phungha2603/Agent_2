/**
 * One heavy local job at a time. The render, rea-video, the picture fixes
 * and the composer each fill the machine on their own; rea-video runs in the
 * background after a render, so without this it landed on the next video's
 * work. Whoever comes second waits its turn (and leaves immediately if its
 * AbortSignal fires while queued).
 */
export type HeavyLock = (<T>(run: () => Promise<T>, signal?: AbortSignal) => Promise<T>) & {
  run: <T>(fn: () => Promise<T>, signal?: AbortSignal) => Promise<T>;
};

function abortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

interface Waiter {
  start: () => void;
}

export function createHeavyLock(): HeavyLock {
  let busy = false;
  const queue: Waiter[] = [];

  const pump = () => {
    if (busy) return;
    const next = queue.shift();
    if (!next) return;
    busy = true;
    next.start();
  };

  const acquire = <T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (signal?.aborted) return Promise.reject(abortError());

    return new Promise<T>((resolve, reject) => {
      let settled = false;

      const onAbort = () => {
        if (settled) return;
        settled = true;
        const idx = queue.indexOf(waiter);
        if (idx >= 0) queue.splice(idx, 1);
        reject(abortError());
      };

      const start = () => {
        if (settled) {
          busy = false;
          pump();
          return;
        }
        signal?.removeEventListener("abort", onAbort);
        settled = true;
        Promise.resolve()
          .then(fn)
          .then(
            (val) => {
              busy = false;
              pump();
              resolve(val);
            },
            (err) => {
              busy = false;
              pump();
              reject(err);
            },
          );
      };

      const waiter: Waiter = { start };
      if (signal) signal.addEventListener("abort", onAbort, { once: true });

      if (!busy) {
        busy = true;
        start();
      } else {
        queue.push(waiter);
      }
    });
  };

  const lock = ((fn, signal) => acquire(fn, signal)) as HeavyLock;
  lock.run = acquire;
  return lock;
}

function signalFromArgs(args: unknown[]): AbortSignal | undefined {
  if (!args.length) return undefined;
  const last = args[args.length - 1];
  if (last instanceof AbortSignal) return last;
  if (last && typeof last === "object" && "signal" in last) {
    const s = (last as { signal?: unknown }).signal;
    if (s instanceof AbortSignal) return s;
  }
  return undefined;
}

/** The same object with the named methods taking the lock. */
export function heavy<T extends object, K extends keyof T>(lock: HeavyLock, target: T, ...methods: K[]): T {
  const out = { ...target };
  for (const m of methods) {
    const fn = target[m];
    if (typeof fn === "function") {
      out[m] = ((...args: unknown[]) => lock(() => fn.apply(target, args), signalFromArgs(args))) as T[K];
    }
  }
  return out;
}
