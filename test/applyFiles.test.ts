import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseFileBlocks, writeFiles } from "../src/apply/applyFiles.js";

describe("parseFileBlocks", () => {
  it("takes each file from its fenced code block, exactly, and ignores prose around it", () => {
    const text =
      "Done — two files.\n\n" +
      "FILE: scripts/test.sh\n```bash\n#!/usr/bin/env bash\n# a comment\nexport PATH=\"$HOME/bin:$PATH\"\n```\n" +
      "This script runs the tests.\n\n" +
      "FILE: app.py\n\n```python\nclass A:\n    def __init__(self):\n        pass\n```\n\n" +
      "Verification log — real run in my sandbox: all green.";
    expect(parseFileBlocks(text)).toEqual([
      { path: "scripts/test.sh", content: '#!/usr/bin/env bash\n# a comment\nexport PATH="$HOME/bin:$PATH"\n', fenced: true },
      { path: "app.py", content: "class A:\n    def __init__(self):\n        pass\n", fenced: true },
    ]);
  });

  it("keeps a FILE: line inside a code block as content, and honors a longer fence around nested ``` lines", () => {
    const text = "FILE: README.md\n````md\n# Usage\n\nFILE: not-a-marker.txt\n```sh\nnpm test\n```\n````\n";
    const files = parseFileBlocks(text);
    expect(files).toHaveLength(1);
    expect(files[0].content).toBe("# Usage\n\nFILE: not-a-marker.txt\n```sh\nnpm test\n```\n");
  });

  it("marks content that isn't in a closed fence as unfenced instead of guessing where it ends", () => {
    const unfenced = parseFileBlocks("FILE: a.ts\nconst a = 1;\n\nThat's all.");
    expect(unfenced).toEqual([{ path: "a.ts", content: "const a = 1;\n\nThat's all.", fenced: false }]);
    const cutOff = parseFileBlocks("FILE: b.ts\n```ts\nconst b = 1;\n");
    expect(cutOff[0].fenced).toBe(false);
  });

  it("refuses a file whose own fence was lost, instead of taking a code block nested inside it (Muse's Copy output)", () => {
    const copied = "FILE: README.md\n\nmarkdown\n# Model\n\nSome *text*.\n\n```bash\n./scripts/check.sh\n```\n\nAll done.";
    expect(parseFileBlocks(copied)[0].fenced).toBe(false);
    // A single language label before a real fence is fine.
    expect(parseFileBlocks("FILE: a.sh\nbash\n```bash\necho hi\n```")[0]).toMatchObject({ content: "echo hi\n", fenced: true });
  });

  it("accepts markers written as **FILE:** or with a backticked path", () => {
    const files = parseFileBlocks("**FILE:** `src/x.ts`\n```ts\nexport {};\n```");
    expect(files).toEqual([{ path: "src/x.ts", content: "export {};\n", fenced: true }]);
  });

  it("returns nothing for a reply with no FILE: markers", () => {
    expect(parseFileBlocks("I would implement this by adding a notifier class.")).toEqual([]);
  });
});

describe("writeFiles — executables", () => {
  it("makes files that start with a shebang executable, and leaves others alone", async () => {
    const { statSync } = await import("node:fs");
    const cwd = mkdtempSync(path.join(tmpdir(), "apply-files-mode-"));
    await writeFiles(cwd, [
      { path: "scripts/run.sh", content: "#!/usr/bin/env bash\necho hi\n" },
      { path: "notes.md", content: "# not a script\n" },
    ]);
    expect(statSync(path.join(cwd, "scripts/run.sh")).mode & 0o111).not.toBe(0);
    expect(statSync(path.join(cwd, "notes.md")).mode & 0o111).toBe(0);
  });
});

describe("writeFiles", () => {
  it("writes parsed files under cwd and refuses to escape it", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "apply-files-test-"));
    const written = await writeFiles(cwd, [{ path: "src/a/b.ts", content: "export const x = 1;" }]);
    expect(written).toEqual(["src/a/b.ts"]);
    expect(readFileSync(path.join(cwd, "src/a/b.ts"), "utf8")).toBe("export const x = 1;");

    await expect(writeFiles(cwd, [{ path: "../escape.ts", content: "x" }])).rejects.toThrow(/outside the project/);
  });
});

describe("writeFiles hardening", () => {
  it("refuses '.', '..' and absolute paths before writing anything", async () => {
    const { mkdtempSync, existsSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { writeFiles } = await import("../src/apply/applyFiles.js");
    const dir = mkdtempSync(join(tmpdir(), "wf-"));
    for (const bad of [".", "..", "../x", "/etc/passwd", "a/../../x"]) {
      await expect(writeFiles(dir, [{ path: "ok.txt", content: "1" }, { path: bad, content: "2" }])).rejects.toThrow(/outside/);
    }
    expect(existsSync(join(dir, "ok.txt"))).toBe(false);
  });

  it("refuses to write through a symlink that leaves the project", async () => {
    const { mkdtempSync, symlinkSync, existsSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { writeFiles } = await import("../src/apply/applyFiles.js");
    const dir = mkdtempSync(join(tmpdir(), "wf-"));
    const outside = mkdtempSync(join(tmpdir(), "outside-"));
    symlinkSync(outside, join(dir, "link"));
    symlinkSync(join(outside, "target.txt"), join(dir, "file-link"));
    await expect(writeFiles(dir, [{ path: "link/x.txt", content: "1" }])).rejects.toThrow(/symlink/);
    await expect(writeFiles(dir, [{ path: "file-link", content: "1" }])).rejects.toThrow(/symlink/);
    expect(existsSync(join(outside, "x.txt"))).toBe(false);
  });
});

describe("parseFileBlocks details", () => {
  it("keeps an indented ``` inside a file's code instead of closing the file there", () => {
    const text = ["FILE: README.md", "````md", "Example:", "  ```js", "  run()", "  ```", "done", "````", ""].join("\n");
    const [f] = parseFileBlocks(text);
    expect(f.fenced).toBe(true);
    expect(f.content).toContain("done");
    expect(f.content).toContain("  ```js");
  });

  it("reads '### FILE:' headings and drops a '(updated)' remark from the path", () => {
    const text = "### FILE: src/a.ts (updated)\n```ts\nexport const a = 1;\n```\n";
    expect(parseFileBlocks(text).map((f) => f.path)).toEqual(["src/a.ts"]);
  });

  it("keeps one entry per file, with the last block's content", () => {
    const text = "FILE: a.ts\n```\nold\n```\nFILE: ./a.ts\n```\nnew\n```\nFILE: b.ts\n```\nb\n```\n";
    const files = parseFileBlocks(text);
    expect(files.map((f) => f.path)).toEqual(["a.ts", "b.ts"]);
    expect(files[0].content).toBe("new\n");
  });
});

describe("DELETE: directives", () => {
  it("parses DELETE lines outside code blocks and keeps FILE blocks", () => {
    const files = parseFileBlocks("DELETE: old/a.ts\nFILE: b.ts\n```\nx\n```\n**DELETE:** `c.ts`\n");
    expect(files.map((f) => [f.path, f.deleted ?? false])).toEqual([["old/a.ts", true], ["b.ts", false], ["c.ts", true]]);
  });

  it("does not read a DELETE line inside a file's code as a directive", () => {
    const files = parseFileBlocks("FILE: README.md\n````\nDELETE: x.ts\n````\n");
    expect(files).toHaveLength(1);
    expect(files[0].content).toContain("DELETE: x.ts");
  });

  it("removes the file, refuses paths outside the project, and a later FILE block revives it", async () => {
    const { mkdtempSync, writeFileSync, existsSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const nodePath = await import("node:path");
    const { writeFiles } = await import("../src/apply/applyFiles.js");
    const dir = mkdtempSync(nodePath.join(tmpdir(), "del-"));
    writeFileSync(nodePath.join(dir, "gone.ts"), "x");
    expect(await writeFiles(dir, parseFileBlocks("DELETE: gone.ts\n"))).toEqual(["gone.ts"]);
    expect(existsSync(nodePath.join(dir, "gone.ts"))).toBe(false);
    await expect(writeFiles(dir, parseFileBlocks("DELETE: ../outside.ts\n"))).rejects.toThrow(/outside/);
    expect(parseFileBlocks("DELETE: a.ts\nFILE: a.ts\n```\nnew\n```\n")[0].deleted).toBeUndefined();
  });
});

describe("paths and nested fences from a chat window", () => {
  it("restores __main__ and __init__ that a renderer turned into bold", () => {
    const text = "FILE: trendradar/**main**.py\n```python\nprint(1)\n```\nFILE: `pkg/**init**.py`\n```python\n```\nDELETE: old/**init**.py\n";
    expect(parseFileBlocks(text).map((f) => f.path)).toEqual(["trendradar/__main__.py", "pkg/__init__.py", "old/__init__.py"]);
  });

  it("keeps the code samples of a README written in a 3-backtick block", () => {
    const text = ["FILE: `README.md`", "```markdown", "# Tool", "", "```bash", "tool run", "```", "", "```json", "{}", "```", "Done.", "```", "", "FILE: `b.txt`", "```", "x", "```"].join("\n");
    const files = parseFileBlocks(text);
    expect(files.map((f) => f.path)).toEqual(["README.md", "b.txt"]);
    expect(files[0].fenced).toBe(true);
    expect(files[0].content).toContain("```bash\ntool run\n```");
    expect(files[0].content).toContain("```json\n{}\n```");
    expect(files[0].content.trim().endsWith("Done.")).toBe(true);
  });
});
