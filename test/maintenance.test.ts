import { mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pruneShadows, removeOrphanTempFiles } from "../src/store/maintenance.js";

const originalCwd = process.cwd();
afterEach(() => {
  process.chdir(originalCwd);
  vi.resetModules();
});
const old = (file: string, daysAgo: number) => {
  const t = new Date(Date.now() - daysAgo * 86_400_000);
  utimesSync(file, t, t);
};

describe("housekeeping", () => {
  it("removes only old interrupted-write temp files, not real data or fresh temps", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "maint-"));
    mkdirSync(path.join(dir, "tasks"));
    writeFileSync(path.join(dir, "tasks", "a.json"), "{}");
    writeFileSync(path.join(dir, "tasks", "a.json.tmp-123-1700000000000-abcd1234"), "{");
    writeFileSync(path.join(dir, "tasks", "b.json.tmp-123-1700000000001-abcd1234"), "{");
    old(path.join(dir, "tasks", "a.json.tmp-123-1700000000000-abcd1234"), 1);
    expect(await removeOrphanTempFiles(dir)).toBe(1);
    expect(readdirSync(path.join(dir, "tasks")).sort()).toEqual(["a.json", "b.json.tmp-123-1700000000001-abcd1234"]);
  });

  it("prunes shadow workspaces unused for the given days and keeps recent ones", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "shadows-"));
    for (const n of ["stale-1", "fresh-2"]) mkdirSync(path.join(root, n));
    old(path.join(root, "stale-1"), 20);
    expect(await pruneShadows(root, 14)).toEqual(["stale-1"]);
    expect(existsSync(path.join(root, "fresh-2"))).toBe(true);
    expect(await pruneShadows(root, 0)).toEqual([]);
  });

  it("gzips old call logs of finished tasks and still reads them", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "maint-calls-"));
    process.chdir(dir);
    vi.resetModules();
    const { appendCall, compressCallLogs, readCalls } = await import("../src/store/callLogStore.js");
    await appendCall({ taskId: "t-old", engine: "claude", startedAt: "a", endedAt: "b", waitMs: 0, prompt: "p", output: "o" });
    await appendCall({ taskId: "t-new", engine: "claude", startedAt: "a", endedAt: "b", waitMs: 0, prompt: "p", output: "o" });
    const file = path.join(dir, "data/calls/t-old.jsonl");
    old(file, 40);
    expect(await compressCallLogs(["t-old", "t-new"], 30)).toBe(1);
    expect(existsSync(file)).toBe(false);
    expect((await readCalls("t-old"))[0].output).toBe("o");
    expect(existsSync(path.join(dir, "data/calls/t-new.jsonl"))).toBe(true);
  });

  it("lists tasks from cache until a file changes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "maint-tasks-"));
    process.chdir(dir);
    vi.resetModules();
    const { listAllTasks } = await import("../src/store/taskStore.js");
    mkdirSync(path.join(dir, "data/tasks"), { recursive: true });
    const f = path.join(dir, "data/tasks/x.json");
    writeFileSync(f, JSON.stringify({ id: "x", stage: "ideation" }));
    const first = await listAllTasks();
    first[0].stage = "done"; // an edit by a caller must not leak into the cache
    expect((await listAllTasks())[0].stage).toBe("ideation");
    writeFileSync(f, JSON.stringify({ id: "x", stage: "architecture", more: true }));
    expect((await listAllTasks())[0].stage).toBe("architecture");
  });
});
