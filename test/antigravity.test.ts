import { chmod, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AntigravityBlocked, AntigravitySignedOut, agyBlockedFailure, createAntigravityRunner, parsePrintResult, servedModel, tokenExpiry } from "../src/agents/antigravity.js";

/** A stand-in for `agy`: logs its args, writes the log the real one writes, prints the JSON result. */
async function fakeAgy(dir: string, opts: { logModel: string; status?: string }) {
  const bin = path.join(dir, "agy");
  await writeFile(
    bin,
    `#!/bin/sh
echo "$*" >> "${dir}/calls.txt"
if [ "$1" = "conversations" ]; then exit 0; fi
while [ $# -gt 0 ]; do
  if [ "$1" = "--log-file" ]; then LOG="$2"; fi
  shift
done
printf 'Resolving model ${opts.logModel}\\nPropagating selected model override to backend: label="X"\\n' > "$LOG"
echo 'warning: something'
echo '{"conversation_id":"c-1","status":"${opts.status ?? "SUCCESS"}","response":"OK\\\\nVERDICT: APPROVE","usage":{"input_tokens":12000,"output_tokens":40}}'
`,
  );
  await chmod(bin, 0o755);
  return bin;
}

describe("createAntigravityRunner", () => {
  it("returns the reply, then deletes the conversation and the log", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = await fakeAgy(dir, { logModel: "gemini-4-neon-medium" });
    const workDir = path.join(dir, "work");
    const runner = createAntigravityRunner({ bin, model: "gemini-4-neon-medium", workDir, timeoutSec: 30, concurrency: 1 });

    const res = await runner.ask("REVIEW: plan");

    expect(res).toEqual({ text: "OK\nVERDICT: APPROVE"});
    const calls = (await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n");
    expect(calls[0]).toContain("--model gemini-4-neon-medium");
    expect(calls[0]).toContain("--disable-slash-commands");
    expect(calls[0]).not.toContain("--dangerously-skip-permissions");
    expect(calls[1]).toBe("conversations clean -y c-1");
    expect(await readdir(workDir)).toEqual([]);
  });

  it("fails when agy's log does not show the requested model", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = await fakeAgy(dir, { logModel: "gemini-3.5-flash" });
    const runner = createAntigravityRunner({ bin, model: "gemini-4-neon-medium", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 1 });
    await expect(runner.ask("hi")).rejects.toThrow(/did not confirm/);
  });

  it("fails on a non-success status", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = await fakeAgy(dir, { logModel: "m", status: "ERROR" });
    const runner = createAntigravityRunner({ bin, model: "m", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 1 });
    await expect(runner.ask("hi")).rejects.toThrow(/status ERROR/);
  });
});

describe("parsePrintResult / servedModel", () => {
  it("finds the JSON line after warnings", () => {
    expect(parsePrintResult('warning: x\n{"status":"SUCCESS","response":"r"}\n')).toEqual({ status: "SUCCESS", response: "r" });
    expect(parsePrintResult("no json")).toBeUndefined();
  });

  it("needs the model resolved and sent to the backend", () => {
    expect(servedModel("Resolving model a\nPropagating selected model override to backend", "a")).toBe(true);
    expect(servedModel("Resolving model a", "a")).toBe(false);
    expect(servedModel("Resolving model b\nPropagating selected model override to backend", "a")).toBe(false);
  });
});

/**
 * A stand-in `agy` with conversations: usage is reported as totals over the
 * conversation (like the real one: 1000 new + 5000 cached input per turn), a
 * conversation listed in gone.txt can't be continued.
 */
async function sessionAgy(dir: string) {
  const bin = path.join(dir, "agy");
  await writeFile(
    bin,
    `#!/bin/bash
echo "$*" >> "${dir}/calls.txt"
if [ "$1" = "conversations" ]; then exit 0; fi
while [ $# -gt 0 ]; do
  case "$1" in
    -p) P="$2"; shift;;
    --log-file) LOG="$2"; shift;;
    --conversation) CONV="$2"; shift;;
  esac
  shift
done
printf 'Resolving model m\\nPropagating selected model override to backend\\n' > "$LOG"
if [ -n "$CONV" ] && grep -qx "$CONV" "${dir}/gone.txt" 2>/dev/null; then echo '{"status":"ERROR"}'; exit 1; fi
if [ -z "$CONV" ]; then N=$(( $(cat "${dir}/next" 2>/dev/null || echo 0) + 1 )); echo $N > "${dir}/next"; CONV="conv-$N"; fi
T=$(( $(cat "${dir}/$CONV.turns" 2>/dev/null || echo 0) + 1 )); echo $T > "${dir}/$CONV.turns"
echo "{\\"conversation_id\\":\\"$CONV\\",\\"status\\":\\"SUCCESS\\",\\"response\\":\\"turn $T\\",\\"usage\\":{\\"input_tokens\\":$((T*1000)),\\"output_tokens\\":$((T*10)),\\"cache_read_tokens\\":$((T*5000))}}"
`,
  );
  await chmod(bin, 0o755);
  return bin;
}

describe("createAntigravityRunner sessions", () => {
  async function setup(compactTokens = 100_000) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-s-"));
    const bin = await sessionAgy(dir);
    const workDir = path.join(dir, "work");
    const runner = createAntigravityRunner({ bin, model: "m", workDir, timeoutSec: 30, concurrency: 1, compactTokens, log: () => {} });
    const calls = async () => (await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n");
    return { dir, workDir, runner, calls };
  }

  it("continues one conversation per session and keeps its context size", async () => {
    const { workDir, runner, calls } = await setup();
    expect(await runner.ask("a", undefined, "video-1")).toEqual({ text: "turn 1"});
    expect(await runner.ask("b", undefined, "video-1")).toEqual({ text: "turn 2"});
    const all = await calls();
    expect(all[0]).not.toContain("--conversation");
    expect(all[1]).toContain("--conversation conv-1");
    expect(all.some((c) => c.startsWith("conversations clean"))).toBe(false);
    const saved = JSON.parse(await readFile(path.join(workDir, "sessions.json"), "utf8"));
    expect(saved["video-1"]).toMatchObject({ conversationId: "conv-1", contextTokens: 6000 });
  });

  it("runs /compact before a turn once the context passes the limit", async () => {
    const { runner, calls } = await setup(5_000);
    await runner.ask("a", undefined, "video-1");
    const second = await runner.ask("b", undefined, "video-1");
    const all = await calls();
    expect(all[1]).toMatch(/^-p \/compact .*--conversation conv-1/);
    expect(all[1]).not.toContain("--disable-slash-commands");
    expect(all[2]).toContain("--disable-slash-commands");
    expect(second).toEqual({ text: "turn 3"});
  });

  it("starts over once when the conversation can't be continued", async () => {
    const { dir, runner, calls } = await setup();
    await runner.ask("a", undefined, "video-1");
    await writeFile(path.join(dir, "gone.txt"), "conv-1\n");
    expect((await runner.ask("b", undefined, "video-1")).text).toBe("turn 1");
    expect(await calls()).toContain("conversations clean -y conv-1");
  });

  it("deletes the conversation when the session ends", async () => {
    const { workDir, runner, calls } = await setup();
    await runner.ask("a", undefined, "video-1");
    await runner.end("video-1");
    expect(await calls()).toContain("conversations clean -y conv-1");
    expect(JSON.parse(await readFile(path.join(workDir, "sessions.json"), "utf8"))).toEqual({});
    expect(existsSync(workDir)).toBe(true);
  });
});

describe("Antigravity sign-in", () => {
  const stamp = (ms: number) => `${new Date(ms).toISOString().replace("T", " ").replace("Z", "000")} +0000 UTC`;

  it("reads the latest token expiry from agy's log", () => {
    const log = "keyring.go:64] keyringAuth: loaded token, expiry=2026-12-03 14:26:38.083499 +0700 +07 expired=false\nbrowser.go:268] token refreshed, new expiry=2026-12-03 15:22:41.535678 +0700 +07 m=+3599.2";
    expect(tokenExpiry(log)).toBe(Date.parse("2026-12-03T15:22:41+07:00"));
    expect(tokenExpiry("no such line")).toBeUndefined();
  });

  it("fails with AntigravitySignedOut, at once on the next call, and keeps the session", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = path.join(dir, "agy");
    await writeFile(bin, `#!/bin/sh\necho "$*" >> "${dir}/calls.txt"\necho 'Authentication required. Please visit the URL to log in:'\necho '  https://accounts.google.com/o/oauth2/auth'\nexec sleep 20\n`);
    await chmod(bin, 0o755);
    const workDir = path.join(dir, "work");
    const runner = createAntigravityRunner({ bin, model: "m", workDir, timeoutSec: 30, concurrency: 2 });
    const t = Date.now();
    await expect(runner.ask("hi", undefined, "video-1")).rejects.toBeInstanceOf(AntigravitySignedOut);
    await expect(runner.ask("again")).rejects.toBeInstanceOf(AntigravitySignedOut);
    expect(Date.now() - t).toBeLessThan(10_000);
    expect((await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n")).toHaveLength(1);
  });

  it("stops every call once Google blocks the account, until unblock", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = path.join(dir, "agy");
    const url = "https://accounts.google.com/v3/signin/continue?plt=AKg" + "x".repeat(400);
    await writeFile(
      bin,
      `#!/bin/sh\necho "$*" >> "${dir}/calls.txt"\nif [ "$1" = "conversations" ]; then exit 0; fi\necho 'error: Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue.' >&2\necho '${url}' >&2\nexit 1\n`,
    );
    await chmod(bin, 0o755);
    const told: AntigravityBlocked[] = [];
    const runner = createAntigravityRunner({ bin, model: "m", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 2, onBlocked: (e) => told.push(e), log: () => {} });
    const err = await runner.ask("hi", undefined, "video-1").catch((e) => e);
    expect(err).toBeInstanceOf(AntigravityBlocked);
    expect(err.verifyUrl).toBe(url);
    expect(err.message).toContain(url);
    await expect(runner.ask("again")).rejects.toBeInstanceOf(AntigravityBlocked);
    expect(told).toHaveLength(1);
    expect(runner.blocked?.()).toBe(err);
    expect((await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n")).toHaveLength(1);

    runner.unblock?.();
    expect(runner.blocked?.()).toBeUndefined();
    await expect(runner.ask("after")).rejects.toBeInstanceOf(AntigravityBlocked);
    expect(told).toHaveLength(2);
  });

  it("reads Google's block from agy's output, and nothing else", () => {
    expect(agyBlockedFailure('error: Verification Required\nAGY_ERROR: {"short_error":"PERMISSION_DENIED (code 403): Verify your account to continue."}')).toEqual({});
    expect(agyBlockedFailure("quota exceeded, resets in 2h")).toBeUndefined();
  });

  it("does not take a reply that quotes the sign-in words for a sign-out", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = path.join(dir, "agy");
    await writeFile(
      bin,
      `#!/bin/sh\nif [ "$1" = "conversations" ]; then exit 0; fi\nwhile [ $# -gt 0 ]; do if [ "$1" = "--log-file" ]; then LOG="$2"; fi; shift; done\nprintf 'Resolving model m\\nPropagating selected model override to backend\\n' > "$LOG"\necho '{"conversation_id":"c","status":"SUCCESS","response":"Authentication required. Please visit the page","usage":{}}'\n`,
    );
    await chmod(bin, 0o755);
    const runner = createAntigravityRunner({ bin, model: "m", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 1 });
    expect((await runner.ask("hi")).text).toContain("Authentication required");
  });

  it("starts processes one after another until a log tells an expiry that is far away", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = path.join(dir, "agy");
    // Each process tells when it starts and when it has loaded its token; only the first has to renew (slow).
    await writeFile(
      bin,
      `#!/bin/sh
if [ "$1" = "conversations" ]; then exit 0; fi
echo start >> "${dir}/calls.txt"
while [ $# -gt 0 ]; do if [ "$1" = "--log-file" ]; then LOG="$2"; fi; shift; done
if [ ! -f "${dir}/renewed" ]; then sleep 0.6; touch "${dir}/renewed"; fi
sleep 0.2 # loading a token takes a moment: without it, on a busy machine one process is done before the next has started
printf 'token refreshed, new expiry=${stamp(Date.now() + 3_600_000)}\\nResolving model m\\nPropagating selected model override to backend\\n' > "$LOG"
echo auth >> "${dir}/calls.txt"
sleep 0.3
echo '{"conversation_id":"c","status":"SUCCESS","response":"ok","usage":{}}'
`,
    );
    await chmod(bin, 0o755);
    const runner = createAntigravityRunner({ bin, model: "m", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 3 });
    await Promise.all([runner.ask("a"), runner.ask("b"), runner.ask("c")]);
    const order = (await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n");
    // The first alone until its token is there; the other two then start together.
    expect(order).toEqual(["start", "auth", "start", "start", "auth", "auth"]);
    await runner.ask("d");
  });
});
