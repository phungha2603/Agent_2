import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { redactSecrets } from "../src/store/redact.js";

describe("redactSecrets", () => {
  it("replaces real-looking secrets and leaves placeholders and ordinary text alone", () => {
    const out = redactSecrets('key sk-ant-abcdefghijklmnopqrstuvwxyz123456 and AKIAABCDEFGHIJKLMNOP and password = "hunter2hunter2" and api_key = "changeme-please"');
    expect(out).not.toMatch(/sk-ant-abcdef|AKIAABCDEF|hunter2hunter2/);
    expect(out).toContain("api_key = \"changeme-please\"");
    expect(out).toContain('password = "[redacted]"');
    expect(redactSecrets("nothing secret here")).toBe("nothing secret here");
  });
});

const originalCwd = process.cwd();
afterEach(() => {
  process.chdir(originalCwd);
  vi.resetModules();
});

describe("call log", () => {
  it("stores no secret from a prompt or output, and keeps concurrent lines whole", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "calllog-"));
    process.chdir(dir);
    vi.resetModules();
    const { appendCall, readCalls } = await import("../src/store/callLogStore.js");
    const rec = (i: number) => ({ taskId: "t1", engine: "claude" as const, startedAt: "a", endedAt: "b", waitMs: 0, prompt: `p${i} sk-ant-abcdefghijklmnopqrstuvwxyz123456 ${"x".repeat(50_000)}`, output: `o${i}` });
    await Promise.all(Array.from({ length: 10 }, (_, i) => appendCall(rec(i))));
    const calls = await readCalls("t1");
    expect(calls).toHaveLength(10);
    expect(calls.every((c) => !c.prompt.includes("sk-ant-abcdef"))).toBe(true);
    expect(readFileSync(path.join(dir, "data/calls", readdirSync(path.join(dir, "data/calls"))[0]), "utf8")).not.toContain("sk-ant-abcdef");
  });

  it("reads a summary without the text but with its sizes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "calllog-sum-"));
    process.chdir(dir);
    vi.resetModules();
    const { appendCall, readCalls } = await import("../src/store/callLogStore.js");
    await appendCall({ taskId: "t2", engine: "gemini", startedAt: "a", endedAt: "b", waitMs: 0, prompt: "x".repeat(1234), output: "y".repeat(56) });
    const [c] = await readCalls("t2", { summary: true });
    expect(c).toMatchObject({ prompt: "", output: "", promptChars: 1234, outputChars: 56 });
  });
});
