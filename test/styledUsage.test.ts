import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createClaudeCliAgent } from "../src/agents/claude-cli.js";
import { addUsage, countingClaude, type StyledState } from "../src/integrations/video/styledFilm.js";
import type { Agent } from "../src/types.js";

/** A stand-in `claude` that answers `--output-format json` with a usage block and echoes the flags. */
function fakeClaude(): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "fake-claude-")), "claude");
  writeFileSync(
    file,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
process.stdin.resume();
process.stdin.on("data", () => {});
process.stdin.on("end", () => {
  const json = args.includes("json");
  console.log(json
    ? JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "xong", num_turns: 7, usage: { input_tokens: 10, output_tokens: 200, cache_read_input_tokens: 3000, cache_creation_input_tokens: 400 } })
    : "xong");
});
`,
  );
  chmodSync(file, 0o755);
  return file;
}

describe("token usage of a styled film", () => {
  it("is read from a call that asks for it, and only then", async () => {
    const agent = createClaudeCliAgent({ command: fakeClaude(), stream: false });
    const asked = await agent.send("x", { title: "t" }, { wantUsage: true });
    expect(asked.content).toBe("xong");
    expect(asked.usage).toEqual({ input: 10, output: 200, cacheRead: 3000, cacheWrite: 400, turns: 7 });
    const plain = await agent.send("x", { title: "t" });
    expect(plain.content).toBe("xong");
    expect(plain.usage).toBeUndefined();
  });

  it("adds calls up per step and counts the ones that gave no numbers", () => {
    const st: StyledState = { slug: "a", name: "A" };
    addUsage(st, "film", { input: 5, output: 50, cacheRead: 100, cacheWrite: 10, turns: 3 });
    addUsage(st, "film", { input: 1, output: 5, cacheRead: 10, cacheWrite: 1, turns: 1 });
    addUsage(st, "writing", undefined);
    expect(st.usage?.total).toEqual({ input: 6, output: 55, cacheRead: 110, cacheWrite: 11, turns: 4 });
    expect(st.usage?.byStep.film).toMatchObject({ input: 6, calls: 2 });
    expect(st.usage).toMatchObject({ calls: 2, unmeasured: 1 });
  });

  it("wraps Claude: asks for tokens, adds them under the current step, counts a failed call as unmeasured", async () => {
    const st: StyledState = { slug: "a", name: "A" };
    let fail = false;
    const inner: Agent = {
      role: "claude",
      async send(_p, _c, opts) {
        if (fail) throw new Error("boom");
        expect(opts?.wantUsage).toBe(true);
        return { role: "claude", content: "ok", usage: { input: 2, output: 3, cacheRead: 0, cacheWrite: 0, turns: 1 } };
      },
    };
    let step = "researching";
    const claude = countingClaude(inner, () => st, () => step);
    await claude.send("p", { title: "t" });
    step = "writing";
    await claude.send("p", { title: "t" });
    fail = true;
    await expect(claude.send("p", { title: "t" })).rejects.toThrow("boom");
    expect(Object.keys(st.usage!.byStep)).toEqual(["researching", "writing"]);
    expect(st.usage).toMatchObject({ calls: 2, unmeasured: 1 });
  });
});
