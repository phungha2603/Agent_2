import { verifySpawnArgs } from "./sandbox.js";
import { spawn } from "node:child_process";
import { childEnv } from "../integrations/video/env.js";
import type { VerificationResult } from "../types.js";

export interface VerifyConfig {
  /** Directory to run the commands in (the project Muse is writing code into). */
  cwd: string;
  /** Shell commands run in sequence, e.g. ["npm install", "npm run build", "npm test"]. */
  commands: string[];
  /** Per command; a hung test must not hold the workspace lock forever. Default VERIFY_COMMAND_TIMEOUT_SEC or 1800. */
  timeoutSec?: number;
  /** Stop/Reset from the CEO: kills the running command's whole process group. */
  signal?: AbortSignal;
}

const MAX_OUTPUT = 10 * 1024 * 1024;
const KILL_GRACE_MS = 3000;

interface CommandResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
  aborted: boolean;
  error?: string;
}

/** Keeps the head and the tail of an oversized stream: the build error is usually at the end. */
function capped() {
  const half = MAX_OUTPUT / 2;
  let head = "";
  let tail = "";
  let dropped = false;
  return {
    push(chunk: string) {
      if (head.length < half) {
        const room = half - head.length;
        head += chunk.slice(0, room);
        chunk = chunk.slice(room);
      }
      if (!chunk) return;
      tail += chunk;
      if (tail.length > half) {
        tail = tail.slice(tail.length - half);
        dropped = true;
      }
    },
    text: () => (dropped ? `${head}\n…[output truncated]…\n${tail}` : head + tail),
  };
}

function killGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (!pid) return;
  try {
    process.kill(-pid, signal);
  } catch {
    // ESRCH: the group is already gone.
  }
}

function runCommand(command: string, cwd: string, timeoutMs: number, signal?: AbortSignal): Promise<CommandResult> {
  return new Promise((resolve) => {
    const out = capped();
    const err = capped();
    let timedOut = false;
    let aborted = false;
    let settled = false;
    // detached: the shell leads its own process group, so a kill reaches xcodebuild/vitest/dev servers too.
    const run = verifySpawnArgs(command, cwd);
    const child = spawn(run.file, run.args, { cwd, env: childEnv({ CI: "1" }), detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let escalate: NodeJS.Timeout | undefined;
    const stop = () => {
      killGroup(child.pid, "SIGTERM");
      escalate ??= setTimeout(() => killGroup(child.pid, "SIGKILL"), KILL_GRACE_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      stop();
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (code: number | null, error?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (escalate) clearTimeout(escalate);
      signal?.removeEventListener("abort", onAbort);
      // Leftover background children of a finished command must not outlive it.
      killGroup(child.pid, "SIGKILL");
      resolve({ stdout: out.text(), stderr: err.text(), code, timedOut, aborted, error });
    };
    child.stdout.setEncoding("utf8").on("data", (d: string) => out.push(d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => err.push(d));
    child.on("error", (e) => finish(null, e.message));
    child.on("close", (code) => finish(code));
  });
}

/**
 * Runs real commands and reports pass/fail from their actual exit codes.
 * This is the only thing allowed to say work is "done" — no agent's own
 * claim of success is trusted.
 */
export async function runVerification(config: VerifyConfig): Promise<VerificationResult> {
  if (!config.commands.length) {
    return {
      passed: false,
      log: "No verification commands are configured for this task — nothing proves the code builds or its tests pass. Set the project's build/test commands on the plan (or VERIFY_COMMANDS for a single task).",
    };
  }
  const logs: string[] = [];
  const timeoutSec = config.timeoutSec ?? (Number(process.env.VERIFY_COMMAND_TIMEOUT_SEC) || 1800);
  for (const command of config.commands) {
    logs.push(`$ ${command}`);
    const r = await runCommand(command, config.cwd, timeoutSec * 1000, config.signal);
    if (r.stdout.trim()) logs.push(r.stdout.trim());
    if (r.stderr.trim()) logs.push(r.stderr.trim());
    if (r.aborted) {
      logs.push("FAILED: stopped by the CEO — killed.");
      return { passed: false, log: logs.join("\n") };
    }
    if (r.timedOut) {
      logs.push(`FAILED: timed out after ${timeoutSec}s (VERIFY_COMMAND_TIMEOUT_SEC) — killed.`);
      return { passed: false, log: logs.join("\n") };
    }
    if (r.error || r.code !== 0) {
      logs.push(`FAILED: ${r.error ?? `Command failed with exit code ${r.code}`}`);
      return { passed: false, log: logs.join("\n") };
    }
  }
  return { passed: true, log: logs.join("\n") };
}
