import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { TaskRecord } from "../types.js";

export interface ProjectFile {
  path: string;
  content: string;
  /** The content was cut at the per-file limit. */
  truncated?: boolean;
}

const PATH_RE = /(?:^|[\s`'"(\[,])((?:[\w.-]+\/)*[\w.-]+\.(?:swift|py|sh|bash|ya?ml|json|pbxproj|xcscheme|plist|md|txt|toml|ts|tsx|js|mjs|cjs|kt|java|go|rs|rb|c|h|m|mm|cpp|hpp|css|html|sql))(?=$|[\s`'"),.;:\]])/gm;
// A cut file makes the engineer rebuild its tail from memory, and reviewers reject that: test files of 20-30 KB are normal.
export const PER_FILE_CHARS = 60_000;
const TOTAL_CHARS = 200_000;
const MAX_FILES = 25;
const MAX_FILE_BYTES = PER_FILE_CHARS * 4;

const WINDOW_LINES = 25;
const WINDOWS_CHARS = 20_000;
const MAX_HINTS = 12;

/** Names the task's text points at: `backticked` identifiers and the name after def/class/function/func. */
function identifierHints(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/`([A-Za-z_][\w.]{3,60})`/g)) out.add(m[1].split(".").pop()!);
  for (const m of text.matchAll(/\b(?:def|class|function|func|struct|interface)\s+([A-Za-z_]\w{3,})/g)) out.add(m[1]);
  return [...out].filter((h) => h.length >= 4).slice(0, MAX_HINTS * 3);
}

/**
 * For a file cut at `head` characters: short excerpts around the named things that sit in the part that was cut, with
 * their real line numbers — so a SEARCH/REPLACE edit of that part has exact lines to copy instead of a guess.
 */
function windowsBeyond(content: string, head: number, hints: string[]): string {
  const lineStarts = [0];
  for (let i = 0; i < content.length; i++) if (content[i] === "\n") lineStarts.push(i + 1);
  const lineOf = (idx: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= idx) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const ranges: [number, number][] = [];
  for (const h of hints) {
    if (ranges.length >= MAX_HINTS) break;
    const at = content.indexOf(h, head);
    if (at < 0) continue;
    const line = lineOf(at);
    ranges.push([Math.max(lineOf(head) + 1, line - WINDOW_LINES), Math.min(lineStarts.length - 1, line + WINDOW_LINES)]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  const lines = content.split("\n");
  let used = 0;
  const parts: string[] = [];
  for (const [a, b] of merged) {
    const text = lines.slice(a, b + 1).join("\n");
    if (used + text.length > WINDOWS_CHARS) break;
    used += text.length;
    parts.push(`[lines ${a + 1}-${b + 1}]\n${text}`);
  }
  return parts.length ? `\n[… the file continues; excerpts from the part cut above, with real line numbers …]\n${parts.join("\n[…]\n")}` : "";
}

/** File paths the task's own text mentions, in order of first mention. */
export function mentionedPaths(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PATH_RE)) {
    const p = m[1].replace(/^\.\//, "");
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * The current contents of the project files this task is about — the ones
 * its brief, criteria, CEO requests, directives, upstream handoffs and the
 * guide's FILES: line name — read from disk now. Given to Claude so it
 * doesn't spend a tool turn (and a full re-send of the context) per file,
 * and to the engineer, who cannot read the project at all and otherwise
 * rebuilds files from whatever stale copy it has.
 */
export async function collectProjectFiles(task: TaskRecord, projectDir: string | undefined, extra: string[] = []): Promise<ProjectFile[]> {
  if (!projectDir) return [];
  const c = task.context;
  const text = [
    c.title,
    c.ideaBrief,
    ...(c.acceptanceCriteria ?? []),
    ...(c.ceoRequests ?? []),
    ...(c.directives ?? []),
    ...(c.upstream ?? []).flatMap((u) => u.files),
  ]
    .filter(Boolean)
    .join("\n");
  const candidates = [...extra, ...(c.plannedFiles ?? []), ...mentionedPaths(text)];
  const root = path.resolve(projectDir);
  const realRoot = await realpath(root).catch(() => root);
  const out: ProjectFile[] = [];
  let total = 0;
  for (const rel of [...new Set(candidates)]) {
    if (out.length >= MAX_FILES || total >= TOTAL_CHARS) break;
    if (rel.includes("*")) continue;
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep)) continue;
    try {
      const real = await realpath(abs);
      if (real !== realRoot && !real.startsWith(realRoot + path.sep)) continue; // symlink out of the project
      const info = await stat(real);
      if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
      let content = await readFile(real, "utf8");
      if (content.includes("\u0000")) continue; // binary
      const budget = Math.min(PER_FILE_CHARS, TOTAL_CHARS - total);
      const truncated = content.length > budget;
      if (truncated) {
        const whole = content;
        content = whole.slice(0, budget) + windowsBeyond(whole, budget, identifierHints([c.architectureSpec, c.ideaBrief, ...(c.acceptanceCriteria ?? [])].filter(Boolean).join("\n")));
      }
      total += content.length;
      out.push({ path: rel, content, ...(truncated ? { truncated } : {}) });
    } catch {
      // Not there (yet): the task may be creating it.
    }
  }
  return out;
}
