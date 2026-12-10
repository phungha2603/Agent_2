import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { VideoStage } from "./types.js";

/** A finished video keeps its cut, cover, voice and the film's source; what a build leaves beside them is cleared after this many days. */
export const CLEANUP_AFTER_DAYS = 3;

export interface CleanupItem {
  path: string;
  bytes: number;
  reason: "orphan" | "intermediate";
  jobId?: string;
}

export interface CleanupJob {
  id: string;
  stage: VideoStage;
  engine?: string;
  output?: string;
  updatedAt: string;
}

const ENDED: VideoStage[] = ["stopped", "approved", "published"];
const exists = (p: string) => stat(p).then(() => true, () => false);

/** Bytes under a file or folder (a link counts as itself, never followed). */
async function sizeOf(p: string): Promise<number> {
  const st = await stat(p).catch(() => undefined);
  if (!st) return 0;
  if (!st.isDirectory()) return st.size;
  let sum = 0;
  for (const name of await readdir(p).catch(() => [] as string[])) sum += await sizeOf(path.join(p, name));
  return sum;
}

/**
 * What can go: folders no video owns, and the leftovers of builds in videos that ended days ago.
 * Only what is listed here is ever removed; the cut (`output`), cover, voice files and a film's code and subtitles stay.
 */
export async function planCleanup(jobsRoot: string, jobs: CleanupJob[], opts: { nowMs?: number; busy?: Set<string> } = {}): Promise<{ items: CleanupItem[]; totalBytes: number }> {
  const root = path.resolve(jobsRoot);
  const nowMs = opts.nowMs ?? Date.now();
  const busy = opts.busy ?? new Set<string>();
  const items: CleanupItem[] = [];
  const add = async (p: string, reason: CleanupItem["reason"], jobId?: string) => {
    const full = path.resolve(p);
    if (!full.startsWith(root + path.sep) || !(await exists(full))) return;
    items.push({ path: full, bytes: await sizeOf(full), reason, jobId });
  };
  const byId = new Map(jobs.map((j) => [j.id, j]));
  for (const name of await readdir(root).catch(() => [] as string[])) {
    if (/^vid-[\w-]+$/.test(name) && !byId.has(name)) await add(path.join(root, name), "orphan");
  }
  for (const job of jobs) {
    if (!ENDED.includes(job.stage) || busy.has(job.id) || !job.output) continue;
    if (nowMs - new Date(job.updatedAt).getTime() < CLEANUP_AFTER_DAYS * 86_400_000) continue;
    const dir = path.join(root, job.id);
    if (!(await exists(path.join(dir, job.output)))) continue;
    if (job.engine === "styled") {
      for (const rel of ["film/out", "film-review", "film/film.mp4", "highlight"]) await add(path.join(dir, rel), "intermediate", job.id);
      continue;
    }
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const isTemp = /^(muse-tmp-|hf-scene-)/.test(name) || name === "review" || name === "ai-look";
      const isExtraCut = name.endsWith(".mp4") && name !== job.output;
      if (isTemp || isExtraCut) await add(path.join(dir, name), "intermediate", job.id);
    }
  }
  return { items, totalBytes: items.reduce((n, x) => n + x.bytes, 0) };
}

/** Removes the items of a plan; returns the bytes freed. Anything outside the jobs folder is refused. */
export async function applyCleanup(jobsRoot: string, items: CleanupItem[]): Promise<number> {
  const root = path.resolve(jobsRoot) + path.sep;
  let freed = 0;
  for (const it of items) {
    const full = path.resolve(it.path);
    if (!full.startsWith(root) || full === root) continue;
    await rm(full, { recursive: true, force: true }).catch(() => undefined);
    freed += it.bytes;
  }
  return freed;
}
