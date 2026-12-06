import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildReport, formatReport } from "../src/integrations/trendReport.js";
import { nextSlot, sanitizeTopics, topicsToAnnounce, TrendRadarService, type TrendRun, type TrendTopic } from "../src/integrations/trendRadar.js";

const topic = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Chủ đề ${id}`,
  summary: "",
  category: "khac",
  keywords: ["a"],
  items: [{ source: "vnexpress", url: `https://vnexpress.net/${id}.html`, title: `Tin ${id}`, publishedAt: "2026-12-04T05:00:00Z" }],
  sources: ["vnexpress"],
  firstSeenAt: "2026-12-04T05:00:00Z",
  lastSeenAt: "2026-12-04T05:00:00Z",
  trend: "new",
  audienceFit: null,
  audienceReason: "",
  sensitive: false,
  angles: [],
  classified: false,
  score: 40,
  ...over,
});

/**
 * A stand-in for the Trend Radar tool: `python -m trendradar <command>` copies
 * files the test prepared into data/, and logs every call it got.
 */
function fakeTool(files: Record<string, unknown>, opts: { collectExit?: number } = {}): { dir: string; python: string; calls: () => string[] } {
  const dir = mkdtempSync(path.join(tmpdir(), "fake-trends-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), JSON.stringify(content));
  const python = path.join(dir, "python");
  writeFileSync(
    python,
    `#!/bin/bash
mkdir -p data
echo "$*" >> calls.log
case "$3" in
  check) echo '{"ok": true, "feeds": 2, "problems": []}' ;;
  collect)
    if [ "${opts.collectExit ?? 0}" != "0" ]; then echo "mọi nguồn lỗi" >&2; exit ${opts.collectExit ?? 0}; fi
    cp runs.fixture.json data/runs.json; echo '{"runId": "20261204T060000Z"}' ;;
  cluster) cp draft.fixture.json data/topics.draft.json; [ -f request.fixture.json ] && cp request.fixture.json data/classify-request.json; echo '{"topics": 3}' ;;
  apply)
    if [ "$4" = "--skip" ]; then cp draft.fixture.json data/topics.json; else cat "$5" > data/answer-seen.txt; cp final.fixture.json data/topics.json; fi
    echo '{"classified": 2}' ;;
  *) exit 2 ;;
esac
`,
  );
  chmodSync(python, 0o755);
  return { dir, python, calls: () => (existsSync(path.join(dir, "calls.log")) ? readFileSync(path.join(dir, "calls.log"), "utf8").trim().split("\n") : []) };
}

const RUNS = [
  { runId: "20261204T000000Z", feedId: "old-feed", source: "x", ok: true, itemCount: 1, error: null, endedAt: "2026-12-04T00:00:09Z" },
  { runId: "20261204T060000Z", feedId: "vnexpress-moi", source: "vnexpress", ok: true, itemCount: 8, error: null, endedAt: "2026-12-04T06:00:03Z" },
  { runId: "20261204T060000Z", feedId: "znews-xa-hoi", source: "znews", ok: false, itemCount: 0, error: "HTTP 403", endedAt: "2026-12-04T06:00:05Z" },
];
const REQUEST = { schemaVersion: 1, runId: "20261204T060000Z", batches: [{ batchId: "b1", topicIds: ["t1", "t2"], prompt: "PROMPT-1" }, { batchId: "b2", topicIds: ["t3"], prompt: "PROMPT-2" }] };
const DRAFT = { schemaVersion: 1, runId: "20261204T060000Z", generatedAt: "2026-12-04T06:01:00Z", topics: [topic("t1"), topic("t2"), topic("t3")] };
const FINAL = {
  schemaVersion: 1,
  runId: "20261204T060000Z",
  generatedAt: "2026-12-04T06:03:00Z",
  topics: [
    topic("t1", { classified: true, audienceFit: 3, category: "cong-nghe", score: 82, summary: "Tóm tắt." }),
    topic("t2", { classified: true, audienceFit: 1, sensitive: true, score: 90 }),
    topic("t3", { score: 30, trend: "flat" }),
  ],
};

async function runOnce(svc: TrendRadarService): Promise<{ run: TrendRun; fresh: TrendTopic[] }> {
  const done = new Promise<{ run: TrendRun; fresh: TrendTopic[] }>((resolve) => svc.once("finished", (run, fresh) => resolve({ run, fresh })));
  svc.startRun("manual");
  return done;
}

describe("nextSlot", () => {
  it("runs at 00:00, 06:00, 12:00 and 18:00 Vietnam time for a 6-hour interval", () => {
    const at = (iso: string) => new Date(nextSlot(Date.parse(iso), 6)).toISOString();
    expect(at("2026-12-04T00:30:00Z")).toBe("2026-12-04T05:00:00.000Z"); // 07:30 VN -> 12:00 VN
    expect(at("2026-12-04T05:00:00Z")).toBe("2026-12-04T11:00:00.000Z"); // exactly 12:00 VN -> 18:00 VN
    expect(at("2026-12-04T16:59:59Z")).toBe("2026-12-04T17:00:00.000Z"); // 23:59 VN -> midnight VN
  });
});

describe("sanitizeTopics", () => {
  it("keeps only typed fields, drops links that are not https and sorts by score", () => {
    const out = sanitizeTopics([
      topic("a", { score: 10 }),
      topic("b", { score: 999, audienceFit: 7, trend: "sideways", items: [{ source: "x", url: "javascript:alert(1)", title: "x" }, { source: "y", url: "http://y.vn/1", title: "y" }], angles: ["1", "2", "3", "4"], extra: "<script>" }),
      { id: "../etc", title: "bad id" },
      { id: "c" },
      "not an object",
    ]);
    expect(out.map((t) => t.id)).toEqual(["b", "a"]);
    expect(out[0]).toMatchObject({ score: 100, audienceFit: null, trend: "flat", items: [] });
    expect(out[0].angles).toHaveLength(3);
    expect(out[0]).not.toHaveProperty("extra");
    expect(sanitizeTopics({ topics: [] })).toEqual([]);
  });

  it("announces the top new topics and never a sensitive one", () => {
    const topics = sanitizeTopics(FINAL.topics);
    expect(topicsToAnnounce(topics).map((t) => t.id)).toEqual(["t1"]);
  });
});

describe("TrendRadarService", () => {
  it("collects, clusters, carries each batch to Gemini and hands the answers to apply", async () => {
    const tool = fakeTool({ "runs.fixture.json": RUNS, "draft.fixture.json": DRAFT, "request.fixture.json": REQUEST, "final.fixture.json": FINAL });
    const data = mkdtempSync(path.join(tmpdir(), "trends-data-"));
    const asked: string[] = [];
    const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", intervalHours: 0, dataDir: data, ask: async (p) => (asked.push(p), `ANSWER for ${p}`) });
    await svc.init();
    const { run, fresh } = await runOnce(svc);

    expect(run).toMatchObject({ ok: true, classify: { batches: 2, answered: 2 }, topics: 3, feedsTotal: 2, feedsOk: 1 });
    expect(run.classifiedTopics).toBeTypeOf("number");
    expect(asked).toEqual(["PROMPT-1", "PROMPT-2"]);
    const apply = tool.calls().find((c) => c.includes(" apply "))!;
    expect(apply.match(/--response/g)).toHaveLength(2);
    expect(readFileSync(path.join(tool.dir, "data", "answer-seen.txt"), "utf8")).toBe("ANSWER for PROMPT-1");
    // The answer files are the dashboard's own scratch: gone once the tool has read them.
    expect(readdirSync(path.join(data, "responses"))).toEqual([]);

    const snap = svc.snapshot();
    expect(snap.topics.map((t) => t.id)).toEqual(["t2", "t1", "t3"]);
    expect(snap.generatedAt).toBe("2026-12-04T06:03:00Z");
    expect(snap.feeds.map((f) => [f.feedId, f.ok])).toEqual([["vnexpress-moi", true], ["znews-xa-hoi", false]]);
    expect(snap.nextRunAt).toBeNull();
    expect(fresh.map((t) => t.id)).toEqual(["t1"]);
    expect(JSON.parse(readFileSync(path.join(data, "runs.json"), "utf8"))).toHaveLength(1);
    svc.close();
  });

  it("leaves the rest unclassified when Gemini fails, without failing the run", async () => {
    const tool = fakeTool({ "runs.fixture.json": RUNS, "draft.fixture.json": DRAFT, "request.fixture.json": REQUEST, "final.fixture.json": FINAL });
    let n = 0;
    const svc = new TrendRadarService({
      dir: tool.dir, python: tool.python, model: "gemini-x", intervalHours: 0, dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")),
      ask: async () => {
        if (++n === 2) throw new Error("Antigravity (agy) đã hết hạn mức");
        return "[]";
      },
    });
    const { run } = await runOnce(svc);
    expect(run.ok).toBe(true);
    expect(run.classify).toMatchObject({ batches: 2, answered: 1, error: "Antigravity (agy) đã hết hạn mức" });
    expect(tool.calls().find((c) => c.includes(" apply "))!.match(/--response/g)).toHaveLength(1);
    svc.close();
  });

  it("applies with --skip when no Gemini is configured, and shows the draft", async () => {
    const tool = fakeTool({ "runs.fixture.json": RUNS, "draft.fixture.json": DRAFT, "request.fixture.json": REQUEST });
    const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", intervalHours: 0, dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")) });
    const { run } = await runOnce(svc);
    expect(run.ok).toBe(true);
    expect(tool.calls().some((c) => c.endsWith("apply --skip"))).toBe(true);
    expect(svc.snapshot().topics).toHaveLength(3);
    expect(svc.snapshot().gemini).toBe(false);
    svc.close();
  });

  it("reports a run where every feed failed, refuses a second run while one is going, and keeps the clock", async () => {
    const tool = fakeTool({ "draft.fixture.json": DRAFT }, { collectExit: 3 });
    const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", intervalHours: 6, dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")), now: () => Date.parse("2026-12-04T00:30:00Z") });
    await svc.init();
    expect(svc.snapshot().nextRunAt).toBe("2026-12-04T05:00:00.000Z");
    const done = new Promise<TrendRun>((resolve) => svc.once("finished", resolve));
    svc.startRun("manual");
    expect(() => svc.startRun("manual")).toThrow(/Đang thu tin/);
    const run = await done;
    expect(run.ok).toBe(false);
    expect(run.error).toMatch(/Mọi nguồn đều lỗi/);
    expect(tool.calls().some((c) => c.includes(" cluster"))).toBe(false);
    svc.close();
  });
});

describe("buildReport", () => {
  const run = (startedAt: string, over: Partial<TrendRun> = {}): TrendRun => ({
    id: `run-${startedAt}`,
    trigger: "timer",
    startedAt,
    endedAt: startedAt,
    ok: true,
    topics: 200,
    newTopics: 20,
    classifiedTopics: 100,
    feedsTotal: 26,
    feedsOk: 26,
    classify: { batches: 3, answered: 3 },
    ...over,
  });
  // 2026-12-06 11:00 UTC = 18:00 Vietnam: the 00:00, 06:00, 12:00 and 18:00 slots have all come.
  const now = Date.parse("2026-12-06T11:05:00Z");

  it("counts runs, agy batches, source failures and missed timer slots per Vietnam day", () => {
    const runs = [
      run("2026-12-05T17:00:30Z"), // 00:00 on the 6th, Vietnam
      run("2026-12-05T23:00:30Z", { classifiedTopics: 80, feedsOk: 24, classify: { batches: 3, answered: 2 } }), // 06:00
      run("2026-12-06T05:00:30Z", { ok: false, error: "Mọi nguồn đều lỗi", topics: undefined }), // 12:00 — failed
    ];
    const rep = buildReport(runs, now, { intervalHours: 6, days: 3, failingFeeds: ["znews-xa-hoi"] });
    expect(rep.days).toHaveLength(1); // days before the first recorded run are dropped
    expect(rep.days[0]).toMatchObject({
      date: "2026-12-06",
      runs: 3,
      failedRuns: 1,
      expected: 4,
      missed: 1, // the 18:00 slot has not run yet
      topics: 200,
      classifiedShare: 0.4,
      agyAsked: 9,
      agyAnswered: 8,
      feedChecks: 52,
      feedFailures: 2,
    });
    expect(rep.warnings.join("\n")).toMatch(/Lượt thu gần nhất lỗi/);
    expect(rep.warnings.join("\n")).toMatch(/1 nguồn đang lỗi: znews-xa-hoi/);
    expect(rep.warnings.join("\n")).toMatch(/Mới 40% chủ đề/);
  });

  it("does not call slots before the first timer run missed, and flags a silent dashboard", () => {
    const manual = run("2026-12-06T03:00:00Z", { trigger: "manual" });
    const first = buildReport([manual], now, { intervalHours: 6 });
    expect(first.days[0].expected).toBeNull(); // the timer has never fired: nothing to miss

    const late = Date.parse("2026-12-06T23:00:00Z");
    const stale = buildReport([run("2026-12-06T03:00:00Z")], late, { intervalHours: 6 });
    expect(stale.warnings.join("\n")).toMatch(/Đã hơn 12 giờ chưa có lượt thu nào/);
  });

  it("prints one line per day and the warnings", () => {
    const text = formatReport(buildReport([run("2026-12-06T05:00:30Z", { classifiedTopics: 180 })], now, { intervalHours: 6, failingFeeds: ["a"] }));
    expect(text).toContain("06/12 · 1 lượt");
    expect(text).toContain("200 chủ đề (20 mới)");
    expect(text).toContain("phân loại 90%");
    expect(text).toContain("agy 3/3 lô");
    expect(text).toContain("Cảnh báo: 1 nguồn đang lỗi: a");
  });
});

describe("daily report", () => {
  it("is emitted at 23:30 Vietnam time while the timer is on, with the text Telegram gets", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.parse("2026-12-06T10:00:00Z")); // 17:00 Vietnam
      const tool = fakeTool({ "draft.fixture.json": DRAFT });
      const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", intervalHours: 6, dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")) });
      const got: string[] = [];
      svc.on("report", (_report, body: string) => got.push(body));
      await svc.init();
      await vi.advanceTimersByTimeAsync(6 * 3_600_000); // 23:00 — not yet
      expect(got).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(31 * 60_000); // 23:31
      expect(got).toHaveLength(1);
      expect(got[0]).toContain("06/12");
      svc.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
