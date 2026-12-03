import { spawn } from "node:child_process";
import type { Agent, AgentResponse, SendOptions, TaskContext, TokenUsage } from "../types.js";
import { formatContext } from "./context.js";
import { LineDecoder, parseClaudeCliLine, usageOf } from "./streamParsers.js";
import { verdictFor } from "./verdict.js";

class StreamFlagsUnsupported extends Error {}
/** The call used up its --max-turns budget (reading files) before answering; there is no answer text. */
export class MaxTurnsReached extends Error {}
class LeanFlagsUnsupported extends Error {}

interface ProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs the CLI with the prompt on stdin, not argv: a review prompt carries
 * the whole implementation, and a single argument that large can exceed the
 * OS limit (128 KB per argument on Linux). Closing stdin also means the CLI
 * never sits waiting for more input.
 */
function abortError(): Error {
  const err = new Error("stopped by the CEO");
  err.name = "AbortError";
  return err;
}

export function runCli(
  bin: string,
  args: string[],
  input: string,
  cwd: string | undefined,
  timeoutMs: number,
  onStdout?: (chunk: string) => void,
  signal?: AbortSignal,
  name = "claude CLI",
  startHint = " — set CLAUDE_CLI_COMMAND to the absolute path from `which claude`",
  onStderr?: (chunk: string) => void,
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const child = spawn(bin, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    const kill = () => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      kill();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      onStdout?.(chunk);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
      onStderr?.(chunk);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`could not start "${bin}" (${err.message})${startHint}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (aborted) reject(abortError());
      else if (timedOut) reject(new Error(`${name} timed out after ${Math.round(timeoutMs / 1000)}s`));
      else resolve({ code, stdout, stderr });
    });
    child.stdin.on("error", () => {
      // The process exited before reading all input; the close handler reports it.
    });
    child.stdin.end(input);
  });
}

/**
 * Drives the local `claude` CLI in headless mode (`claude -p`) instead of
 * calling the Claude API directly. Uses whatever subscription the CLI is
 * already logged in with on this machine (Pro/Max usage), not pay-per-token
 * API billing. Streams token-by-token via --output-format stream-json; if
 * the installed CLI doesn't know those flags, falls back to plain output
 * for the rest of the process's life.
 *
 * Token overhead: a default `claude -p` call carries Claude Code's whole
 * tool set, skills and MCP servers in its prompt — about 37,000 input tokens
 * for a one-word question, measured. This pipeline sends everything the
 * model needs in the prompt, so by default the built-in tools, MCP servers
 * and skills are switched off (~3,000 tokens, measured): `tools` = "" (the
 * default) is that lean mode, "Read,Grep,Glob" lets Claude open files from
 * the project itself (roughly 6,000-15,000 depending on the CLI's cache),
 * and "default" restores the full CLI.
 */
export function createClaudeCliAgent(
  opts: {
    command?: string;
    model?: string;
    cwd?: string;
    stream?: boolean;
    timeoutSec?: number;
    tools?: string;
    /**
     * Leave out what the directory it runs in would add: CLAUDE.md, project
     * settings and their hooks. For calls about something other than that
     * project — a video turn inside this repo was sent the whole CLAUDE.md
     * (a 33 KB prompt went out as 84 KB, measured 03/12/2026).
     */
    userSettingsOnly?: boolean;
  } = {},
): Agent {
  const bin = opts.command ?? "claude";
  const timeoutMs = (opts.timeoutSec ?? 900) * 1000;
  const modelArgs = (call: { model?: string }) => {
    const m = call.model ?? opts.model;
    return m ? ["--model", m] : [];
  };
  let streaming = opts.stream ?? true;
  const toolsSetting = opts.tools ?? "";
  // An old CLI that doesn't know these flags falls back to the full CLI instead of failing every call.
  let lean = toolsSetting !== "default";
  const leanArgs = (tools: string) =>
    lean ? ["--tools", tools, "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--disable-slash-commands"] : [];
  const sourceArgs = opts.userSettingsOnly ? ["--setting-sources", "user"] : [];

  interface CallSetup {
    cwd?: string;
    tools: string;
    maxTurns?: number;
    model?: string;
    permit?: boolean;
    timeoutMs?: number;
  }
  const turnArgs = (call: CallSetup) => [
    ...(lean && call.tools && call.maxTurns ? ["--max-turns", String(call.maxTurns)] : []),
    ...(call.permit && call.tools && call.tools !== "default" ? ["--allowedTools", call.tools] : []),
  ];

  async function runStreaming(input: string, call: CallSetup, onChunk?: (t: string) => void, signal?: AbortSignal): Promise<{ text: string; usage?: TokenUsage }> {
    const lines = new LineDecoder();
    let partial = "";
    let assistant = "";
    let sawDelta = false;
    let result: { text: string; isError: boolean; subtype?: string; usage?: TokenUsage } | undefined;
    const handle = (line: string): void => {
      const ev = parseClaudeCliLine(line);
      if (ev.delta) {
        sawDelta = true;
        partial += ev.delta;
        onChunk?.(ev.delta);
      }
      for (const tool of ev.tools ?? []) onChunk?.(`\n[${tool}] `);
      if (ev.assistantText) {
        assistant += ev.assistantText;
        if (!sawDelta) onChunk?.(ev.assistantText);
      }
      if (ev.result) result = ev.result;
    };
    const proc = await runCli(
      bin,
      ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", ...modelArgs(call), ...leanArgs(call.tools), ...sourceArgs, ...turnArgs(call)],
      input,
      call.cwd,
      call.timeoutMs ?? timeoutMs,
      (chunk) => lines.push(chunk).forEach(handle),
      signal,
    );
    lines.flush().forEach(handle);
    if (!result && proc.code !== 0) {
      if (lean && /unknown option[^\n]*(--tools|--strict-mcp-config|--mcp-config|--disable-slash-commands)/i.test(proc.stderr)) throw new LeanFlagsUnsupported(proc.stderr);
      if (/unknown option|output-format|include-partial-messages|--verbose/i.test(proc.stderr)) throw new StreamFlagsUnsupported(proc.stderr);
      throw new Error(`claude CLI exited with code ${proc.code}: ${proc.stderr.slice(-2000)}`);
    }
    if (result?.subtype === "error_max_turns") throw new MaxTurnsReached(`claude CLI used up its ${call.maxTurns} turns before answering`);
    if (result?.isError) throw new Error(`claude CLI reported an error: ${result.text.slice(0, 2000)}`);
    return { text: (result?.text || assistant || partial).trim(), usage: result?.usage };
  }

  /** One `--output-format json` call: the answer plus the tokens every turn of it used. */
  async function runJson(input: string, call: CallSetup, onChunk?: (t: string) => void, signal?: AbortSignal): Promise<{ text: string; usage?: TokenUsage }> {
    const proc = await runCli(bin, ["-p", "--output-format", "json", ...modelArgs(call), ...leanArgs(call.tools), ...sourceArgs, ...turnArgs(call)], input, call.cwd, call.timeoutMs ?? timeoutMs, undefined, signal);
    let obj: any;
    try {
      const parsed = JSON.parse(proc.stdout);
      obj = Array.isArray(parsed) ? parsed.find((x) => x?.type === "result") : parsed;
    } catch {
      obj = undefined;
    }
    // An error result (out of turns, …) may carry no "result" text: it still has to be told apart from a missing answer.
    if (obj?.subtype === "error_max_turns") throw new MaxTurnsReached(`claude CLI used up its ${call.maxTurns} turns before answering`);
    if (!obj || (typeof obj.result !== "string" && obj.is_error !== true)) {
      if (proc.code !== 0) {
        if (lean && /unknown option[^\n]*(--tools|--strict-mcp-config|--mcp-config|--disable-slash-commands)/i.test(proc.stderr)) throw new LeanFlagsUnsupported(proc.stderr);
        throw new Error(`claude CLI exited with code ${proc.code}: ${proc.stderr.slice(-2000)}`);
      }
      // No JSON where JSON was asked for: the answer still counts, the tokens are unknown.
      onChunk?.(proc.stdout.trim());
      return { text: proc.stdout.trim() };
    }
    if (obj.is_error === true) throw new Error(`claude CLI reported an error: ${String(obj.result ?? obj.subtype ?? "").slice(0, 2000)}`);
    onChunk?.(obj.result);
    return { text: obj.result.trim(), usage: usageOf(obj) };
  }

  async function runPlain(input: string, call: CallSetup, onChunk?: (t: string) => void, signal?: AbortSignal): Promise<{ text: string }> {
    const proc = await runCli(bin, ["-p", ...modelArgs(call), ...leanArgs(call.tools), ...sourceArgs, ...turnArgs(call)], input, call.cwd, call.timeoutMs ?? timeoutMs, undefined, signal);
    if (proc.code !== 0) {
      if (call.maxTurns && /max(imum)?[ _-]?turns/i.test(`${proc.stdout}\n${proc.stderr}`)) {
        throw new MaxTurnsReached(`claude CLI used up its ${call.maxTurns} turns before answering`);
      }
      if (lean && /unknown option[^\n]*(--tools|--strict-mcp-config|--mcp-config|--disable-slash-commands)/i.test(proc.stderr)) throw new LeanFlagsUnsupported(proc.stderr);
      throw new Error(`claude CLI exited with code ${proc.code}: ${proc.stderr.slice(-2000)}`);
    }
    const text = proc.stdout.trim();
    onChunk?.(text);
    return { text };
  }

  return {
    role: "claude",
    async send(prompt: string, context: TaskContext, sendOpts?: SendOptions): Promise<AgentResponse> {
      // With tools enabled ("Read,Grep,Glob" or "default"), headless
      // `claude -p` can check the actual project on disk — but only if it's
      // run from that project's directory: the task's own one when the call
      // names it, else the configured default.
      const input = `${prompt}\n\n${formatContext(context)}`;
      const signal = sendOpts?.signal;
      const call: CallSetup = {
        cwd: sendOpts?.cwd ?? opts.cwd,
        tools: sendOpts?.tools ?? toolsSetting,
        maxTurns: sendOpts?.maxTurns,
        model: sendOpts?.model,
        permit: sendOpts?.permitTools,
        timeoutMs: sendOpts?.timeoutSec ? sendOpts.timeoutSec * 1000 : undefined,
      };
      const attempt = async (): Promise<{ text: string; usage?: TokenUsage }> => {
        if (!streaming && sendOpts?.wantUsage) return runJson(input, call, sendOpts?.onChunk, signal);
        if (!streaming) return runPlain(input, call, sendOpts?.onChunk, signal);
        try {
          return await runStreaming(input, call, sendOpts?.onChunk, signal);
        } catch (err) {
          if (!(err instanceof StreamFlagsUnsupported)) throw err;
          streaming = false;
          return runPlain(input, call, sendOpts?.onChunk, signal);
        }
      };
      let out: { text: string; usage?: TokenUsage };
      try {
        out = await attempt();
      } catch (err) {
        if (!(err instanceof LeanFlagsUnsupported)) throw err;
        lean = false;
        out = await attempt();
      }
      const verdict = verdictFor(prompt, out.text);
      return { role: "claude", content: out.text, verdict, usage: out.usage };
    },
  };
}
