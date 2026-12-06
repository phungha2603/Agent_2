import { describe, expect, it } from "vitest";
import { PRUNE_LIMITS, condenseVerificationLog, pruneContext } from "../src/orchestrator/contextPruning.js";
import { formatContext } from "../src/agents/context.js";
import type { TaskContext } from "../src/types.js";

function bigContext(): TaskContext {
  return {
    title: "Feature",
    sharedBrief: "Company goal: X",
    ideaBrief: "brief",
    acceptanceCriteria: ["returns 200", "has a test"],
    upstream: [{ taskId: "u1", slotId: "AG-03", title: "Pipeline", acceptanceCriteria: [], files: ["a.ts"], specExcerpt: "spec", at: "" }],
    architectureSpec: "S".repeat(10_000),
    implementationDiff: "D".repeat(120_000),
    implementationFiles: ["a.ts"],
    verificationLog: "$ npm test\n" + "L".repeat(50_000) + "\nFAILED: THE ACTUAL FAILURE",
    reviewFeedback: [],
  };
}

describe("pruneContext", () => {
  it("gives the architect no code or build output on a first pass", () => {
    const out = pruneContext("architecture", bigContext());
    expect(out.implementationDiff).toBeUndefined();
    expect(out.verificationLog).toBeUndefined();
    expect(out.architectureSpec).toBeUndefined(); // only shown when revising
    expect(out.acceptanceCriteria).toEqual(["returns 200", "has a test"]);
    expect(out.upstream).toHaveLength(1);
  });

  it("shows the architect its previous spec only when revising, and never truncated — a diff must match the exact text", () => {
    const out = pruneContext("architecture", { ...bigContext(), reviewFeedback: ["fix X"] });
    expect(out.architectureSpec).toHaveLength(10_000);
  });

  it("keeps the end of the verification log for reviewers, where the failure is", () => {
    const out = pruneContext("review_claude", bigContext());
    expect(out.verificationLog!.length).toBeLessThan(PRUNE_LIMITS.verificationLogTail + 100);
    expect(out.verificationLog).toContain("THE ACTUAL FAILURE");
    expect(out.implementationDiff!.length).toBeLessThan(PRUNE_LIMITS.implementationDiffHead + 100);
    expect(out.ideaBrief).toBe("brief");
  });

  it("gives the engineer the spec, criteria and handoffs — and its previous attempt only on a fix round", () => {
    const first = pruneContext("implementation", bigContext());
    expect(first.architectureSpec).toBeTruthy();
    expect(first.implementationDiff).toBeUndefined();
    expect(first.verificationLog).toBeUndefined();
    expect(first.ideaBrief).toBeUndefined();

    const fix = pruneContext("implementation", { ...bigContext(), reviewFeedback: ["Claude: fix step 2"] });
    expect(fix.implementationDiff!.length).toBeLessThan(PRUNE_LIMITS.previousImplementationHead + 100);
  });

  it("cuts the rendered prompt substantially compared with sending everything", () => {
    const ctx = bigContext();
    const full = formatContext(ctx).length;
    for (const stage of ["architecture", "architecture_review", "implementation", "review_gemini", "review_claude"] as const) {
      expect(formatContext(pruneContext(stage, ctx)).length).toBeLessThan(full * 0.6);
    }
  });
});

describe("review evidence for epic integration tasks", () => {
  const filler = Array.from({ length: 200 }, (_, i) => `noise line ${i} ${"x".repeat(20)}`);

  it("keeps test lines of the upstream tasks' files, not just the file this task wrote", () => {
    const log = ["$ python -m unittest -v", ...filler, "test_parse (tests.test_parse.ParseCase.test_parse) ... ok", "Ran 1 tests", "OK"].join("\n");
    const out = condenseVerificationLog(log, ["tests/test_integration.py", "tests/test_parse.py"]);
    expect(out).toContain("test_parse (tests.test_parse.ParseCase.test_parse) ... ok");
    expect(condenseVerificationLog(log, ["tests/test_integration.py"])).not.toContain("test_parse (tests.test_parse");
  });

  it("keeps the result line that follows a warning printed in the middle of a test line", () => {
    const log = ["$ python -m unittest -v", ...filler, "test_bomb (tests.test_http.BombOverHttpPath.test_bomb) ... ", "ResourceWarning: unclosed socket", "ok", ...filler].join("\n");
    expect(condenseVerificationLog(log, ["tests/test_http.py"])).toMatch(/BombOverHttpPath[^\n]*\n[^\n]*ResourceWarning[^\n]*\nok/);
  });

  it("gives both reviewers the upstream summary and the idea brief", () => {
    const ctx = { ...bigContext(), implementationFiles: ["tests/test_integration.py"] };
    for (const stage of ["review_gemini", "review_claude"] as const) {
      const pruned = pruneContext(stage, ctx);
      expect(pruned.upstream?.[0].files).toEqual(["a.ts"]);
      expect(pruned.upstream?.[0].specExcerpt).toBe("");
      expect(pruned.ideaBrief).toBe("brief");
    }
  });
});
