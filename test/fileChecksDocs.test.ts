import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isDocOnlyFile, docLinkProblems, mapLimited, checkFiles, checkWrittenFiles, formatFileProblems } from "../src/verify/fileChecks.js";

const FENCE = "`".repeat(3);

describe("isDocOnlyFile", () => {
  it.each([
    "README.md",
    "docs/a.MDX",
    "LICENSE",
    "sub/.gitignore",
    "notes.txt",
  ])("returns true for %s", (file) => {
    expect(isDocOnlyFile(file)).toBe(true);
  });

  it.each([
    "src/a.ts",
    "LICENSE.ts",
    "package.json",
  ])("returns false for %s", (file) => {
    expect(isDocOnlyFile(file)).toBe(false);
  });
});

describe("formatFileProblems", () => {
  it("formats each file with its problems", () => {
    const out = formatFileProblems([
      { path: "a.json", problems: ["p1", "p2"] },
      { path: "b.md", problems: ["p3"] },
    ]);
    expect(out).toBe("- a.json\n    \u2022 p1\n    \u2022 p2\n- b.md\n    \u2022 p3");
  });

  it("returns an empty string for no problems", () => {
    expect(formatFileProblems([])).toBe("");
  });
});

describe("mapLimited", () => {
  it("runs at most 4 at a time and keeps input order", async () => {
    let active = 0;
    let peak = 0;
    const fn = async (n: number) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10 - n));
      active--;
      return n * 2;
    };
    const out = await mapLimited([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], fn);
    expect(out).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(peak).toBe(4);
    expect(active).toBe(0);
  });

  it("runs both items at once when there are only 2", async () => {
    let active = 0;
    let peak = 0;
    const fn = async (n: number) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 2;
    };
    const out = await mapLimited([1, 2], fn);
    expect(out).toEqual([2, 4]);
    expect(peak).toBe(2);
    expect(active).toBe(0);
  });

  it("returns an empty array without calling fn", async () => {
    let calls = 0;
    const out = await mapLimited([], async (n: number) => {
      calls++;
      return n;
    });
    expect(out).toEqual([]);
    expect(calls).toBe(0);
  });
});

describe("checkFiles", () => {
  it("reports invalid JSON and an unclosed fence, and skips clean files", async () => {
    const out = await checkFiles([
      { path: "bad.json", content: "{" },
      { path: "ok.json", content: '{"a":1}' },
      { path: "open.md", content: ["# T", "", FENCE + "js", "x", ""].join("\n") },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].path).toBe("bad.json");
    expect(out[0].problems[0]).toMatch(/^invalid JSON/);
    expect(out[1].path).toBe("open.md");
    expect(out[1].problems).toEqual(["the code fence opened at line 3 is never closed"]);
  });

  it("accepts a markdown file with a closed fence", async () => {
    const out = await checkFiles([
      { path: "closed.md", content: [FENCE + "js", "x", FENCE, ""].join("\n") },
    ]);
    expect(out).toEqual([]);
  });

  it("reports an empty markdown file", async () => {
    const out = await checkFiles([{ path: "empty.md", content: "" }]);
    expect(out).toEqual([{ path: "empty.md", problems: ["the file is empty"] }]);
  });

  it("returns an empty array for no files", async () => {
    expect(await checkFiles([])).toEqual([]);
  });
});

describe("docLinkProblems", () => {
  let root = "";

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "filechecks-docs-"));
    await mkdir(path.join(root, "src"));
    await writeFile(path.join(root, "src", "x.ts"), "export {};\n", "utf8");
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("accepts links that exist and ignores web, mail and anchor links", async () => {
    const out = await docLinkProblems(root, [
      {
        path: "README.md",
        content: "[a](src/x.ts) [b](src/x.ts#L3) [w](https://example.com/p) [m](mailto:a@example.com) [h](#anchor) [c](//cdn.example.com/x.js)",
      },
      {
        path: "docs/a.md",
        content: "[a](../src/x.ts) [b](/src/x.ts)",
      },
    ]);
    expect(out).toEqual([]);
  });

  it("reports a relative link that misses from its own directory", async () => {
    const out = await docLinkProblems(root, [
      { path: "docs/b.md", content: "see [x](src/x.ts)" },
    ]);
    expect(out).toEqual([
      { path: "docs/b.md", problems: ['links to "src/x.ts", which is not in the project'] },
    ]);
  });

  it("reports the same broken target only once", async () => {
    const out = await docLinkProblems(root, [
      { path: "README.md", content: "[a](missing.md) and [b](missing.md#top)" },
    ]);
    expect(out).toEqual([
      { path: "README.md", problems: ['links to "missing.md", which is not in the project'] },
    ]);
  });

  it("ignores links inside code fences", async () => {
    const out = await docLinkProblems(root, [
      { path: "README.md", content: [FENCE, "[a](nope.md)", FENCE, "[b](gone.md)"].join("\n") },
    ]);
    expect(out).toEqual([
      { path: "README.md", problems: ['links to "gone.md", which is not in the project'] },
    ]);
  });

  it("ignores links that leave the project root", async () => {
    const out = await docLinkProblems(root, [
      { path: "README.md", content: "[o](../../no-such-file-outside-root.md)" },
    ]);
    expect(out).toEqual([]);
  });

  it("treats a sibling folder whose name starts with the root's name as outside the root", async () => {
    const out = await docLinkProblems(root, [
      { path: "README.md", content: "[s](../" + path.basename(root) + "-extra/missing.md)" },
    ]);
    expect(out).toEqual([]);
  });

  it("ignores files that are not markdown", async () => {
    const out = await docLinkProblems(root, [
      { path: "notes.txt", content: "[a](missing.md)" },
      { path: "src/y.ts", content: "[a](missing.md)" },
    ]);
    expect(out).toEqual([]);
  });

  it("returns an empty array for no files", async () => {
    expect(await docLinkProblems(root, [])).toEqual([]);
  });
});

describe("checkWrittenFiles", () => {
  let dir = "";

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "filechecks-docs-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("puts unreadable files first, then content problems", async () => {
    await writeFile(path.join(dir, "ok.json"), '{"a":1}', "utf8");
    await writeFile(path.join(dir, "bad.json"), "{", "utf8");
    const out = await checkWrittenFiles(dir, ["ok.json", "nope.json", "bad.json"]);
    expect(out).toHaveLength(2);
    expect(out[0].path).toBe("nope.json");
    expect(out[0].problems[0]).toMatch(/^could not be read back from disk: /);
    expect(out[1].path).toBe("bad.json");
    expect(out[1].problems[0]).toMatch(/^invalid JSON/);
  });

  it("accepts a valid markdown file on disk", async () => {
    await writeFile(path.join(dir, "note.md"), "# Title\n\ntext\n", "utf8");
    expect(await checkWrittenFiles(dir, ["note.md"])).toEqual([]);
  });

  it("returns an empty array for no files", async () => {
    expect(await checkWrittenFiles(dir, [])).toEqual([]);
  });
});
