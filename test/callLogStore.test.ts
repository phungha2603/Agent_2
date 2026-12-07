import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Agent, SendOptions } from "../src/types.js";

const originalCwd = process.cwd();
afterEach(() => {
  process.chdir(originalCwd);
  vi.resetModules();
});

describe("call log metadata", () => {
  it("records stage, role, model and ok for a call that worked and for one that threw", async () => {
    process.chdir(mkdtempSync(path.join(tmpdir(), "calllog-meta-")));
    vi.resetModules();
    const { appendCall, readCalls } = await import("../src/store/callLogStore.js");
    const { limitAgent } = await import("../src/agents/limited.js");
    const { Semaphore } = await import("../src/orchestrator/semaphore.js");
    let fail = false;
    const inner: Agent = {
      role: "claude",
      async send() {
        if (fail) throw new Error("claude CLI used up its 8 turns before answering");
        return { role: "claude", content: "answer" };
      },
    };
    const records: any[] = [];
    const agent = limitAgent(inner, new Semaphore(1), "claude", { onCall: (r) => void appendCall(r).then(() => records.push(r)) });
    const opts: SendOptions = { taskId: "t-meta", stage: "architecture", slotId: "AG-08", model: "claude-opus" };
    await agent.send("PROMPT", { title: "T" }, opts);
    // onCall does not wait for the write, so let the first line land before the second call starts.
    await vi.waitFor(() => expect(records).toHaveLength(1));
    fail = true;
    await expect(agent.send("PROMPT", { title: "T" }, { ...opts, stage: "review_claude" })).rejects.toThrow(/turns/);
    await vi.waitFor(async () => expect(await readCalls("t-meta")).toHaveLength(2));
    const [ok, bad] = await readCalls("t-meta");
    expect(ok).toMatchObject({ ok: true, stage: "architecture", slotId: "AG-08", model: "claude-opus", output: "answer" });
    expect(bad).toMatchObject({ ok: false, stage: "review_claude", error: "claude CLI used up its 8 turns before answering" });
  });

  it("reads log lines from before the new fields: ok comes from whether there was an error", async () => {
    process.chdir(mkdtempSync(path.join(tmpdir(), "calllog-old-")));
    vi.resetModules();
    const { appendCall, readCalls } = await import("../src/store/callLogStore.js");
    const old = { taskId: "t-old", engine: "claude" as const, startedAt: "a", endedAt: "b", waitMs: 0, prompt: "p", output: "o" };
    await appendCall(old as any);
    await appendCall({ ...old, error: "timed out after 900s" } as any);
    expect((await readCalls("t-old")).map((c) => c.ok)).toEqual([true, false]);
  });
});
