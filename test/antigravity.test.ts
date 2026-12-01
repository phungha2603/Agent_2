import { chmod, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createAntigravityRunner, newestQuota, parsePrintResult, parseQuota, servedModel } from "../src/agents/antigravity.js";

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
  it("returns the reply and usage, then deletes the conversation and the log", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = await fakeAgy(dir, { logModel: "gemini-4-neon-medium" });
    const workDir = path.join(dir, "work");
    const runner = createAntigravityRunner({ bin, model: "gemini-4-neon-medium", workDir, timeoutSec: 30, concurrency: 1, trackQuota: false });

    const res = await runner.ask("REVIEW: plan");

    expect(res).toEqual({ text: "OK\nVERDICT: APPROVE", usage: { inputTokens: 12000, outputTokens: 40, antigravity: { cachedTokens: 0, thinkingTokens: 0 } } });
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
    const runner = createAntigravityRunner({ bin, model: "gemini-4-neon-medium", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 1, trackQuota: false });
    await expect(runner.ask("hi")).rejects.toThrow(/did not confirm/);
  });

  it("fails on a non-success status", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-"));
    const bin = await fakeAgy(dir, { logModel: "m", status: "ERROR" });
    const runner = createAntigravityRunner({ bin, model: "m", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 1, trackQuota: false });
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
    const runner = createAntigravityRunner({ bin, model: "m", workDir, timeoutSec: 30, concurrency: 1, compactTokens, log: () => {}, trackQuota: false });
    const calls = async () => (await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n");
    return { dir, workDir, runner, calls };
  }

  it("continues one conversation per session and reports each turn's own tokens", async () => {
    const { workDir, runner, calls } = await setup();
    expect(await runner.ask("a", undefined, "video-1")).toEqual({ text: "turn 1", usage: { inputTokens: 1000, outputTokens: 10, antigravity: { cachedTokens: 5000, thinkingTokens: 0 } } });
    expect(await runner.ask("b", undefined, "video-1")).toEqual({ text: "turn 2", usage: { inputTokens: 1000, outputTokens: 10, antigravity: { cachedTokens: 5000, thinkingTokens: 0 } } });
    const all = await calls();
    expect(all[0]).not.toContain("--conversation");
    expect(all[1]).toContain("--conversation conv-1");
    expect(all.some((c) => c.startsWith("conversations clean"))).toBe(false);
    const saved = JSON.parse(await readFile(path.join(workDir, "sessions.json"), "utf8"));
    expect(saved["video-1"]).toMatchObject({ conversationId: "conv-1", contextTokens: 6000 });
  });

  it("runs /compact before a turn once the context passes the limit, counting it in that turn", async () => {
    const { runner, calls } = await setup(5_000);
    await runner.ask("a", undefined, "video-1");
    const second = await runner.ask("b", undefined, "video-1");
    const all = await calls();
    expect(all[1]).toMatch(/^-p \/compact .*--conversation conv-1/);
    expect(all[1]).not.toContain("--disable-slash-commands");
    expect(all[2]).toContain("--disable-slash-commands");
    expect(second).toEqual({ text: "turn 3", usage: { inputTokens: 2000, outputTokens: 20, antigravity: { cachedTokens: 10000, thinkingTokens: 0 } } });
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

/** `agy -p /usage` as the real one prints it: the Gemini group's weekly and 5-hour buckets. */
const usageJson = (weekly: number, fiveHour: number, reset = "2026-12-08T07:00:00Z") =>
  JSON.stringify({
    conversation_id: "",
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          { name: "Gemini Models", buckets: [{ id: "gemini-weekly", window: "weekly", remaining_fraction: weekly, reset_time: reset }, { id: "gemini-5h", window: "5h", remaining_fraction: fiveHour, reset_time: "2026-12-01T12:00:00Z" }] },
          { name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" }] },
        ],
      },
    },
  });

describe("Antigravity plan limits", () => {
  it("reads the Gemini group's limits from /usage", () => {
    expect(parseQuota(usageJson(0.9, 0.8), "t")).toEqual({ weekly: { remaining: 0.9, resetsAt: "2026-12-08T07:00:00Z" }, fiveHour: { remaining: 0.8, resetsAt: "2026-12-01T12:00:00Z" }, at: "t" });
    expect(parseQuota('{"status":"SUCCESS","response":"x"}')).toBeUndefined();
  });

  it("takes the newest of several readings: the lowest in the latest window", () => {
    const q = (w: number, f: number, reset = "w1") => ({ weekly: { remaining: w, resetsAt: reset }, fiveHour: { remaining: f, resetsAt: "f1" }, at: "t" });
    expect(newestQuota([q(0.9915, 0.9855), q(0.9826, 0.9799), q(0.9899, 0.9896)])).toMatchObject({ weekly: { remaining: 0.9826 }, fiveHour: { remaining: 0.9799 } });
    // A copy still in the old week reads lower but is out of date.
    expect(newestQuota([q(0.2, 0.9, "w1"), q(0.99, 0.9, "w2")])!.weekly).toEqual({ remaining: 0.99, resetsAt: "w2" });
    expect(newestQuota([])).toBeUndefined();
  });

  it("reads the limits around each turn, reusing a fresh reading as the next turn's start", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agy-q-"));
    const bin = path.join(dir, "agy");
    // The limit drops 0.0004 (weekly) per turn; every third /usage answer comes from a copy that lags a turn behind.
    await writeFile(
      bin,
      `#!/bin/bash
echo "$*" >> "${dir}/calls.txt"
if [ "$1" = "conversations" ]; then exit 0; fi
if [ "$2" = "/usage" ]; then
  until mkdir "${dir}/lock" 2>/dev/null; do sleep 0.01; done
  N=$(( $(cat "${dir}/reads" 2>/dev/null || echo 0) + 1 )); echo $N > "${dir}/reads"
  rmdir "${dir}/lock"
  T=$(cat "${dir}/turns" 2>/dev/null || echo 0)
  if [ $((N % 3)) -eq 0 ] && [ "$T" -gt 0 ]; then T=$((T - 1)); fi
  W=$(printf '%.6f' "$(echo "1 - 0.0004 * $T" | bc -l)"); F=$(printf '%.6f' "$(echo "1 - 0.0016 * $T" | bc -l)")
  printf '{"status":"SUCCESS","command":{"data":{"groups":[{"buckets":[{"id":"gemini-weekly","window":"weekly","remaining_fraction":%s,"reset_time":"w"},{"id":"gemini-5h","window":"5h","remaining_fraction":%s,"reset_time":"f"}]}]}}}\n' "$W" "$F"
  exit 0
fi
while [ $# -gt 0 ]; do if [ "$1" = "--log-file" ]; then LOG="$2"; fi; shift; done
printf 'Resolving model m\nPropagating selected model override to backend\n' > "$LOG"
echo $(( $(cat "${dir}/turns" 2>/dev/null || echo 0) + 1 )) > "${dir}/turns"
echo '{"conversation_id":"c","status":"SUCCESS","response":"ok","usage":{"input_tokens":10000,"output_tokens":300,"thinking_tokens":250,"cache_read_tokens":8000}}'
`,
    );
    await chmod(bin, 0o755);
    const runner = createAntigravityRunner({ bin, model: "m", workDir: path.join(dir, "work"), timeoutSec: 30, concurrency: 1 });
    const one = await runner.ask("a");
    const two = await runner.ask("b");
    expect(one.usage!.antigravity).toMatchObject({ cachedTokens: 8000, thinkingTokens: 250, quotaBefore: { weekly: { remaining: 1 } }, quota: { weekly: { remaining: expect.closeTo(0.9996, 6) } } });
    expect(two.usage!.antigravity!.quotaBefore).toEqual(one.usage!.antigravity!.quota);
    expect(two.usage!.antigravity!.quota!.weekly.remaining).toBeCloseTo(0.9992, 6);
    expect(two.usage!.antigravity!.quota!.fiveHour.remaining).toBeCloseTo(0.9968, 6);
    // The second turn starts from the first turn's last reading: no new reading before it.
    const calls = (await readFile(path.join(dir, "calls.txt"), "utf8")).trim().split("\n");
    const second = calls.findIndex((c) => c.startsWith("-p b"));
    expect(calls[second - 1]).toMatch(/^(-p \/usage|conversations clean)/);
    expect(calls.slice(0, second).filter((c) => c.startsWith("-p a")).length).toBe(1);
  });
});
