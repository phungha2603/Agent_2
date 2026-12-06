import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { commitTaskFiles, dirtyFiles, discardTaskFiles, ensureProjectRepo, isGitRepo, repoNameFor } from "../src/verify/gitProject.js";

function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "git-project-"));
  execFileSync("git", ["-C", dir, "init", "-q"]);
  writeFileSync(path.join(dir, "keep.txt"), "approved\n");
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "add", "."]);
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base"]);
  return dir;
}

describe("git project recording", () => {
  it("commits exactly an approved task's files, under a generic identity when the repo has none", async () => {
    const dir = repo();
    writeFileSync(path.join(dir, "keep.txt"), "changed by the task\n");
    writeFileSync(path.join(dir, "new.txt"), "new\n");
    writeFileSync(path.join(dir, "unrelated.txt"), "not this task's\n");
    const hash = await commitTaskFiles(dir, ["keep.txt", "new.txt"], "E1.S1 · thing");
    expect(hash).toMatch(/^[0-9a-f]{7,}$/);
    const files = execFileSync("git", ["-C", dir, "show", "--name-only", "--format=%an <%ae>", "HEAD"], { encoding: "utf8" });
    expect(files).toMatch(/AI Company Dashboard <ai-company@localhost>/);
    expect(files).toMatch(/keep\.txt[\s\S]*new\.txt/);
    expect(files).not.toMatch(/unrelated\.txt/);
    expect(await commitTaskFiles(dir, ["keep.txt"], "again")).toBeUndefined(); // nothing changed
  });

  it("undoes a rejected task: tracked files back to the last commit, new files removed", async () => {
    const dir = repo();
    writeFileSync(path.join(dir, "keep.txt"), "rejected rewrite\n");
    writeFileSync(path.join(dir, "new.txt"), "rejected new file\n");
    const res = await discardTaskFiles(dir, ["keep.txt", "new.txt"]);
    expect(res).toEqual({ restored: ["keep.txt"], removed: ["new.txt"] });
    expect(readFileSync(path.join(dir, "keep.txt"), "utf8")).toBe("approved\n");
    expect(existsSync(path.join(dir, "new.txt"))).toBe(false);
  });

  it("knows a plain directory isn't a repository", async () => {
    expect(await isGitRepo(mkdtempSync(path.join(tmpdir(), "plain-")))).toBe(false);
  });
});


describe("ensureProjectRepo", () => {
  it("puts an existing folder under git with a baseline commit of what is there, and leaves a repo alone", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "existing-"));
    writeFileSync(path.join(dir, "app.py"), "x = 1\n");
    const res = await ensureProjectRepo(dir);
    expect(res?.created).toBe(false);
    const files = execFileSync("git", ["-C", dir, "show", "--name-only", "--format=%s", "HEAD"], { encoding: "utf8" });
    expect(files).toMatch(/Baseline/);
    expect(files).toMatch(/app\.py/);
    expect(files).toMatch(/\.gitignore/);
    expect(await ensureProjectRepo(dir)).toBeUndefined();
  });
});

describe("path hygiene and nested repos", () => {
  it("restores a tracked file given as ./path instead of deleting it", async () => {
    const dir = repo();
    writeFileSync(path.join(dir, "keep.txt"), "edited\n");
    const res = await discardTaskFiles(dir, ["./keep.txt"]);
    expect(res.restored).toEqual(["keep.txt"]);
    expect(readFileSync(path.join(dir, "keep.txt"), "utf8")).toBe("approved\n");
    await expect(discardTaskFiles(dir, ["../outside.txt"])).rejects.toThrow(/outside/);
  });

  it("gives a folder inside a parent repo its own repository", async () => {
    const parent = repo();
    const sub = path.join(parent, "child");
    mkdirSync(sub);
    writeFileSync(path.join(sub, "a.txt"), "x\n");
    expect(await isGitRepo(sub)).toBe(false);
    expect((await ensureProjectRepo(sub))?.commit).toBeTruthy();
    expect(existsSync(path.join(sub, ".git"))).toBe(true);
    expect(await isGitRepo(sub)).toBe(true);
  });
});

describe("deleted files", () => {
  it("commits a deletion and can undo an uncommitted one", async () => {
    const { mkdtempSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const nodePath = await import("node:path");
    const { ensureProjectRepo, commitTaskFiles, discardTaskFiles } = await import("../src/verify/gitProject.js");
    const dir = mkdtempSync(nodePath.join(tmpdir(), "git-del-"));
    writeFileSync(nodePath.join(dir, "old.txt"), "keep me");
    await ensureProjectRepo(dir);
    rmSync(nodePath.join(dir, "old.txt"));
    await discardTaskFiles(dir, ["old.txt"]); // rejected: comes back
    expect(existsSync(nodePath.join(dir, "old.txt"))).toBe(true);
    rmSync(nodePath.join(dir, "old.txt"));
    expect(await commitTaskFiles(dir, ["old.txt"], "remove old")).toBeTruthy(); // approved: the deletion is a commit
  });
});

describe("dirty tree and repository names", () => {
  it("lists modified and untracked files, and nothing for a clean or non-repo folder", async () => {
    const dir = repo();
    expect(await dirtyFiles(dir)).toEqual([]);
    writeFileSync(path.join(dir, "keep.txt"), "edited\n");
    mkdirSync(path.join(dir, "sub"));
    writeFileSync(path.join(dir, "sub", "new.txt"), "x\n");
    expect((await dirtyFiles(dir)).sort()).toEqual(["keep.txt", "sub/new.txt"]);
    expect(await dirtyFiles(mkdtempSync(path.join(tmpdir(), "plain-")))).toEqual([]);
  });

  it("never builds a repository name like '4-' from a folder name", () => {
    expect(repoNameFor("4-")).toBe("project-4");
    expect(repoNameFor("4--2")).toBe("project-42");
    expect(repoNameFor("--")).toBe("project-app");
    expect(repoNameFor("trend-radar")).toBe("trend-radar");
    expect(repoNameFor("ứng dụng chi tiêu")).toBe("ng-d-ng-chi-ti-u");
  });
});
