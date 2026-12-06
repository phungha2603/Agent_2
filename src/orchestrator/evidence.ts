/**
 * Evidence the orchestrator itself collects from the verification output, so a
 * reviewer without file tools never has to ask "show me the tests ran".
 * The block starts with "== " so condenseVerificationLog always keeps it.
 */

export interface FileTestStats {
  passed: number;
  skipped: number;
  failed: number;
}

export interface TestStats {
  /** Per test file stem (e.g. "test_parse"), from verbose unittest / pytest lines. */
  perFile: Map<string, FileTestStats>;
  skippedNames: string[];
  /** Totals the runners print themselves ("Ran 12 tests", "3 skipped"); undefined when no runner printed them. */
  ran?: number;
  skippedTotal?: number;
}

const UNITTEST_LINE = /^(\S+) \(([\w.]+)\)(?:\n)? \.\.\. ?(ok|FAIL|ERROR|skipped\b.*|expected failure|unexpected success)?\s*$/;
const UNITTEST_RESULT_ONLY = /^(ok|FAIL|ERROR|skipped\b.*|expected failure|unexpected success)$/;
const PYTEST_LINE = /^(\S+?\.py)::(\S+)\s+(PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS)\b/;

function bucket(stats: TestStats, stem: string): FileTestStats {
  let b = stats.perFile.get(stem);
  if (!b) stats.perFile.set(stem, (b = { passed: 0, skipped: 0, failed: 0 }));
  return b;
}

function record(stats: TestStats, stem: string, name: string, result: string): void {
  const b = bucket(stats, stem);
  if (/^skip/i.test(result)) {
    b.skipped++;
    if (stats.skippedNames.length < 20) stats.skippedNames.push(`${stem}: ${name}`);
  } else if (/^(ok|passed|xfail|expected failure)/i.test(result)) b.passed++;
  else b.failed++;
}

/** The last module segment that looks like a test file: "tests.test_parse.ParseCase" → "test_parse". */
function moduleStem(dotted: string): string {
  const parts = dotted.split(".");
  return parts.find((p) => /^test_|_test$/i.test(p)) ?? parts[Math.max(0, parts.length - 3)];
}

export function parseTestOutput(log: string): TestStats {
  const stats: TestStats = { perFile: new Map(), skippedNames: [] };
  const lines = log.split("\n");
  let pending: { stem: string; name: string } | undefined;
  for (const line of lines) {
    if (pending) {
      // A warning can sit between a unittest name and its result: the result is the next bare "ok"/"FAIL"/"skipped …" line.
      const only = UNITTEST_RESULT_ONLY.exec(line.trim());
      if (only) {
        record(stats, pending.stem, pending.name, only[1]);
        pending = undefined;
        continue;
      }
    }
    const u = UNITTEST_LINE.exec(line);
    if (u) {
      const stem = moduleStem(u[2]);
      if (u[3]) record(stats, stem, u[1], u[3]);
      else pending = { stem, name: u[1] };
      continue;
    }
    const p = PYTEST_LINE.exec(line);
    if (p) {
      record(stats, p[1].split("/").pop()!.replace(/\.py$/, ""), p[2], p[3]);
      continue;
    }
    const ran = /^Ran (\d+) tests?\b/.exec(line);
    if (ran) stats.ran = (stats.ran ?? 0) + Number(ran[1]);
    const sk = /\bskipped=(\d+)\b/.exec(line) ?? /\b(\d+) skipped\b/.exec(line);
    if (sk) stats.skippedTotal = (stats.skippedTotal ?? 0) + Number(sk[1]);
  }
  return stats;
}

const TEST_FILE = /(^|\/)(test_[^/]+|[^/]+_test|[^/]+\.(test|spec))\.[a-z]+$|(^|\/)tests?\//i;

export function isTestFile(file: string): boolean {
  return TEST_FILE.test(file);
}

function stemOf(file: string): string {
  return file.split("/").pop()!.replace(/\.[^.]+$/, "");
}

/** Test files in `files` that ran tests, all of them skipped, none passed or failed. */
export function allSkippedTestFiles(stats: TestStats, files: string[]): string[] {
  return files.filter((f) => {
    if (!isTestFile(f)) return false;
    const b = stats.perFile.get(stemOf(f));
    return !!b && b.skipped > 0 && b.passed === 0 && b.failed === 0;
  });
}

const SUMMARY_MAX = 1500;

/** A short objective summary for the reviewers: what this attempt wrote, what the upstream tasks delivered, and test counts per file. */
export function evidenceSummary(opts: { log: string; written: string[]; upstreamFiles: string[] }): string {
  const stats = parseTestOutput(opts.log);
  const lines: string[] = ["== Orchestrator evidence summary =="];
  if (opts.written.length) lines.push(`Written this attempt (${opts.written.length}): ${opts.written.join(", ")}`);
  const testFiles = [...new Set([...opts.written, ...opts.upstreamFiles].filter(isTestFile))];
  for (const f of testFiles) {
    const b = stats.perFile.get(stemOf(f));
    lines.push(b ? `- ${f}: ${b.passed} passed, ${b.skipped} skipped, ${b.failed} failed` : `- ${f}: no per-test lines found in the output`);
  }
  if (stats.ran !== undefined || stats.skippedTotal !== undefined) lines.push(`Runner totals: ran ${stats.ran ?? "?"}, skipped ${stats.skippedTotal ?? 0}`);
  if (stats.skippedNames.length) lines.push(`Skipped tests: ${stats.skippedNames.join("; ")}`);
  const text = lines.join("\n");
  return text.length <= SUMMARY_MAX ? text : `${text.slice(0, SUMMARY_MAX)}\n…`;
}
