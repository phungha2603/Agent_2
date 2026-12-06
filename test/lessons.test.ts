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

  it("uses the AI summary as the proposal and keeps the raw feedback", async () => {
    const l = await lessons();
    const summarize = vi.fn(async () => "**Khi nộp bài**, luôn đính kèm kết quả chạy test thật.");
    const lesson = await l.proposeLessonFrom(shippedTask("t2"), summarize);
    expect(summarize.mock.calls[0][0]).toMatch(/^LESSON:/);
    expect(lesson?.text).toBe("Khi nộp bài, luôn đính kèm kết quả chạy test thật.");
    expect(lesson?.original).toMatch(/phải sửa 1 lần/);
  });

  it("proposes nothing when the rejections were the system's missing evidence, not the role's mistake", async () => {
    const l = await lessons();
    const lesson = await l.proposeLessonFrom(shippedTask("t-skip"), async () => "SKIP_LESSON");
    expect(lesson).toBeUndefined();
    expect((await l.loadLessons()).filter((x) => x.source?.taskId === "t-skip")).toEqual([]);
    expect(l.buildLessonPrompt(shippedTask("t-skip"))).toContain("SKIP_LESSON");
  });

  it("records which step the feedback came from", async () => {
    const l = await lessons();
    const task = { id: "t-stage", slotId: "AG-08", context: { title: "T" }, feedbackLog: [{ by: "claude", kind: "review", text: "tests missing", at: "x" }] } as unknown as TaskRecord;
    expect((await l.proposeLessonFrom(task))?.stage).toBe("review");
  });

  it("falls back to the raw feedback when the summary fails or is empty", async () => {
    const l = await lessons();
    const failed = await l.proposeLessonFrom(shippedTask("t3"), async () => { throw new Error("quota"); });
    expect(failed?.text).toMatch(/phải sửa 1 lần/);
    expect(failed?.original).toBeUndefined();
    const empty = await l.proposeLessonFrom(shippedTask("t4"), async () => "  ");
    expect(empty?.text).toMatch(/phải sửa 1 lần/);
  });

  it("does not call the summarizer again for a task that already has a pending lesson", async () => {
    const l = await lessons();
    const summarize = vi.fn(async () => "Khi nộp bài, luôn đính kèm kết quả chạy test thật.");
    await l.proposeLessonFrom(shippedTask("t5"), summarize);
    expect(await l.proposeLessonFrom(shippedTask("t5"), summarize)).toBeUndefined();
    expect(summarize).toHaveBeenCalledTimes(1);
  });
});
