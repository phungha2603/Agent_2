import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { WorkPlanRecord } from "../orchestrator/planner.js";
import { writeFileAtomic } from "./atomicWrite.js";
import { isSafeId, safeJsonPath } from "./safePath.js";

const PLAN_DIR = path.resolve(process.cwd(), "data/plans");

export async function savePlan(plan: WorkPlanRecord): Promise<void> {
  await mkdir(PLAN_DIR, { recursive: true });
  plan.updatedAt = new Date().toISOString();
  await writeFileAtomic(safeJsonPath(PLAN_DIR, plan.id), JSON.stringify(plan, null, 2));
}

export async function loadPlan(id: string): Promise<WorkPlanRecord | undefined> {
  if (!isSafeId(id)) return undefined;
  const file = safeJsonPath(PLAN_DIR, id);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Không đọc được kế hoạch ${id}: ${(err as Error).message}`);
    return undefined;
  }
  try {
    return JSON.parse(raw) as WorkPlanRecord;
  } catch (err) {
    // A file that exists but does not parse is damage worth knowing about, not the same as "no such plan".
    console.warn(`Kế hoạch ${id} bị hỏng (${(err as Error).message}); coi như không có.`);
    return undefined;
  }
}
