import { describe, expect, it } from "vitest";
import { createPatch } from "diff";
import { applyArchitectureRevision } from "../src/orchestrator/archRevision.js";

describe("applyArchitectureRevision", () => {
  const current = "line 1\nline 2\nold line 3\nline 4\n";
  const updated = "line 1\nline 2\nnew line 3\nline 4\n";

  it("applies a well-formed unified diff and reports it as patched", () => {
    expect(applyArchitectureRevision(current, createPatch("spec", current, updated))).toEqual({ status: "patched", spec: updated });
  });

  it("applies a diff wrapped in a ```diff fence", () => {
    const fenced = "```diff\n" + createPatch("spec", current, updated).trim() + "\n```";
    expect(applyArchitectureRevision(current, fenced)).toEqual({ status: "patched", spec: updated });
  });

  it("treats a reply that isn't a diff as the complete new guide", () => {
    const reply = "Here is the complete updated guide: new full spec text.";
    expect(applyArchitectureRevision("old full spec", reply)).toEqual({ status: "full", spec: reply });
  });

  it("reports a diff that doesn't match as failed instead of making it the spec", () => {
    const patch = createPatch("spec", "line 1\nline 2\nold line 3\n", "line 1\nline 2\nnew line 3\n");
    const result = applyArchitectureRevision("completely different text that the diff below doesn't describe", patch);
    expect(result.status).toBe("patch_failed");
    expect("spec" in result).toBe(false);
  });
});
