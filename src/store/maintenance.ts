import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CleanupReport {
  tempFilesRemoved: number;
  shadowsRemoved: string[];
  callLogsCompressed: number;
}

/**
 * Temp files left by a write that was interrupted (`x.json.tmp-<pid>-…`). Only those old enough that no
 * live write can still own them are removed.
 */
export async function removeOrphanTempFiles(dataDir: string, minAgeMs = 60_000, now = Date.now()): Promise<number> {
  let removed = 0;
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        // Shadow workspaces are copies of user projects: never look inside them.
        if (depth < 2 && e.name !== "workspaces") await walk(full, depth + 1);
      } else if (/\.tmp-\d+-\d+-[0-9a-f]+$/.test(e.name)) {
        const age = now - (await stat(full).catch(() => ({ mtimeMs: now }))).mtimeMs;
        if (age >= minAgeMs && (await rm(full, { force: true }).then(() => true, () => false))) removed++;
      }
    }
  };
  await walk(dataDir, 0);
  return removed;
}

/** Shadow copies of projects nobody has verified in `maxAgeDays` days; they are rebuilt from the project on the next run. */
export async function pruneShadows(root: string, maxAgeDays: number, now = Date.now()): Promise<string[]> {
  if (!(maxAgeDays > 0)) return [];
  const removed: string[] = [];
  for (const name of await readdir(root).catch(() => [] as string[])) {
    const dir = path.join(root, name);
    const st = await stat(dir).catch(() => undefined);
    if (!st?.isDirectory() || now - st.mtimeMs < maxAgeDays * DAY_MS) continue;
    await rm(dir, { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}
