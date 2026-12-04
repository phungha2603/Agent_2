/** True when `err` is the CEO pressing Stop/Reset (an aborted signal), not a service failing — callers must rethrow it, never fall back. */
export function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted) || (err instanceof Error && err.name === "AbortError");
}
