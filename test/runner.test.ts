import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runVerification } from "../src/verify/runner.js";

const tmp = () => mkdtempSync(path.join(tmpdir(), "runner-"));

describe("runVerification", () => {
  it("does not hand the dashboard's secrets to the commands it runs", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-secret-value";
    process.env.DASHBOARD_PASSWORD = "hunter2";
    process.env.GEMINI_API_KEYS = "AIza-secret";
    const res = await runVerification({ cwd: tmp(), commands: ["env"] });
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.DASHBOARD_PASSWORD;
    delete process.env.GEMINI_API_KEYS;
    expect(res.passed).toBe(true);
    expect(res.log).not.toMatch(/sk-ant-secret-value|hunter2|AIza-secret/);
    expect(res.log).toMatch(/PATH=/);
  });

  it("reports a non-zero exit as FAILED", async () => {
    const res = await runVerification({ cwd: tmp(), commands: ["echo hi", "exit 3", "echo never"] });
    expect(res.passed).toBe(false);
    expect(res.log).toMatch(/FAILED: Command failed with exit code 3/);
    expect(res.log).not.toMatch(/never/);
  });

  it("kills the whole process group on timeout", async () => {
    const dir = tmp();
    const pidFile = path.join(dir, "child.pid");
    const res = await runVerification({ cwd: dir, commands: [`sleep 30 & echo $! > ${pidFile}; wait`], timeoutSec: 0.3 });
    expect(res.log).toMatch(/timed out/);
    await new Promise((r) => setTimeout(r, 200));
    const pid = Number(readFileSync(pidFile, "utf8"));
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  });

  it("stops a running command when the signal aborts", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 150);
    const started = Date.now();
    const res = await runVerification({ cwd: tmp(), commands: ["sleep 30"], signal: ac.signal });
    expect(res.passed).toBe(false);
    expect(res.log).toMatch(/stopped/);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
