import { copyFile, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../../store/atomicWrite.js";

/**
 * Atomic, serialized JSON store for Auto Video (`jobs.json`, `series.json`,
 * `voice-settings.json`). Refuses to silently wipe data on corrupt JSON:
 * only `ENOENT` falls back to empty defaults; parse/IO errors back up the
 * corrupt file and throw so startup does not overwrite history with `[]`.
 */
export class VideoStore {
  private saving: Promise<void> = Promise.resolve();

  constructor(readonly dataDir: string) {}

  async readJson<T>(name: string, fallback: T): Promise<T> {
    const file = path.join(this.dataDir, name);
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return fallback;
      throw new Error(`Không đọc được ${file}: ${(e as Error).message}`);
    }
    try {
      return JSON.parse(raw) as T;
    } catch (e) {
      const backup = `${file}.corrupt-${Date.now()}`;
      await copyFile(file, backup).catch(() => undefined);
      throw new Error(`File dữ liệu ${file} bị hỏng JSON (đã sao lưu sang ${backup}): ${(e as Error).message}`);
    }
  }

  saveAll(files: Record<string, unknown>, after?: () => void): Promise<void> {
    const next = this.saving.then(async () => {
      await mkdir(this.dataDir, { recursive: true });
      for (const [name, data] of Object.entries(files)) {
        await writeFileAtomic(path.join(this.dataDir, name), JSON.stringify(data, null, 2));
      }
      after?.();
    });
    this.saving = next.catch(() => {});
    return next;
  }

  async flush(): Promise<void> {
    await this.saving;
  }

  async removeJobDir(jobDir: string): Promise<void> {
    const resolved = path.resolve(jobDir);
    const jobsRoot = path.resolve(this.dataDir, "jobs") + path.sep;
    if (!resolved.startsWith(jobsRoot)) return;
    await rm(resolved, { recursive: true, force: true }).catch(() => undefined);
  }

  /** Removes orphan reference uploads in `data/video/refs/` not referenced by any job and older than `maxAgeMs`. */
  async pruneOrphanRefs(activeRefNames: Set<string>, maxAgeMs = 7 * 24 * 3600_000): Promise<number> {
    const dir = path.join(this.dataDir, "refs");
    const entries = await readdir(dir).catch(() => [] as string[]);
    const cutoff = Date.now() - maxAgeMs;
    let removed = 0;
    for (const name of entries) {
      const base = name.endsWith(".breakdown") ? name.slice(0, -".breakdown".length) : name;
      if (activeRefNames.has(base) || activeRefNames.has(name)) continue;
      const p = path.join(dir, name);
      const st = await stat(p).catch(() => undefined);
      if (!st || st.mtimeMs > cutoff) continue;
      await rm(p, { recursive: true, force: true }).catch(() => undefined);
      removed++;
    }
    return removed;
  }
}
