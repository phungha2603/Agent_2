import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isSafeId, safeJsonPath } from "../src/store/safePath.js";

describe("safeJsonPath", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "safe-"));
  it("accepts ordinary task and plan ids", () => {
    expect(safeJsonPath(dir, "1733-ab12-my-task")).toBe(path.join(dir, "1733-ab12-my-task.json"));
    expect(isSafeId("plan-1733-ab12")).toBe(true);
  });
  it("rejects anything that could leave the directory", () => {
    for (const bad of ["../company", "../../package", "a/b", "a\\b", "..", ".", "", "x\0y", "%2e%2e"]) {
      expect(() => safeJsonPath(dir, bad)).toThrow();
    }
  });
  it("makes load/exists treat a hostile id as not found", async () => {
    const prev = process.cwd();
    process.chdir(dir);
    try {
      writeFileSync(path.join(dir, "package.json"), "{}");
      const { taskExists, loadTask } = await import("../src/store/taskStore.js");
      const { loadPlan } = await import("../src/store/planStore.js");
      expect(taskExists("../../package")).toBe(false);
      expect(await loadPlan("../package")).toBeUndefined();
      await expect(loadTask("../package")).rejects.toThrow();
    } finally {
      process.chdir(prev);
    }
  });
});
