import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatSurvey, surveyProject } from "../src/verify/survey.js";

function project(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "survey-"));
  mkdirSync(path.join(dir, "tool"));
  mkdirSync(path.join(dir, "tests"));
  writeFileSync(path.join(dir, "SPEC.md"), "# Tool spec\n\n## Exit codes\nA corrupt file exits 2.\n");
  writeFileSync(path.join(dir, "pyproject.toml"), '[project]\nname = "tool"\nrequires-python = ">=3.11"\n');
  writeFileSync(path.join(dir, "tool", "cli.py"), "import argparse\n\ndef main():\n    p = argparse.ArgumentParser()\n    sub = p.add_subparsers()\n    sub.add_parser('scan')\n    sub.add_parser(\"report\")\n\nclass Store:\n    pass\n\ndef _private():\n    pass\n");
  writeFileSync(
    path.join(dir, "tests", "test_security.py"),
    "import unittest, subprocess\n\nclass T(unittest.TestCase):\n    def test_corrupt(self):\n        r = subprocess.run(['tool'])\n        self.assertEqual(r.returncode, 2)\n    def test_no_network(self):\n        import socket\n",
  );
  return dir;
}

describe("surveyProject", () => {
  it("shows the planner the contract, the public surface and what the tests lock in", async () => {
    const survey = await surveyProject(project());
    const text = formatSurvey(survey!);
    expect(text).toContain("--- SPEC.md ---");
    expect(text).toContain("A corrupt file exits 2.");
    expect(text).toContain("requires-python");
    expect(text).toMatch(/tool\/cli\.py: main, Store \| CLI subcommands: scan, report/);
    expect(text).not.toContain("_private");
    expect(text).toMatch(/tests\/test_security\.py: .*pins non-zero exit codes/);
  });

  it("lists uncommitted files of a git project", async () => {
    const dir = project();
    execFileSync("git", ["-C", dir, "init", "-q"]);
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "add", "."]);
    execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base"]);
    expect((await surveyProject(dir))!.dirty).toEqual([]);
    writeFileSync(path.join(dir, "tool", "cli.py"), "def main():\n    pass\n");
    const s = (await surveyProject(dir))!;
    expect(s.dirty).toEqual(["tool/cli.py"]);
    expect(formatSurvey(s)).toContain("Uncommitted changes");
  });
});
