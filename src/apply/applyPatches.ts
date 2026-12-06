import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeRelPath, type ParsedFile } from "./applyFiles.js";

/**
 * `PATCH: path` blocks: SEARCH/REPLACE edits of a file that already exists, so a 2,000-line file needs 15 lines
 * written, not 2,000 retyped (a retyped tail is exactly where an engineer silently drops code).
 *
 *   <<<<<<< SEARCH
 *   exact existing lines
 *   =======
 *   replacement lines
 *   >>>>>>> REPLACE
 */
export interface SearchReplace {
  search: string;
  replace: string;
}

export interface PatchProblem {
  path: string;
  problems: string[];
}

const SEARCH_OPEN = /^<{7}\s*SEARCH\s*$/;
const DIVIDER = /^={7}\s*$/;
const REPLACE_CLOSE = /^>{7}\s*REPLACE\s*$/;
const CONTEXT_LINES = 4;

export function parseSearchReplace(text: string): { blocks: SearchReplace[] } | { error: string } {
  const lines = text.split(/\r?\n/);
  const blocks: SearchReplace[] = [];
  let state: "outside" | "search" | "replace" = "outside";
  let search: string[] = [];
  let replace: string[] = [];
  for (const line of lines) {
    if (state === "outside") {
      if (SEARCH_OPEN.test(line)) {
        state = "search";
        search = [];
      } else if (line.trim()) return { error: `text outside a SEARCH/REPLACE block: "${line.slice(0, 80)}"` };
    } else if (state === "search") {
      if (DIVIDER.test(line)) {
        state = "replace";
        replace = [];
      } else search.push(line);
    } else if (REPLACE_CLOSE.test(line)) {
      blocks.push({ search: search.join("\n"), replace: replace.join("\n") });
      state = "outside";
    } else replace.push(line);
  }
  if (state !== "outside") return { error: "a SEARCH/REPLACE block is not closed (the reply may have been cut off)" };
  if (!blocks.length) return { error: "no SEARCH/REPLACE block found" };
  return { blocks };
}

function eq(a: string, b: string, loose: boolean): boolean {
  return loose ? a.trimEnd() === b.trimEnd() : a === b;
}

/** Start indexes (in lines) where `needle` matches `hay` exactly, or — when none does — ignoring trailing spaces. */
function findBlock(hay: string[], needle: string[]): number[] {
  for (const loose of [false, true]) {
    const found: number[] = [];
    for (let i = 0; i + needle.length <= hay.length; i++) {
      if (needle.every((n, k) => eq(hay[i + k], n, loose))) found.push(i);
    }
    if (found.length) return found;
  }
  return [];
}

/** The part of the file nearest to what the SEARCH text wanted, so the engineer can correct it next turn. */
function excerptNear(hay: string[], needle: string[]): string {
  const first = needle.find((l) => l.trim())?.trim();
  const at = first ? hay.findIndex((l) => l.includes(first)) : -1;
  if (at < 0) return "(the first line of the SEARCH text does not occur anywhere in the file)";
  const from = Math.max(0, at - CONTEXT_LINES);
  const to = Math.min(hay.length, at + CONTEXT_LINES + needle.length);
  return `the file around line ${at + 1} actually reads:\n${hay.slice(from, to).map((l, k) => `${from + k + 1}| ${l}`).join("\n")}`;
}

export function applySearchReplace(current: string, blocks: SearchReplace[]): { content: string } | { error: string } {
  const crlf = current.includes("\r\n");
  let lines = current.replace(/\r\n/g, "\n").split("\n");
  for (const [i, b] of blocks.entries()) {
    const label = `block ${i + 1}`;
    const needle = b.search.split("\n");
    if (!b.search.trim()) return { error: `${label}: the SEARCH text is empty — to create a file use FILE:, to add to one quote the lines to insert next to` };
    const found = findBlock(lines, needle);
    if (!found.length) return { error: `${label}: the SEARCH text was not found in the file; ${excerptNear(lines, needle)}` };
    if (found.length > 1) return { error: `${label}: the SEARCH text occurs ${found.length} times (at lines ${found.map((f) => f + 1).join(", ")}) — include more surrounding lines so it is unique` };
    const replacement = b.replace === "" ? [] : b.replace.split("\n");
    lines = [...lines.slice(0, found[0]), ...replacement, ...lines.slice(found[0] + needle.length)];
  }
  const out = lines.join("\n");
  return { content: crlf ? out.replace(/\n/g, "\r\n") : out };
}

/**
 * Turns every `patch` entry into a whole-file entry by applying its edits to the file as it is under `cwd`.
 * Entries that cannot be applied are returned as problems and left out; plain entries pass through untouched.
 */
export async function resolvePatchFiles(cwd: string, files: ParsedFile[]): Promise<{ files: ParsedFile[]; problems: PatchProblem[]; patched: string[] }> {
  const out: ParsedFile[] = [];
  const problems: PatchProblem[] = [];
  const patched: string[] = [];
  const root = path.resolve(cwd);
  for (const f of files) {
    if (!f.patch) {
      out.push(f);
      continue;
    }
    const fail = (why: string) => problems.push({ path: f.path, problems: [why] });
    const rel = normalizeRelPath(f.path);
    if (!rel) {
      fail("the path is not a clean project-relative path");
      continue;
    }
    if (!f.fenced) {
      fail("its SEARCH/REPLACE blocks are not inside a complete fenced code block");
      continue;
    }
    const target = path.resolve(root, rel);
    let current: string;
    try {
      if (!(await lstat(target)).isFile()) throw new Error("not a file");
      current = await readFile(target, "utf8");
    } catch {
      fail("PATCH: needs a file that already exists — write a new file with FILE: and its full contents");
      continue;
    }
    const parsed = parseSearchReplace(f.content);
    if ("error" in parsed) {
      fail(parsed.error);
      continue;
    }
    const applied = applySearchReplace(current, parsed.blocks);
    if ("error" in applied) {
      fail(applied.error);
      continue;
    }
    patched.push(rel);
    out.push({ path: rel, content: applied.content, fenced: true });
  }
  return { files: out, problems, patched };
}
