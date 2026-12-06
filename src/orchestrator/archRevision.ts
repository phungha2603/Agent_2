import { applyPatch } from "diff";

export type ArchitectureRevisionResult =
  /** The reply was a unified diff and it applied. */
  | { status: "patched"; spec: string }
  /** The reply wasn't a diff: it is the complete updated guide. */
  | { status: "full"; spec: string }
  /** The reply was a diff that did not apply. Never use it as the spec — the caller must ask again. */
  | { status: "patch_failed"; reason: string };

/** A reply that is only one ```diff fence is unwrapped; prose around the fence is left alone (then it is not a diff). */
function unfence(text: string): string {
  const m = /^```(?:diff|patch)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/.exec(text);
  return m ? m[1].trim() : text;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

/**
 * A model counts the lines of a hunk by eye and is often off by one, and the diff library refuses a hunk whose header
 * disagrees with its body ("Added line count did not match"). The body is the truth: rewrite each header's counts from it.
 */
export function normalizeUnifiedDiffHunks(diff: string): string {
  const lines = diff.split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const m = HUNK_HEADER.exec(lines[i]);
    if (!m) {
      out.push(lines[i++]);
      continue;
    }
    const start = i + 1;
    let end = start;
    while (end < lines.length && !HUNK_HEADER.test(lines[end]) && !(lines[end].startsWith("--- ") && (lines[end + 1] ?? "").startsWith("+++ ")) && !lines[end].startsWith("diff ")) end++;
    // Blank lines just before the next hunk or at the end of the reply are padding, not context.
    let bodyEnd = end;
    while (bodyEnd > start && lines[bodyEnd - 1] === "") bodyEnd--;
    let oldCount = 0;
    let newCount = 0;
    for (let k = start; k < bodyEnd; k++) {
      const c = lines[k][0];
      if (c === "\\") continue;
      if (c === "-") oldCount++;
      else if (c === "+") newCount++;
      else {
        oldCount++;
        newCount++;
      }
    }
    out.push(`@@ -${m[1]},${oldCount} +${m[2]},${newCount} @@${m[3]}`, ...lines.slice(start, bodyEnd));
    i = bodyEnd;
    // The padding lines stay, so the text between hunks is unchanged.
    while (i < end) out.push(lines[i++]);
  }
  return out.join("\n");
}

/**
 * Applies a unified diff Claude wrote against `current` (the architecture
 * spec's exact previous text). A reply that isn't a diff is the full new
 * guide. A diff that doesn't apply is reported as `patch_failed` and must
 * never replace the guide: it once overwrote the whole spec with diff
 * fragments, dropping the closing FILES: line that limits what Muse may
 * write. A small fuzz factor tolerates near-miss context lines.
 */
export function applyArchitectureRevision(current: string, claudeReply: string): ArchitectureRevisionResult {
  const trimmed = unfence(claudeReply.trim());
  const looksLikeDiff = /^(---|\*\*\*|Index:|diff )/.test(trimmed);
  if (!looksLikeDiff) return { status: "full", spec: claudeReply };

  try {
    const patched = applyPatch(current, normalizeUnifiedDiffHunks(trimmed), { fuzzFactor: 4 });
    if (typeof patched !== "string") return { status: "patch_failed", reason: "the diff did not match the current guide" };
    return { status: "patched", spec: patched };
  } catch (err) {
    return { status: "patch_failed", reason: err instanceof Error ? err.message : "the diff could not be parsed" };
  }
}
