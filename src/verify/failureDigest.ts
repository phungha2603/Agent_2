const SIGNAL = /\b(error|errors|failed|failure|FAIL|FAILED|fatal|panic|exception|Traceback|assert\w*|AssertionError|undefined symbols?|not found|cannot|unable to|timed out|killed|Permission denied|exit code|exited with)\b|^\s*E\s{2,}|^\$ |^== /i;
// "0 errors", "0 failed": a clean summary, not a failure.
const CLEAN_SUMMARY = /\b0\s+(?:errors?|failed|failures?)\b/i;
/** The pipeline appends these after the commands' output: the verdict on the files written, which the engineer must always see. */
const CHECK_HEADER = /^== (?:Syntax check|Role checks|Skipped-test check|Document links)/;
const CONTEXT = 2;
const CHECKS_SHARE = 0.35;

const clip = (line: string) => (line.length > 400 ? `${line.slice(0, 400)} …` : line);

/**
 * The part of a failed verification log the engineer needs to fix it: the
 * commands that ran, every line that reports a failure with a little
 * context, and the log's tail — capped. The full log can run to hundreds of
 * kilobytes (an Xcode build log was 482k characters), almost all of it
 * progress noise, and was sent to the engineer whole on every retry. The
 * syntax and role check blocks at the very end get a budget of their own,
 * so a long build log can never push them out.
 */
export function failureDigest(log: string, maxChars = 6000): string {
  if (log.length <= maxChars) return log;
  const all = log.split("\n");
  const checksAt = all.findIndex((l) => CHECK_HEADER.test(l));
  const lines = checksAt === -1 ? all : all.slice(0, checksAt);

  let checks: string[] = [];
  if (checksAt !== -1) {
    const room = Math.floor(maxChars * CHECKS_SHARE);
    let used = 0;
    for (const raw of all.slice(checksAt)) {
      const line = clip(raw);
      if (used + line.length + 1 > room) {
        checks.push("… (checks truncated)");
        break;
      }
      checks.push(line);
      used += line.length + 1;
    }
  }
  const budget = maxChars - checks.join("\n").length;

  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (SIGNAL.test(l) && !CLEAN_SUMMARY.test(l)) for (let j = Math.max(0, i - CONTEXT); j <= Math.min(lines.length - 1, i + CONTEXT); j++) keep.add(j);
  });
  for (let j = Math.max(0, lines.length - 15); j < lines.length; j++) keep.add(j);
  const out: string[] = [];
  let last = -1;
  let size = 0;
  for (const i of [...keep].sort((a, b) => a - b)) {
    const line = clip(lines[i]);
    if (last !== -1 && i > last + 1) out.push(`… (${i - last - 1} line(s) omitted)`);
    out.push(line);
    size += line.length + 1;
    last = i;
    if (size > budget) {
      out.push("… (digest truncated)");
      break;
    }
  }
  return `[Digest of a ${all.length}-line verification log: the commands, every failure line with context, the tail and the file checks]\n${[...out, ...checks].join("\n")}`;
}
