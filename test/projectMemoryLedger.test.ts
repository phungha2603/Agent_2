import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { WorkPlanRecord } from "../src/orchestrator/planner.js";
import type { TaskRecord } from "../src/types.js";
import type { LedgerGoal, ProjectLedger } from "../src/orchestrator/projectMemory.js";

type Mod = typeof import("../src/orchestrator/projectMemory.js");
let mod: Mod;
let tmpDir: string;
let ledgerDir: string;
const origCwd = process.cwd();
const surveyMock = vi.fn();

const SURVEY = {
  files: ["readme.md"],
  broken: [],
  emptyTests: [],
  truncated: false,
  apiSurface: ["function hello()"],
  testInvariants: ["hello returns 1"],
  dirty: [],
};

const HEADER = "Project ledger — what earlier goals on this folder built (keep its conventions, do not break what it lists):";

interface SubIn { id: string; taskId?: string }
interface EpicIn { id: string; title: string; taskId?: string; subtasks: SubIn[] }

function makePlan(p: { id: string; goal: string; project?: { dir?: string; verifyCommands?: string[] }; epics?: EpicIn[] }): WorkPlanRecord {
  return { id: p.id, goal: p.goal, project: p.project, epics: p.epics } as unknown as WorkPlanRecord;
}

function makeTask(id: string, stage: string, implementationFiles?: string[]): TaskRecord {
  return { id, stage, context: implementationFiles ? { implementationFiles } : {} } as unknown as TaskRecord;
}

function makeLedger(goals: Partial<LedgerGoal>[], extra: Partial<ProjectLedger> = {}): ProjectLedger {
  return {
    dir: "/x",
    updatedAt: "2026-12-01T08:00:00.000Z",
    verifyCommands: [],
    goals: goals.map((g) => ({
      planId: "p1",
      goal: "g",
      status: "complete" as const,
      updatedAt: "2026-12-01T08:00:00.000Z",
      epics: [],
      ...g,
    })),
    ...extra,
  };
}

const EPIC: EpicIn = {
  id: "E1",
  title: "Core",
  taskId: "t-epic",
  subtasks: [{ id: "S1", taskId: "t1" }, { id: "S2", taskId: "t2" }],
};

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "project-memory-ledger-"));
  process.chdir(tmpDir);
  vi.resetModules();
  vi.doMock("../src/verify/survey.js", () => ({ surveyProject: surveyMock }));
  mod = await import("../src/orchestrator/projectMemory.js");
  ledgerDir = path.join(process.cwd(), "data", "project-ledgers");
});

beforeEach(async () => {
  await rm(ledgerDir, { recursive: true, force: true });
  surveyMock.mockReset();
  surveyMock.mockResolvedValue(SURVEY);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 1, 8, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  process.chdir(origCwd);
  vi.doUnmock("../src/verify/survey.js");
  await rm(tmpDir, { recursive: true, force: true });
});

describe("ledgerFile", () => {
  it("ignores a trailing slash", () => {
    expect(mod.ledgerFile("/a/b")).toBe(mod.ledgerFile("/a/b/"));
  });

  it("lives in the ledger directory with a hash file name", () => {
    const file = mod.ledgerFile("/a/b");
    expect(path.dirname(file)).toBe(ledgerDir);
    expect(path.basename(file)).toMatch(/^[0-9a-f]{16}\.json$/);
  });

  it("differs for a different directory", () => {
    expect(mod.ledgerFile("/a/c")).not.toBe(mod.ledgerFile("/a/b"));
  });

  it("resolves a relative path against the working directory", () => {
    expect(mod.ledgerFile("rel")).toBe(mod.ledgerFile(path.join(process.cwd(), "rel")));
  });
});

describe("loadLedger", () => {
  it("returns undefined when there is no ledger yet", async () => {
    expect(await mod.loadLedger(path.join(tmpDir, "none"))).toBe(undefined);
  });

  it("returns undefined for damaged JSON", async () => {
    const dir = path.join(tmpDir, "proj-damaged");
    await mkdir(ledgerDir, { recursive: true });
    await writeFile(mod.ledgerFile(dir), "{not json", "utf8");
    expect(await mod.loadLedger(dir)).toBe(undefined);
  });

  it("reads back a ledger written as JSON", async () => {
    const dir = path.join(tmpDir, "proj-read");
    const ledger = makeLedger([{ planId: "p1" }], { verifyCommands: ["npm test"] });
    await mkdir(ledgerDir, { recursive: true });
    await writeFile(mod.ledgerFile(dir), JSON.stringify(ledger), "utf8");
    expect(await mod.loadLedger(dir)).toEqual(ledger);
  });
});

describe("recordGoalProgress", () => {
  it("returns undefined and writes nothing when project.dir is missing", async () => {
    const noDir = makePlan({
      id: "p1",
      goal: "Build CLI",
      project: { verifyCommands: ["npm test"] },
      epics: [EPIC],
    });
    expect(await mod.recordGoalProgress(noDir, [])).toBe(undefined);

    const noProject = makePlan({ id: "p1", goal: "Build CLI", project: undefined, epics: [EPIC] });
    expect(await mod.recordGoalProgress(noProject, [])).toBe(undefined);

    expect(await readdir(ledgerDir).catch(() => [])).toEqual([]);
    expect(surveyMock).not.toHaveBeenCalled();
  });

  it("returns undefined and writes nothing when there are no epics", async () => {
    const projDir = path.join(tmpDir, "proj-no-epics");
    const empty = makePlan({ id: "p1", goal: "Build CLI", project: { dir: projDir }, epics: [] });
    expect(await mod.recordGoalProgress(empty, [])).toBe(undefined);

    const missing = makePlan({ id: "p1", goal: "Build CLI", project: { dir: projDir }, epics: undefined });
    expect(await mod.recordGoalProgress(missing, [])).toBe(undefined);

    expect(await readdir(ledgerDir).catch(() => [])).toEqual([]);
    expect(surveyMock).not.toHaveBeenCalled();
  });

  it("records an in-progress goal with files from finished tasks only", async () => {
    const projDir = path.join(tmpDir, "proj-progress");
    const plan = makePlan({
      id: "p1",
      goal: "Build CLI",
      project: { dir: projDir, verifyCommands: ["npm test", "npm run build"] },
      epics: [EPIC],
    });
    const tasks = [
      makeTask("t1", "done", ["a.ts"]),
      makeTask("t2", "architecture", ["b.ts"]),
      makeTask("t-epic", "architecture"),
    ];
    const r = await mod.recordGoalProgress(plan, tasks);
    expect(r!.goals).toHaveLength(1);
    expect(r!.goals[0]).toEqual({
      planId: "p1",
      goal: "Build CLI",
      status: "in_progress",
      updatedAt: "2026-12-01T08:00:00.000Z",
      epics: [{ id: "E1", title: "Core", files: ["a.ts"] }],
    });
    expect(r!.verifyCommands).toEqual(["npm test", "npm run build"]);
    expect(r!.dir).toBe(path.resolve(projDir));
    expect(r!.updatedAt).toBe("2026-12-01T08:00:00.000Z");
    expect(await mod.loadLedger(projDir)).toEqual(r);
    expect(surveyMock).not.toHaveBeenCalled();
  });

  it("updates the same plan instead of duplicating it", async () => {
    const projDir = path.join(tmpDir, "proj-progress");
    const plan = makePlan({
      id: "p1",
      goal: "Build CLI",
      project: { dir: projDir, verifyCommands: ["npm test"] },
      epics: [EPIC],
    });
    await mod.recordGoalProgress(plan, [
      makeTask("t1", "done", ["a.ts"]),
      makeTask("t2", "architecture", ["b.ts"]),
      makeTask("t-epic", "architecture"),
    ]);

    vi.setSystemTime(Date.UTC(2026, 11, 2, 9, 0, 0));
    const r = await mod.recordGoalProgress(plan, [
      makeTask("t1", "done", ["a.ts"]),
      makeTask("t2", "done", ["b.ts", "a.ts"]),
      makeTask("t-epic", "architecture"),
    ]);
    expect(r!.goals).toHaveLength(1);
    expect(r!.goals[0].status).toBe("in_progress");
    expect(r!.goals[0].epics[0].files).toEqual(["a.ts", "b.ts"]);
    expect(r!.goals[0].updatedAt).toBe("2026-12-02T09:00:00.000Z");
  });

  it("stays in progress while the epic task is unfinished", async () => {
    const projDir = path.join(tmpDir, "proj-epic-open");
    const plan = makePlan({
      id: "p1",
      goal: "Build CLI",
      project: { dir: projDir, verifyCommands: ["npm test"] },
      epics: [EPIC],
    });
    const r = await mod.recordGoalProgress(plan, [
      makeTask("t1", "done", ["a.ts"]),
      makeTask("t2", "done", ["b.ts"]),
      makeTask("t-epic", "architecture"),
    ]);
    expect(r!.goals[0].status).toBe("in_progress");
    expect(surveyMock).not.toHaveBeenCalled();
  });

  it("keeps earlier verify commands when a plan has none", async () => {
    const projDir = path.join(tmpDir, "proj-commands");
    await mod.recordGoalProgress(
      makePlan({
        id: "p1",
        goal: "Build CLI",
        project: { dir: projDir, verifyCommands: ["npm test"] },
        epics: [EPIC],
      }),
      [makeTask("t1", "architecture")],
    );
    const r = await mod.recordGoalProgress(
      makePlan({ id: "p2", goal: "Add docs", project: { dir: projDir }, epics: [EPIC] }),
      [makeTask("t1", "architecture")],
    );
    expect(r!.verifyCommands).toEqual(["npm test"]);
    expect(r!.goals.map((g) => g.planId)).toEqual(["p1", "p2"]);
  });

  it("marks the goal complete and surveys the folder once every task is done", async () => {
    const projDir = await mkdtemp(path.join(tmpDir, "proj-complete-"));
    await writeFile(path.join(projDir, "readme.md"), "# hi\n", "utf8");
    const plan = makePlan({
      id: "p1",
      goal: "Build CLI",
      project: { dir: projDir, verifyCommands: ["npm test"] },
      epics: [EPIC],
    });
    const r = await mod.recordGoalProgress(plan, [
      makeTask("t1", "done", ["a.ts"]),
      makeTask("t2", "done", ["b.ts"]),
      makeTask("t-epic", "done", ["e.ts", "a.ts"]),
    ]);
    expect(r!.goals[0].status).toBe("complete");
    expect(r!.goals[0].epics[0].files).toEqual(["a.ts", "b.ts", "e.ts"]);
    expect(surveyMock).toHaveBeenCalledTimes(1);
    expect(surveyMock).toHaveBeenCalledWith(projDir);
    expect(r!.surface).toEqual(["function hello()"]);
    expect(r!.invariants).toEqual(["hello returns 1"]);

    const otherDir = await mkdtemp(path.join(tmpDir, "proj-complete-"));
    surveyMock.mockResolvedValueOnce(undefined);
    const r2 = await mod.recordGoalProgress(
      makePlan({
        id: "p1",
        goal: "Build CLI",
        project: { dir: otherDir, verifyCommands: ["npm test"] },
        epics: [EPIC],
      }),
      [
        makeTask("t1", "done", ["a.ts"]),
        makeTask("t2", "done", ["b.ts"]),
        makeTask("t-epic", "done", ["e.ts"]),
      ],
    );
    expect(r2!.goals[0].status).toBe("complete");
    expect(r2!.surface).toBe(undefined);
  });

  it("keeps at most 20 goals", async () => {
    const projDir = path.join(tmpDir, "proj-many");
    for (let i = 1; i <= 21; i++) {
      await mod.recordGoalProgress(
        makePlan({
          id: `p${i}`,
          goal: `goal ${i}`,
          project: { dir: projDir },
          epics: [{ id: "E1", title: "Core", subtasks: [{ id: "S1", taskId: `t${i}` }] }],
        }),
        [makeTask(`t${i}`, "architecture")],
      );
    }
    const ledger = await mod.loadLedger(projDir);
    expect(ledger!.goals.map((g) => g.planId)).toEqual(
      Array.from({ length: 20 }, (_, k) => `p${k + 2}`),
    );
  });
});

describe("formatLedger", () => {
  it("formats goals, commands, invariants and surface exactly", () => {
    const ledger = makeLedger(
      [{
        planId: "p1",
        goal: "Build CLI",
        status: "complete",
        epics: [
          { id: "E1", title: "Core", files: ["a.ts", "b.ts"] },
          { id: "E2", title: "Docs", files: [] },
        ],
      }],
      { verifyCommands: ["npm test", "npm run build"], invariants: ["x is 1"], surface: ["fn a"] },
    );
    expect(mod.formatLedger(ledger)).toBe([
      HEADER,
      "Goal 1 (complete): Build CLI",
      "  - E1 Core: a.ts, b.ts",
      "Commands that verified it: npm test && npm run build",
      "Rules its tests lock in:",
      "  - x is 1",
      "Public surface:",
      "  - fn a",
    ].join("\n"));
  });

  it("drops the excluded plan and renumbers the rest", () => {
    const ledger = makeLedger([
      { planId: "p1", goal: "first", status: "complete" },
      { planId: "p2", goal: "second", status: "in_progress" },
    ]);
    expect(mod.formatLedger(ledger, "p1")).toBe(
      [HEADER, "Goal 1 (unfinished): second"].join("\n"),
    );
  });

  it("returns an empty string when no goal remains", () => {
    expect(mod.formatLedger(makeLedger([{ planId: "p1" }]), "p1")).toBe("");
    expect(mod.formatLedger(makeLedger([]))).toBe("");
  });

  it("lists at most 12 files per epic", () => {
    const names12 = Array.from({ length: 12 }, (_, k) => `f${k + 1}.ts`);
    const at12 = makeLedger([{
      epics: [{ id: "E1", title: "Core", files: names12 }],
    }]);
    expect(mod.formatLedger(at12).split("\n")[2]).toBe("  - E1 Core: " + names12.join(", "));

    const at13 = makeLedger([{
      epics: [{ id: "E1", title: "Core", files: [...names12, "f13.ts"] }],
    }]);
    expect(mod.formatLedger(at13).split("\n")[2]).toBe(
      "  - E1 Core: " + names12.join(", ") + ", …",
    );
  });

  it("collapses whitespace and cuts the goal at 220 characters", () => {
    const ledger = makeLedger([{ goal: "a \n\t b " + "c".repeat(250) }]);
    expect(mod.formatLedger(ledger).split("\n")[1]).toBe(
      "Goal 1 (complete): a b " + "c".repeat(216),
    );
  });

  it("cuts the whole summary at 3500 characters", () => {
    const base = HEADER.length + 1 + "Goal 1 (complete): g".length + 1
      + "Commands that verified it: ".length;
    const at = (n: number) => makeLedger(
      [{ goal: "g" }],
      { verifyCommands: ["x".repeat(n - base)] },
    );
    const full = (n: number) => [
      HEADER,
      "Goal 1 (complete): g",
      "Commands that verified it: " + "x".repeat(n - base),
    ].join("\n");

    expect(mod.formatLedger(at(3500))).toBe(full(3500));
    expect(mod.formatLedger(at(3500)).length).toBe(3500);

    const out = mod.formatLedger(at(3501));
    expect(out.length).toBe(3502);
    expect(out.endsWith("\n…")).toBe(true);
    expect(out.slice(0, 3500)).toBe(full(3501).slice(0, 3500));
  });
});

describe("ledgerSummary", () => {
  it("returns undefined when there is no ledger yet", async () => {
    expect(await mod.ledgerSummary(path.join(tmpDir, "none"))).toBe(undefined);
  });

  it("returns undefined when the only goal is excluded", async () => {
    const projDir = path.join(tmpDir, "proj-summary");
    await mod.recordGoalProgress(
      makePlan({
        id: "p1",
        goal: "Build CLI",
        project: { dir: projDir, verifyCommands: ["npm test"] },
        epics: [EPIC],
      }),
      [makeTask("t1", "architecture")],
    );
    expect(await mod.ledgerSummary(projDir, "p1")).toBe(undefined);
  });

  it("formats the stored ledger", async () => {
    const projDir = path.join(tmpDir, "proj-summary");
    await mod.recordGoalProgress(
      makePlan({
        id: "p1",
        goal: "Build CLI",
        project: { dir: projDir, verifyCommands: ["npm test"] },
        epics: [EPIC],
      }),
      [makeTask("t1", "architecture")],
    );
    const summary = await mod.ledgerSummary(projDir);
    expect(summary).toBe(mod.formatLedger((await mod.loadLedger(projDir))!));
    expect(summary).toContain("Goal 1 (unfinished): Build CLI");
  });

  it("returns undefined for a damaged ledger", async () => {
    const dir = path.join(tmpDir, "proj-damaged");
    await mkdir(ledgerDir, { recursive: true });
    await writeFile(mod.ledgerFile(dir), "{not json", "utf8");
    expect(await mod.ledgerSummary(dir)).toBe(undefined);
  });
});
