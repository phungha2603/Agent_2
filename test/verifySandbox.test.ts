import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { verifySandboxProfile, verifySpawnArgs } from "../src/verify/sandbox.js";

describe("verification sandbox", () => {
  it("allows writing only in the project and temp folders and denies host credentials", () => {
    const p = verifySandboxProfile({ cwd: "/work/proj", home: "/Users/x", extraWrite: ["/Users/x/.npm"] });
    expect(p).toContain("(deny file-write*)");
    expect(p).toContain('(allow file-write* (subpath "/work/proj"))');
    expect(p).toContain('(allow file-write* (subpath "/Users/x/.npm"))');
    expect(p).toContain('(deny file-read* file-write* (subpath "/Users/x/.ssh"))');
    expect(p.indexOf("(allow file-write* (subpath \"/work/proj\"))")).toBeLessThan(p.indexOf('/Users/x/.ssh'));
  });

  it("runs plain sh unless VERIFY_SANDBOX=1", () => {
    expect(verifySpawnArgs("true", "/tmp", {}).sandboxed).toBe(false);
    expect(verifySpawnArgs("true", "/tmp", { VERIFY_SANDBOX: "0" }).file).toBe("/bin/sh");
  });

  it.skipIf(process.platform !== "darwin" || !existsSync("/usr/bin/sandbox-exec"))("really blocks a write outside the project (when sandbox-exec can run here)", () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), "vsb-"));
    const run = (cmd: string) => {
      const s = verifySpawnArgs(cmd, cwd, { VERIFY_SANDBOX: "1" });
      return execFileSync(s.file, s.args, { cwd, stdio: "pipe" });
    };
    try {
      run("true");
    } catch {
      return; // already inside a sandbox: sandbox-exec cannot be nested
    }
    expect(() => run(`echo hi > ${JSON.stringify(path.join(cwd, "ok.txt"))}`)).not.toThrow();
    const outside = path.join(os.homedir(), `.vsb-test-${process.pid}`);
    expect(() => run(`echo hi > ${JSON.stringify(outside)}`)).toThrow();
    expect(existsSync(outside)).toBe(false);
  });
});
