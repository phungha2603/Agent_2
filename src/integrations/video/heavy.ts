/**
 * One heavy local job at a time. The render, rea-video, the picture fixes
 * and the composer each fill the machine on their own; rea-video runs in the
 * background after a render, so without this it landed on the next video's
 * work. Whoever comes second waits its turn.
 */
export type HeavyLock = <T>(run: () => Promise<T>) => Promise<T>;

export function createHeavyLock(): HeavyLock {
  let chain: Promise<unknown> = Promise.resolve();
  return (run) => {
    const job = chain.then(run);
    chain = job.catch(() => {});
    return job;
  };
}

/** The same object with the named methods taking the lock. */
export function heavy<T extends object, K extends keyof T>(lock: HeavyLock, target: T, ...methods: K[]): T {
  const out = { ...target };
  for (const m of methods) {
    const fn = target[m];
    if (typeof fn === "function") out[m] = ((...args: unknown[]) => lock(() => fn.apply(target, args))) as T[K];
  }
  return out;
}
