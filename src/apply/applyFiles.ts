import { chmod, lstat, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface ParsedFile {
  path: string;
  content: string;
  /** False when the content wasn't inside a fenced code block — it can't be told apart from prose, so it's refused. */
  fenced?: boolean;
  /** A "DELETE: path" line: the file is removed, not written. `content` is empty. */
  deleted?: boolean;
}

const DELETE_MARKER_RE = /^\s*(?:#{1,6}\s+)?(?:\*\*|`)?DELETE:(?:\*\*|`)?[ \t]*`?([^`\s][^`]*?)`?[ \t]*(?:\*\*)?\s*$/;
const FILE_MARKER_RE = /^\s*(?:#{1,6}\s+)?(?:\*\*|`)?FILE:(?:\*\*|`)?[ \t]*`?([^`\s][^`]*?)`?[ \t]*(?:\*\*)?\s*$/;
/** "FILE: src/a.ts (updated)" — a trailing remark in parentheses is not part of the path. */
const PATH_REMARK_RE = /\s+\([^)]*\)\s*$/;
/** CommonMark: a closing fence is indented at most 3 spaces and nothing else on the line. */
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})([^`]*)$/;

/**
 * Splits the reply into files on "FILE: relative/path.ext" lines. Each
 * file's content is the first fenced code block after its marker, exactly
 * as written; prose between or after blocks is ignored (an unfenced reply
 * once had the engineer's closing "Verification log ..." notes pasted into
 * the end of a source file). Marker lines inside a code block are content,
 * not markers. A marker with no fenced block still yields an entry, with
 * `fenced: false`, so the caller can refuse it with a reason instead of
 * silently writing nothing.
 */
export function parseFileBlocks(text: string): ParsedFile[] {
  const lines = text.split(/\r?\n/);
  const files: ParsedFile[] = [];
  let current: { path: string; raw: string[]; code?: string[]; done: boolean; loose?: boolean } | undefined;
  let fence: { char: string; len: number } | undefined;

  const flush = () => {
    if (!current) return;
    // An unclosed block means the reply was cut off mid-file.
    if (current.code) files.push({ path: current.path, content: current.code.join("\n") + "\n", fenced: current.done && !current.loose });
    else {
      const raw = current.raw.join("\n").trim();
      if (raw) files.push({ path: current.path, content: raw, fenced: false });
    }
  };

  for (const line of lines) {
    if (fence) {
      const close = FENCE_CLOSE_RE.exec(line)?.[1];
      if (close && close[0] === fence.char && close.length >= fence.len) {
        fence = undefined;
        if (current && !current.done) current.done = true;
      } else if (current && !current.done && current.code) {
        current.code.push(line);
      }
      continue;
    }
    const del = line.match(DELETE_MARKER_RE);
    if (del) {
      flush();
      current = undefined;
      files.push({ path: del[1].trim().replace(PATH_REMARK_RE, ""), content: "", fenced: true, deleted: true });
      continue;
    }
    const marker = line.match(FILE_MARKER_RE);
    if (marker) {
      flush();
      current = { path: marker[1].trim().replace(PATH_REMARK_RE, ""), raw: [], done: false };
      continue;
    }
    const open = line.match(FENCE_OPEN_RE);
    if (open) {
      fence = { char: open[1][0], len: open[1].length };
      if (current && !current.done && !current.code) {
        current.code = [];
        // A language label line before the block is normal; several lines of
        // text are not — that's a file whose own fence was lost (e.g. Muse's
        // Copy output), and this block is one nested inside it.
        current.loose = current.raw.filter((l) => l.trim()).length > 2;
      }
      else if (current && !current.done) current.done = true;
      continue;
    }
    if (current && !current.done && !current.code) current.raw.push(line);
  }
  flush();
  return lastBlockWins(files);
}

/**
 * One entry per file: a path written twice in a reply (a correction after the first version) keeps its first
 * position but the last content, so what is checked, shown and written is the same final version. Paths are
 * cleaned ("./a.ts" is "a.ts"); one that can't be cleaned stays as written, for writeFiles to refuse.
 */
function lastBlockWins(files: ParsedFile[]): ParsedFile[] {
  const byPath = new Map<string, ParsedFile>();
  for (const f of files) {
    const key = normalizeRelPath(f.path) ?? f.path;
    if (f.fenced === false && byPath.get(key)?.fenced) continue; // prose after a good block never replaces it
    byPath.set(key, { ...f, path: key });
  }
  return [...byPath.values()];
}

/** Clean project-relative POSIX path, or undefined if it is empty, absolute, or climbs out ("..", "."). */
export function normalizeRelPath(raw: string): string | undefined {
  if (!raw || raw.includes("\0")) return undefined;
  const norm = path.posix.normalize(raw.replace(/\\/g, "/")).replace(/^(\.\/)+/, "");
  if (!norm || norm === "." || norm === ".." || norm.startsWith("../") || norm.startsWith("/") || /^[A-Za-z]:/.test(norm)) return undefined;
  return norm.replace(/\/+$/, "");
}

/** The deepest existing ancestor of `target`, resolved through symlinks. */
async function realExistingAncestor(target: string): Promise<string> {
  let cur = target;
  for (;;) {
    try {
      return await realpath(cur);
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return cur;
      cur = parent;
    }
  }
}

/** Writes parsed files under `cwd`, refusing to write outside it (symlinks included). Every path is checked before any file is written. */
export async function writeFiles(cwd: string, files: ParsedFile[]): Promise<string[]> {
  const root = path.resolve(cwd);
  await mkdir(root, { recursive: true });
  const realRoot = await realpath(root);
  const planned: { rel: string; target: string; content: string; deleted?: boolean }[] = [];
  for (const file of files) {
    const rel = normalizeRelPath(file.path);
    const target = rel && path.resolve(root, rel);
    if (!rel || !target || !target.startsWith(root + path.sep)) {
      throw new Error(`Refusing to write outside the project directory: ${file.path}`);
    }
    const ancestor = await realExistingAncestor(path.dirname(target));
    if (ancestor !== realRoot && !ancestor.startsWith(realRoot + path.sep)) {
      throw new Error(`Refusing to write through a symlink that leaves the project directory: ${file.path}`);
    }
    const info = await lstat(target).catch(() => undefined);
    if (info?.isSymbolicLink()) throw new Error(`Refusing to overwrite a symlink: ${file.path}`);
    if (info?.isDirectory()) throw new Error(file.deleted ? `Refusing to delete a directory: ${file.path}` : `Refusing to overwrite a directory with a file: ${file.path}`);
    planned.push({ rel, target, content: file.content, deleted: file.deleted });
  }
  const written: string[] = [];
  for (const { rel, target, content, deleted } of planned) {
    if (deleted) {
      await rm(target, { force: true });
      written.push(rel);
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
    // A script with a shebang is meant to be run directly; written as a
    // plain 0644 file, `./scripts/x.sh` fails with "Permission denied".
    if (content.startsWith("#!")) await chmod(target, 0o755);
    written.push(rel);
  }
  return written;
}
