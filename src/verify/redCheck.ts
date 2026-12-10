import path from "node:path";
import type { ParsedFile } from "../apply/applyFiles.js";
import { isCodeFile, isTestFile } from "./roleChecks.js";
import { runVerification } from "./runner.js";
import { prepareShadow, type IsolationConfig } from "./workspace.js";

export interface RedCheckResult {
  /** "skipped": nothing to compare; "red": the tests fail on the old code, as they should; "green": they pass without this attempt's code. */
  status: "skipped" | "red" | "green";
  tests: string[];
}

/**
 * Runs the verification commands on the project as it was before this
 * attempt, plus only the attempt's test files. A test that already passes
 * there proves nothing about the change. Only an attempt that writes both
 * tests and code is checked: a tests-only attempt is meant to pass on the
 * existing code. Uses its own copy so the main verification copy is untouched.
 */
export async function testsRedOnOldCode(opts: {
  projectDir: string;
  isolation: IsolationConfig;
  files: ParsedFile[];
  commands: string[];
  copyGit?: boolean;
  signal?: AbortSignal;
}): Promise<RedCheckResult> {
  const written = opts.files.filter((f) => !f.deleted);
  const tests = written.filter((f) => isTestFile(f.path));
  const hasCode = written.some((f) => isCodeFile(f.path) && !isTestFile(f.path));
  const names = tests.map((f) => f.path);
  if (!opts.commands.length || !tests.length || !hasCode) return { status: "skipped", tests: names };
  const iso = { ...opts.isolation, root: path.join(opts.isolation.root, "red-check") };
  const cwd = await prepareShadow(opts.projectDir, iso, tests, { copyGit: opts.copyGit });
  const result = await runVerification({ cwd, commands: opts.commands, signal: opts.signal });
  return { status: result.passed ? "green" : "red", tests: names };
}
