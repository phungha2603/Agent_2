import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../store/atomicWrite.js";
import { surveyProject } from "../verify/survey.js";
import type { TaskRecord } from "../types.js";
import type { WorkPlanRecord } from "./planner.js";

/**
 * What the company remembers about a project folder between goals. A big project is built as several goals one after
 * another (a plan holds at most 3 epics / 8 subtasks); without this, goal 2 starts blind and the CEO had to paste 30
 * lines of "common rules" into goal 4. Kept under data/, never in the user's project folder.
 */
export interface LedgerGoal {
  planId: string;
  goal: string;
  status: "in_progress" | "complete";
  updatedAt: string;
  epics: { id: string; title: string; files: string[] }[];
}

export interface ProjectLedger {
  dir: string;
  updatedAt: string;
  goals: LedgerGoal[];
  /** The commands that built and tested the project the last time a goal finished. */
  verifyCommands: string[];
  /** Public surface found in the folder when the last goal finished (functions, classes, CLI subcommands). */
  surface?: string[];
  /** Rules the project's own tests lock in, found when the last goal finished. */
  invariants?: string[];
}

const LEDGER_DIR = path.resolve(process.cwd(), "data/project-ledgers");
const MAX_GOALS = 20;
const SUMMARY_MAX_CHARS = 3500;
const FILES_PER_EPIC = 12;

export function ledgerFile(dir: string): string {
  const id = createHash("sha1").update(path.resolve(dir)).digest("hex").slice(0, 16);
  return path.join(LEDGER_DIR, `${id}.json`);
}

export async function loadLedger(dir: string): Promise<ProjectLedger | undefined> {
  try {
    return JSON.parse(await readFile(ledgerFile(dir), "utf8")) as ProjectLedger;
  } catch {
    return undefined; // none yet, or damaged: the project simply starts a new ledger
  }
}

/**
 * Brings the ledger up to date with a plan's progress: the files each epic's finished tasks wrote, and — once every
 * task of the plan is done — a fresh look at the folder (public surface, rules locked in by tests).
 */
export async function recordGoalProgress(plan: WorkPlanRecord, tasks: TaskRecord[]): Promise<ProjectLedger | undefined> {
  const dir = plan.project?.dir;
  if (!dir || !plan.epics?.length) return undefined;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const filesOf = (taskId?: string) => {
    const t = taskId ? byId.get(taskId) : undefined;
    return t?.stage === "done" ? (t.context.implementationFiles ?? []) : [];
  };
  const allIds = plan.epics.flatMap((e) => [e.taskId, ...e.subtasks.map((s) => s.taskId)]).filter(Boolean) as string[];
  const complete = allIds.length > 0 && allIds.every((id) => byId.get(id)?.stage === "done");
  const goal: LedgerGoal = {
    planId: plan.id,
    goal: plan.goal,
    status: complete ? "complete" : "in_progress",
    updatedAt: new Date().toISOString(),
    epics: plan.epics.map((e) => ({
      id: e.id,
      title: e.title,
      files: [...new Set([...e.subtasks.flatMap((s) => filesOf(s.taskId)), ...filesOf(e.taskId)])],
    })),
  };
  const ledger: ProjectLedger = (await loadLedger(dir)) ?? { dir: path.resolve(dir), updatedAt: goal.updatedAt, goals: [], verifyCommands: [] };
  ledger.goals = [...ledger.goals.filter((g) => g.planId !== plan.id), goal].slice(-MAX_GOALS);
  ledger.updatedAt = goal.updatedAt;
  ledger.verifyCommands = plan.project?.verifyCommands ?? ledger.verifyCommands;
  if (complete) {
    const survey = await surveyProject(dir).catch(() => undefined);
    if (survey) {
      ledger.surface = survey.apiSurface?.slice(0, 30);
      ledger.invariants = survey.testInvariants?.slice(0, 20);
    }
  }
  await mkdir(LEDGER_DIR, { recursive: true });
  await writeFileAtomic(ledgerFile(dir), JSON.stringify(ledger, null, 2));
  return ledger;
}

/** The ledger as text for a prompt, newest goals last, without `exceptPlanId` (the plan being written or run now). */
export function formatLedger(ledger: ProjectLedger, exceptPlanId?: string): string {
  const goals = ledger.goals.filter((g) => g.planId !== exceptPlanId);
  if (!goals.length) return "";
  const lines = ["Project ledger — what earlier goals on this folder built (keep its conventions, do not break what it lists):"];
  goals.forEach((g, i) => {
    lines.push(`Goal ${i + 1} (${g.status === "complete" ? "complete" : "unfinished"}): ${g.goal.replace(/\s+/g, " ").slice(0, 220)}`);
    for (const e of g.epics) {
      if (!e.files.length) continue;
      lines.push(`  - ${e.id} ${e.title}: ${e.files.slice(0, FILES_PER_EPIC).join(", ")}${e.files.length > FILES_PER_EPIC ? ", …" : ""}`);
    }
  });
  if (ledger.verifyCommands.length) lines.push(`Commands that verified it: ${ledger.verifyCommands.join(" && ")}`);
  if (ledger.invariants?.length) lines.push("Rules its tests lock in:", ...ledger.invariants.map((l) => `  - ${l}`));
  if (ledger.surface?.length) lines.push("Public surface:", ...ledger.surface.map((l) => `  - ${l}`));
  const text = lines.join("\n");
  return text.length <= SUMMARY_MAX_CHARS ? text : `${text.slice(0, SUMMARY_MAX_CHARS)}\n…`;
}

export async function ledgerSummary(dir: string, exceptPlanId?: string): Promise<string | undefined> {
  const ledger = await loadLedger(dir);
  const text = ledger ? formatLedger(ledger, exceptPlanId) : "";
  return text || undefined;
}
