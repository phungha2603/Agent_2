import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const q = (p: string) => JSON.stringify(path.resolve(p));
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/**
 * macOS Seatbelt profile for the build/test commands of a verification (VERIFY_SANDBOX=1): they may write only
 * inside the project directory, the temp folders and any `extraWrite` (build caches such as ~/.npm), and may not read
 * the host's credentials. Later rules win in Seatbelt, so the deny comes after the broad allow.
 */
export function verifySandboxProfile(opts: { cwd: string; extraWrite?: string[]; home?: string }): string {
  const home = opts.home ?? os.homedir();
  const secrets = [".ssh", ".aws", ".gnupg", ".env", ".netrc", path.join(".config", "gh")].map((p) => path.join(home, p));
  const writable = [opts.cwd, "/tmp", "/private/tmp", "/private/var/folders", ...(opts.extraWrite ?? [])];
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    ...writable.map((d) => `(allow file-write* (subpath ${q(d)}))`),
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/(fd|pts|ttys?)"))',
    ...secrets.map((d) => `(deny file-read* file-write* (subpath ${q(d)}))`),
  ].join("\n") + "\n";
}

/** The command line to spawn for `command`: wrapped in sandbox-exec when VERIFY_SANDBOX=1 and the tool exists, else plain sh. */
export function verifySpawnArgs(command: string, cwd: string, env: NodeJS.ProcessEnv = process.env): { file: string; args: string[]; sandboxed: boolean } {
  if (env.VERIFY_SANDBOX === "1" && process.platform === "darwin" && existsSync(SANDBOX_EXEC)) {
    const extra = (env.VERIFY_SANDBOX_WRITE ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => (s.startsWith("~/") ? path.join(os.homedir(), s.slice(2)) : s));
    return { file: SANDBOX_EXEC, args: ["-p", verifySandboxProfile({ cwd, extraWrite: extra }), "/bin/sh", "-c", command], sandboxed: true };
  }
  return { file: "/bin/sh", args: ["-c", command], sandboxed: false };
}
