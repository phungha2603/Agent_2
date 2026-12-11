import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { writeFiles, type ParsedFile } from "../apply/applyFiles.js";

const execFileAsync = promisify(execFile);

/**
 * Where verification runs instead of the real project. The engineer's files
 * are written into a copy and every verification command runs there, so a
 * failing attempt — or a test with side effects, like one that regenerated
 * the real Xcode project from a broken generator — never touches the
 * project. Files reach the project only after verification passes.
 */
export interface IsolationConfig {
  /** Directory holding one shadow copy per project. */
  root: string;
  /**
   * Paths (rsync patterns) neither copied from the project nor deleted from
   * the shadow: build caches the shadow keeps between attempts so an
   * incremental build stays fast.
   */
  exclude: string[];
}

export const DEFAULT_SYNC_EXCLUDE = [".build", ".swiftpm", ".venv", "node_modules", "DerivedData", "build", ".DS_Store"];

/** A `.git` up to this size is copied into the shadow even when no command names git: test suites call git themselves. */
export const SHADOW_GIT_MAX_KB = 64 * 1024;

async function gitDirKb(src: string): Promise<number | undefined> {
  try {
    if (!(await stat(path.join(src, ".git"))).isDirectory()) return undefined;
    const { stdout } = await execFileAsync("du", ["-sk", path.join(src, ".git")], { timeout: 30_000 });
    return Number.parseInt(stdout, 10);
  } catch {
    return undefined;
  }
}

/** One shadow per project directory, stable across attempts and restarts. */
export function shadowDirFor(projectDir: string, iso: IsolationConfig): string {
  const abs = path.resolve(projectDir);
  const hash = createHash("sha1").update(abs).digest("hex").slice(0, 10);
  const name = path.basename(abs).replace(/[^A-Za-z0-9._-]/g, "_") || "project";
  return path.join(iso.root, `${name}-${hash}`);
}

/**
 * Makes the shadow an exact copy of the project (minus excluded caches,
 * which are left as they are in the shadow), then writes this attempt's
 * files into it. Returns the shadow's path.
 */
export async function prepareShadow(projectDir: string, iso: IsolationConfig, files: ParsedFile[], opts: { copyGit?: boolean } = {}): Promise<string> {
  const src = path.resolve(projectDir);
  const dst = shadowDirFor(src, iso);
  // Creating it here would turn a mistyped VERIFY_CWD into a new empty project that then "passes" nothing: say so instead.
  try {
    if (!(await stat(src)).isDirectory()) throw new Error("not a directory");
  } catch {
    throw new Error(`Project directory ${src} does not exist — set the plan's project folder (or VERIFY_CWD) to an existing folder before verification can run.`);
  }
  await mkdir(dst, { recursive: true });
  const used = new Date();
  await utimes(dst, used, used); // "last used": shadows untouched for weeks are pruned (see store/maintenance.ts)
  // History is not needed to build or test and can be large, so it is copied only when asked for or small.
  // Left out, a `.git` from an earlier copy would survive rsync --delete and make `git status` in the shadow
  // describe an old HEAD, so it is removed instead.
  const kb = await gitDirKb(src);
  const withGit = opts.copyGit ? kb !== undefined : kb !== undefined && kb <= SHADOW_GIT_MAX_KB;
  if (!withGit) await rm(path.join(dst, ".git"), { recursive: true, force: true });
  const excludes = [...iso.exclude, ...(withGit ? [] : [".git"])].flatMap((e) => ["--exclude", e]);
  try {
    await execFileAsync("rsync", ["-a", "--delete", "--safe-links", ...excludes, `${src}/`, `${dst}/`], { maxBuffer: 10 * 1024 * 1024, timeout: 10 * 60 * 1000 });
  } catch (err: any) {
    throw new Error(`Could not copy the project into its verification workspace (${dst}): ${String(err.stderr || err.message).trim().slice(0, 500)}`);
  }
  await writeFiles(dst, files);
  return dst;
}
