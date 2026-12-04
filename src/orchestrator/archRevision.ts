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
    const patched = applyPatch(current, trimmed, { fuzzFactor: 4 });
    if (typeof patched !== "string") return { status: "patch_failed", reason: "the diff did not match the current guide" };
    return { status: "patched", spec: patched };
  } catch (err) {
    return { status: "patch_failed", reason: err instanceof Error ? err.message : "the diff could not be parsed" };
  }
}
