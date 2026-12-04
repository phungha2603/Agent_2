import type { CollabScene } from "./collab.js";

/**
 * Atomic manipulation helpers for the parallel clip arrays on `CollabScene`
 * (`motions`, `angles`, `angleImages`, `parts`, `clipLens`, `clipStill`, `clipFlags`).
 * Keeps serialized `jobs.json` 100% backward-compatible while guaranteeing all
 * 7 arrays stay in lockstep whenever clips are removed, degraded or trimmed.
 */

export function clipCount(sc: CollabScene): number {
  return Math.max(sc.motions?.length ?? 0, sc.parts?.length ?? 0);
}

/** Removes clip slot `k` across every parallel array on `sc` in lockstep. */
export function removeClipSlot(sc: CollabScene, k: number): void {
  if (k < 0) return;
  sc.motions?.splice(k, 1);
  sc.angles?.splice(k, 1);
  sc.angleImages?.splice(k, 1);
  sc.parts?.splice(k, 1);
  sc.clipLens?.splice(k, 1);
  sc.clipStill?.splice(k, 1);
  sc.clipFlags?.splice(k, 1);
  if (k === 0) sc.clip = sc.parts?.[0] || undefined;
}

/** Trims every parallel clip array on `sc` to at most `n` slots. */
export function trimClipSlots(sc: CollabScene, n: number): void {
  if (sc.motions && sc.motions.length > n) sc.motions.length = n;
  if (sc.angles && sc.angles.length > n) sc.angles.length = n;
  if (sc.angleImages && sc.angleImages.length > n) sc.angleImages.length = n;
  if (sc.parts && sc.parts.length > n) sc.parts.length = n;
  if (sc.clipLens && sc.clipLens.length > n) sc.clipLens.length = n;
  if (sc.clipStill && sc.clipStill.length > n) sc.clipStill.length = n;
  if (sc.clipFlags && sc.clipFlags.length > n) sc.clipFlags.length = n;
}

/** Clears every clip slot when degrading a scene to a still image. */
export function clearClipSlots(sc: CollabScene, reason: string): void {
  sc.clip = undefined;
  sc.motions = [];
  sc.angles = undefined;
  sc.angleImages = undefined;
  sc.parts = undefined;
  sc.clipLens = undefined;
  sc.clipStill = undefined;
  sc.clipFlags = undefined;
  sc.clipKey = sc.image;
  sc.degraded = reason;
}
