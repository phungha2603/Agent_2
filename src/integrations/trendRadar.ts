import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../store/atomicWrite.js";
import { UserError } from "../orchestrator/scheduler.js";
import { childEnv } from "./video/env.js";
import { buildReport, formatReport, type TrendReport } from "./trendReport.js";

/**
 * The Trend Radar tool (a Python project of its own, outside this repo: see
 * its SPEC.md) as a dashboard tab. This side keeps the clock, runs the tool's
 * commands in order, carries its classification prompts to Gemini and hands
 * the answers back; every rule about feeds, topics and scores is the tool's.
 */

export interface TrendTopic {
  id: string;
  title: string;
  summary: string;
  category: string;
  keywords: string[];
  items: { source: string; url: string; title: string; publishedAt: string | null }[];
  sources: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  trend: "new" | "up" | "flat" | "down";
  audienceFit: number | null;
  audienceReason: string;
  sensitive: boolean;
  angles: string[];
  classified: boolean;
  score: number;
}

export interface TrendFeed {
  feedId: string;
  source: string;
  ok: boolean;
  itemCount: number;
  error: string | null;
  endedAt: string;
}

export type TrendStep = "collect" | "cluster" | "classify" | "apply";

export interface TrendRun {
  id: string;
  trigger: "timer" | "manual";
  startedAt: string;
  endedAt?: string;
  step?: TrendStep;
  ok?: boolean;
  error?: string;
  /** Batches the tool asked for and how many Gemini answered; `error` is why the rest were left unclassified. */
  classify?: { batches: number; answered: number; error?: string };
  topics?: number;
  newTopics?: number;
  /** Of `topics`, how many Gemini had classified; and the tool's feeds that worked in this run. Only set on a good run. */
  classifiedTopics?: number;
  feedsTotal?: number;
  feedsOk?: number;
}

export interface TrendRadarSnapshot {
  dir: string;
  model: string;
  /** False when no strong Gemini is configured: topics are shown unclassified. */
  gemini: boolean;
  intervalHours: number;
  nextRunAt: string | null;
  check: { ok: boolean; problems: string[]; checkedAt: string } | null;
  current: TrendRun | null;
  runs: TrendRun[];
  feeds: TrendFeed[];
  generatedAt: string | null;
  topics: TrendTopic[];
  report: TrendReport;
}

export interface TrendRadarDeps {
  dir: string;
  model: string;
  python?: string;
  /** 0 = no timer; runs are started by hand only. */
  intervalHours: number;
  /** Sends one classification prompt to Gemini. Absent, or throwing = the topics stay unclassified this round. */
  ask?: (prompt: string, signal: AbortSignal) => Promise<string>;
  youtubeApiKey?: string;
  dataDir?: string;
  now?: () => number;
}

const MAX_RUNS = 120;
/** The end-of-day report goes out at 23:30 Vietnam time, after the 18:00 slot has finished. */
const REPORT_AT_MS = (23 * 60 + 30) * 60_000;
const MAX_TOPICS = 200;
const VN_OFFSET_MS = 7 * 3_600_000;
const STEP_TIMEOUT_MS: Record<Exclude<TrendStep, "classify">, number> = { collect: 15 * 60_000, cluster: 5 * 60_000, apply: 5 * 60_000 };
const TRENDS = new Set(["new", "up", "flat", "down"]);

/** The next run time: every `intervalHours` counted from midnight in Vietnam (00:00, 06:00, 12:00, 18:00 for 6). */
export function nextSlot(nowMs: number, intervalHours: number): number {
  const step = intervalHours * 3_600_000;
  const local = nowMs + VN_OFFSET_MS;
  const midnight = Math.floor(local / 86_400_000) * 86_400_000;
  const next = midnight + (Math.floor((local - midnight) / step) + 1) * step;
  return Math.min(next, midnight + 86_400_000) - VN_OFFSET_MS;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const httpsUrl = (v: unknown) => {
  if (typeof v !== "string" || v.length > 2000) return "";
  try {
    return new URL(v).protocol === "https:" ? v : "";
  } catch {
    return "";
  }
};

/**
 * The tool's topics as the page may show them. The tool is written by agents
 * and its text comes from the open web, so nothing is passed through as found:
 * each field is typed and capped, and a link that is not https is dropped.
 */
export function sanitizeTopics(raw: unknown): TrendTopic[] {
  if (!Array.isArray(raw)) return [];
  const out: TrendTopic[] = [];
  for (const t of raw as Record<string, unknown>[]) {
    if (!t || typeof t !== "object") continue;
    const id = text(t.id, 40);
    const title = text(t.title, 200);
    if (!/^[A-Za-z0-9_-]+$/.test(id) || !title) continue;
    const items = (Array.isArray(t.items) ? (t.items as Record<string, unknown>[]) : [])
      .filter((i) => i && typeof i === "object")
      .map((i) => ({ source: text(i.source, 60), url: httpsUrl(i.url), title: text(i.title, 200), publishedAt: text(i.publishedAt, 30) || null }))
      .filter((i) => i.url && i.title)
      .slice(0, 20);
    const fit = typeof t.audienceFit === "number" && t.audienceFit >= 0 && t.audienceFit <= 3 ? t.audienceFit : null;
    const strings = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((s) => text(s, max)).filter(Boolean).slice(0, n) : []);
    out.push({
      id,
      title,
      summary: text(t.summary, 400),
      category: text(t.category, 40) || "khac",
      keywords: strings(t.keywords, 8, 60),
      items,
      sources: strings(t.sources, 20, 60),
      firstSeenAt: text(t.firstSeenAt, 30),
      lastSeenAt: text(t.lastSeenAt, 30),
      trend: TRENDS.has(t.trend as string) ? (t.trend as TrendTopic["trend"]) : "flat",
      audienceFit: fit,
      audienceReason: text(t.audienceReason, 200),
      sensitive: t.sensitive === true,
      angles: strings(t.angles, 3, 200),
      classified: t.classified === true,
      score: typeof t.score === "number" && Number.isFinite(t.score) ? Math.max(0, Math.min(100, t.score)) : 0,
    });
    if (out.length >= MAX_TOPICS) break;
  }
  return out.sort((a, b) => b.score - a.score);
}

/** What goes to the phone after a run: the highest-scoring topics seen for the first time, never a sensitive one. */
export function topicsToAnnounce(topics: TrendTopic[], max = 5): TrendTopic[] {
  return topics.filter((t) => t.trend === "new" && !t.sensitive).slice(0, max);
}

export class TrendRadarService extends EventEmitter {
  private readonly python: string;
  private readonly stateDir: string;
  private readonly now: () => number;
  private runs: TrendRun[] = [];
  private current: TrendRun | null = null;
  private abort: AbortController | null = null;
  private timer: NodeJS.Timeout | null = null;
  private reportTimer: NodeJS.Timeout | null = null;
  private nextRunAt: number | null = null;
  private feeds: TrendFeed[] = [];
  private topics: TrendTopic[] = [];
  private generatedAt: string | null = null;
  private lastCheck: TrendRadarSnapshot["check"] = null;
  private closed = false;

  constructor(private readonly deps: TrendRadarDeps) {
    super();
    this.python = deps.python ?? "python3";
    this.stateDir = deps.dataDir ?? path.resolve(process.cwd(), "data", "trendradar");
    this.now = deps.now ?? Date.now;
  }

  async init(): Promise<void> {
    try {
      this.runs = JSON.parse(await readFile(path.join(this.stateDir, "runs.json"), "utf8"));
    } catch {
      this.runs = [];
    }
    for (const r of this.runs) {
      if (!r.endedAt) Object.assign(r, { endedAt: this.iso(), ok: false, error: "Dashboard đã dừng khi lượt này đang chạy." });
    }
    await this.reload();
    void this.check();
    this.schedule();
    this.scheduleReport();
  }

  /** The report as the page, the script and Telegram show it. */
  report(days = 7): TrendReport {
    return buildReport(this.runs, this.now(), { intervalHours: this.deps.intervalHours, days, failingFeeds: this.feeds.filter((f) => !f.ok).map((f) => f.feedId) });
  }

  snapshot(): TrendRadarSnapshot {
    return {
      dir: this.deps.dir,
      model: this.deps.model,
      gemini: Boolean(this.deps.ask),
      intervalHours: this.deps.intervalHours,
      nextRunAt: this.nextRunAt ? new Date(this.nextRunAt).toISOString() : null,
      check: this.lastCheck,
      current: this.current,
      runs: this.runs.slice(0, 10),
      feeds: this.feeds,
      generatedAt: this.generatedAt,
      topics: this.topics,
      report: this.report(),
    };
  }

  /** The tool's own `check`: its configuration reads and its data folder is writable — no network. */
  async check(): Promise<TrendRadarSnapshot["check"]> {
    const r = await this.exec(["check"], 60_000);
    const parsed = r.json as { ok?: unknown; problems?: unknown } | undefined;
    const problems = Array.isArray(parsed?.problems) ? parsed!.problems.map((p) => text(p, 200)).filter(Boolean).slice(0, 20) : [];
    this.lastCheck = {
      ok: r.code === 0 && parsed?.ok === true,
      problems: parsed ? problems : [r.error ?? `Lệnh check thoát với mã ${r.code}.`],
      checkedAt: this.iso(),
    };
    this.emit("change");
    return this.lastCheck;
  }

  /** Starts a run and returns at once; the page follows it through `change` events. */
  startRun(trigger: TrendRun["trigger"] = "manual"): TrendRun {
    if (this.current) throw new UserError("Đang thu tin — chờ lượt này xong đã.");
    const run: TrendRun = { id: `run-${this.now()}`, trigger, startedAt: this.iso() };
    this.current = run;
    this.abort = new AbortController();
    this.emit("change");
    void this.finish(run, this.abort.signal);
    return run;
  }

  /** Resolves when the run that is in progress (if any) has ended. */
  async idle(): Promise<void> {
    while (this.current) await new Promise((r) => this.once("finished", r));
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.reportTimer) clearTimeout(this.reportTimer);
    this.timer = null;
    this.reportTimer = null;
    this.abort?.abort();
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  private schedule(): void {
    if (this.closed || !(this.deps.intervalHours > 0)) return;
    if (this.timer) clearTimeout(this.timer);
    this.nextRunAt = nextSlot(this.now(), this.deps.intervalHours);
    this.timer = setTimeout(() => {
      // A manual run still going at the hour takes this slot's place.
      if (!this.current) this.startRun("timer");
      this.schedule();
    }, Math.max(1000, this.nextRunAt - this.now()));
    this.timer.unref();
  }

  /** Once a day, 23:30 Vietnam time, only while the timer is on (a tab run by hand has nothing to measure). */
  private scheduleReport(): void {
    if (this.closed || !(this.deps.intervalHours > 0)) return;
    if (this.reportTimer) clearTimeout(this.reportTimer);
    const local = this.now() + VN_OFFSET_MS;
    const midnight = Math.floor(local / 86_400_000) * 86_400_000;
    const at = midnight + REPORT_AT_MS > local ? midnight + REPORT_AT_MS : midnight + 86_400_000 + REPORT_AT_MS;
    this.reportTimer = setTimeout(() => {
      this.emit("report", this.report(), formatReport(this.report()));
      this.scheduleReport();
    }, Math.max(1000, at - local));
    this.reportTimer.unref();
  }

  private async finish(run: TrendRun, signal: AbortSignal): Promise<void> {
    try {
      await this.pipeline(run, signal);
      run.ok = true;
    } catch (err) {
      run.ok = false;
      run.error = signal.aborted ? "Đã dừng." : (err as Error).message.slice(0, 400);
    }
    run.endedAt = this.iso();
    delete run.step;
    await this.reload().catch(() => undefined);
    run.topics = this.topics.length;
    run.newTopics = this.topics.filter((t) => t.trend === "new").length;
    if (run.ok) {
      run.classifiedTopics = this.topics.filter((t) => t.classified).length;
      run.feedsTotal = this.feeds.length;
      run.feedsOk = this.feeds.filter((f) => f.ok).length;
    }
    this.runs = [run, ...this.runs].slice(0, MAX_RUNS);
    this.current = null;
    this.abort = null;
    try {
      await mkdir(this.stateDir, { recursive: true });
      await writeFileAtomic(path.join(this.stateDir, "runs.json"), JSON.stringify(this.runs, null, 2));
    } catch (err) {
      console.warn(`Trend Radar: không ghi được lịch sử lượt chạy: ${(err as Error).message}`);
    }
    this.emit("change");
    this.emit("finished", run, run.ok ? topicsToAnnounce(this.topics) : []);
  }

  private async pipeline(run: TrendRun, signal: AbortSignal): Promise<void> {
    const step = async (name: Exclude<TrendStep, "classify">, args: string[]) => {
      run.step = name;
      this.emit("change");
      const r = await this.exec(args, STEP_TIMEOUT_MS[name], signal);
      if (r.code === 4) throw new Error("Công cụ đang có một lượt chạy khác giữ khoá (data/.lock).");
      if (r.code === 3) throw new Error("Mọi nguồn đều lỗi — xem tình trạng từng nguồn bên dưới.");
      if (r.code !== 0) throw new Error(`Lệnh ${name} thoát với mã ${r.code}${r.error ? `: ${r.error}` : ""}`);
    };
    await step("collect", ["collect"]);
    await step("cluster", ["cluster"]);

    run.step = "classify";
    this.emit("change");
    const responses = await this.classify(run, signal);
    try {
      await step("apply", responses.length ? ["apply", ...responses.flatMap((f) => ["--response", f])] : ["apply", "--skip"]);
    } finally {
      await Promise.all(responses.map((f) => rm(f, { force: true })));
    }
  }

  /** Asks Gemini each batch the tool prepared and returns the files holding its answers. A failure leaves the rest for the next run. */
  private async classify(run: TrendRun, signal: AbortSignal): Promise<string[]> {
    let batches: { batchId: string; prompt: string }[] = [];
    try {
      const req = JSON.parse(await readFile(path.join(this.deps.dir, "data", "classify-request.json"), "utf8"));
      batches = (Array.isArray(req?.batches) ? req.batches : [])
        .filter((b: Record<string, unknown>) => /^[A-Za-z0-9_-]{1,20}$/.test(String(b?.batchId)) && typeof b.prompt === "string" && b.prompt.length > 0)
        .slice(0, 5);
    } catch {
      return [];
    }
    run.classify = { batches: batches.length, answered: 0 };
    if (!batches.length) return [];
    if (!this.deps.ask) {
      run.classify.error = "Chưa cấu hình Gemini mạnh (GEMINI_MODEL_STRONG + agy).";
      return [];
    }
    const dir = path.join(this.stateDir, "responses");
    await mkdir(dir, { recursive: true });
    const files: string[] = [];
    for (const b of batches) {
      try {
        const answer = await this.deps.ask(b.prompt, signal);
        if (signal.aborted) throw new Error("Đã dừng.");
        const file = path.join(dir, `${run.id}-${b.batchId}.txt`);
        await writeFileAtomic(file, answer);
        files.push(file);
        run.classify.answered++;
        this.emit("change");
      } catch (err) {
        if (signal.aborted) throw err;
        // No waiting and no other model: what is left is classified by the next run.
        run.classify.error = (err as Error).message.slice(0, 300);
        break;
      }
    }
    return files;
  }

  /** Reads what the tool last wrote: the newest of topics.json and the draft, and each feed's latest result. */
  private async reload(): Promise<void> {
    const data = path.join(this.deps.dir, "data");
    const readJson = async (name: string): Promise<any> => {
      try {
        return JSON.parse(await readFile(path.join(data, name), "utf8"));
      } catch {
        return undefined;
      }
    };
    const [final, draft, runs] = await Promise.all([readJson("topics.json"), readJson("topics.draft.json"), readJson("runs.json")]);
    const stamp = (d: any) => (typeof d?.generatedAt === "string" ? d.generatedAt : "");
    const best = stamp(draft) > stamp(final) ? draft : (final ?? draft);
    this.topics = sanitizeTopics(best?.topics);
    this.generatedAt = stamp(best) || null;

    const list = (Array.isArray(runs) ? runs : []).filter((r) => r && typeof r === "object" && typeof r.feedId === "string" && typeof r.runId === "string");
    const latest = list.reduce((m: string, r: { runId: string }) => (r.runId > m ? r.runId : m), "");
    this.feeds = list
      .filter((r: { runId: string }) => r.runId === latest)
      .map((r: Record<string, unknown>) => ({
        feedId: text(r.feedId, 60),
        source: text(r.source, 60),
        ok: r.ok === true,
        itemCount: typeof r.itemCount === "number" ? r.itemCount : 0,
        error: text(r.error, 200) || null,
        endedAt: text(r.endedAt, 30),
      }))
      .sort((a: TrendFeed, b: TrendFeed) => a.feedId.localeCompare(b.feedId));
  }

  private exec(args: string[], timeoutMs: number, signal?: AbortSignal): Promise<{ code: number; json?: unknown; error?: string }> {
    return new Promise((resolve) => {
      execFile(
        this.python,
        ["-m", "trendradar", ...args],
        { cwd: this.deps.dir, timeout: timeoutMs, signal, maxBuffer: 4 * 1024 * 1024, env: childEnv({ YOUTUBE_API_KEY: this.deps.youtubeApiKey, PYTHONDONTWRITEBYTECODE: "1" }) },
        (err, stdout, stderr) => {
          const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : 1) : 0;
          let json: unknown;
          const last = String(stdout).trim().split("\n").pop() ?? "";
          try {
            json = last ? JSON.parse(last) : undefined;
          } catch {
            json = undefined;
          }
          // The key travels in the tool's environment; a URL echoed in an error must not carry it onto the page.
          const key = this.deps.youtubeApiKey;
          const clean = (t?: string) => (key && t ? t.split(key).join("***") : t);
          const tail = clean(String(stderr).trim().split("\n").pop()?.slice(0, 300));
          resolve({ code, json, error: code === 0 ? undefined : tail || clean((err as Error | null)?.message.slice(0, 300)) });
        },
      );
    });
  }
}
