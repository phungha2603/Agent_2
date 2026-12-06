import { execFile } from "node:child_process";
import { access, mkdir, readdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { normalizeRelPath } from "../apply/applyFiles.js";

const execFileAsync = promisify(execFile);

/** Used only when the repository has no user.name/user.email of its own (none of the CEO's personal details). */
const FALLBACK_IDENTITY = ["-c", "user.name=AI Company Dashboard", "-c", "user.email=ai-company@localhost"];

// A push or fetch must fail, not wait for a password nobody can type.
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
const GIT_TIMEOUT_MS = 120_000;

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", dir, ...args], { maxBuffer: 10 * 1024 * 1024, timeout: GIT_TIMEOUT_MS, env: GIT_ENV });
  return stdout.trim();
}

/** True only when `dir` is itself a repository's root — being inside a parent repo doesn't count, or commits would land there. */
export async function isGitRepo(dir: string): Promise<boolean> {
  try {
    const top = await git(dir, ["rev-parse", "--show-toplevel"]);
    return (await realpath(top)) === (await realpath(dir));
  } catch {
    return false;
  }
}

/**
 * Files with changes not yet committed (modified, staged or untracked), or [] for a folder that is not a repository's own root.
 * A new plan on top of these would mix its work with someone's half-done edits.
 */
export async function dirtyFiles(dir: string): Promise<string[]> {
  if (!(await isGitRepo(dir))) return [];
  try {
    // Not git(): its trim() would eat the first line's leading status column.
    const { stdout } = await execFileAsync("git", ["-C", dir, "status", "--porcelain", "--untracked-files=all"], { maxBuffer: 10 * 1024 * 1024, timeout: GIT_TIMEOUT_MS, env: GIT_ENV });
    return stdout.split("\n").filter(Boolean).map((l) => l.slice(3).trim().replace(/^.* -> /, ""));
  } catch {
    return [];
  }
}

/** A GitHub repository name from a folder name: letters, digits, dot, dash, underscore, at least 3 meaningful characters, never starting or ending with a dash ("4-"). */
export function repoNameFor(folder: string): string {
  const cleaned = folder.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return cleaned.replace(/[^A-Za-z0-9]/g, "").length >= 3 ? cleaned : `project-${cleaned.replace(/[^A-Za-z0-9]/g, "") || "app"}`;
}

/** Project-relative paths, cleaned ("./a" -> "a"); throws on anything that would leave the project. */
function cleanFiles(files: string[]): string[] {
  return files.map((f) => {
    const rel = normalizeRelPath(f);
    if (!rel) throw new Error(`Refusing a path outside the project: ${f}`);
    return rel;
  });
}

async function identityArgs(dir: string): Promise<string[]> {
  try {
    await git(dir, ["config", "user.name"]);
    await git(dir, ["config", "user.email"]);
    return [];
  } catch {
    return FALLBACK_IDENTITY;
  }
}

/**
 * Records an approved task's files as one commit, so it can be told apart
 * from — and undone independently of — every other task. Returns the
 * commit's short hash, or undefined when nothing changed.
 */
export async function commitTaskFiles(dir: string, files: string[], message: string): Promise<string | undefined> {
  if (!files.length) return undefined;
  files = cleanFiles(files);
  // Ignored paths can't be added (git add would fail the whole call).
  const ignored = new Set((await git(dir, ["check-ignore", "--", ...files]).catch(() => "")).split("\n").filter(Boolean));
  files = files.filter((f) => !ignored.has(f));
  if (!files.length) return undefined;
  try {
    await git(dir, ["add", "--", ...files]);
    const staged = await git(dir, ["diff", "--cached", "--name-only", "--", ...files]);
    if (!staged) return undefined;
    const id = await identityArgs(dir);
    await execFileAsync("git", ["-C", dir, ...id, "commit", "--quiet", "-m", message, "--", ...files], { timeout: GIT_TIMEOUT_MS, env: GIT_ENV });
    return await git(dir, ["rev-parse", "--short", "HEAD"]);
  } catch (err) {
    // Don't leave this task's files stuck in the index for the next commit to sweep up.
    await git(dir, ["reset", "--quiet", "--", ...files]).catch(() => "");
    throw err;
  }
}

/**
 * Undoes a task's files that were never approved: tracked ones go back to
 * the last commit, ones the task created are deleted. Returns what it did.
 */
export async function discardTaskFiles(dir: string, files: string[]): Promise<{ restored: string[]; removed: string[] }> {
  const restored: string[] = [];
  const removed: string[] = [];
  for (const f of cleanFiles(files)) {
    let tracked = true;
    try {
      await git(dir, ["cat-file", "-e", `HEAD:${f}`]);
    } catch {
      tracked = false;
    }
    if (tracked) {
      await git(dir, ["checkout", "HEAD", "--", f]);
      restored.push(f);
    } else {
      await git(dir, ["rm", "--cached", "--quiet", "--ignore-unmatch", "--", f]).catch(() => "");
      const abs = path.resolve(dir, f);
      if (abs.startsWith(path.resolve(dir) + path.sep)) await rm(abs, { force: true });
      removed.push(f);
    }
  }
  return { restored, removed };
}

const DEFAULT_GITIGNORE = [
  "# Build output and caches",
  ".build/",
  ".swiftpm/",
  "DerivedData/",
  "build/",
  "dist/",
  "node_modules/",
  "xcuserdata/",
  "*.xcuserstate",
  "__pycache__/",
  ".venv/",
  ".pytest_cache/",
  ".DS_Store",
  "",
].join("\n");

/**
 * Makes a plan's project directory a git repository if it isn't one yet —
 * creating the directory, a default .gitignore (unless one exists) and a
 * first commit of whatever is already there — so every task approved later
 * becomes its own commit and a rejected one can be undone. Returns what it
 * did, or undefined if the directory was already a repository.
 */
export async function ensureProjectRepo(dir: string): Promise<{ created: boolean; commit: string } | undefined> {
  if (await isGitRepo(dir)) return undefined;
  let existed = true;
  try {
    await access(dir);
  } catch {
    existed = false;
  }
  await mkdir(dir, { recursive: true });
  await git(dir, ["init", "--quiet"]);
  const ignore = path.join(dir, ".gitignore");
  try {
    await access(ignore);
  } catch {
    await writeFile(ignore, DEFAULT_GITIGNORE, "utf8");
  }
  await git(dir, ["add", "-A"]);
  const id = await identityArgs(dir);
  await execFileAsync(
    "git",
    [
      "-C",
      dir,
      ...id,
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      existed ? "Baseline: project as it was before the AI Company started on it" : "Start of the project (created by the AI Company dashboard)",
    ],
    { timeout: GIT_TIMEOUT_MS, env: GIT_ENV },
  );
  return { created: !existed, commit: await git(dir, ["rev-parse", "--short", "HEAD"]) };
}

/** GitHub side of a project: one remote repository per project, kept up to date as tasks are approved. */
export interface GithubOps {
  /** Whether `gh` is installed and logged in. */
  available(): Promise<boolean>;
  /** Creates a repository for `dir` (named after its folder, -2, -3... if taken), sets it as origin and pushes; returns its URL. */
  createRepo(dir: string, description: string): Promise<string>;
  /** Pushes the current branch to origin. */
  push(dir: string): Promise<void>;
  /** origin's URL, if the project already has one. */
  remoteUrl(dir: string): Promise<string | undefined>;
  /** Puts an existing repository ("owner/name") into `dir`: clones it when the folder is missing or empty, else adds it as origin. Returns its URL. */
  connectExisting(dir: string, repo: string): Promise<string>;
}

/** "owner/name" from "owner/name", a github.com URL or an SSH address; undefined when it is none of those. */
export function parseGithubRepo(input: string): string | undefined {
  const m = input.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com[/:]|git@github\.com:)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

async function gh(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await execFileAsync("gh", args, { cwd, maxBuffer: 4 * 1024 * 1024, timeout: 120_000, env: GIT_ENV });
  return stdout.trim();
}

/** The real thing, through the `gh` CLI the CEO is logged in with. Repositories are private unless `visibility` says otherwise. */
export function createGithubOps(opts: { visibility?: "private" | "public" } = {}): GithubOps {
  let login: Promise<string> | null = null;
  const owner = () => (login ??= gh(["api", "user", "--jq", ".login"]));
  return {
    async available() {
      try {
        return Boolean(await owner());
      } catch {
        login = null;
        return false;
      }
    },
    async remoteUrl(dir) {
      try {
        return (await git(dir, ["remote", "get-url", "origin"])) || undefined;
      } catch {
        return undefined;
      }
    },
    async createRepo(dir, description) {
      const me = await owner();
      const base = repoNameFor(path.basename(path.resolve(dir)));
      let name = base;
      for (let n = 2; n < 50; n++) {
        try {
          await gh(["repo", "view", `${me}/${name}`, "--json", "name"]);
          name = `${base}-${n}`; // taken: try the next
        } catch {
          break; // free
        }
      }
      await gh([
        "repo",
        "create",
        `${me}/${name}`,
        opts.visibility === "public" ? "--public" : "--private",
        "--source",
        dir,
        "--remote",
        "origin",
        "--push",
        "--description",
        description.replace(/\s+/g, " ").slice(0, 300),
      ]);
      return `https://github.com/${me}/${name}`;
    },
    async push(dir) {
      await git(dir, ["push", "--quiet", "-u", "origin", "HEAD"]);
    },
    async connectExisting(dir, repo) {
      const name = parseGithubRepo(repo);
      if (!name) throw new Error(`"${repo}" không phải repo GitHub (dạng owner/tên hoặc https://github.com/owner/tên)`);
      const url = `https://github.com/${name}`;
      let entries: string[] = [];
      try {
        entries = (await readdir(dir)).filter((e) => e !== ".DS_Store");
      } catch {
        // missing folder: gh creates it
      }
      if (!entries.length) {
        await gh(["repo", "clone", name, dir]);
      } else {
        const origin = await this.remoteUrl(dir);
        if (!origin) {
          if (!entries.includes(".git")) await git(dir, ["init", "--quiet"]);
          await git(dir, ["remote", "add", "origin", url]);
        }
      }
      return url;
    },
  };
}
