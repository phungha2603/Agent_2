import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createClaudeCliAgent } from "../src/agents/claude-cli.js";

/** A stand-in `claude`: prints the arguments it received as its answer, or rejects the lean flags like an old CLI would. */
function fakeClaude(rejectLeanFlags = false): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "fake-claude-")), "claude");
  writeFileSync(
    file,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
process.stdin.resume();
process.stdin.on("data", () => {});
process.stdin.on("end", () => {
  if (${rejectLeanFlags} && args.includes("--tools")) {
    process.stderr.write("error: unknown option '--tools'\\n");
    process.exit(1);
  }
  console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(args.concat(["CWD=" + process.cwd()])) }));
});
`,
  );
  chmodSync(file, 0o755);
  return file;
}

const argsOf = async (agent: ReturnType<typeof createClaudeCliAgent>) => JSON.parse((await agent.send("x", { title: "t" })).content) as string[];

describe("Claude CLI lean mode", () => {
  it("turns off built-in tools, MCP servers and skills by default", async () => {
    const args = await argsOf(createClaudeCliAgent({ command: fakeClaude() }));
    expect(args).toEqual(expect.arrayContaining(["--tools", "", "--strict-mcp-config", "--disable-slash-commands"]));
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--mcp-config") + 1]).toBe('{"mcpServers":{}}');
  });

  it("leaves the project's CLAUDE.md and settings out when asked", async () => {
    const own = await argsOf(createClaudeCliAgent({ command: fakeClaude(), userSettingsOnly: true }));
    expect(own[own.indexOf("--setting-sources") + 1]).toBe("user");
    expect(await argsOf(createClaudeCliAgent({ command: fakeClaude() }))).not.toContain("--setting-sources");
  });

  it("can allow just file reading, or restore the full CLI", async () => {
    const read = await argsOf(createClaudeCliAgent({ command: fakeClaude(), tools: "Read,Grep,Glob" }));
    expect(read[read.indexOf("--tools") + 1]).toBe("Read,Grep,Glob");
    const full = await argsOf(createClaudeCliAgent({ command: fakeClaude(), tools: "default" }));
    expect(full).not.toContain("--tools");
    expect(full).not.toContain("--strict-mcp-config");
  });

  it("lets one call read the task's own project: per-call tools and working directory win over the agent's defaults", async () => {
    const project = mkdtempSync(path.join(tmpdir(), "project-"));
    const agent = createClaudeCliAgent({ command: fakeClaude(), cwd: tmpdir() });
    const args = JSON.parse((await agent.send("x", { title: "t" }, { tools: "Read,Grep,Glob", cwd: project })).content) as string[];
    expect(args[args.indexOf("--tools") + 1]).toBe("Read,Grep,Glob");
    expect(args.at(-1)).toMatch(new RegExp(`CWD=.*${path.basename(project)}$`));
    const plain = await argsOf(agent); // the next call without options is back to the lean default
    expect(plain[plain.indexOf("--tools") + 1]).toBe("");
  });

  it("falls back to the full CLI, once, when an old CLI doesn't know the flags", async () => {
    const agent = createClaudeCliAgent({ command: fakeClaude(true) });
    const first = await argsOf(agent);
    expect(first).not.toContain("--tools");
    expect(first).toContain("--output-format"); // streaming still on
    expect(await argsOf(agent)).not.toContain("--tools"); // and it stays off, no repeated failing attempt
  });
});

describe("Claude CLI fallbacks", () => {
  it("keeps --setting-sources user when only --tools was rejected", async () => {
    const agent = createClaudeCliAgent({ command: fakeClaude(true), userSettingsOnly: true });
    const args = await argsOf(agent);
    expect(args).not.toContain("--tools");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("user");
  });

  it("kills the CLI's whole process group on Stop", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "fake-claude-kill-"));
    const pidFile = path.join(dir, "child.pid");
    const file = path.join(dir, "claude");
    writeFileSync(
      file,
      `#!/bin/sh
sleep 30 &
echo $! > ${pidFile}
wait
`,
    );
    chmodSync(file, 0o755);
    const ac = new AbortController();
    const agent = createClaudeCliAgent({ command: file });
    const p = agent.send("x", { title: "t" }, { signal: ac.signal });
    await new Promise((r) => setTimeout(r, 400));
    ac.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    await new Promise((r) => setTimeout(r, 200));
    const { readFileSync } = await import("node:fs");
    let alive = true;
    try {
      process.kill(Number(readFileSync(pidFile, "utf8")), 0);
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  });
});

describe("Claude CLI turn budget", () => {
  it("passes --max-turns only to a call that has tools, and reports running out as MaxTurnsReached", async () => {
    const { MaxTurnsReached } = await import("../src/agents/claude-cli.js");
    const file = path.join(mkdtempSync(path.join(tmpdir(), "fake-claude-turns-")), "claude");
    writeFileSync(
      file,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
process.stdin.resume(); process.stdin.on("data", () => {});
process.stdin.on("end", () => {
  const i = args.indexOf("--max-turns");
  if (i !== -1 && args[i + 1] === "1") {
    console.log(JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, num_turns: 2 }));
    return;
  }
  console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(args) }));
});
`,
    );
    chmodSync(file, 0o755);
    const agent = createClaudeCliAgent({ command: file });
    const withTools = JSON.parse((await agent.send("x", { title: "t" }, { tools: "Read", maxTurns: 8 })).content) as string[];
    expect(withTools[withTools.indexOf("--max-turns") + 1]).toBe("8");
    const noTools = JSON.parse((await agent.send("x", { title: "t" }, { tools: "", maxTurns: 8 })).content) as string[];
    expect(noTools).not.toContain("--max-turns");
    await expect(agent.send("x", { title: "t" }, { tools: "Read", maxTurns: 1 })).rejects.toBeInstanceOf(MaxTurnsReached);
  });
});

describe("Claude CLI keeps what it read when it runs out of turns", () => {
  it("attaches the tool results of the turns that did run to MaxTurnsReached", async () => {
    const { MaxTurnsReached } = await import("../src/agents/claude-cli.js");
    const file = path.join(mkdtempSync(path.join(tmpdir(), "fake-claude-opened-")), "claude");
    writeFileSync(
      file,
      `#!/usr/bin/env node
process.stdin.resume(); process.stdin.on("data", () => {});
process.stdin.on("end", () => {
  const out = (o) => console.log(JSON.stringify(o));
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/p/src/big.py" } }] } });
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "1\tdef important(): pass" }] } });
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t2", name: "Grep", input: { pattern: "important" } }] } });
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", content: [{ type: "text", text: "src/big.py:1:def important" }] }] } });
  out({ type: "result", subtype: "error_max_turns", is_error: true, num_turns: 3 });
});
`,
    );
    chmodSync(file, 0o755);
    const agent = createClaudeCliAgent({ command: file });
    const err: any = await agent.send("x", { title: "t" }, { tools: "Read", maxTurns: 2, onChunk: () => {} }).catch((e) => e);
    expect(err).toBeInstanceOf(MaxTurnsReached);
    expect(err.opened).toEqual([
      { label: "Read /p/src/big.py", text: "1\tdef important(): pass" },
      { label: "Grep important", text: "src/big.py:1:def important" },
    ]);
  });
});
