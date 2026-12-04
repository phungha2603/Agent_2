import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { TaskRecord } from "../types.js";
import { writeFileAtomic } from "./atomicWrite.js";
import { isSafeId, safeJsonPath } from "./safePath.js";

const DATA_DIR = path.resolve(process.cwd(), "data/tasks");

export function newTaskId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
  // The random part matters when a plan creates many tasks in the same
  // millisecond whose titles slugify to the same thing (non-ASCII titles
  // mostly collapse to dashes).
  const rand = randomBytes(3).toString("hex");
  return `${Date.now()}-${rand}-${slug || "task"}`;
}

// context.projectFiles is a snapshot of project source, re-read from disk before every stage that uses it: it is not task state and must not pile up in data/tasks/.
export async function saveTask(task: TaskRecord): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  task.updatedAt = new Date().toISOString();
  await writeFileAtomic(safeJsonPath(DATA_DIR, task.id), JSON.stringify(task, (key, value) => (key === "projectFiles" ? undefined : value), 2));
}

export async function loadTask(id: string): Promise<TaskRecord> {
  const raw = await readFile(safeJsonPath(DATA_DIR, id), "utf8");
  return JSON.parse(raw) as TaskRecord;
}

export function taskExists(id: string): boolean {
  return isSafeId(id) && existsSync(safeJsonPath(DATA_DIR, id));
}

/** Every task ever saved (including ones no longer in any queue) — for history-wide reports. */
/** Parsed tasks by file, reused while the file's size and modification time are unchanged: tabs that list every task no longer re-parse hundreds of files each time. */
const parsedTasks = new Map<string, { mtimeMs: number; size: number; task: TaskRecord }>();

export async function listAllTasks(): Promise<TaskRecord[]> {
  const names = await readdir(DATA_DIR).catch(() => [] as string[]);
  const out: TaskRecord[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const file = path.join(DATA_DIR, name);
    seen.add(file);
    try {
      const st = await stat(file);
      const hit = parsedTasks.get(file);
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
        out.push(structuredClone(hit.task)); // a caller may edit what it gets; the cache must stay as read
        continue;
      }
      const task = JSON.parse(await readFile(file, "utf8")) as TaskRecord;
      parsedTasks.set(file, { mtimeMs: st.mtimeMs, size: st.size, task });
      out.push(structuredClone(task));
    } catch {
      // a half-written or corrupted file is skipped, not fatal for a report
    }
  }
  for (const file of parsedTasks.keys()) if (!seen.has(file)) parsedTasks.delete(file);
  return out;
}
