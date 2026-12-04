import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskRecord } from "../src/types.js";

const originalCwd = process.cwd();
afterEach(() => {
  process.chdir(originalCwd);
  vi.resetModules();
});

async function lessons() {
  process.chdir(mkdtempSync(path.join(tmpdir(), "lessons-")));
  vi.resetModules();
  return import("../src/org/lessons.js");
}

const shippedTask = (id: string): TaskRecord =>
  ({ id, slotId: "AG-03", context: { title: "T" }, feedbackLog: [{ by: "ceo", text: "fix it", at: "x", stage: "checkpoint_final" }] }) as unknown as TaskRecord;

describe("lessons", () => {
  it("proposes one pending lesson per task even when the task ships twice at once", async () => {
    const l = await lessons();
    const results = await Promise.all([l.proposeLessonFrom(shippedTask("t1")), l.proposeLessonFrom(shippedTask("t1"))]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await l.loadLessons()).filter((x) => x.status === "pending")).toHaveLength(1);
  });

  it("caps each accepted lesson and the total carried into a prompt, newest first", async () => {
    const l = await lessons();
    for (let i = 0; i < 12; i++) await l.addLesson("AG-03", `lesson ${i} ${"x".repeat(900)}`);
    const out = await l.acceptedLessons("AG-03");
    expect(out.every((t) => t.length <= 502)).toBe(true);
    expect(out.join("").length).toBeLessThanOrEqual(3000);
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThanOrEqual(5); // 3000 / ~501 chars
  });

  it("drops long-dismissed lessons", async () => {
    const l = await lessons();
    const old = (await l.addLesson("AG-03", "old", "pending"))!;
    await l.decideLesson(old.id, "dismiss");
    const { readFile, writeFile } = await import("node:fs/promises");
    const file = path.resolve(process.cwd(), "data/lessons.json");
    const data = JSON.parse(await readFile(file, "utf8"));
    data.lessons[0].decidedAt = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString();
    await writeFile(file, JSON.stringify(data));
    await l.addLesson("AG-03", "new one");
    expect((await l.loadLessons()).map((x) => x.text)).toEqual(["new one"]);
  });
});
