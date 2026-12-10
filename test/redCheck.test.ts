import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { advance, createTask, type PipelineConfig } from "../src/orchestrator/pipeline.js";
import { createMockAgent } from "../src/agents/mock.js";
import { testsRedOnOldCode } from "../src/verify/redCheck.js";
import type { Agent, AgentResponse } from "../src/types.js";

const tmp = (p: string) => mkdtempSync(path.join(tmpdir(), p));
const TEST_CMD = "node test/add.test.js";

/** A project whose add() is broken: returns a - b. */
function project() {
  const dir = tmp("red-project-");
  writeFileSync(path.join(dir, "add.js"), "module.exports = (a, b) => a - b;\n");
  mkdirSync(path.join(dir, "test"));
  return dir;
}

const fixedCode = { path: "add.js", content: "module.exports = (a, b) => a + b;\n", fenced: true };
const realTest = { path: "test/add.test.js", content: "if (require('../add.js')(2, 3) !== 5) process.exit(1);\n", fenced: true };
const emptyTest = { path: "test/add.test.js", content: "require('../add.js');\n", fenced: true };
const iso = () => ({ root: tmp("red-root-"), exclude: [] });

describe("testsRedOnOldCode", () => {
  it("is red when the new test fails on the old code", async () => {
    const r = await testsRedOnOldCode({ projectDir: project(), isolation: iso(), files: [fixedCode, realTest], commands: [TEST_CMD] });
    expect(r.status).toBe("red");
    expect(r.tests).toEqual(["test/add.test.js"]);
  });

  it("is green when the new test passes without the attempt's code", async () => {
    const r = await testsRedOnOldCode({ projectDir: project(), isolation: iso(), files: [fixedCode, emptyTest], commands: [TEST_CMD] });
    expect(r.status).toBe("green");
  });

  it("skips an attempt that writes only tests, or only code", async () => {
    expect((await testsRedOnOldCode({ projectDir: project(), isolation: iso(), files: [emptyTest], commands: [TEST_CMD] })).status).toBe("skipped");
    expect((await testsRedOnOldCode({ projectDir: project(), isolation: iso(), files: [fixedCode], commands: [TEST_CMD] })).status).toBe("skipped");
  });
});

describe("red check in verification", () => {
  const museWriting = (files: { path: string; content: string }[]): Agent => ({
    role: "muse",
    async send(): Promise<AgentResponse> {
      return { role: "muse", content: files.map((f) => `FILE: \`${f.path}\`\n\`\`\`js\n${f.content}\`\`\``).join("\n\n") };
    },
  });

  async function verify(files: { path: string; content: string }[]) {
    const cfg: PipelineConfig = { verify: { cwd: project(), commands: [TEST_CMD] }, maxImplementationAttempts: 1, maxReviewRejections: 3, isolation: iso() };
    const muse = museWriting(files);
    const agents = { gemini: createMockAgent("gemini"), claude: createMockAgent("claude"), muse };
    const task = createTask("red");
    task.stage = "implementation";
    await advance(task, agents, cfg);
    await advance(task, agents, cfg);
    return task;
  }

  it("warns, without failing, when the tests also pass on the old code", async () => {
    const task = await verify([fixedCode, emptyTest]);
    expect(task.stage).toBe("review_gemini");
    expect(task.alerts?.map((a) => a.kind)).toContain("tests_not_red");
    expect(task.context.verificationLog).toMatch(/Red check: 1 warning/);
  });

  it("notes a proper red test in the log and raises no warning", async () => {
    const task = await verify([fixedCode, realTest]);
    expect(task.stage).toBe("review_gemini");
    expect(task.alerts?.map((a) => a.kind) ?? []).not.toContain("tests_not_red");
    expect(task.context.verificationLog).toMatch(/Red check: OK/);
  });
});
