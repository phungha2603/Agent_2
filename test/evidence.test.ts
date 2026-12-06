import { describe, expect, it } from "vitest";
import { allSkippedTestFiles, evidenceSummary, parseTestOutput } from "../src/orchestrator/evidence.js";

const LOG = [
  "$ python -m unittest -v",
  "test_a (tests.test_parse.ParseCase.test_a) ... ok",
  "test_b (tests.test_parse.ParseCase.test_b) ... ",
  "ResourceWarning: unclosed socket",
  "ok",
  "test_c (tests.test_live.LiveCase.test_c) ... skipped 'no fixtures'",
  "Ran 3 tests in 0.01s",
  "OK (skipped=1)",
].join("\n");

describe("evidence summary", () => {
  it("counts tests per file, including a result split by a warning", () => {
    const s = parseTestOutput(LOG);
    expect(s.perFile.get("test_parse")).toEqual({ passed: 2, skipped: 0, failed: 0 });
    expect(s.perFile.get("test_live")).toEqual({ passed: 0, skipped: 1, failed: 0 });
    expect(s.ran).toBe(3);
  });

  it("lists the upstream test files too, and the skipped tests", () => {
    const out = evidenceSummary({ log: LOG, written: ["tests/test_integration.py"], upstreamFiles: ["tests/test_parse.py", "tests/test_live.py"] });
    expect(out.startsWith("== Orchestrator evidence summary ==")).toBe(true);
    expect(out).toContain("tests/test_parse.py: 2 passed, 0 skipped, 0 failed");
    expect(out).toContain("tests/test_live.py: 0 passed, 1 skipped");
    expect(out).toContain("test_live: test_c");
    expect(out.length).toBeLessThanOrEqual(1510);
  });

  it("reads pytest verbose lines", () => {
    const s = parseTestOutput("tests/test_x.py::test_a PASSED\ntests/test_x.py::test_b SKIPPED (no key)\n");
    expect(s.perFile.get("test_x")).toEqual({ passed: 1, skipped: 1, failed: 0 });
  });

  it("finds test files whose every test was skipped", () => {
    expect(allSkippedTestFiles(parseTestOutput(LOG), ["tests/test_live.py", "tests/test_parse.py", "src/live.py"])).toEqual(["tests/test_live.py"]);
  });
});
