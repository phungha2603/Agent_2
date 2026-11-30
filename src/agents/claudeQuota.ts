import type { ClaudeQuota } from "../types.js";

/**
 * The latest Claude subscription limits seen on any call in this process
 * (company agents and Auto Video share one account, so one reading serves
 * both). Listeners get each new reading.
 */
let latest: ClaudeQuota | undefined;
const listeners = new Set<(q: ClaudeQuota) => void>();

export function noteQuota(q: ClaudeQuota): void {
  latest = q;
  for (const fn of listeners) fn(q);
}

export const latestQuota = (): ClaudeQuota | undefined => latest;

export function onQuota(fn: (q: ClaudeQuota) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
