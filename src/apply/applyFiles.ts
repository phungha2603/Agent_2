import { chmod, lstat, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface ParsedFile {
  path: string;
  content: string;
  /** False when the content wasn't inside a fenced code block — it can't be told apart from prose, so it's refused. */
  fenced?: boolean;
  /** A "DELETE: path" line: the file is removed, not written. `content` is empty. */
  deleted?: boolean;
  /** A "PATCH: path" block: `content` holds SEARCH/REPLACE edits for an existing file, not the file (see applyPatches.ts). */
  patch?: boolean;
}

const MARKDOWN_FILE_RE = /\.(md|mdx|markdown)$/i;
/** Markdown renders `__main__` as bold "main": a path that came through a renderer has "**main**" where "__main__" was. */
const BOLD_DUNDER_RE = /\*\*(\w+)\*\*/g;

function cleanMarkerPath(raw: string): string {
  return raw.trim().replace(PATH_REMARK_RE, "").replace(BOLD_DUNDER_RE, "__$1__");
}

const DELETE_MARKER_RE = /^\s*(?:#{1,6}\s+)?(?:\*\*|`)?DELETE:(?:\*\*|`)?[ \t]*`?([^`\s][^`]*?)`?[ \t]*(?:\*\*)?\s*$/;
const PATCH_MARKER_RE = /^\s*(?:#{1,6}\s+)?(?:\*\*|`)?PATCH:(?:\*\*|`)?[ \t]*`?([^`\s][^`]*?)`?[ \t]*(?:\*\*)?\s*$/;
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
  let current: { path: string; raw: string[]; code?: string[]; done: boolean; loose?: boolean; patch?: boolean } | undefined;
  let fence: { char: string; len: number } | undefined;
  /** Inside a markdown file's block: how many inner "```lang" blocks are open (their bare closing fence is content, not the end of the file). */
  let innerOpen = 0;

  const flush = () => {
    if (!current) return;
    // An unclosed block means the reply was cut off mid-file.
    const patch = current.patch ? { patch: true } : {};
    if (current.code) files.push({ path: current.path, content: current.code.join("\n") + "\n", fenced: current.done && !current.loose, ...patch });
    else {
      const raw = current.raw.join("\n").trim();
      if (raw) files.push({ path: current.path, content: raw, fenced: false, ...patch });
    }
  };

  for (const line of lines) {
    if (fence) {
      const close = FENCE_CLOSE_RE.exec(line)?.[1];
      const isMarkdown = !!current && !current.done && !!current.code && MARKDOWN_FILE_RE.test(current.path);
      if (isMarkdown && fence.len === 3) {
        // A README written inside a 3-backtick block holds its own "```bash" examples: those pairs belong to the file.
        const inner = FENCE_OPEN_RE.exec(line);
        if (inner && inner[1][0] === fence.char && inner[1].length === 3 && inner[2].trim()) {
          innerOpen++;
          current!.code!.push(line);
          continue;
        }
        if (close && close[0] === fence.char && innerOpen > 0) {
          innerOpen--;
          current!.code!.push(line);
          continue;
        }
      }
      if (close && close[0] === fence.char && close.length >= fence.len) {
        fence = undefined;
        innerOpen = 0;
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
      files.push({ path: cleanMarkerPath(del[1]), content: "", fenced: true, deleted: true });
      continue;
    }
    const marker = line.match(FILE_MARKER_RE);
    if (marker) {
      flush();
      current = { path: cleanMarkerPath(marker[1]), raw: [], done: false };
      continue;
    }
    const patchMarker = line.match(PATCH_MARKER_RE);
    if (patchMarker) {
      flush();
      current = { path: cleanMarkerPath(patchMarker[1]), raw: [], done: false, patch: true };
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
    const before = byPath.get(key);
    if (f.fenced === false && before?.fenced) continue; // prose after a good block never replaces it
    // Several PATCH blocks for one file are one list of edits, applied in order.
    if (before?.patch && f.patch && before.fenced && f.fenced) {
      byPath.set(key, { ...before, content: `${before.content}${f.content}` });
      continue;
    }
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


/** Files as the "FILE:"/"DELETE:" reply format, each fenced with more backticks than any line inside it uses. */
export function renderFileBlocks(files: ParsedFile[]): string {
  return files
    .map((f) => {
      if (f.deleted) return `DELETE: \`${f.path}\``;
      const longest = Math.max(2, ...[...f.content.matchAll(/^ {0,3}(`+)/gm)].map((m) => m[1].length));
      const fence = "`".repeat(longest + 1);
      return `FILE: \`${f.path}\`\n${fence}\n${f.content.replace(/\n$/, "")}\n${fence}`;
    })
    .join("\n\n");
}
