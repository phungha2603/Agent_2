import { allSkippedTestFiles, evidenceSummary, parseTestOutput } from "./evidence.js";
import type {
  Agent,
  AgentResponse,
  FeedbackEntry,
  HistoryEntry,
  ProjectConfig,
  RoleName,
  SendOptions,
  Stage,
  TaskAlert,
  TaskContext,
  TaskRecord,
  TraceEntry,
} from "../types.js";
import type { VerifyConfig } from "../verify/runner.js";
import { runVerification } from "../verify/runner.js";
import { newTaskId } from "../store/taskStore.js";
import { parseFileBlocks, renderFileBlocks, writeFiles } from "../apply/applyFiles.js";
import { resolvePatchFiles } from "../apply/applyPatches.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isAbortError } from "../agents/abort.js";
import { checkFiles, checkWrittenFiles, docLinkProblems, formatFileProblems, isDocOnlyFile } from "../verify/fileChecks.js";
import { prepareShadow, type IsolationConfig } from "../verify/workspace.js";
import { failureDigest } from "../verify/failureDigest.js";
import { sendReview, VERDICT_INSTRUCTION } from "../agents/verdict.js";
import { pruneContext } from "./contextPruning.js";
import { applyArchitectureRevision } from "./archRevision.js";
import { compressForClaude } from "./compressForClaude.js";
import { collectProjectFiles, PER_FILE_CHARS } from "./projectFiles.js";
import { MaxTurnsReached } from "../agents/claude-cli.js";
import type { RoleCheckFinding, RoleCheckInput } from "../verify/roleChecks.js";
import { testsRedOnOldCode } from "../verify/redCheck.js";
import type { GuidanceStage } from "../org/playbooks.js";

export function createTask(title: string, projectConfig?: ProjectConfig): TaskRecord {
  const now = new Date().toISOString();
  return {
    id: newTaskId(title),
    createdAt: now,
    updatedAt: now,
    stage: "ideation",
    context: { title },
    history: [],
    implementationAttempts: 0,
    reviewRejections: 0,
    architectureRounds: 0,
    autoRecoveries: 0,
    projectConfig,
  };
}

export interface PlannedTaskInput {
  title: string;
  slotId: string;
  ideaBrief: string;
  acceptanceCriteria: string[];
  sharedBrief: string;
  planRef: { planId: string; epicId: string; subtaskId?: string };
  /** From the plan's readFiles/writeFiles. */
  plannedFiles?: string[];
}

/**
 * A task created from a plan the CEO already approved. That approval stands
 * in for checkpoint_idea, so it starts at architecture with the plan's
 * description as its brief — not at ideation, which would have Gemini
 * re-invent a brief the human already signed off on.
 */
export function createPlannedTask(input: PlannedTaskInput, projectConfig?: ProjectConfig): TaskRecord {
  const task = createTask(input.title, projectConfig);
  task.stage = "architecture";
  task.slotId = input.slotId;
  task.planRef = input.planRef;
  task.context.ideaBrief = input.ideaBrief;
  task.context.acceptanceCriteria = input.acceptanceCriteria;
  task.context.sharedBrief = input.sharedBrief;
  if (input.plannedFiles?.length) task.context.plannedFiles = input.plannedFiles;
  log(task, "architecture", "ceo", `Created from approved plan ${input.planRef.planId} — starts at architecture (the plan approval covers the idea checkpoint).`);
  return task;
}

export interface Agents {
  gemini: Agent;
  claude: Agent;
  muse: Agent;
}

/**
 * Optional visual review loop: Gemini generates a reference style image at
 * ideation time, and a real screenshot of the just-built output is taken
 * after verification passes, so review_gemini can compare the two instead
 * of only reading text. Both steps degrade gracefully (logged, not fatal)
 * if generation or the screenshot fails — a missing image means the review
 * just falls back to text only, it doesn't block the pipeline. The
 * screenshot serves `buildDir` as static files on a fresh port rather than
 * running the project's own dev server, so there's nothing that can be
 * left over from a previous attempt to serve stale content.
 */
export interface VisualConfig {
  referenceImagePrompt: string;
  referenceImagePath: string;
  screenshotPath: string;
  buildDir: string;
  screenshotWaitMs?: number;
  generateImage: (prompt: string, outPath: string) => Promise<string>;
  captureScreenshot: (opts: { cwd: string; buildDir: string; outPath: string; waitMs?: number }) => Promise<string>;
}

/**
 * What a task's role adds to the pipeline (see src/org/runtime.ts): its
 * playbook for each step, its own verification checks, and which Claude
 * model its calls use. Optional — without it every task runs role-agnostic.
 */
export interface RoleSupport {
  guidance(task: TaskRecord, stage: GuidanceStage): Promise<string | undefined>;
  checks(task: TaskRecord, input: RoleCheckInput): Promise<RoleCheckFinding[]>;
  claudeModel(task: TaskRecord, purpose: "architecture" | "review"): string | undefined;
  label(task: TaskRecord): string | undefined;
}

export interface PipelineConfig {
  verify: VerifyConfig;
  /** Role playbooks, checks and model routing for tasks that belong to a role. */
  roles?: RoleSupport;
  /**
   * When set, verification runs in a shadow copy of the project and the
   * engineer's files reach the project only once it passes. Unset keeps the
   * old behavior (write into the project, verify there).
   */
  isolation?: IsolationConfig;
  /** Claude model per step (CLAUDE_MODEL_ARCHITECTURE / _REVIEW); unset = the agent's own model. */
  claudeModels?: { architecture?: string; review?: string };
  maxImplementationAttempts: number;
  maxReviewRejections: number;
  /** Safety ceiling on Claude/Gemini architecture discussion rounds (default 20 — meant to never be hit in practice). */
  maxArchitectureRounds?: number;
  /**
   * When implementation/review budgets run out, send the task back to
   * architecture (with all the accumulated feedback) this many times before
   * giving up as "rejected". Default 0.
   */
  maxAutoRecoveries?: number;
  visual?: VisualConfig;
}

export interface AdvanceHooks {
  onChunk?: (text: string) => void;
  signal?: AbortSignal;
}

export function trace(task: TaskRecord, by: string, kind: TraceEntry["kind"], text: string): void {
  (task.trace ??= []).push({ at: new Date().toISOString(), by, kind, text });
}

/**
 * Claude's architecture and sign-off calls may read the project on disk
 * (read-only), run from the task's own project directory — so the guide and
 * the final ruling rest on the files actually there, not on the engineer's
 * description of them.
 */
const READ_ONLY_TOOLS = "Read,Grep,Glob";

const READ_FILES_NOTE =
  "The current contents of the project files this task names are included below. You can open other project files with the Read, Grep and Glob tools (your working directory is the project), but each file you open costs a full round trip — open only what you genuinely need and isn't already included. " +
  "If those tools are not available to you, everything you need is in this message: never write out a tool call as text.";

const NO_TOOLS_NOTE =
  "You have no tools in this step: judge from what is in this message — the diff, the verification log the orchestrator ran, and the context. Never write out a tool call as text. ";

/** Turn budget for Claude's file-reading architecture calls; on reaching it, the call is redone without tools. */
const ARCH_MAX_TURNS = Number(process.env.CLAUDE_CLI_MAX_TURNS) || 8;

const CEO_REQUESTS_RULE =
  "If CEO requests or CEO directives are listed above, go through every one of them: for each, say whether it is done and point at the evidence (which file, what it now contains). If any one is not done, reject — however good the rest is. ";

const EVIDENCE_RULE =
  "Evidence rule: the only proof that the code builds and its tests pass is the verification log the orchestrator ran on this machine (shown first, labelled as such). " +
  "Anything the engineer says about having run, tested or verified things in its own environment is an unverified claim and counts for nothing. ";

const FILES_LINE_RULE =
  "End the guide with one line listing every file the engineer may create or change, exactly in this form: `FILES: path/one.ext, path/two.ext` (paths relative to the project root; `*` matches within one path segment, e.g. `scripts/*.sh`). " +
  "The engineer may not write any other file, so leave out files that must stay as they are (and anything a CEO directive says not to touch). " +
  "The engineer cannot read the project: for each existing file it must change, include in the guide that file's current content, or the exact parts it must keep, so it doesn't rebuild the file from an outdated copy.";

/** Shortest first-draft guide accepted; anything shorter is a note about the guide, not the guide. */
const MIN_SPEC_CHARS = 200;
/** Extra tries Claude gets when its architecture reply isn't a usable guide, before the stage errors out. */
const SPEC_RETRIES = 2;
/** A tool call written out as text — what Claude produces when it wants a tool it can't run. */
export const FAKE_TOOL_CALL_RE =
  /<\/?(?:function_calls|invoke|tool_use|xai:function_call)\b|<parameter name=|<param name=|^\s*\*\*Tool: \w+\*\*|^\s*\*\*\d+ tool uses?\*\*/im;

/** Discipline every role shares, so playbooks hold only role-specific rules. Appended, never prepended: agents detect the call type by the prompt's first words. */
const CODE_DISCIPLINE =
  " Write only what the spec asks for; when changing an existing file, change only the lines needed and keep its style, no drive-by refactors. " +
  "If the spec is ambiguous, choose the simplest reading and state the assumption briefly before the first FILE: line.";
/** Tests that pass by construction prove nothing (after mattpocock/skills `tdd`, MIT: idea only). */
const TEST_RULE =
  " Tests: check behaviour through the public interface the spec names, not private helpers or internal calls; take every expected value from the spec, a worked example or a literal, never by recomputing it the way the code does; and make a mock return only what the real dependency returns (its documented or recorded shape).";
const TEST_REVIEW_RULE =
  "Read the tests as evidence, not as decoration: a test whose expected value is computed the same way as the code, that only asserts on a mock's own canned reply, or that reaches into internals instead of the interface the criterion names does not show the criterion is met — name it and reject. ";
const TRACE_RULE = " Every changed line must trace back to a requirement; reject refactors or features outside the scope.";
/** A retry without a named cause tends to stack a second guess on top of the first. */
const RETRY_RULE =
  "\n\nBefore the first FILE:/PATCH: line, write one line `ROOT CAUSE: …` naming why the previous attempt failed and quoting the log or feedback line that shows it. " +
  "Fix that cause, not its symptom: never weaken, skip or delete a test, never special-case the test's input, and undo whatever the previous attempt got wrong instead of adding a workaround on top of it.";

/** Prose the CEO reads (after blader/humanizer, MIT): the habits that make a brief, a plan or a README sound machine-written. */
export const PLAIN_PROSE_RULE =
  'Write prose plainly, the way a colleague would: state each point directly, with no contrast that only adds weight ("not just X but Y", "không chỉ… mà còn…"), no closing one-liner that repeats the point, no run-up ("Let\'s dive in", "Here\'s the thing"), no inflated words where a plain one does ("pivotal", "crucial", "robust", "seamless", "leverage"), no bold on every label, no chat wrapper ("I hope this helps"), and as many items as there really are, not three by habit.';

const PROMPTS = {
  ideation:
    "You are the ideation lead. Propose a concrete idea/feature brief for this task: goals, target users, rough scope. Keep it short. " +
    "Start with 2-3 genuinely different approaches, one line each with its main trade-off, and say which one you recommend and why; the rest of the brief describes the recommended one (if only one sensible approach exists, say so in one line instead). The CEO approves the recommended approach or sends the brief back naming another. " +
    "If shared plan context or acceptance criteria are included below, the brief must stay inside them. " +
    "If feedback from a previous round is included below, this is a revision of the brief itself — rewrite it to actually reflect the new direction the feedback describes, replacing anything in the old brief that now contradicts it, not just appending a note. " +
    PLAIN_PROSE_RULE,
  architecture:
    "You are the architecture lead and mentor to the engineer (Muse), who writes all the code — you do NOT write code yourself. " +
    "Write a concise implementation guide: file list with what each one is responsible for, the build order, and how each acceptance criterion will be met and which test proves it. " +
    "Give exact function/method signatures and pseudocode only for the one or two genuinely trickiest parts of the logic — for everything else, a clear one- or two-line description of what a file does is enough; don't spell out the obvious. " +
    "You'll get a chance to go deep on exactly the part that needs it if Gemini pushes back on this round, so there's no need to over-specify everything up front. " +
    "If upstream handoffs are listed, build on those files and interfaces instead of recreating them. " +
    READ_FILES_NOTE +
    " Your reply itself is the guide — the complete document, not a note about what you'll do next. " +
    FILES_LINE_RULE,
  architectureRevision:
    "You are revising the architecture guide above after Gemini's feedback (below). Reply with ONLY a unified diff against the exact guide shown above — no prose before or after, don't restate the whole guide. " +
    "Go as deep and precise as the fix actually needs — exact function signatures, pseudocode, step-by-step logic for the specific part(s) you're changing, even though the original guide was kept concise; this is exactly the moment to add that depth. " +
    "Leave everything you're not changing out of the diff entirely. Use this exact unified diff format (--- / +++ header lines, @@ -start,count +start,count @@ hunk headers, a few lines of unchanged context, '-' for removed lines, '+' for added lines):\n" +
    "---\n+++\n@@ -12,3 +12,5 @@\n unchanged context line\n-old line\n+new line\n+another new line\n unchanged context line\n" +
    READ_FILES_NOTE,
  architectureReview:
    "REVIEW: You are discussing this architecture spec with Claude before any code gets written — Muse hasn't started yet. " +
    "Read it against the idea brief and the acceptance criteria (every criterion must have a clear way to be met and tested). If it's solid, approve it. If something is missing, ambiguous, risky, or could be designed better, reject and say exactly what to add or change — name the specific section, file, or interface and what you'd write instead, since Claude will revise the spec and you'll read the new version next round. " +
    "There is no limit on how many rounds this can take — only approve once you'd actually be comfortable seeing this built exactly as written. " +
    "An empty or placeholder spec (e.g. only a note that Claude will check something first) must be rejected. " +
    "If CEO requests or CEO directives are listed above, the guide must cover every one of them; reject a guide that leaves one out. " +
    VERDICT_INSTRUCTION,
  implementation:
    "You are the engineer. Implement the following architecture spec in code, making sure every acceptance criterion listed is met (with a test where possible).\n" +
    "For every NEW file, or an existing file of fewer than about 250 lines that you change a lot, write a line starting with exactly:\n" +
    "FILE: `relative/path/to/file.ext`\n" +
    "(path in backticks, as shown: otherwise a chat window turns `__main__.py` into bold \"main\".py and the path is refused), followed by the FULL contents of that file (not a diff) inside ONE fenced code block: a line of three backticks (plus the language) before it and a line of three backticks after it. " +
    "If the file itself contains a line of three backticks (e.g. a Markdown file with code samples such as a README), fence it with four or more backticks (or ~~~~) instead. " +
    "For an EXISTING large file (or one marked as cut in the included project files) of which you change only parts, do NOT retype it: write `PATCH: \`relative/path/to/file.ext\`` and, in one fenced code block, one or more edits of exactly this form:\n" +
    "<<<<<<< SEARCH\nexact existing lines, copied character for character (enough of them to occur only once in the file)\n=======\nthe lines that replace them\n>>>>>>> REPLACE\n" +
    "Edits are applied in order against the file as it is now. A SEARCH text that is not found, or occurs twice, rejects the whole reply with the real lines around it. A file that was cut in the included project files can only be changed with PATCH:. "+
    "Only what is inside each file's code block is written to disk — put any explanation, notes or logs outside the code blocks, never inside them. " +
    "To remove a file that must no longer exist (only one on the guide's `FILES:` line), write a line `DELETE: relative/path/to/file.ext` with no code block. " +
    "Do not skip writing a file's contents, and do not just describe what a file would contain. " +
    "Write only the files on the guide's `FILES:` line — a reply that writes any other file is rejected as a whole. " +
    "The orchestrator builds and tests the files on the user's machine itself after you reply; whatever you ran in your own environment is not taken as proof that anything works." + CODE_DISCIPLINE + TEST_RULE +
    " In documentation files (README, *.md): " + PLAIN_PROSE_RULE,
  reviewGemini:
    "REVIEW: Review this implementation against the idea brief, the acceptance criteria (each listed criterion must be demonstrably met — name any that isn't), and the verification log. " +
    "Your job is whether it does what was asked — every criterion, nothing missing, nothing extra; code style and structure are Claude's to judge next, so raise them only when they break a criterion. " +
    "If a reference style image and a screenshot of the running implementation are attached, compare them directly — " +
    "say concretely where the screenshot matches or deviates from the reference's look (composition, color, mood, missing/extra elements), not just whether the code builds. " +
    EVIDENCE_RULE +
    TEST_REVIEW_RULE +
    CEO_REQUESTS_RULE +
    TRACE_RULE + " " +
    "Approve or reject, with reasons. " +
    VERDICT_INSTRUCTION,
  reviewClaude:
    "REVIEW: Final sign-off review, as the mentor who wrote the architecture guide. Check the implementation matches that guide, meets every listed acceptance criterion, and passed verification. " +
    "The independent reviewer judged whether it does what was asked; your own focus is the quality of the code: does it follow the guide's design, handle the edge cases the criteria imply, and stay as simple as the task allows. " +
    "If feedback from the independent reviewer is included above, you decide for yourself whether it's actually correct before ruling — don't just rubber-stamp it: you may agree with it, or overrule it and approve anyway (say briefly why). " +
    "If you reject — whether because you agree with that feedback or found your own issue — don't just say what's wrong: give precise, step-by-step instructions for exactly how to fix it (which file, which function, what the corrected logic should look like), as if correcting a student's work directly, so the engineer can act on it without guessing. " +
    "You are always the one who makes this call, not the independent reviewer. " +
    EVIDENCE_RULE +
    CEO_REQUESTS_RULE +
    NO_TOOLS_NOTE +
    TRACE_RULE + " " +
    "Approve or reject, with reasons. " +
    VERDICT_INSTRUCTION,
  reviewClaudeFallback:
    "REVIEW: Gemini, the usual independent reviewer, is temporarily unavailable — you are doing the whole review yourself this round, both the independent check and your own final sign-off, in one pass (there's no separate second opinion to defer to here, so rule on your own judgment). " +
    "Review this implementation against the idea brief, the acceptance criteria (each listed criterion must be demonstrably met — name any that isn't), the architecture guide you wrote, and the verification log. " +
    "If a reference style image and a screenshot of the running implementation are attached, compare them directly — say concretely where the screenshot matches or deviates from the reference's look. " +
    "This is your own final decision. If you reject, don't just say what's wrong: give precise, step-by-step instructions for exactly how to fix it (which file, which function, what the corrected logic should look like), as if correcting a student's work directly, so the engineer can act on it without guessing. " +
    EVIDENCE_RULE +
    CEO_REQUESTS_RULE +
    NO_TOOLS_NOTE +
    TRACE_RULE + " " +
    "Approve or reject, with reasons. " +
    VERDICT_INSTRUCTION,
};

/** Longest slice of earlier feedback carried into an automatic-recovery note. */
const RECOVERY_FEEDBACK_CHARS = 6000;

/** The verify settings this task actually runs with — its own snapshot if it has one, else the live config (old tasks). */
function resolveVerify(task: TaskRecord, config: PipelineConfig): VerifyConfig {
  const pc = task.projectConfig;
  if (!pc) return config.verify;
  return { cwd: pc.verifyCwd, commands: pc.verifyCommands };
}

/**
 * The visual-review settings this task actually runs with, or undefined if
 * it shouldn't run the visual loop at all. A task's own snapshot decides
 * this, not whatever REFERENCE_IMAGE_PROMPT happens to be set to right
 * now — a task snapshotted without one stays text-only even if a later,
 * unrelated task turns the loop on. Only tasks with no snapshot at all
 * (created before this existed) fall back to the live config.
 */
function resolveVisual(task: TaskRecord, config: PipelineConfig): VisualConfig | undefined {
  if (!config.visual) return undefined;
  const pc = task.projectConfig;
  if (!pc) return config.visual;
  if (!pc.referenceImagePrompt) return undefined;
  return {
    ...config.visual,
    referenceImagePrompt: pc.referenceImagePrompt,
    referenceImagePath: pc.referenceImagePath ?? config.visual.referenceImagePath,
    screenshotPath: pc.screenshotPath ?? config.visual.screenshotPath,
    buildDir: pc.buildDir ?? config.visual.buildDir,
    screenshotWaitMs: pc.screenshotWaitMs ?? config.visual.screenshotWaitMs,
  };
}

/** Records (or replaces, per kind) a warning the CEO sees on the card and at the final checkpoint. */
export function setAlert(task: TaskRecord, kind: TaskAlert["kind"], level: TaskAlert["level"], text: string): void {
  task.alerts = [...(task.alerts ?? []).filter((a) => a.kind !== kind), { kind, level, at: new Date().toISOString(), stage: task.stage, text }];
}

function clearAlert(task: TaskRecord, kind: TaskAlert["kind"]): void {
  if (task.alerts?.some((a) => a.kind === kind)) task.alerts = task.alerts.filter((a) => a.kind !== kind);
}

/** Why a reply can't be used as the architecture guide, or undefined if it can. */
export function specProblem(spec: string, opts: { requireLength: boolean }): string | undefined {
  if (FAKE_TOOL_CALL_RE.test(spec)) {
    return "it contains a tool call written out as text instead of the guide itself";
  }
  const len = spec.trim().length;
  if (opts.requireLength && len < MIN_SPEC_CHARS) {
    return `it is only ${len} characters — a note about the guide, not the guide`;
  }
  if (opts.requireLength && /^(---|\*\*\*|Index:|diff )/.test(spec.trim())) {
    return "it is a diff, not the complete guide";
  }
  if (opts.requireLength && !allowedFilesFrom(spec)) {
    return "it has no closing `FILES: ...` line listing the files the engineer may write";
  }
  return undefined;
}

/** The architecture guide says the work cannot start (missing input): a person has to act, so the task pauses instead of looping through review rounds. */
export class SpecBlocked extends Error {}

const BLOCKED_MARKERS: [RegExp, string][] = [
  [/\bSTATUS:\s*BLOCKED\b/i, "STATUS: BLOCKED"],
  [/\bMuse:\s*do not start( yet)?\b/i, "\"Muse: do not start yet\""],
  [/\[(SPEC|S\d+)\]/, "placeholder [SPEC]/[S1]… left in the guide"],
];

/** Why a guide that looks complete is really a "blocked" note, or undefined for a real guide. */
export function specBlocker(spec: string): string | undefined {
  for (const [re, why] of BLOCKED_MARKERS) if (re.test(spec)) return why;
  const files = allowedFilesFrom(spec);
  if (files && files.every((f) => /^(none|n\/a|-|\(none\)|nothing|tbd)$/i.test(f))) return "its FILES: line lists no file to write";
  return undefined;
}

/** The file patterns on the guide's last `FILES:` line, or undefined if it has none (older guides: no limit). */
export function allowedFilesFrom(spec: string | undefined): string[] | undefined {
  const lines = [...(spec ?? "").matchAll(/^([ \t>*_`-]*)FILES:([*_`]*)[ \t]*(.+)$/gim)];
  if (!lines.length) return undefined;
  const last = lines[lines.length - 1];
  // A closing "**" belongs to the line only when the line opened bold ("**FILES:** a, b**"); otherwise "src/**" is a glob.
  let body = last[3];
  if (/\*\*/.test(last[1] + last[2]) && body.endsWith("**")) body = body.slice(0, -2);
  const list = body
    .split(",")
    .map((p) => p.trim().replace(/^`+|`+$/g, "").trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

/** Whether `file` is one of the allowed patterns (`*` = within one segment, `**` = across segments). */
export function fileAllowed(file: string, patterns: string[]): boolean {
  const norm = (p: string) => path.posix.normalize(p.replace(/\\/g, "/")).replace(/^\.\//, "");
  const target = norm(file);
  // "src/../package.json" must not pass for "src/**": climbing out, or an absolute path, is never allowed.
  if (target.startsWith("/") || target === ".." || target.startsWith("../") || target.includes("/../")) return false;
  return patterns.some((pat) => {
    const re = norm(pat)
      .split(/(\*\*|\*)/)
      .map((part) => (part === "**" ? ".*" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")))
      .join("");
    return new RegExp(`^${re}$`).test(target);
  });
}

/** Options for Claude's file-reading calls: the task's own project directory, read-only tools, a turn budget. */
function claudeReadOpts(task: TaskRecord, config: PipelineConfig, opts: SendOptions): SendOptions {
  return { ...opts, cwd: resolveVerify(task, config).cwd, tools: READ_ONLY_TOOLS, maxTurns: ARCH_MAX_TURNS, model: config.roles?.claudeModel(task, "architecture") ?? config.claudeModels?.architecture };
}

/**
 * Review calls get no tools: the diff, the orchestrator's own verification
 * log and the automatic on-disk check are the evidence, and file browsing
 * multiplied a review's input tokens many times over (one review: 814k).
 */
function claudeReviewOpts(task: TaskRecord, config: PipelineConfig, opts: SendOptions): SendOptions {
  return { ...opts, cwd: resolveVerify(task, config).cwd, tools: "", model: config.roles?.claudeModel(task, "review") ?? config.claudeModels?.review };
}

export function log(task: TaskRecord, stage: Stage, by: RoleName, summary: string): void {
  const entry: HistoryEntry = { stage, at: new Date().toISOString(), by, summary };
  task.history.push(entry);
}

const FEEDBACK_LOG_MAX = 12;
const FEEDBACK_ENTRY_CHARS = 2000;

/** Keeps every send-back on the task (reviewFeedback only holds the latest) — the raw material for role lessons. */
export function recordFeedback(task: TaskRecord, by: string, kind: FeedbackEntry["kind"], text: string): void {
  const log = (task.feedbackLog ??= []);
  log.push({ at: new Date().toISOString(), by, kind, text: text.slice(0, FEEDBACK_ENTRY_CHARS) });
  if (log.length > FEEDBACK_LOG_MAX) log.splice(0, log.length - FEEDBACK_LOG_MAX);
}

/**
 * A step's prompt with the task role's playbook added. It goes after the
 * step's own instructions (callers and agents key on the prompt's first
 * word, e.g. "REVIEW:") and before a review's closing verdict instruction,
 * so the reply format the parser relies on stays the last thing asked.
 */
export function withRole(prompt: string, guidance: string | undefined): string {
  if (!guidance) return prompt;
  if (prompt.endsWith(VERDICT_INSTRUCTION)) {
    return `${prompt.slice(0, prompt.length - VERDICT_INSTRUCTION.length)}${guidance}\n${VERDICT_INSTRUCTION}`;
  }
  return prompt + guidance;
}

async function roleGuidance(task: TaskRecord, config: Pick<PipelineConfig, "roles"> | undefined, stage: GuidanceStage): Promise<string | undefined> {
  try {
    return await config?.roles?.guidance(task, stage);
  } catch (err) {
    // A missing or unreadable playbook must never stop the work itself.
    log(task, task.stage, "system", `Role playbook unavailable (${(err as Error).message}) — continuing without it.`);
    return undefined;
  }
}

/** Generates the reference image once (if this task's visual review is on and it hasn't been made yet). */
async function ensureReferenceImage(task: TaskRecord, config: PipelineConfig): Promise<void> {
  const visual = resolveVisual(task, config);
  if (!visual || task.context.referenceImagePath) return;
  try {
    await visual.generateImage(visual.referenceImagePrompt, visual.referenceImagePath);
    task.context.referenceImagePath = visual.referenceImagePath;
    log(task, task.stage, "gemini", `Reference style image generated at ${visual.referenceImagePath}.`);
  } catch (err) {
    log(task, task.stage, "system", `Reference image generation failed (continuing without it): ${(err as Error).message}`);
  }
}

/**
 * Out of implementation/review budget. Repeated failure to build or pass
 * review usually means the guide itself is the problem, so before giving
 * up, send it back to Claude with everything the attempts learned — a
 * revised architecture, not just another identical retry.
 */
function exhaustBudget(task: TaskRecord, config: PipelineConfig, reason: string): void {
  const used = task.autoRecoveries ?? 0;
  const max = config.maxAutoRecoveries ?? 0;
  if (used >= max) {
    task.stage = "rejected";
    return;
  }
  task.autoRecoveries = used + 1;
  const previous = (task.context.reviewFeedback ?? []).join("\n").slice(-RECOVERY_FEEDBACK_CHARS);
  task.context.reviewFeedback = [
    `Automatic recovery ${used + 1}/${max}: the engineer could not get this to pass (${reason}) after ` +
      `${task.implementationAttempts} implementation attempt(s) and ${task.reviewRejections} review rejection(s). ` +
      `Most recent feedback:\n${previous}\n\n` +
      "Revise the implementation guide so the next attempt succeeds. First rank the 2-3 most likely causes of the repeated failures (causes, not the symptom the log shows): for each, quote the log or feedback line that supports it and say what the next verification log will show if it is the cause — a cause with no such prediction is a guess, drop it. " +
      "Revise for the top-ranked cause and state it in one line next to the part of the guide you change, together with the one verify command whose output will show whether it was right; then be far more explicit exactly where it kept failing, and simplify where you can.",
  ];
  task.implementationAttempts = 0;
  task.reviewRejections = 0;
  task.architectureRounds = 0;
  log(task, task.stage, "system", `Budget exhausted (${reason}) — automatic recovery ${used + 1}/${max}: back to architecture with all accumulated feedback.`);
  trace(task, "System", "recovery", `Out of attempts (${reason}); sent back to Claude to revise the architecture (${used + 1}/${max}).`);
  task.stage = "architecture";
}

/**
 * Claude's ruling on a review (approve it, or reject with feedback and —
 * budget allowing — another shot at implementation). Shared by the normal
 * review_claude stage and the Gemini-down fallback in review_gemini, which
 * has Claude rule on the spot instead of making a second, separate Claude
 * call into review_claude right after its own first one.
 */
function applyReviewVerdict(task: TaskRecord, config: PipelineConfig, res: AgentResponse, feedbackLabel: string): void {
  if (res.verdict === "approve") {
    task.stage = "checkpoint_final";
    return;
  }
  task.reviewRejections += 1;
  task.context.reviewFeedback = [`${feedbackLabel}:\n${res.content}`];
  recordFeedback(task, /gemini/i.test(feedbackLabel) && !/claude/i.test(feedbackLabel) ? "gemini" : "claude", "review", res.content);
  if (task.reviewRejections < config.maxReviewRejections) {
    task.stage = "implementation";
  } else {
    exhaustBudget(task, config, "review kept rejecting");
  }
}

/** Terminal stages, or stages that need a human decision before they can proceed. */
export function isWaitingForHuman(task: TaskRecord): boolean {
  return task.stage === "checkpoint_idea" || task.stage === "checkpoint_final";
}

export function isTerminal(task: TaskRecord): boolean {
  return task.stage === "done" || task.stage === "rejected";
}

/**
 * Asks Muse for the implementation and records the reply (and the bumped
 * attempt count) on the task — no filesystem writes yet. Split out of the
 * "implementation" stage so the scheduler can run this chat call without
 * holding the shared workspace lock; only applyImplementation below, which
 * actually touches disk, needs it.
 */
export async function draftImplementation(task: TaskRecord, agents: Agents, hooks: AdvanceHooks = {}, config?: Pick<PipelineConfig, "roles" | "verify">): Promise<void> {
  const opts: SendOptions = { onChunk: hooks.onChunk, taskId: task.id, signal: hooks.signal, stage: task.stage, slotId: task.slotId };
  const feedback = task.context.reviewFeedback?.length
    ? `\n\nAddress this feedback from the previous attempt:\n${task.context.reviewFeedback.join("\n")}${RETRY_RULE}`
    : "";
  // The engineer can't read the project: give it the current contents of
  // the files it may write, instead of letting it rebuild them from memory.
  task.context.projectFiles = await collectProjectFiles(task, config ? resolveVerify(task, config as PipelineConfig).cwd : task.projectConfig?.verifyCwd, allowedFilesFrom(task.context.architectureSpec) ?? []);
  const role = await roleGuidance(task, config, "implementation");
  const prompt = PROMPTS.implementation + (role ?? "") + feedback;
  let res = await agents.muse.send(prompt, pruneContext("implementation", task.context), opts);
  // A reply that stops at "let me read the file first" is not an attempt: ask again once, at no cost to the attempt budget.
  if (isIntermediateReply(res.content)) {
    log(task, task.stage, "system", `Muse's reply was only a status message ("${res.content.trim().slice(0, 120)}") — asking once more for the files.`);
    res = await agents.muse.send(
      `${prompt}\n\nYour previous reply was only a status message and contained no files. Do not use any tools or ask to read anything: everything you need is in this message. Reply with the files now.`,
      pruneContext("implementation", task.context),
      opts,
    );
  }
  task.context.implementationDiff = res.content;
  task.implementationAttempts += 1;
}

/** A short reply that announces a tool step ("Let me read…", "The write tool needs a prior read…") and carries no file. */
export function isIntermediateReply(text: string): boolean {
  const t = text.trim();
  if (t.length >= 400 || /(^|\n)\s*(?:\*\*|`)?(FILE|PATCH|DELETE):/.test(t) || t.includes("```")) return false;
  return /\b(let me|i'll|i will|i need to|first,? i|going to)\b[^.\n]{0,60}\b(read|open|check|look|inspect|view)\b|\b(write|read|edit) tool\b|\bprior read\b|\btool (call|use)\b/i.test(t);
}

/**
 * An implementation attempt that produced nothing usable (no files, or files
 * refused before writing). It uses up one attempt like a failed build does —
 * it never moves on to verification, where an unrelated passing test suite
 * could wave it through.
 */
function failAttempt(task: TaskRecord, config: PipelineConfig, reason: string, feedback: string): void {
  task.context.implementationFiles = [];
  task.context.reviewFeedback = [feedback];
  log(task, task.stage, "system", `Implementation attempt #${task.implementationAttempts} rejected before writing anything: ${reason}.`);
  if (task.implementationAttempts < config.maxImplementationAttempts) {
    task.stage = "implementation";
  } else {
    exhaustBudget(task, config, reason);
  }
}

/**
 * Writes the files draftImplementation already fetched and moves on to
 * verification — but only if every file is fenced and passes the content
 * checks; otherwise nothing at all is written and the attempt counts as
 * failed. Touches the shared project directory — callers should hold the
 * workspace lock across this (and, without releasing it in between, across
 * the verification that immediately follows).
 */
export async function applyImplementation(task: TaskRecord, config: PipelineConfig): Promise<void> {
  const files = parseFileBlocks(task.context.implementationDiff ?? "");
  if (files.length === 0) {
    setAlert(task, "no_files", "info", `Lượt viết code #${task.implementationAttempts} không có file nào (Muse không trả về khối "FILE:") — đã bắt viết lại.`);
    failAttempt(
      task,
      config,
      'the reply had no "FILE:" blocks',
      'Your previous reply contained no files: nothing was written to disk. Reply with every file as a "FILE: path" line followed by its full contents in a fenced code block.',
    );
    return;
  }
  const unfenced = files.filter((f) => !f.fenced && !f.patch).map((f) => ({ path: f.path, problems: ["its contents are not inside a complete fenced code block (missing, or never closed), so they can't be told apart from prose"] }));
  const allowed = allowedFilesFrom(task.context.architectureSpec);
  const outside = allowed
    ? files
        .filter((f) => !fileAllowed(f.path, allowed))
        .map((f) => ({ path: f.path, problems: [`not on the guide's FILES: line (${allowed.join(", ")}) — only those files may be written`] }))
    : [];
  // PATCH: blocks become whole files here, against the project as it is now; the rest of the pipeline only ever sees whole files.
  const resolved = await resolvePatchFiles(resolveVerify(task, config).cwd, files);
  const resolvedFiles = resolved.files;
  const tooBig = await refusedRewrites(resolveVerify(task, config).cwd, resolvedFiles, new Set(files.filter((f) => f.patch).map((f) => f.path)));
  const broken = await checkFiles(resolvedFiles.filter((f) => f.fenced && !f.deleted));
  const problems = [...outside, ...unfenced, ...resolved.problems, ...tooBig, ...broken];
  if (problems.length) {
    setAlert(
      task,
      "files_rejected",
      "info",
      `Lượt viết code #${task.implementationAttempts} có ${problems.length} file hỏng hoặc sai định dạng (${problems.map((p) => p.path).join(", ")}) — không ghi file nào, đã bắt viết lại.`,
    );
    failAttempt(
      task,
      config,
      `${problems.length} file(s) failed the pre-write checks`,
      `None of your files were written: these failed the checks run before writing anything to disk. Fix them and send ALL files again, each fenced.\n${formatFileProblems(problems)}`,
    );
    return;
  }
  if (resolved.patched.length) {
    // From here on the reply is the whole files, so what is verified, reviewed and promoted is exactly what is on the page.
    task.context.implementationDiff = renderFileBlocks(resolvedFiles);
    log(task, task.stage, "system", `Applied PATCH edits to ${resolved.patched.length} existing file(s): ${resolved.patched.join(", ")}.`);
  }
  if (config.isolation) {
    // Nothing touches the project yet: verification writes these into its
    // own copy and promotes them only if every check passes.
    task.context.implementationFiles = resolvedFiles.map((f) => f.path);
    log(
      task,
      task.stage,
      "muse",
      `Implementation attempt #${task.implementationAttempts}: ${resolvedFiles.length} file(s) ready for verification in an isolated copy of the project: ${resolvedFiles.map((f) => f.path).join(", ")}.`,
    );
    task.stage = "verification";
    return;
  }
  const written = await writeFiles(resolveVerify(task, config).cwd, resolvedFiles);
  task.context.implementationFiles = written;
  log(task, task.stage, "muse", `Implementation attempt #${task.implementationAttempts}: wrote ${written.length} file(s): ${written.join(", ")}.`);
  task.stage = "verification";
}

/**
 * A whole-file FILE: block for an existing file too big to have been shown in full is refused: the engineer
 * could only rebuild the part it never saw from memory, and the tail of a test file it can't see is where
 * protective tests get lost. Such a file is changed with PATCH: blocks.
 */
async function refusedRewrites(cwd: string, files: { path: string; deleted?: boolean }[], patched: Set<string>): Promise<{ path: string; problems: string[] }[]> {
  const out: { path: string; problems: string[] }[] = [];
  for (const f of files) {
    if (f.deleted || patched.has(f.path)) continue;
    const content = await readFile(path.join(cwd, f.path), "utf8").catch(() => undefined);
    if (content !== undefined && content.length > PER_FILE_CHARS) {
      out.push({
        path: f.path,
        problems: [`this existing file is ${content.length} characters — more than was shown to you (${PER_FILE_CHARS}), so rewriting it whole would lose what you could not see. Change it with PATCH: \`${f.path}\` and SEARCH/REPLACE blocks instead`],
      });
    }
  }
  return out;
}

/**
 * With the plan's option on, a plain subtask Gemini approved with no red
 * warning doesn't also need Claude's sign-off. Integration tasks (where the
 * pieces meet) and CEO revisions (where Claude checks each request) always
 * get it.
 */
function claudeReviewSkippable(task: TaskRecord): boolean {
  if (!task.projectConfig?.skipClaudeReviewWhenGreen) return false;
  if (!task.planRef?.subtaskId) return false;
  if (task.context.ceoRequests?.length) return false;
  return !(task.alerts ?? []).some((a) => a.level === "warn");
}

/**
 * Before anyone reviews this attempt, checks its files on disk still hold
 * what the engineer wrote. If another task has written over one since, the
 * reviewers would be judging something that isn't what's in the project.
 */
async function flagOverwrittenFiles(task: TaskRecord, config: PipelineConfig): Promise<void> {
  const root = resolveVerify(task, config).cwd;
  const changed: string[] = [];
  for (const f of attemptFiles(task)) {
    const onDisk = await readFile(path.join(root, f.path), "utf8").catch(() => undefined);
    if (f.deleted ? onDisk !== undefined : onDisk !== f.content) changed.push(f.path);
  }
  if (changed.length) {
    setAlert(task, "files_overwritten", "warn", `File trên đĩa đã khác với bản task này viết (có thể bị task khác ghi đè): ${changed.join(", ")} — review có thể không khớp với dự án.`);
    log(task, task.stage, "system", `Files changed on disk since this attempt wrote them: ${changed.join(", ")}.`);
  } else {
    clearAlert(task, "files_overwritten");
  }
}

/** This attempt's files, re-read from the engineer's reply (the reply is the record; nothing else holds them before promotion). */
function attemptFiles(task: TaskRecord) {
  const wanted = new Set(task.context.implementationFiles ?? []);
  return parseFileBlocks(task.context.implementationDiff ?? "").filter((f) => f.fenced && wanted.has(f.path));
}

/**
 * The verification commands' output never mentions any file this attempt
 * wrote: they may well be testing something else (a leftover project in the
 * same directory once "passed" every task this way).
 */
function coversWrittenFiles(log: string, commands: string[], files: string[]): boolean {
  if (!files.length) return true;
  // A README or licence is not something a test run can name: nothing to cover.
  if (files.every(isDocOnlyFile)) return true;
  const haystack = `${commands.join("\n")}\n${log}`;
  return files.some((f) => {
    const base = f.split("/").pop()!;
    const stem = base.replace(/\.[^.]+$/, "");
    const top = f.includes("/") ? f.split("/")[0] : "";
    return haystack.includes(base) || (stem.length >= 4 && haystack.includes(stem)) || (top.length >= 3 && haystack.includes(`${top}/`));
  });
}

/**
 * Runs the current stage's action and moves the task to its next stage.
 * Must not be called while isWaitingForHuman(task) or isTerminal(task) — use
 * resolveCheckpoint for the former.
 */
export async function advance(task: TaskRecord, agents: Agents, config: PipelineConfig, hooks: AdvanceHooks = {}): Promise<TaskRecord> {
  const opts: SendOptions = { onChunk: hooks.onChunk, taskId: task.id, signal: hooks.signal, stage: task.stage, slotId: task.slotId };
  const ctx = (stage: Stage): TaskContext => pruneContext(stage, task.context);

  switch (task.stage) {
    case "ideation": {
      const res = await agents.gemini.send(withRole(PROMPTS.ideation, await roleGuidance(task, config, "ideation")), ctx("ideation"), { ...opts, tier: "strong" });
      task.context.ideaBrief = res.content;
      // The feedback that sent the task back here is now in the brief; left in place it would put `architecture` in diff mode against a stale guide.
      task.context.reviewFeedback = [];
      log(task, task.stage, "gemini", "Idea brief drafted.");
      await ensureReferenceImage(task, config);
      task.stage = "checkpoint_idea";
      return task;
    }

    case "architecture": {
      const revising = Boolean(task.context.reviewFeedback?.length) && Boolean(task.context.architectureSpec);
      const claudeOpts = claudeReadOpts(task, config, opts);
      task.context.projectFiles = await collectProjectFiles(task, resolveVerify(task, config).cwd, allowedFilesFrom(task.context.architectureSpec) ?? []);
      const archContext = await compressForClaude(agents.gemini, ctx("architecture"), opts.signal, opts.taskId);
      // Out of turns while reading files means no answer at all: ask once
      // more without tools, from the file contents already included.
      const sendArch = async (prompt: string): Promise<AgentResponse> => {
        try {
          return await agents.claude.send(prompt, archContext, claudeOpts);
        } catch (err) {
          if (!(err instanceof MaxTurnsReached)) throw err;
          log(task, task.stage, "system", `Claude used its ${ARCH_MAX_TURNS}-turn file-reading budget without answering — asking again without tools, from the included file contents.`);
          // What those turns read is not thrown away: it goes into the retry, apart from files already included above.
          const included = new Set((archContext.projectFiles ?? []).map((f) => f.path));
          const material = err.opened.filter((o) => ![...included].some((p) => o.label.endsWith(p)));
          const readSoFar = material.length ? `\n\nWhat you read in those turns (tool results):\n${material.map((o) => `### ${o.label}\n${o.text}`).join("\n\n")}` : "";
          return agents.claude.send(
            `${prompt}\n\nYour file-reading budget for this step is used up: write the complete answer now from what is in this message.${readSoFar}`,
            archContext,
            { ...claudeOpts, tools: "", maxTurns: undefined },
          );
        }
      };
      // Retries a reply that isn't a usable guide (a fake tool call, or a
      // one-line "I'll check the files first") instead of passing it on as
      // the spec — that once gave Muse an empty guide to build from.
      const askClaude = async (prompt: string, requireLength: boolean): Promise<string> => {
        let problem: string | undefined;
        for (let attempt = 0; attempt <= SPEC_RETRIES; attempt++) {
          const note = problem ? `\n\nYour previous reply could not be used: ${problem}. Reply with the complete guide itself this time.` : "";
          const res = await sendArch(prompt + note);
          problem = specProblem(res.content, { requireLength });
          if (!problem) {
            if (attempt > 0) {
              setAlert(task, "spec_rewritten", "info", `Claude phải viết lại bản thiết kế ${attempt} lần vì bản trước không dùng được (trống hoặc chỉ là lệnh gọi công cụ giả).`);
            }
            return res.content;
          }
          log(task, task.stage, "system", `Claude's architecture reply was not usable (${problem}) — asking again.`);
        }
        throw new Error(`Claude did not produce a usable architecture guide after ${SPEC_RETRIES + 1} tries: ${problem}.`);
      };
      const archRole = await roleGuidance(task, config, "architecture");
      if (!revising) {
        task.context.architectureSpec = await askClaude(withRole(PROMPTS.architecture, archRole), true);
        log(task, task.stage, "claude", "Architecture spec written.");
      } else {
        const current = task.context.architectureSpec!;
        const revisionPrompt = withRole(PROMPTS.architectureRevision, archRole);
        const reply = await askClaude(revisionPrompt, false);
        const result = applyArchitectureRevision(current, reply);
        // Whatever the revision produced must still be a whole guide: the FILES: line limits what Muse may write.
        const problem = result.status === "patch_failed" ? result.reason : specProblem(result.spec, { requireLength: true });
        if (result.status !== "patch_failed" && !problem) {
          task.context.architectureSpec = result.spec;
          log(task, task.stage, "claude", result.status === "patched" ? "Architecture spec revised (applied as a diff)." : "Architecture spec revised (Claude sent the full updated guide instead of a diff).");
        } else {
          log(task, task.stage, "system", `Architecture revision was not usable (${problem}) — asking for the complete guide instead of a diff.`);
          task.context.architectureSpec = await askClaude(
            `${revisionPrompt}\n\nYour revision could not be applied (${problem}). Do NOT send a diff: reply with the COMPLETE updated guide, ending with the FILES: line.`,
            true,
          );
          log(task, task.stage, "claude", "Architecture spec revised (complete guide, after the diff could not be used).");
        }
      }
      const blocker = specBlocker(task.context.architectureSpec ?? "");
      if (blocker) {
        // Not for Gemini to argue with for 20 rounds: the work can't start until a person supplies what is missing.
        const blockedSpec = task.context.architectureSpec;
        task.context.architectureSpec = undefined;
        log(task, task.stage, "system", `Claude's guide says the task is blocked (${blocker}). Guide: ${(blockedSpec ?? "").slice(0, 400)}`);
        throw new SpecBlocked(`Thiết kế báo task bị chặn: ${blocker}. Bổ sung đầu vào còn thiếu (file, thư mục, cấu hình) rồi bấm Thử lại.`);
      }
      // Also checked here, not just in ideation: a task can reach
      // architecture for the first time well after ideation (e.g. the
      // visual loop was turned on partway through, it was created from a
      // plan, or this is a checkpoint_final redesign), and this is still
      // the right moment to have a reference image before implementation.
      await ensureReferenceImage(task, config);
      task.context.reviewFeedback = [];
      task.stage = "architecture_review";
      return task;
    }

    case "architecture_review": {
      const res = await sendReview(agents.gemini, withRole(PROMPTS.architectureReview, await roleGuidance(task, config, "architecture_review")), ctx("architecture_review"), { ...opts, tier: "strong" });
      log(task, task.stage, "gemini", `Verdict: ${res.verdict}.`);
      if (res.verdict === "approve") {
        task.context.reviewFeedback = [];
        task.stage = "implementation";
      } else {
        task.architectureRounds = (task.architectureRounds ?? 0) + 1;
        const maxRounds = config.maxArchitectureRounds ?? 6;
        task.context.reviewFeedback = [`Gemini's architecture feedback (round ${task.architectureRounds}):\n${res.content}`];
        recordFeedback(task, "gemini", "architecture", res.content);
        task.stage = task.architectureRounds < maxRounds ? "architecture" : "rejected";
      }
      return task;
    }

    case "implementation": {
      await draftImplementation(task, agents, hooks, config);
      await applyImplementation(task, config);
      return task;
    }

    case "verification": {
      const verify = resolveVerify(task, config);
      const files = task.context.implementationFiles ?? [];
      const staged = config.isolation ? attemptFiles(task) : [];
      // Rebuilt on every run (not kept from the implementation step), so a
      // restart between the two stages can't verify a stale copy.
      const runCwd = config.isolation ? await prepareShadow(verify.cwd, config.isolation, staged, { copyGit: verify.commands.some((c) => /\bgit\b/.test(c)) }) : verify.cwd;
      const result = await runVerification({ cwd: runCwd, commands: verify.commands, signal: hooks.signal });
      if (config.isolation) {
        // Files a generator command (xcodegen, protoc…) produced live in the copy only; only the engineer's own files are promoted.
        const generates = verify.commands.some((c) => /\b(xcodegen|protoc|prisma generate|openapi-generator|swift package generate)\b/.test(c));
        result.log = `(Run in an isolated copy of the project, ${runCwd} — the project itself is only updated if verification passes.${generates ? " Files that a generator command in the checks created or changed stay in the copy and are NOT written to the project." : ""})\n${result.log}`;
      }
      if (!verify.commands.length) {
        setAlert(task, "verify_unconfigured", "warn", "Task này không có lệnh kiểm tra nào — không thể chứng minh code chạy được.");
      } else {
        clearAlert(task, "verify_unconfigured");
      }
      // Always, whatever the project's own commands cover: every file this
      // attempt wrote must still parse as its language.
      const deletedNow = new Set(attemptFiles(task).filter((f) => f.deleted).map((f) => f.path));
      const broken = await checkWrittenFiles(runCwd, files.filter((f) => !deletedNow.has(f)));
      if (broken.length) {
        result.passed = false;
        result.log += `\n\n== Syntax check of the files written this attempt: ${broken.length} FAILED ==\n${formatFileProblems(broken)}`;
        setAlert(task, "files_broken", "warn", `Kiểm tra cú pháp thất bại ở ${broken.length} file vừa ghi: ${broken.map((b) => b.path).join(", ")}.`);
      } else {
        if (files.length) result.log += `\n\n== Syntax check of the ${files.length} file(s) written this attempt: OK ==`;
        clearAlert(task, "files_broken");
      }
      // The role's own checks (secrets, stubs, tests, iOS destination …) on the files this attempt wrote.
      const findings = config.roles ? await config.roles.checks(task, { cwd: runCwd, files, commands: verify.commands, baseDir: config.isolation ? verify.cwd : undefined }).catch((err: Error) => {
        log(task, task.stage, "system", `Role checks could not run (${err.message}) — skipped.`);
        return [] as RoleCheckFinding[];
      }) : [];
      const roleName = config.roles?.label(task) ?? "role";
      const failed = findings.filter((f) => f.level === "fail");
      const warned = findings.filter((f) => f.level === "warn");
      if (failed.length) {
        result.passed = false;
        result.log += `\n\n== Role checks (${roleName}): ${failed.length} FAILED ==\n${failed.map((f) => `- [${f.check}] ${f.text}`).join("\n")}`;
        setAlert(task, "role_checks", "warn", `Kiểm tra theo vai trò ${roleName} thất bại: ${failed.map((f) => f.text).join(" ")}`);
        recordFeedback(task, "system", "role_check", failed.map((f) => f.text).join("\n"));
      } else {
        if (findings.length || (config.roles && files.length)) result.log += `\n\n== Role checks (${roleName}): OK ==`;
        clearAlert(task, "role_checks");
      }
      if (warned.length) {
        result.log += `\n\n== Role checks (${roleName}): ${warned.length} warning(s) for the reviewers and the CEO ==\n${warned.map((f) => `- [${f.check}] ${f.text}`).join("\n")}`;
        setAlert(task, "role_warnings", "warn", warned.map((f) => f.text).join(" "));
      } else {
        clearAlert(task, "role_warnings");
      }
      // A test file whose every test was skipped passes "OK (skipped=N)" while proving nothing: it is not a pass.
      const skippedFiles = allSkippedTestFiles(parseTestOutput(result.log), files);
      if (skippedFiles.length) {
        result.passed = false;
        result.log += `\n\n== Skipped-test check: ${skippedFiles.length} FAILED ==\n${skippedFiles.map((f) => `- ${f}: every test in it was skipped, none ran. Make the tests run (create the fixture or condition they wait for, or test something that exists) — a skipped test proves nothing.`).join("\n")}`;
        setAlert(task, "tests_skipped", "warn", `Mọi test trong ${skippedFiles.join(", ")} đều bị bỏ qua (skipped): không có gì được kiểm chứng.`);
        recordFeedback(task, "system", "role_check", `Every test in ${skippedFiles.join(", ")} was skipped.`);
      } else clearAlert(task, "tests_skipped");
      const docProblems = await docLinkProblems(runCwd, attemptFiles(task).filter((f) => !f.deleted && !f.patch).map((f) => ({ path: f.path, content: f.content })));
      if (docProblems.length) {
        result.log += `\n\n== Document links: ${docProblems.reduce((n, p) => n + p.problems.length, 0)} broken ==\n${formatFileProblems(docProblems)}`;
        setAlert(task, "doc_links", "warn", `Tài liệu trỏ tới file không có trong dự án: ${docProblems.map((p) => p.path).join(", ")}.`);
      } else clearAlert(task, "doc_links");
      if (result.passed && !coversWrittenFiles(result.log, verify.commands, files)) {
        setAlert(
          task,
          "verify_coverage",
          "warn",
          `Log của lệnh kiểm tra (${verify.commands.join(" && ")}) không nhắc tới file nào vừa ghi — có thể lệnh đang kiểm tra thứ khác, không phải code của task này.`,
        );
      } else if (result.passed) {
        clearAlert(task, "verify_coverage");
      }
      // Runs before promotion: the project itself still holds the old code.
      if (result.passed && config.isolation && staged.length) {
        const red = await testsRedOnOldCode({ projectDir: verify.cwd, isolation: config.isolation, files: staged, commands: verify.commands, copyGit: verify.commands.some((c) => /\bgit\b/.test(c)), signal: hooks.signal }).catch((err: Error) => {
          if (isAbortError(err, hooks.signal)) throw err;
          log(task, task.stage, "system", `Red check could not run (${err.message}) — skipped.`);
          return undefined;
        });
        if (red?.status === "green") {
          result.log += `\n\n== Red check: 1 warning for the reviewers and the CEO ==\n- The tests this attempt wrote (${red.tests.join(", ")}) also pass on the code as it was before this attempt, so they don't show that the change works. Fine for a pure refactor; otherwise a test should exercise the new behaviour.`;
          setAlert(task, "tests_not_red", "warn", `Test vừa viết (${red.tests.join(", ")}) vẫn qua trên code cũ (trước lượt này): chưa chứng minh được thay đổi. Chấp nhận được nếu task chỉ là refactor.`);
        } else {
          if (red?.status === "red") result.log += `\n\n== Red check: OK — the tests this attempt wrote fail on the code before this attempt ==`;
          clearAlert(task, "tests_not_red");
        }
      }
      result.log += `\n\n${evidenceSummary({ log: result.log, written: files, upstreamFiles: (task.context.upstream ?? []).flatMap((u) => u.files) })}`;
      task.context.verificationLog = result.log;
      log(task, task.stage, "system", result.passed ? "Verification passed." : "Verification FAILED.");
      if (result.passed && config.isolation && staged.length) {
        const promoted = await writeFiles(verify.cwd, staged);
        log(task, task.stage, "system", `Promoted ${promoted.length} verified file(s) into the project: ${promoted.join(", ")}.`);
      } else if (!result.passed && config.isolation) {
        log(task, task.stage, "system", "Nothing from this attempt was written to the project (verification failed in the isolated copy).");
      }
      if (result.passed) {
        task.context.reviewFeedback = [];
        const visual = resolveVisual(task, config);
        if (visual) {
          try {
            await visual.captureScreenshot({
              cwd: runCwd,
              buildDir: visual.buildDir,
              outPath: visual.screenshotPath,
              waitMs: visual.screenshotWaitMs,
            });
            task.context.implementationScreenshotPath = visual.screenshotPath;
            log(task, task.stage, "system", `Screenshot of the running implementation captured at ${visual.screenshotPath}.`);
          } catch (err) {
            log(task, task.stage, "system", `Screenshot capture failed (review will be text-only): ${(err as Error).message}`);
          }
        }
        task.stage = "review_gemini";
      } else if (task.implementationAttempts < config.maxImplementationAttempts) {
        task.context.reviewFeedback = [`Verification failed:\n${failureDigest(result.log)}`];
        task.stage = "implementation";
      } else {
        task.context.reviewFeedback = [`Verification failed:\n${failureDigest(result.log)}`];
        exhaustBudget(task, config, "verification kept failing");
      }
      return task;
    }

    case "review_gemini": {
      await flagOverwrittenFiles(task, config);
      // Gemini is the independent reviewer for this stage, but its free
      // tier can go down for stretches (rate limits, server overload) —
      // when it's genuinely exhausted its own retry budget (not just a
      // single blip), Claude stands in rather than leaving the task stuck
      // waiting on a service that may not come back soon. This is a
      // stand-in for a round, not a permanent reassignment: the next task
      // (or even a later round of this one) tries Gemini again.
      try {
        const reviewCtx = ctx("review_gemini");
        // The strong route is text only: a review that carries the reference image or screenshot stays on the model that can see them.
        const hasImages = Boolean(reviewCtx.referenceImagePath || reviewCtx.implementationScreenshotPath);
        const res = await sendReview(agents.gemini, withRole(PROMPTS.reviewGemini, await roleGuidance(task, config, "review")), reviewCtx, hasImages ? opts : { ...opts, tier: "strong" });
        if (res.role === "claude") {
          // agy ran out of quota and the CEO chose Claude: this is not an independent second opinion, and must not be shown or counted as one.
          log(task, task.stage, "claude", `Verdict: ${res.verdict} (standing in for Gemini — agy quota).`);
          setAlert(task, "gemini_down", "warn", "Gemini (agy) hết hạn mức — review này do Claude làm thay, không có ý kiến độc lập thứ hai.");
        } else {
          log(task, task.stage, "gemini", `Verdict: ${res.verdict}.`);
          clearAlert(task, "gemini_down");
        }
        // Whatever this independent review's verdict, it goes to Claude next —
        // nothing here loops back to implementation directly. Claude (the
        // mentor who wrote the architecture guide) decides for itself whether
        // the feedback holds up, and is the only one who can actually send the
        // task back to implementation (see review_claude below).
        task.context.reviewFeedback = res.verdict === "reject" ? [`Gemini review feedback:\n${res.content}`] : [];
        if (res.verdict === "approve" && claudeReviewSkippable(task)) {
          log(task, task.stage, "system", "Claude's final review skipped: Gemini approved, nothing is flagged, and this is neither an integration task nor a CEO revision (plan option).");
          trace(task, "System", "note", "Claude review skipped — Gemini approved a green subtask (plan option).");
          task.stage = "checkpoint_final";
          return task;
        }
        task.stage = "review_claude";
        return task;
      } catch (err) {
        if (isAbortError(err, opts.signal)) throw err;
        log(
          task,
          task.stage,
          "system",
          `Gemini review unavailable (${(err as Error).message}) — Claude is doing the independent check and its own final sign-off together in one combined round, instead of two separate Claude calls.`,
        );
        // Not run through compressForClaude: Gemini just failed (that's why
        // we're here), so asking it to compress first would only add its
        // own retry/backoff delay on top of an already-unavailable service.
        setAlert(
          task,
          "gemini_down",
          "warn",
          `Gemini không review được (${(err as Error).message.slice(0, 160)}) — chỉ có Claude review, không có ý kiến độc lập thứ hai.`,
        );
        const res = await sendReview(agents.claude, withRole(PROMPTS.reviewClaudeFallback, await roleGuidance(task, config, "review")), ctx("review_gemini"), claudeReviewOpts(task, config, opts));
        log(task, task.stage, "claude", `Verdict: ${res.verdict} (standing in for Gemini).`);
        applyReviewVerdict(task, config, res, "Claude (standing in for Gemini) review feedback");
        return task;
      }
    }

    case "review_claude": {
      const res = await sendReview(
        agents.claude,
        withRole(PROMPTS.reviewClaude, await roleGuidance(task, config, "review")),
        await compressForClaude(agents.gemini, ctx("review_claude"), opts.signal, opts.taskId),
        claudeReviewOpts(task, config, opts),
      );
      log(task, task.stage, "claude", `Verdict: ${res.verdict}.`);
      applyReviewVerdict(task, config, res, "Claude review feedback");
      return task;
    }

    default:
      throw new Error(`advance() cannot run stage "${task.stage}" — it needs a human decision or is terminal.`);
  }
}

/**
 * Resolves a human checkpoint. This is the only place a task can reach
 * "done" — no agent output can set it directly.
 */
export function resolveCheckpoint(task: TaskRecord, approved: boolean, feedback?: string): TaskRecord {
  if (!isWaitingForHuman(task)) {
    throw new Error(`Task is not at a checkpoint (stage: ${task.stage}).`);
  }
  if (task.stage === "checkpoint_idea") {
    log(task, task.stage, "ceo", approved ? "Idea approved." : "Idea sent back.");
    task.stage = approved ? "architecture" : "ideation";
  } else if (task.stage === "checkpoint_final") {
    log(task, task.stage, "ceo", approved ? "Shipped." : "Sent back for a redesign.");
    if (approved) {
      task.stage = "done";
      task.context.ceoRequests = [];
    } else {
      // Route all the way back through ideation, not just architecture: a
      // human rejecting at the final checkpoint after both agents already
      // signed off is usually asking for a direction change — and the
      // original ideaBrief stays in every later prompt unchanged unless
      // something rewrites it. Leaving it stale while only the
      // architecture spec moves on creates a standing contradiction
      // ("the brief says outdoor cyberpunk street, the implementation is
      // an indoor office") that a careful reviewer will correctly refuse
      // to approve forever, no matter how many times the code changes.
      // Re-running ideation updates the brief itself, and the CEO
      // re-approves it at checkpoint_idea before architecture/implementation
      // continue from a consistent set of documents.
      task.stage = "ideation";
      task.context.architectureSpec = undefined; // the old guide belongs to the old direction
      task.implementationAttempts = 0;
      task.reviewRejections = 0;
      task.architectureRounds = 0;
      task.autoRecoveries = 0;
    }
  }
  if (!approved && feedback) {
    task.context.reviewFeedback = [feedback];
    (task.context.ceoRequests ??= []).push(feedback);
    recordFeedback(task, "ceo", "ceo", feedback);
  }
  if (task.stage !== "done") task.alerts = [];
  return task;
}

/**
 * The lighter alternative to rejecting at the final checkpoint: the design
 * is fine, the result needs specific changes. Goes back to implementation
 * with the CEO's request, keeping the idea brief and architecture — unlike
 * a rejection, which reopens the whole direction through ideation.
 */
export function requestRevision(task: TaskRecord, feedback: string): TaskRecord {
  if (task.stage !== "checkpoint_final") {
    throw new Error(`Only a task waiting for final approval can be sent back for a revision (stage: ${task.stage}).`);
  }
  const request = feedback.trim() || "Revise the result: it doesn't meet the acceptance criteria yet.";
  task.implementationAttempts = 0;
  task.reviewRejections = 0;
  task.autoRecoveries = 0;
  task.context.reviewFeedback = [`CEO revision request (keep the architecture; change exactly this):\n${request}`];
  (task.context.ceoRequests ??= []).push(request);
  recordFeedback(task, "ceo", "ceo", request);
  log(task, task.stage, "ceo", `Revision requested: ${request}`);
  task.alerts = [];
  trace(task, "CEO", "revise", `Sent back to implementation for a revision: ${request}`);
  task.stage = "implementation";
  return task;
}

/**
 * Gives a "rejected" task a fresh implementation budget without redoing
 * ideation/architecture (a task rejected in the design discussion itself
 * goes back to architecture instead). Keeps whatever reviewFeedback is already on the
 * task — usually the last reviewer's actual, specific comments, which is
 * exactly what the engineer needs on the next attempt. Pass clearFeedback
 * only when the old feedback is stale/misleading (e.g. it described a bug
 * in the orchestrator itself, since fixed, rather than in the work).
 */
export function retryFromRejected(task: TaskRecord, opts: { note?: string; clearFeedback?: boolean } = {}): TaskRecord {
  if (task.stage !== "rejected") {
    throw new Error(`Task is not rejected (stage: ${task.stage}) — nothing to retry.`);
  }
  task.implementationAttempts = 0;
  task.reviewRejections = 0;
  task.autoRecoveries = 0;
  if (opts.clearFeedback) {
    task.context.reviewFeedback = [];
  }
  task.alerts = [];
  // Rejected because the design discussion ran out of rounds: Gemini never
  // approved this guide, so it goes back to Claude with Gemini's last
  // objection and a fresh round count — not on to the engineer.
  const lastVerdict = [...task.history].reverse().find((h) => h.summary.startsWith("Verdict:"));
  if (lastVerdict?.stage === "architecture_review" && /^Verdict: reject/i.test(lastVerdict.summary)) {
    task.architectureRounds = 0;
    task.stage = "architecture";
    log(task, task.stage, "ceo", opts.note ?? "Retrying the design with a fresh round budget (the last guide was never approved).");
    return task;
  }
  task.stage = "implementation";
  log(task, task.stage, "ceo", opts.note ?? "Retrying implementation with a fresh budget.");
  return task;
}

/**
 * Reopens an already-shipped ("done") task for a further change, keeping
 * its full history (ideaBrief, architectureSpec, prior implementation) —
 * the CEO asking for more work on something already released, not a new
 * task starting from nothing. Routes through architecture (not straight to
 * implementation) for the same reason checkpoint_final rejections do: the
 * spec should actually reflect the new request, not just the code.
 */
export function amendShippedTask(task: TaskRecord, change: string): TaskRecord {
  if (task.stage !== "done") {
    throw new Error(`Task is not done (stage: ${task.stage}) — nothing to amend.`);
  }
  task.implementationAttempts = 0;
  task.reviewRejections = 0;
  task.architectureRounds = 0;
  task.autoRecoveries = 0;
  task.context.reviewFeedback = [change];
  task.context.ceoRequests = [change];
  task.stage = "architecture";
  task.alerts = [];
  recordFeedback(task, "ceo", "ceo", change); // the role's lessons are learnt from this, like any other CEO send-back
  log(task, task.stage, "ceo", `Amending shipped task: ${change}`);
  return task;
}
