import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { advance, allowedFilesFrom, applyImplementation, createTask, fileAllowed, specProblem, type PipelineConfig } from "../src/orchestrator/pipeline.js";
import { createMockAgent } from "../src/agents/mock.js";
import { formatContext } from "../src/agents/context.js";
import { verdictFor } from "../src/agents/verdict.js";
import { museReplyOrThrow } from "../src/agents/muse.js";
import type { Agent, AgentResponse, SendOptions, TaskContext } from "../src/types.js";

const sandbox = () => mkdtempSync(path.join(tmpdir(), "guards-"));
const cfg = (over: Partial<PipelineConfig> = {}): PipelineConfig => ({
  verify: { cwd: sandbox(), commands: ["true"] },
  maxImplementationAttempts: 2,
  maxReviewRejections: 3,
  ...over,
});
const agents = (o: Partial<{ gemini: Agent; claude: Agent; muse: Agent }> = {}) => ({
  gemini: o.gemini ?? createMockAgent("gemini"),
  claude: o.claude ?? createMockAgent("claude"),
  muse: o.muse ?? createMockAgent("muse"),
});
const replying = (role: Agent["role"], ...replies: string[]): Agent & { calls: { prompt: string; opts?: SendOptions }[] } => {
  const calls: { prompt: string; opts?: SendOptions }[] = [];
  return {
    role,
    calls,
    async send(prompt: string, _ctx: TaskContext, opts?: SendOptions): Promise<AgentResponse> {
      calls.push({ prompt, opts });
      const content = replies.length > 1 ? replies.shift()! : replies[0];
      return { role, content, verdict: verdictFor(prompt, content) };
    },
  };
};

describe("implementation guards (no files / broken files never reach verification)", () => {
  it("an empty Muse reply is a failed attempt, not a verified one — and out of budget it is rejected", async () => {
    const task = createTask("Empty");
    task.stage = "implementation";
    const c = cfg();
    const a = agents({ muse: replying("muse", "Sorry, I ran out of time.") });
    await advance(task, a, c);
    expect(task.stage).toBe("implementation");
    expect(task.context.reviewFeedback?.[0]).toMatch(/contained no files/);
    expect(task.alerts?.map((x) => x.kind)).toContain("no_files");
    await advance(task, a, c);
    expect(task.stage).toBe("rejected");
    expect(task.history.some((h) => h.summary === "Verification passed.")).toBe(false);
  });

  it("refuses the whole attempt — writes nothing — when any file is unfenced or corrupted", async () => {
    const task = createTask("Corrupt");
    task.stage = "implementation";
    const c = cfg();
    task.context.implementationDiff =
      "FILE: ok.py\n```python\nx = 1\n```\n" +
      'FILE: run.sh\n```bash\n#!/usr/bin/env bash\nexport PATH="\n𝐻\n𝑂\n𝑀\n𝐸\n"\n```\n' +
      "FILE: loose.txt\nno fence here\n";
    task.implementationAttempts = 1;
    await applyImplementation(task, c);
    expect(task.stage).toBe("implementation");
    expect(existsSync(path.join(c.verify.cwd, "ok.py"))).toBe(false);
    const fb = task.context.reviewFeedback!.join("\n");
    expect(fb).toMatch(/run\.sh[\s\S]*math-styled/);
    expect(fb).toMatch(/loose\.txt[\s\S]*fenced code block/);
  });
});

describe("verification guards", () => {
  it("fails with no commands configured instead of passing on a placeholder", async () => {
    const task = createTask("No commands");
    task.stage = "verification";
    await advance(task, agents(), cfg({ verify: { cwd: sandbox(), commands: [] } }));
    expect(task.context.verificationLog).toMatch(/No verification commands/);
    expect(task.stage).toBe("implementation");
  });

  it("re-checks the written files on disk even when the project's own commands pass", async () => {
    const c = cfg();
    writeFileSync(path.join(c.verify.cwd, "gen.py"), 'def f():\n"""doc"""\nreturn 1\n');
    const task = createTask("Broken on disk");
    task.stage = "verification";
    task.implementationAttempts = 1;
    task.context.implementationFiles = ["gen.py"];
    await advance(task, agents(), c);
    expect(task.context.verificationLog).toMatch(/Syntax check[\s\S]*FAILED[\s\S]*gen\.py/);
    expect(task.stage).toBe("implementation");
  });

  it("warns when the verification commands never mention what was written", async () => {
    const c = cfg();
    writeFileSync(path.join(c.verify.cwd, "feature.py"), "x = 1\n");
    const task = createTask("Coverage");
    task.stage = "verification";
    task.context.implementationFiles = ["feature.py"];
    await advance(task, agents(), c); // `true` tests nothing
    expect(task.stage).toBe("review_gemini");
    expect(task.alerts?.find((a) => a.kind === "verify_coverage")?.level).toBe("warn");

    const covered = createTask("Covered");
    covered.stage = "verification";
    covered.context.implementationFiles = ["feature.py"];
    await advance(covered, agents(), cfg({ verify: { cwd: c.verify.cwd, commands: ["python3 -I feature.py"] } }));
    expect((covered.alerts ?? []).some((a) => a.kind === "verify_coverage")).toBe(false);
  });
});

describe("architecture guards", () => {
  const FAKE_TOOL = "I'll check what's actually on disk first.\n\n<function_calls>\n<invoke name=\"Bash\">\n<parameter name=\"command\">find .</parameter>\n</invoke>\n</function_calls>";
  const GUIDE = "Implementation guide.\n" + "- file.ts: does the thing, with the exact interface described here.\n".repeat(5) + "FILES: file.ts";

  it("recognises a fake tool call or a one-line note as not-a-guide", () => {
    expect(specProblem(FAKE_TOOL, { requireLength: true })).toMatch(/tool call/);
    expect(specProblem("I'll look at the files first.", { requireLength: true })).toMatch(/characters/);
    expect(specProblem(GUIDE, { requireLength: true })).toBeUndefined();
    // The shapes Claude actually wrote in the VocabApp run.
    expect(specProblem("I'll inspect first.\n\n**Tool: bash**\n\nInput: ...", { requireLength: false })).toMatch(/tool call/);
    expect(specProblem("I'll inspect first.\n\n**1 tool use**\n\nls -la", { requireLength: false })).toMatch(/tool call/);
  });

  it("asks Claude again instead of handing an empty spec to Gemini, in the task's project with read-only tools", async () => {
    const claude = replying("claude", FAKE_TOOL, GUIDE);
    const task = createTask("Spec");
    task.stage = "architecture";
    const c = cfg();
    await advance(task, agents({ claude }), c);
    expect(task.context.architectureSpec).toBe(GUIDE);
    expect(task.stage).toBe("architecture_review");
    expect(claude.calls).toHaveLength(2);
    expect(claude.calls[1].prompt).toMatch(/could not be used/);
    expect(claude.calls[0].opts).toMatchObject({ cwd: c.verify.cwd, tools: "Read,Grep,Glob" });
    expect(task.alerts?.map((a) => a.kind)).toContain("spec_rewritten");
  });

  it("errors out (visible to the CEO) rather than looping when Claude never produces a guide", async () => {
    const task = createTask("Never");
    task.stage = "architecture";
    await expect(advance(task, agents({ claude: replying("claude", FAKE_TOOL) }), cfg())).rejects.toThrow(/usable architecture guide/);
  });

  it("a Gemini reply saying REJECTED really sends the spec back", async () => {
    const task = createTask("Review");
    task.stage = "architecture_review";
    task.context.architectureSpec = GUIDE;
    const gemini = replying("gemini", "REJECTED\n\nThe spec is empty.", "VERDICT: REJECT");
    await advance(task, agents({ gemini }), cfg());
    expect(task.stage).toBe("architecture");
    expect(task.context.reviewFeedback?.[0]).toMatch(/spec is empty/);
  });
});

describe("review evidence and alerts", () => {
  it("puts the orchestrator's own verification log first and labels the engineer's claims as unverified", () => {
    const text = formatContext({ title: "t", implementationDiff: "All verified in my sandbox!", verificationLog: "$ swift test\nok", implementationFiles: ["a.swift"] });
    expect(text.indexOf("Verification log (commands the orchestrator actually ran")).toBeLessThan(text.indexOf("Implementation (engineer's reply"));
    expect(text).toMatch(/unverified statement/);
    expect(text).toMatch(/Files written to the project this attempt ---\n- a\.swift/);
  });

  it("a Gemini outage leaves a red warning: only one engine reviewed the work", async () => {
    const task = createTask("Down");
    task.stage = "review_gemini";
    const gemini: Agent = { role: "gemini", async send() { throw new Error("Gemini API error 401"); } };
    await advance(task, agents({ gemini }), cfg());
    expect(task.stage).toBe("checkpoint_final");
    expect(task.alerts?.find((a) => a.kind === "gemini_down")).toMatchObject({ level: "warn" });
  });
});

describe("Muse reply format", () => {
  it("accepts only Markdown read back as Markdown", () => {
    expect(museReplyOrThrow({ reply: "FILE: a", replyFormat: "markdown-copy" }, 300)).toBe("FILE: a");
    expect(museReplyOrThrow({ reply: "FILE: a", replyFormat: "markdown-dom" }, 300)).toBe("FILE: a");
    expect(() => museReplyOrThrow({ reply: "FILE: a", replyFormat: "rendered-text" }, 300)).toThrow(/rendered page text/);
    expect(() => museReplyOrThrow({ reply: "FILE: a" }, 300)).toThrow(/older version/);
    expect(() => museReplyOrThrow({ reply: "FILE: a, cut", replyFormat: "markdown-dom", timedOut: true }, 300)).toThrow(/within 300s/);
  });
});


describe("files the engineer may write", () => {
  it("reads the guide's FILES line, tolerating Markdown around it", () => {
    expect(allowedFilesFrom("Guide...\n\n**FILES:** `scripts/validate.py`, scripts/*.sh")).toEqual(["scripts/validate.py", "scripts/*.sh"]);
    expect(allowedFilesFrom("no list here")).toBeUndefined();
    expect(specProblem("x".repeat(300), { requireLength: true })).toMatch(/FILES/);
  });

  it("keeps a trailing * glob and rejects paths that climb out of an allowed pattern", () => {
    expect(allowedFilesFrom("Guide\nFILES: src/**, scripts/*")).toEqual(["src/**", "scripts/*"]);
    expect(allowedFilesFrom("**FILES: src/a.ts, src/b.ts**")).toEqual(["src/a.ts", "src/b.ts"]);
    expect(fileAllowed("src/a/b.ts", ["src/**", "scripts/*"])).toBe(true);
    expect(fileAllowed("scripts/build.sh", ["src/**", "scripts/*"])).toBe(true);
    expect(fileAllowed("src/../package.json", ["src/**"])).toBe(false);
    expect(fileAllowed("/etc/passwd", ["**"])).toBe(false);
    expect(fileAllowed("./src/a.ts", ["src/**"])).toBe(true);
  });

  it("matches * within one path segment and ** across segments", () => {
    expect(fileAllowed("scripts/test.sh", ["scripts/*.sh"])).toBe(true);
    expect(fileAllowed("scripts/sub/test.sh", ["scripts/*.sh"])).toBe(false);
    expect(fileAllowed("Tests/A/B.swift", ["Tests/**"])).toBe(true);
    expect(fileAllowed(".github/workflows/test.yml", ["scripts/*.py"])).toBe(false);
  });

  it("rejects the whole attempt when it writes a file outside the list (the test.yml it kept rewriting)", async () => {
    const task = createTask("Scoped");
    task.stage = "implementation";
    task.implementationAttempts = 1;
    task.context.architectureSpec = "guide\nFILES: scripts/validate-xcodeproj.py";
    task.context.implementationDiff =
      "FILE: scripts/validate-xcodeproj.py\n```python\nx = 1\n```\nFILE: .github/workflows/test.yml\n```yaml\nname: T\n```\n";
    const c = cfg();
    await applyImplementation(task, c);
    expect(task.stage).toBe("implementation");
    expect(existsSync(path.join(c.verify.cwd, "scripts/validate-xcodeproj.py"))).toBe(false);
    expect(task.context.reviewFeedback?.[0]).toMatch(/test\.yml[\s\S]*not on the guide's FILES: line/);
  });
});

describe("token budget for Claude", () => {
  it("includes the named files' current contents, retries without tools when the turn budget runs out, and reviews without tools", async () => {
    const { MaxTurnsReached } = await import("../src/agents/claude-cli.js");
    const c = cfg();
    writeFileSync(path.join(c.verify.cwd, "validate.py"), "print('current')\n");
    const calls: { prompt: string; opts?: SendOptions; ctx: TaskContext }[] = [];
    let first = true;
    const claude: Agent = {
      role: "claude",
      async send(prompt: string, ctx: TaskContext, opts?: SendOptions): Promise<AgentResponse> {
        calls.push({ prompt, opts, ctx });
        if (first && opts?.tools) {
          first = false;
          throw new MaxTurnsReached("used up");
        }
        const content = prompt.startsWith("REVIEW:") ? "ok\nVERDICT: APPROVE" : "Guide.\n" + "- validate.py: keep it, add the SDKROOT check.\n".repeat(5) + "FILES: validate.py";
        return { role: "claude", content, verdict: verdictFor(prompt, content) };
      },
    };
    const task = createTask("Fix validate.py");
    task.stage = "architecture";
    task.context.ideaBrief = "Add an SDKROOT check to validate.py";
    await advance(task, agents({ claude }), c);
    expect(calls[0].opts).toMatchObject({ tools: "Read,Grep,Glob", maxTurns: 8 });
    expect(calls[0].ctx.projectFiles).toEqual([{ path: "validate.py", content: "print('current')\n" }]);
    expect(calls[1].opts?.tools).toBe(""); // redone without tools
    expect(task.stage).toBe("architecture_review");

    task.stage = "review_claude";
    await advance(task, agents({ claude }), c);
    expect(calls.at(-1)!.opts?.tools).toBe("");
  });
});

describe("a Claude that ran out of turns while reading", () => {
  it("is asked again with what it had read, not from scratch", async () => {
    const { MaxTurnsReached } = await import("../src/agents/claude-cli.js");
    const c = cfg();
    const prompts: string[] = [];
    let first = true;
    const claude: Agent = {
      role: "claude",
      async send(prompt: string): Promise<AgentResponse> {
        prompts.push(prompt);
        if (first) {
          first = false;
          throw new MaxTurnsReached("used up", [{ label: "Read /p/src/other.py", text: "def only_seen_while_reading(): ..." }]);
        }
        const content = "Guide.\n" + "- other.py: keep it, extend only_seen_while_reading.\n".repeat(5) + "FILES: other.py";
        return { role: "claude", content, verdict: verdictFor(prompt, content) };
      },
    };
    const task = createTask("Extend other.py");
    task.stage = "architecture";
    task.context.ideaBrief = "Extend other.py";
    await advance(task, agents({ claude }), c);
    expect(prompts[1]).toContain("What you read in those turns");
    expect(prompts[1]).toContain("### Read /p/src/other.py");
    expect(prompts[1]).toContain("only_seen_while_reading");
  });
});

describe("a guide that says the task is blocked", () => {
  it.each([
    ["Muse: do not start yet — SPEC.md is missing.\n" + "- notes: nothing to build until the spec exists.\n".repeat(6) + "FILES: src/a.py", /do not start/],
    ["STATUS: BLOCKED\n" + "- needs fixtures from the CEO.\n".repeat(8) + "FILES: src/a.py", /STATUS: BLOCKED/],
    ["The guide.\n" + "- everything is described here in detail.\n".repeat(8) + "FILES: none", /FILES: line lists no file/],
  ])("stops the task for the CEO instead of sending it to review", async (spec, why) => {
    const { SpecBlocked } = await import("../src/orchestrator/pipeline.js");
    const claude: Agent = { role: "claude", async send(prompt) { return { role: "claude", content: spec, verdict: verdictFor(prompt, spec) }; } };
    const task = createTask("Blocked");
    task.stage = "architecture";
    task.context.ideaBrief = "Needs a spec that is not there";
    await expect(advance(task, agents({ claude }), cfg())).rejects.toThrow(why);
    await expect(advance(task, agents({ claude }), cfg())).rejects.toBeInstanceOf(SpecBlocked);
    expect(task.stage).toBe("architecture");
    expect(task.context.architectureSpec).toBeUndefined();
  });
});

describe("architecture revision never loses the guide", () => {
  const GUIDE = "Implementation guide.\n" + "- file.ts: does the thing, with the exact interface described here.\n".repeat(5) + "FILES: file.ts";
  const revising = () => {
    const task = createTask("Revise");
    task.stage = "architecture";
    task.context.architectureSpec = GUIDE;
    task.context.reviewFeedback = ["Add error handling."];
    return task;
  };

  it("a diff that does not apply is not written over the spec; Claude is asked for the complete guide", async () => {
    const badDiff = "--- a\n+++ b\n@@ -1,2 +1,2 @@\n totally unrelated context\n-gone\n+new\n";
    const NEW_GUIDE = GUIDE.replace("does the thing", "does the thing and handles errors");
    const claude = replying("claude", badDiff, NEW_GUIDE);
    const task = revising();
    await advance(task, agents({ claude }), cfg());
    expect(task.context.architectureSpec).toBe(NEW_GUIDE);
    expect(allowedFilesFrom(task.context.architectureSpec)).toEqual(["file.ts"]);
    expect(claude.calls[1].prompt).toMatch(/COMPLETE updated guide/);
  });

  it("a full-text revision that lost its FILES line is asked for again", async () => {
    const noFiles = "Implementation guide.\n" + "- file.ts: does the thing, a long line so it passes the length check.\n".repeat(6);
    const claude = replying("claude", noFiles, GUIDE);
    const task = revising();
    await advance(task, agents({ claude }), cfg());
    expect(allowedFilesFrom(task.context.architectureSpec)).toEqual(["file.ts"]);
  });
});

describe("Stop during a review", () => {
  it("rethrows the abort instead of treating it as Gemini being down and calling Claude", async () => {
    const ac = new AbortController();
    const gemini: Agent = {
      role: "gemini",
      async send() {
        ac.abort();
        throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
      },
    };
    const claude = replying("claude", "should never be asked");
    const task = createTask("Abort review");
    task.stage = "review_gemini";
    task.context.implementationFiles = ["a.ts"];
    await expect(advance(task, agents({ gemini, claude }), cfg(), { signal: ac.signal })).rejects.toThrow(/abort/i);
    expect(claude.calls).toHaveLength(0);
    expect(task.alerts?.some((a) => a.kind === "gemini_down")).toBeFalsy();
  });
});

describe("Muse stopping at a status message", () => {
  it("is asked once more without costing an implementation attempt", async () => {
    const { isIntermediateReply, draftImplementation } = await import("../src/orchestrator/pipeline.js");
    expect(isIntermediateReply("The write tool needs a prior read of the file before I can edit it.")).toBe(true);
    expect(isIntermediateReply("Let me read the existing tests first.")).toBe(true);
    expect(isIntermediateReply("FILE: `a.py`\n```\nx\n```")).toBe(false);
    expect(isIntermediateReply("Here is the plan. " + "More detail. ".repeat(60))).toBe(false);
    const muse = replying("muse", "Let me read the existing file first.", "FILE: `a.py`\n```python\nx = 1\n```");
    const task = createTask("Write a.py");
    task.stage = "implementation";
    await draftImplementation(task, agents({ muse }), {}, cfg());
    expect(muse.calls).toHaveLength(2);
    expect(muse.calls[1].prompt).toMatch(/only a status message/);
    expect(task.implementationAttempts).toBe(1);
    expect(task.context.implementationDiff).toContain("FILE: `a.py`");
  });
});

describe("verification that cannot be fooled by skipped tests or by a README", () => {
  const isolated = (commands: string[]) => {
    const cwd = sandbox();
    return { cwd, config: cfg({ verify: { cwd, commands }, isolation: { root: mkdtempSync(path.join(tmpdir(), "guards-shadow-")), exclude: [] } }) };
  };

  it("fails a task whose new test file ran no test at all", async () => {
    const { config } = isolated(["printf 'test_a (tests.test_live.LiveCase.test_a) ... skipped %s\\\\nRan 1 test\\\\nOK (skipped=1)\\\\n' \"'no fixtures'\""]);
    const task = createTask("Live test");
    task.stage = "implementation";
    task.implementationAttempts = 1;
    task.context.architectureSpec = "Guide.\nFILES: tests/test_live.py";
    task.context.implementationDiff = "FILE: `tests/test_live.py`\n```python\nimport unittest\n```";
    await applyImplementation(task, config);
    await advance(task, agents(), config);
    expect(task.history.some((h) => h.summary === "Verification FAILED.")).toBe(true);
    expect(task.stage).toBe("implementation");
    expect(task.context.verificationLog).toMatch(/Skipped-test check: 1 FAILED/);
    expect(task.alerts?.map((a) => a.kind)).toContain("tests_skipped");
  });

  it("does not warn that a README's verification log never mentions it, and flags a broken link in it", async () => {
    const { config } = isolated(["true"]);
    const task = createTask("Docs");
    task.stage = "implementation";
    task.implementationAttempts = 1;
    task.context.architectureSpec = "Guide.\nFILES: README.md";
    task.context.implementationDiff = "FILE: `README.md`\n````markdown\n# Tool\n\nSee [the spec](docs/SPEC.md).\n\n```bash\ntool run\n```\n````";
    await applyImplementation(task, config);
    expect(task.stage).toBe("verification");
    await advance(task, agents(), config);
    expect(task.alerts?.map((a) => a.kind)).not.toContain("verify_coverage");
    expect(task.alerts?.map((a) => a.kind)).toContain("doc_links");
    expect(task.context.verificationLog).toMatch(/links to "docs\/SPEC\.md"/);
  });

  it("refuses a Markdown file whose code fence never closes", async () => {
    const { config } = isolated(["true"]);
    const task = createTask("Bad docs");
    task.stage = "implementation";
    task.implementationAttempts = 1;
    task.context.architectureSpec = "Guide.\nFILES: README.md";
    task.context.implementationDiff = "FILE: `README.md`\n````markdown\n# Tool\n\n```bash\ntool run\n````";
    await applyImplementation(task, config);
    expect(task.stage).toBe("implementation");
    expect(task.context.reviewFeedback?.[0]).toMatch(/never closed/);
  });
});
