import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Agent, AgentResponse, RoleName, SendOptions, TaskContext } from "../src/types.js";

// The stores resolve data/ from process.cwd() at import time, so each test
// chdirs into a throwaway directory and imports fresh copies of the modules.
const originalCwd = process.cwd();
let company: { close(): Promise<void> } | undefined;

afterEach(async () => {
  await company?.close();
  company = undefined;
  process.chdir(originalCwd);
  vi.resetModules();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for condition");
    await sleep(15);
  }
}

interface Call {
  role: RoleName;
  title: string;
  upstream: number;
  kind: string;
}

function tracker() {
  const active: Record<string, number> = { claude: 0, gemini: 0, muse: 0 };
  const peak: Record<string, number> = { claude: 0, gemini: 0, muse: 0 };
  const calls: Call[] = [];
  return { active, peak, calls };
}

async function setup(
  overrides: {
    gemini?: Agent;
    claude?: Agent;
    muse?: Agent;
    slotParallel?: Record<string, number>;
    notify?: (title: string, body: string) => void;
    projectsRoot?: string;
    github?: import("../src/verify/gitProject.js").GithubOps;
    settings?: Record<string, unknown>;
  } = {},
) {
  const dir = mkdtempSync(path.join(tmpdir(), "scheduler-test-"));
  process.chdir(dir);
  vi.resetModules();
  const { Company } = await import("../src/orchestrator/scheduler.js");
  const { createMockAgent } = await import("../src/agents/mock.js");
  const t = tracker();

  const instrumented = (role: RoleName, delayMs: number): Agent => {
    const base = createMockAgent(role);
    return {
      role,
      async send(prompt: string, ctx: TaskContext, opts?: SendOptions): Promise<AgentResponse> {
        t.active[role]++;
        t.peak[role] = Math.max(t.peak[role], t.active[role]);
        t.calls.push({ role, title: ctx.title, upstream: ctx.upstream?.length ?? 0, kind: prompt.slice(0, 12) });
        try {
          await sleep(delayMs);
          return await base.send(prompt, ctx, opts);
        } finally {
          t.active[role]--;
        }
      },
    };
  };

  const c = new Company({
    agents: {
      claude: overrides.claude ?? instrumented("claude", 15),
      gemini: overrides.gemini ?? instrumented("gemini", 10),
      muse: overrides.muse ?? instrumented("muse", 10),
    },
    pipeline: { verify: { cwd: dir, commands: ["true"] }, maxImplementationAttempts: 3, maxReviewRejections: 3, maxAutoRecoveries: 1 },
    notify: overrides.notify,
    projectsRoot: overrides.projectsRoot,
    github: overrides.github,
    settings: {
      claudeConcurrency: 2,
      geminiConcurrency: 2,
      defaultSlotParallel: 1,
      slotParallel: overrides.slotParallel ?? {},
      stageErrorRetries: 1,
      stageErrorBackoffMs: [0],
      handoffOn: "checkpoint_final",
      planMaxRounds: 2,
      planLimits: { maxEpics: 3, maxSubtasks: 8 },
      ...overrides.settings,
    },
  });
  company = c;
  await c.init();
  return { company: c, t, dir };
}

/** Mock agents whose notes are .csv files: a document-only task (the default .md notes) has nothing a test run could name, so it carries no coverage warning. */
function nonDocAgents(): { claude: Agent; muse: Agent } {
  const wrap = (role: RoleName): Agent => {
    let base: Agent | undefined;
    return {
      role,
      async send(prompt, ctx, opts) {
        base ??= (await import("../src/agents/mock.js")).createMockAgent(role);
        const res = await base.send(prompt, ctx, opts);
        return { ...res, content: res.content.replace(/\.md\b/g, ".csv") };
      },
    };
  };
  return { claude: wrap("claude"), muse: wrap("muse") };
}

async function allTasks(c: any) {
  const status = await c.statusSnapshot();
  return status.slots.flatMap((s: any) => s.tasks);
}

describe("Company scheduler", () => {
  it("plans, waits for the CEO, then runs the whole tree in parallel within engine limits and in dependency order", async () => {
    const { company: c, t } = await setup();
    // This test is about parallelism and dependency order; gates have their own test below.
    await c.setGate("AG-08", false);
    await c.setGate("AG-10", false);

    const plan = await c.startPlan("Build the analytics product");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    expect(await allTasks(c)).toHaveLength(0); // nothing starts before the CEO approves the plan

    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    await waitFor(async () => (await allTasks(c)).filter((x: any) => x.queueState === "waiting_you").length === 9);

    // Engine caps held, and independent work really did overlap.
    expect(t.peak.muse).toBe(1);
    expect(t.peak.claude).toBe(2);
    expect(t.peak.gemini).toBeLessThanOrEqual(2);

    // Dependents only started after their upstream handed off, and received the handoff.
    const firstCall = (prefix: string, role: RoleName) => t.calls.findIndex((x) => x.role === role && x.title.startsWith(prefix));
    const archCall = (prefix: string) => t.calls.find((x) => x.role === "claude" && x.title.startsWith(prefix) && !x.kind.startsWith("REVIEW"));
    expect(firstCall("E1.S1", "muse")).toBeLessThan(firstCall("E1.S2", "claude"));
    expect(archCall("E1.S2")?.upstream).toBe(1);
    expect(archCall("E3.S3")?.upstream).toBe(2);
    expect(archCall("E1 · ")?.upstream).toBe(2); // epic integration task gets both subtasks' handoffs

    // The CEO is still the one who ships each task (one by one, or all at once).
    const [first] = await allTasks(c);
    await c.decide(first.id, true);
    expect(await c.approveAllWaiting()).toBe(8);
    await waitFor(async () => (await allTasks(c)).every((x: any) => x.queueState === "done"));
  });

  it("queues a slot's second task behind its first when the slot runs one at a time", async () => {
    const slowGemini: Agent = {
      role: "gemini",
      async send(_p, ctx): Promise<AgentResponse> {
        await sleep(80);
        return { role: "gemini", content: `brief for ${ctx.title}` };
      },
    };
    const { company: c } = await setup({ gemini: slowGemini });
    await c.runSlot("AG-03", "first");
    await c.runSlot("AG-03", "second");
    await waitFor(async () => (await c.slotSnapshot("AG-03")).counts.running === 1);
    const snap = await c.slotSnapshot("AG-03");
    expect(snap.counts.queued).toBe(1);
    expect(snap.tasks.map((x: any) => x.queueState)).toEqual(["running", "queued"]);
    await waitFor(async () => (await c.slotSnapshot("AG-03")).counts.waitingYou === 2);
  });

  it("runs a slot's tasks side by side when its parallel limit allows it", async () => {
    const slowGemini: Agent = {
      role: "gemini",
      async send(_p, ctx): Promise<AgentResponse> {
        await sleep(80);
        return { role: "gemini", content: `brief for ${ctx.title}` };
      },
    };
    const { company: c } = await setup({ gemini: slowGemini, slotParallel: { "AG-03": 2 } });
    await c.runSlot("AG-03", "first");
    await c.runSlot("AG-03", "second");
    await waitFor(async () => (await c.slotSnapshot("AG-03")).counts.running === 2);
  });

  it("retries a stage that throws, and keeps the error out of the next agent's feedback", async () => {
    let calls = 0;
    const flaky: Agent = {
      role: "gemini",
      async send(_p, ctx): Promise<AgentResponse> {
        if (++calls === 1) throw new Error("socket hang up");
        return { role: "gemini", content: `brief for ${ctx.title}` };
      },
    };
    const { company: c } = await setup({ gemini: flaky });
    await c.runSlot("AG-03", "flaky goal");
    await waitFor(async () => (await c.slotSnapshot("AG-03")).counts.waitingYou === 1);
    const [task] = (await c.slotSnapshot("AG-03")).tasks;
    expect(task.lastError).toBeUndefined();
    expect(task.lastFeedback).toBeUndefined();
    expect(calls).toBe(2);
  });

  it("pauses a task whose stage keeps failing, shows the error, and resumes on retry", async () => {
    let failing = true;
    const down: Agent = {
      role: "gemini",
      async send(_p, ctx): Promise<AgentResponse> {
        if (failing) throw new Error("Gemini API error 500");
        return { role: "gemini", content: `brief for ${ctx.title}` };
      },
    };
    const { company: c } = await setup({ gemini: down });
    await c.runSlot("AG-04", "goal");
    await waitFor(async () => (await c.slotSnapshot("AG-04")).counts.problems === 1);
    let [task] = (await c.slotSnapshot("AG-04")).tasks;
    expect(task.queueState).toBe("error");
    expect(task.lastError).toMatch(/Gemini API error 500/);
    expect(task.lastFeedback).toBeUndefined();

    failing = false;
    await c.retryTask(task.id);
    await waitFor(async () => (await c.slotSnapshot("AG-04")).counts.waitingYou === 1);
    [task] = (await c.slotSnapshot("AG-04")).tasks;
    expect(task.lastError).toBeUndefined();
  });

  it("refuses to start a second plan while one is waiting for approval", async () => {
    const { company: c } = await setup();
    await c.startPlan("goal one");
    await expect(c.startPlan("goal two")).rejects.toThrow(/kế hoạch/);
  });
});

describe("recovery after a crash", () => {
  it("queues the tasks of an approved plan that were saved but never reached the slots", async () => {
    const { company: c, dir } = await setup();
    const plan = await c.startPlan("goal", path.join(dir, "recover-project"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { verifyCommands: ["true"] });
    const before = (await allTasks(c)).length;
    expect(before).toBeGreaterThan(0);
    // The process died after the tasks were written and before the slots were updated.
    await c.stop();
    await (c as any).mutateState((st: any) => {
      for (const id of Object.keys(st.slots)) st.slots[id] = [];
    });
    expect((await allTasks(c)).length).toBe(0);
    await (c as any).recoverAfterCrash();
    expect((await allTasks(c)).length).toBe(before);
  });
});

describe("plan project settings", () => {
  it("runs every task of the plan in the plan's own directory with its own commands, and won't approve without commands", async () => {
    const { company: c, dir } = await setup();
    const projectDir = path.join(dir, "vocab-app");
    const plan = await c.startPlan("Build the vocab app", projectDir);
    expect(plan.project?.warnings.join(" ")).toMatch(/chưa tồn tại/);
    expect(plan.project?.handoffOn).toBe("checkpoint_final"); // a new project keeps the company setting
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    expect((await c.planSnapshot())?.project?.verifyCommands).toEqual(["ls notes/*.md"]); // Claude's proposal

    await c.updatePlanProject(plan.id, { verifyCommands: [" ", ""] });
    await expect(c.decidePlan(plan.id, true)).rejects.toThrow(/chưa có lệnh kiểm tra/);
    await expect(c.updatePlanProject(plan.id, { dir: "relative/path" })).rejects.toThrow(/tuyệt đối/);

    await c.decidePlan(plan.id, true, undefined, { verifyCommands: ["ls notes/*.md", "true"] });
    const tasks = await allTasks(c);
    const detail = await c.taskDetail(tasks[0].id);
    expect(detail.task.projectConfig).toMatchObject({ verifyCwd: projectDir, verifyCommands: ["ls notes/*.md", "true"], handoffOn: "checkpoint_final" });
  });

  it("refuses dangerous project directories and lets the CEO edit or drop commands the planner gave a task", async () => {
    const { company: c, dir } = await setup();
    const os = await import("node:os");
    for (const bad of ["/", os.homedir(), "/usr/local", process.cwd()]) {
      await expect(c.startPlan("goal", bad)).rejects.toThrow(/không được dùng/);
    }
    const plan = await c.startPlan("goal", path.join(dir, "safe-project"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await expect(c.updatePlanProject(plan.id, { dir: "/" })).rejects.toThrow(/không được dùng/);
    const withOwn = await c.updatePlanProject(plan.id, { taskCommands: { "E1.S1": ["echo mine", " "], E1: [] } });
    expect(withOwn.epics?.[0].subtasks[0].verifyCommands).toEqual(["echo mine"]);
    expect(withOwn.epics?.[0].verifyCommands).toEqual([]);
  });

  it("warns when the project directory already holds other files", async () => {
    const { company: c, dir } = await setup();
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path.join(dir, "factorial.py"), "x = 1\n");
    const plan = await c.startPlan("goal", dir);
    expect(plan.project?.warnings.join(" ")).toMatch(/factorial\.py/);
    // Repairing an existing project: dependents wait for the CEO's approval by default.
    expect(plan.project?.handoffOn).toBe("done");
  });
});


describe("auto-approve and notifications", () => {
  it("ships green results by itself, keeps red-warning ones for the CEO, and says when the plan is finished", async () => {
    const notes: string[] = [];
    const { company: c, dir } = await setup({ notify: (title) => notes.push(title) });
    await c.setGate("AG-08", false);
    await c.setGate("AG-10", false);
    const plan = await c.startPlan("Ship it", path.join(dir, "green"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    expect(notes).toContain("Kế hoạch chờ duyệt");
    // The mock plan's own commands check notes/*.md, which the mock engineer writes: no red warning anywhere.
    await c.decidePlan(plan.id, true, undefined, { autoApprove: true, handoffOn: "checkpoint_final" });
    await waitFor(async () => (await allTasks(c)).length === 9 && (await allTasks(c)).every((x: any) => x.queueState === "done"), 20000);
    const t = (await allTasks(c))[0];
    expect((await c.taskDetail(t.id)).task.trace?.some((e: any) => /Auto-approved/.test(e.text))).toBe(true);
    await waitFor(() => notes.includes("Kế hoạch hoàn tất"));
  }, 30_000);

  it("never auto-approves a task from a slot behind an approval gate", async () => {
    const { company: c, dir } = await setup();
    await c.setGate("AG-08", false); // AG-10 stays gated (default)
    const plan = await c.startPlan("Ship it", path.join(dir, "gated"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { autoApprove: true, handoffOn: "checkpoint_final" });
    await waitFor(async () => (await allTasks(c)).some((x: any) => x.title.startsWith("E3.S3") && x.queueState === "waiting_you"), 20000);
    const gated = (await allTasks(c)).find((x: any) => x.title.startsWith("E3.S3"));
    expect(gated.gated).toBe(true);
    expect(gated.queueState).toBe("waiting_you");
    expect(gated.stage).toBe("checkpoint_final");
  }, 30_000);

  it("still waits for the CEO when a result has a red warning", async () => {
    const notes: string[] = [];
    const { company: c, dir } = await setup({ ...nonDocAgents(), notify: (title) => notes.push(title) });
    const plan = await c.startPlan("Ship it", path.join(dir, "red"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    // A bare `true` exercises nothing the task wrote -> red coverage warning on every result.
    await c.decidePlan(plan.id, true, undefined, { autoApprove: true, verifyCommands: ["true"], handoffOn: "checkpoint_final" });
    await waitFor(async () => (await allTasks(c)).some((x: any) => x.queueState === "waiting_you"));
    expect((await allTasks(c)).filter((x: any) => x.queueState === "done")).toHaveLength(0);
    await waitFor(() => notes.some((n) => n.startsWith("Chờ bạn duyệt · 1 cảnh báo đỏ")));
  });
});


describe("PROJECTS_ROOT", () => {
  it("gives a plan with no directory its own new folder named after the goal, and makes it a git repo on approval", async () => {
    const { execFileSync } = await import("node:child_process");
    const { existsSync, mkdirSync } = await import("node:fs");
    const root = mkdtempSync(path.join(tmpdir(), "projects-root-"));
    mkdirSync(path.join(root, "ung-dung-quan-ly-chi-tieu")); // an earlier project with the same name
    const { company: c } = await setup({ projectsRoot: root });
    const plan = await c.startPlan("Ứng dụng quản lý chi tiêu");
    const dir = path.join(root, "ung-dung-quan-ly-chi-tieu-2");
    expect(plan.project?.dir).toBe(dir); // never reuses an existing folder
    expect(existsSync(dir)).toBe(false); // nothing is created until the plan is approved
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    expect(execFileSync("git", ["-C", dir, "log", "--format=%s"], { encoding: "utf8" })).toMatch(/Start of the project/);
    expect(existsSync(path.join(dir, ".gitignore"))).toBe(true);
    expect((await c.planSnapshot())?.notes?.join(" ")).toMatch(/created at/);
  });
});


describe("a GitHub repository per project", () => {
  it("creates the project's own repository on approval and pushes every approved task to it", async () => {
    const { execFileSync } = await import("node:child_process");
    const created: string[] = [];
    const pushed: string[] = [];
    const github = {
      available: async () => true,
      remoteUrl: async () => undefined,
      createRepo: async (dir: string) => {
        created.push(dir);
        return `https://github.com/someone/${path.basename(dir)}`;
      },
      push: async (dir: string) => {
        pushed.push(execFileSync("git", ["-C", dir, "log", "-1", "--format=%s"], { encoding: "utf8" }).trim());
      },
    };
    const root = mkdtempSync(path.join(tmpdir(), "gh-projects-"));
    const { company: c } = await setup({ projectsRoot: root, github });
    await c.setGate("AG-08", false);
    await c.setGate("AG-10", false);
    const plan = await c.startPlan("Todo app", undefined, { githubRepo: true, autoApprove: true });
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    expect(created).toEqual([path.join(root, "todo-app")]);
    expect((await c.planSnapshot())?.project?.githubUrl).toBe("https://github.com/someone/todo-app");
    await waitFor(async () => (await allTasks(c)).length === 9 && (await allTasks(c)).every((x: any) => x.queueState === "done"), 20000);
    // The stage turns "done" before the commit+push that follows it, so the last push may still be in flight.
    await waitFor(() => pushed.length === 9); // one push per approved task, each after its own commit
    expect(pushed.every((subject) => /^E\d/.test(subject))).toBe(true);
  }, 30_000);

  it("does nothing on GitHub when the plan didn't ask for a repository", async () => {
    const calls: string[] = [];
    const github = { available: async () => true, remoteUrl: async () => undefined, createRepo: async () => (calls.push("create"), "x"), push: async () => void calls.push("push") };
    const { company: c } = await setup({ projectsRoot: mkdtempSync(path.join(tmpdir(), "gh-off-")), github });
    const plan = await c.startPlan("Local only");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    expect(calls).toEqual([]);
  });
});

describe("review fixes", () => {
  it("says the plan is finished when the CEO approves the last task by hand", async () => {
    const notes: string[] = [];
    const { company: c, dir } = await setup({ notify: (title) => notes.push(title) });
    const plan = await c.startPlan("Ship it", path.join(dir, "manual"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    await waitFor(async () => {
      const tasks = await allTasks(c);
      for (const t of tasks) if (t.queueState === "waiting_you") await c.decide(t.id, "approve", undefined, { confirmWarnings: true });
      return tasks.length === 9 && tasks.every((t: any) => t.queueState === "done");
    }, 20000);
    await waitFor(() => notes.includes("Kế hoạch hoàn tất"));
    expect(notes.filter((n) => n === "Kế hoạch hoàn tất")).toHaveLength(1);
  }, 30_000);

  it("keeps the commands Claude's until the CEO really edits them, and lists a plan without tasks among the conversations", async () => {
    const { company: c, dir } = await setup();
    const plan = await c.startPlan("Ship it", path.join(dir, "reject"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    const conv = await c.conversation();
    expect(conv.projects.map((p) => p.id)).toContain(plan.id);
    // What the dashboard sends with a rejection: the commands box, unchanged.
    const same = (await c.planSnapshot())!.project!.verifyCommands;
    await c.decidePlan(plan.id, false, "again", { verifyCommands: same });
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    expect((await c.planSnapshot())!.project!.commandsByCeo).toBeUndefined();
    await c.updatePlanProject(plan.id, { verifyCommands: ["true"] });
    expect((await c.planSnapshot())!.project!.commandsByCeo).toBe(true);
  });

  it("gives a directive to a task outside the plan, and counts every finished task of a slot", async () => {
    const { company: c, dir } = await setup();
    await c.startPlan("Ship it", path.join(dir, "directive"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.steer("AG-02", "Viết bằng tiếng Việt");
    for (let i = 0; i < 7; i++) await c.runSlot("AG-02", `Việc ${i}`);
    await waitFor(async () => {
      const snap = await c.slotSnapshot("AG-02");
      for (const t of snap.tasks) if (t.queueState === "waiting_you") await c.decide(t.id, "approve", undefined, { confirmWarnings: true });
      return snap.counts.done === 7;
    }, 20000);
    const snap = await c.slotSnapshot("AG-02");
    expect(snap.counts.total).toBe(7);
    expect(snap.tasks).toHaveLength(5);
    const detail = await c.taskDetail(snap.tasks[0].id);
    expect(detail.slotDirectives.map((d) => d.stale)).toEqual([false]);
    expect(detail.task.context.directives).toEqual(["Viết bằng tiếng Việt"]);
  }, 30_000);

  it("refuses a second approval while the first is still setting the project up", async () => {
    const { company: c, dir } = await setup();
    const plan = await c.startPlan("Ship it", path.join(dir, "twice"));
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.pause();
    const results = await Promise.allSettled([c.decidePlan(plan.id, true), c.decidePlan(plan.id, true)]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect((results[1] as PromiseRejectedResult).reason.message).toMatch(/đang được duyệt/);
    expect(await allTasks(c)).toHaveLength(9);
  });

  it("reset cancels a plan draft and a rebalance proposal in flight", async () => {
    let started = 0;
    let aborted = 0;
    // A Claude that never answers: only an abort ends its calls.
    const hanging: Agent = {
      role: "claude",
      send: (_prompt, _ctx, opts) =>
        new Promise((_resolve, reject) => {
          started++;
          opts?.signal?.addEventListener("abort", () => {
            aborted++;
            reject(new Error("stopped"));
          });
        }),
    };
    const { company: c, dir } = await setup({ claude: hanging });
    // Paused first, so the task stays queued (movable) and the boss really has something to rebalance.
    await c.pause();
    await c.runSlot("AG-02", "Something queued");
    const plan = await c.startPlan("Ship it", path.join(dir, "reset"));
    await c.proposeRebalance();
    await waitFor(() => started >= 1);
    await c.reset();
    const internals = c as any;
    // The draft may not have reached Claude yet (it surveys the machine first): then the call is refused before it starts.
    await waitFor(() => internals.planController === null && internals.rebalanceController === null);
    expect(aborted).toBe(started);
    expect(c.rebalanceSnapshot()).toBeNull();
    const { loadPlan } = await import("../src/store/planStore.js");
    expect((await loadPlan(plan.id))?.status).toBe("discarded");
  }, 30_000);
});

describe("unapproved files in the project", () => {
  async function rejectingClaude(): Promise<Agent> {
    const { createMockAgent } = await import("../src/agents/mock.js");
    const base = createMockAgent("claude");
    return {
      role: "claude",
      async send(prompt, ctx, opts) {
        if (prompt.startsWith("REVIEW")) return { role: "claude", content: "Not good enough.", verdict: "reject" };
        return base.send(prompt, ctx, opts);
      },
    };
  }

  it("leaves the project's git tree clean when a task ends up rejected after its files were verified", async () => {
    const { execFileSync } = await import("node:child_process");
    const root = mkdtempSync(path.join(tmpdir(), "projects-root-"));
    // The agent has to be built after setup() resets modules, but setup needs it first: wrap it lazily.
    let inner: Agent | undefined;
    const claude: Agent = { role: "claude", send: async (...a) => (inner ??= await rejectingClaude()).send(...a) };
    const { company: c } = await setup({ projectsRoot: root, claude });
    const plan = await c.startPlan("Rejected work");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    const dir = (await c.planSnapshot())?.project?.dir as string;
    await waitFor(async () => {
      const tasks = await allTasks(c);
      return tasks.some((t: any) => t.queueState === "rejected") && tasks.every((t: any) => !["running", "queued"].includes(t.queueState));
    }, 20_000);
    expect(execFileSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" }).trim()).toBe("");
  }, 30_000);
});

describe("approval gates for inputs and a dirty git tree", () => {
  it("refuses to approve while the git tree has uncommitted files, unless the CEO confirms", async () => {
    const { execFileSync } = await import("node:child_process");
    const { writeFileSync } = await import("node:fs");
    const { company: c, dir } = await setup();
    const projectDir = mkdtempSync(path.join(tmpdir(), "dirty-project-"));
    execFileSync("git", ["-C", projectDir, "init", "-q"]);
    writeFileSync(path.join(projectDir, "app.py"), "print(1)\n");
    execFileSync("git", ["-C", projectDir, "-c", "user.name=t", "-c", "user.email=t@t", "add", "."]);
    execFileSync("git", ["-C", projectDir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base"]);
    writeFileSync(path.join(projectDir, "app.py"), "print(2)\n"); // someone's half-done edit
    const plan = await c.startPlan("Extend the app", projectDir);
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    expect((await c.planSnapshot())?.project?.warnings.join(" ")).toMatch(/file đang sửa dở.*app\.py/);
    await expect(c.decidePlan(plan.id, true, undefined, { verifyCommands: ["true"] })).rejects.toThrow(/sửa dở chưa commit/);
    await c.decidePlan(plan.id, true, undefined, { verifyCommands: ["true"] }, { allowDirtyTree: true });
    expect((await c.planSnapshot())?.status).toBe("approved");
    void dir;
  });

  it("refuses to approve while a required input is missing, unless the CEO confirms", async () => {
    const { company: c } = await setup();
    const projectDir = mkdtempSync(path.join(tmpdir(), "inputs-project-"));
    const plan = await c.startPlan("Build on the spec", projectDir);
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await (c as any).inQueue(`plan:${plan.id}`, async () => {
      const { loadPlan, savePlan } = await import("../src/store/planStore.js");
      const p = await loadPlan(plan.id);
      p!.requiredInputs = [{ path: "SPEC.md", kind: "file", reason: "the contract" }];
      await savePlan(p!);
    });
    await expect(c.decidePlan(plan.id, true, undefined, { verifyCommands: ["true"] })).rejects.toThrow(/SPEC\.md — the contract/);
    await c.decidePlan(plan.id, true, undefined, { verifyCommands: ["true"] }, { allowMissingInputs: true });
    expect((await c.planSnapshot())?.status).toBe("approved");
  });
});

describe("a call that timed out after running long", () => {
  it("is retried once, not three times, and the CEO is told how big the prompt was", async () => {
    const { createMockAgent } = await import("../src/agents/mock.js");
    const base = createMockAgent("claude");
    let archCalls = 0;
    const claude: Agent = {
      role: "claude",
      async send(prompt, ctx, opts) {
        if (!prompt.startsWith("PLAN:") && !prompt.startsWith("REVIEW:") && !prompt.startsWith("REBALANCE:")) {
          archCalls++;
          throw new Error("claude CLI timed out after 900s");
        }
        return base.send(prompt, ctx, opts);
      },
    };
    const { company: c } = await setup({ claude, settings: { stageErrorRetries: 2, longTimeoutMs: 0 } });
    await c.pause();
    const plan = await c.startPlan("Slow work");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { verifyCommands: ["true"] });
    await c.resume();
    await waitFor(async () => (await allTasks(c)).some((t: any) => t.queueState === "error"));
    await sleep(100);
    expect(archCalls).toBeGreaterThanOrEqual(2);
    const detail = await c.taskDetail((await allTasks(c)).find((t: any) => t.queueState === "error").id);
    expect(detail.task.lastError.attempts).toBe(2); // first try + one retry, not 3 (stageErrorRetries is 2)
    expect(detail.task.lastError.message).toMatch(/prompt khoảng \d+ KB/);
  }, 30_000);
});

describe("project ledger across goals", () => {
  it("remembers what goal 1 built and shows it to the planner and the tasks of goal 2 on the same folder", async () => {
    const { createMockAgent } = await import("../src/agents/mock.js");
    const base = createMockAgent("claude");
    const prompts: string[] = [];
    const contexts: string[] = [];
    const claude: Agent = {
      role: "claude",
      async send(prompt, ctx, opts) {
        prompts.push(prompt);
        contexts.push(ctx.sharedBrief ?? "");
        return base.send(prompt, ctx, opts);
      },
    };
    const { company: c, dir } = await setup({ claude });
    await c.setGate("AG-08", false);
    await c.setGate("AG-10", false);
    const projectDir = path.join(dir, "ledger-project");
    const first = await c.startPlan("Goal one: build the analytics base", projectDir);
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(first.id, true, undefined, { verifyCommands: ["true"], handoffOn: "checkpoint_final" });
    await waitFor(async () => {
      await c.approveAllWaiting();
      const tasks = await allTasks(c);
      return tasks.length > 0 && tasks.every((t: any) => t.queueState === "done");
    }, 30_000);
    const { loadLedger } = await import("../src/orchestrator/projectMemory.js");
    await waitFor(async () => (await loadLedger(projectDir))?.goals[0]?.status === "complete");
    const ledger = (await loadLedger(projectDir))!;
    expect(ledger.goals[0].goal).toBe("Goal one: build the analytics base");
    expect(ledger.goals[0].epics.flatMap((e: any) => e.files).length).toBeGreaterThan(0);
    expect(ledger.verifyCommands).toEqual(["true"]);

    prompts.length = 0;
    contexts.length = 0;
    await c.reset();
    const second = await c.startPlan("Goal two: extend it", projectDir);
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    expect(prompts.find((p) => p.startsWith("PLAN:"))).toContain("Project ledger — what earlier goals on this folder built");
    expect(prompts.find((p) => p.startsWith("PLAN:"))).toContain("Goal one: build the analytics base");
    await c.decidePlan(second.id, true, undefined, { verifyCommands: ["true"], handoffOn: "checkpoint_final", ...{} }, { allowDirtyTree: true });
    const tasks = await allTasks(c);
    const detail = await c.taskDetail(tasks.find((t: any) => t.queueState !== "done")?.id ?? tasks[0].id);
    expect(detail.task.context.sharedBrief).toContain("Goal one: build the analytics base");
  }, 60_000);
});

describe("a call budget per goal (Paperclip's budget hard stop, counted in calls)", () => {
  it("warns at 80 %, starts no new stage at the limit, and goes on when the CEO raises it", async () => {
    const notes: string[] = [];
    const { company: c, t } = await setup({ notify: (title) => notes.push(title), settings: { goalCallsPerTask: 1 } });
    await c.setGate("AG-08", false);
    await c.setGate("AG-10", false);
    const plan = await c.startPlan("Build the analytics product");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });
    expect((await c.planSnapshot())?.budget).toMatchObject({ limit: 9, used: 0 }); // 9 tasks × 1; planning calls do not count

    await waitFor(() => notes.includes("Goal dừng vì hết hạn mức lượt gọi AI"));
    expect(notes).toContain("Goal sắp hết hạn mức lượt gọi AI");
    // The stages already running finish; after that nothing new starts.
    await waitFor(async () => (await allTasks(c)).every((x: any) => x.queueState !== "running"));
    const calls = t.calls.length;
    await sleep(200);
    expect(t.calls.length).toBe(calls);
    const stopped = (await c.planSnapshot())!.budget!;
    expect(stopped.used).toBeGreaterThanOrEqual(9);
    expect(stopped.stoppedAt).toBeTruthy();
    const queued = (await allTasks(c)).find((x: any) => x.queueState === "queued");
    expect(queued).toBeTruthy();
    const slot = (await c.statusSnapshot()).slots.find((s: any) => s.tasks.some((x: any) => x.id === queued.id));
    expect((await c.slotSnapshot(slot.id)).state.label).toBe("Dừng: hết hạn mức");

    await expect(c.setPlanBudget(plan.id, stopped.used)).rejects.toThrow(/lớn hơn số lượt đã dùng/);
    await c.setPlanBudget(plan.id, 1000);
    await waitFor(async () => (await allTasks(c)).filter((x: any) => x.queueState === "waiting_you").length === 9, 20_000);
    expect((await c.planSnapshot())?.budget?.stoppedAt).toBeUndefined();
    expect(notes).not.toContain("Kế hoạch đứng yên"); // waiting only on the CEO's reviews is not a stall
  }, 30_000);

  it("gives plans no budget when it is turned off", async () => {
    const { company: c } = await setup({ settings: { goalCallsPerTask: 0 } });
    const plan = await c.startPlan("Build the analytics product");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.pause();
    await c.decidePlan(plan.id, true);
    expect((await c.planSnapshot())?.budget).toBeNull();
    await expect(c.setPlanBudget(plan.id, 50)).rejects.toThrow(/không có hạn mức/);
  });
});

describe("a plan that stopped moving (Paperclip's liveness check, report only)", () => {
  it("says once which failed task holds the plan up and how many wait behind it", async () => {
    const notes: string[] = [];
    const { createMockAgent } = await import("../src/agents/mock.js");
    const base = createMockAgent("claude");
    const claude: Agent = {
      role: "claude",
      async send(prompt, ctx, opts) {
        if (ctx.title.startsWith("E1.S1") && !/^(PLAN|REVIEW|REBALANCE):/.test(prompt)) throw new Error("claude CLI crashed");
        return base.send(prompt, ctx, opts);
      },
    };
    const { company: c } = await setup({ claude, notify: (title, body) => notes.push(`${title}|${body}`) });
    await c.setGate("AG-08", false);
    await c.setGate("AG-10", false);
    const plan = await c.startPlan("Build the analytics product");
    await waitFor(async () => (await c.planSnapshot())?.status === "awaiting_approval");
    await c.decidePlan(plan.id, true, undefined, { handoffOn: "checkpoint_final" });

    await waitFor(() => notes.some((n) => n.startsWith("Kế hoạch đứng yên|")), 20_000);
    await sleep(200);
    const stalls = notes.filter((n) => n.startsWith("Kế hoạch đứng yên|"));
    expect(stalls).toHaveLength(1);
    expect(stalls[0]).toMatch(/E1\.S1.*\(lỗi\)/);
    expect(stalls[0]).toMatch(/\d+ task chờ theo/);
    const tasks = await allTasks(c);
    expect(tasks.some((x: any) => x.queueState === "running" || x.queueState === "queued")).toBe(false);
  }, 30_000);
});
