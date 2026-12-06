import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseFileBlocks } from "../src/apply/applyFiles.js";
import { applySearchReplace, parseSearchReplace, resolvePatchFiles } from "../src/apply/applyPatches.js";
import { applyImplementation, createTask, type PipelineConfig } from "../src/orchestrator/pipeline.js";

const big = Array.from({ length: 1000 }, (_, i) => `def f${i}():\n    return ${i}\n`).join("\n");
const edit = (search: string, replace: string) => `<<<<<<< SEARCH\n${search}\n=======\n${replace}\n>>>>>>> REPLACE`;

describe("SEARCH/REPLACE edits", () => {
  it("changes one function in a 1,000-function file and nothing else", () => {
    const blocks = parseSearchReplace(edit("def f500():\n    return 500", "def f500():\n    return 'changed'"));
    expect("blocks" in blocks).toBe(true);
    const out = applySearchReplace(big, (blocks as any).blocks) as { content: string };
    expect(out.content).toContain("return 'changed'");
    expect(out.content.length).toBe(big.length + "'changed'".length - "500".length);
    expect(out.content.replace("'changed'", "500")).toBe(big);
  });

  it("explains a SEARCH text that is not there, with the lines that are", () => {
    const r = applySearchReplace("a\ndef f():\n    return 1\nz\n", [{ search: "def f():\n    return 2", replace: "x" }]);
    expect(r).toMatchObject({ error: expect.stringMatching(/not found.*around line 2.*2\| def f\(\):/s) });
  });

  it("refuses a SEARCH text that occurs twice", () => {
    const r = applySearchReplace("x = 1\ny\nx = 1\n", [{ search: "x = 1", replace: "x = 2" }]);
    expect(r).toMatchObject({ error: expect.stringMatching(/occurs 2 times \(at lines 1, 3\)/) });
  });

  it("tolerates trailing spaces and keeps CRLF files CRLF", () => {
    const r = applySearchReplace("a \r\nb\r\nc\r\n", [{ search: "a\nb", replace: "A\nB" }]) as { content: string };
    expect(r.content).toBe("A\r\nB\r\nc\r\n");
  });

  it("applies several blocks in order and reports an unclosed one", () => {
    const r = applySearchReplace("one\ntwo\nthree\n", [{ search: "one", replace: "1" }, { search: "1\ntwo", replace: "12" }]) as { content: string };
    expect(r.content).toBe("12\nthree\n");
    expect(parseSearchReplace("<<<<<<< SEARCH\na\n=======\nb\n")).toMatchObject({ error: expect.stringMatching(/not closed/) });
  });
});

describe("PATCH: in a reply", () => {
  it("parses PATCH blocks (several for one file are one list of edits) next to FILE blocks", () => {
    const text = [
      "PATCH: `src/a.py`", "```", edit("a", "b"), "```",
      "FILE: `new.py`", "```python", "x = 1", "```",
      "PATCH: `src/a.py`", "```", edit("c", "d"), "```",
    ].join("\n");
    const files = parseFileBlocks(text);
    expect(files.map((f) => [f.path, !!f.patch])).toEqual([["src/a.py", true], ["new.py", false]]);
    expect(files[0].content).toContain("SEARCH\na\n");
    expect(files[0].content).toContain("SEARCH\nc\n");
  });

  it("resolves against the file on disk, and refuses a PATCH for a file that does not exist", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "patch-"));
    writeFileSync(path.join(dir, "a.py"), "x = 1\ny = 2\n");
    const files = parseFileBlocks(["PATCH: `a.py`", "```", edit("y = 2", "y = 3"), "```", "PATCH: `missing.py`", "```", edit("q", "r"), "```"].join("\n"));
    const r = await resolvePatchFiles(dir, files);
    expect(r.files).toEqual([{ path: "a.py", content: "x = 1\ny = 3\n", fenced: true }]);
    expect(r.problems).toEqual([{ path: "missing.py", problems: [expect.stringMatching(/already exists/)] }]);
  });
});

describe("applyImplementation with PATCH and big files", () => {
  const setup = (files: Record<string, string>) => {
    const cwd = mkdtempSync(path.join(tmpdir(), "impl-"));
    for (const [f, c] of Object.entries(files)) writeFileSync(path.join(cwd, f), c);
    const config: PipelineConfig = { verify: { cwd, commands: ["true"] }, maxImplementationAttempts: 3, maxReviewRejections: 3, isolation: { root: mkdtempSync(path.join(tmpdir(), "impl-shadow-")), exclude: [] } };
    const task = createTask("Patch it");
    task.stage = "implementation";
    task.implementationAttempts = 1;
    task.context.architectureSpec = "Guide.\nFILES: big.py, small.py";
    return { cwd, config, task };
  };

  it("turns the PATCH into the whole new file before verification", async () => {
    const { config, task } = setup({ "big.py": big });
    task.context.implementationDiff = `PATCH: \`big.py\`\n\`\`\`\n${edit("def f7():\n    return 7", "def f7():\n    return 'seven'")}\n\`\`\``;
    await applyImplementation(task, config);
    expect(task.stage).toBe("verification");
    expect(task.context.implementationFiles).toEqual(["big.py"]);
    expect(task.context.implementationDiff).toContain("return 'seven'");
    expect(task.context.implementationDiff?.startsWith("FILE: `big.py`")).toBe(true);
  });

  it("sends the engineer back, with the real lines, when the SEARCH does not match", async () => {
    const { config, task } = setup({ "small.py": "def f():\n    return 1\n" });
    task.context.implementationDiff = `PATCH: \`small.py\`\n\`\`\`\n${edit("def f():\n    return 9", "x")}\n\`\`\``;
    await applyImplementation(task, config);
    expect(task.stage).toBe("implementation");
    expect(task.context.reviewFeedback?.[0]).toMatch(/not found.*1\| def f\(\):/s);
  });

  it("refuses to rewrite a file bigger than what was shown with FILE:, but accepts the same change as PATCH:", async () => {
    const huge = "# header\n" + "x = 1\n".repeat(15_000);
    const { cwd, config, task } = setup({ "big.py": huge });
    task.context.implementationDiff = "FILE: `big.py`\n```python\n# header\nx = 2\n```";
    await applyImplementation(task, config);
    expect(task.stage).toBe("implementation");
    expect(task.context.reviewFeedback?.[0]).toMatch(/PATCH:/);
    expect(readFileSync(path.join(cwd, "big.py"), "utf8")).toBe(huge);
    task.context.implementationDiff = `PATCH: \`big.py\`\n\`\`\`\n${edit("# header", "# header v2")}\n\`\`\``;
    await applyImplementation(task, config);
    expect(task.stage).toBe("verification");
  });
});
