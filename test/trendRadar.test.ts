import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildReport, formatReport, formatTelegramReport } from "../src/integrations/trendReport.js";
import { lastSlot } from "../src/integrations/trendSlots.js";
import { catchUpAt, nextSlot, parseSlots, sanitizeTopics, topicsToAnnounce, TrendRadarService, type TrendRun, type TrendTopic } from "../src/integrations/trendRadar.js";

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

const SLOTS = parseSlots("09:00,21:00");
const vn = (hhmm: string, day = "2026-12-06") => Date.parse(`${day}T${hhmm}:00+07:00`);

describe("timer slots", () => {
  it("reads 09:00,21:00, an empty value as the default, off as no timer, and refuses a typo", () => {
    expect(SLOTS).toEqual([540, 1260]);
    expect(parseSlots(undefined)).toEqual([540, 1260]);
    expect(parseSlots("21:00, 9:00 ,09:00")).toEqual([540, 1260]);
    expect(parseSlots("off")).toEqual([]);
    expect(() => parseSlots("9h,21h")).toThrow(/TRENDRADAR_SLOTS/);
    expect(() => parseSlots("25:00")).toThrow(/TRENDRADAR_SLOTS/);
  });

  it("finds the next and the latest slot in Vietnam time, across midnight", () => {
    const iso = (ms: number | null) => new Date(ms!).toISOString();
    expect(iso(nextSlot(vn("07:30"), SLOTS))).toBe(iso(vn("09:00")));
    expect(iso(nextSlot(vn("09:00"), SLOTS))).toBe(iso(vn("21:00"))); // exactly at a slot -> the one after
    expect(iso(nextSlot(vn("23:59"), SLOTS))).toBe(iso(vn("09:00", "2026-12-07")));
    expect(iso(lastSlot(vn("08:30"), SLOTS))).toBe(iso(vn("21:00", "2026-12-05")));
    expect(iso(lastSlot(vn("09:00"), SLOTS))).toBe(iso(vn("09:00")));
    expect(nextSlot(vn("09:00"), [])).toBeNull();
  });
});

describe("catchUpAt", () => {
  const good = (at: number, over: Partial<TrendRun> = {}): TrendRun => ({ id: `r${at}`, trigger: "timer", startedAt: new Date(at).toISOString(), endedAt: new Date(at + 240_000).toISOString(), ok: true, ...over });
  const boot = (hhmm: string) => vn(hhmm);

  it("opening the app in the morning after a closed evening runs the missed slot two minutes later", () => {
    expect(catchUpAt(vn("08:30"), SLOTS, [good(vn("12:00", "2026-12-04"))], boot("08:30"))).toBe(vn("08:32")); // last good run two days ago
  });

  it("owes nothing when a good run already sits within three hours before the slot", () => {
    expect(catchUpAt(vn("08:30"), SLOTS, [good(vn("20:00", "2026-12-05"))], boot("08:30"))).toBeNull(); // yesterday's 21:00 slot
    expect(catchUpAt(vn("09:05"), SLOTS, [good(vn("08:30"), { trigger: "manual" })], boot("08:30"))).toBeNull(); // by hand counts
    expect(catchUpAt(vn("14:00"), SLOTS, [good(vn("09:05"))], boot("14:00"))).toBeNull(); // stop-and-start in the afternoon starts nothing
  });

  it("runs a slot right when it comes, and late (after the grace) when the app opened after it", () => {
    const yesterday = good(vn("21:05", "2026-12-05"));
    expect(catchUpAt(vn("09:00"), SLOTS, [yesterday], boot("08:00"))).toBe(vn("09:00"));
    expect(catchUpAt(vn("09:20"), SLOTS, [yesterday], boot("09:20"))).toBe(vn("09:22"));
  });

  it("retries a failed attempt ten minutes later, at most three times, and ignores a run cut short by a stop", () => {
    const failed = (at: number, error = "Mọi nguồn đều lỗi") => good(at, { ok: false, error });
    const slot = vn("09:00");
    expect(catchUpAt(vn("09:08"), SLOTS, [failed(slot)], boot("08:00"))).toBe(slot + 240_000 + 600_000);
    expect(catchUpAt(vn("09:08"), SLOTS, [failed(slot, "Đã dừng.")], boot("08:00"))).toBe(slot);
    expect(catchUpAt(vn("11:00"), SLOTS, [failed(slot + 1_800_000), failed(slot + 900_000), failed(slot)], boot("08:00"))).toBeNull();
    expect(catchUpAt(vn("11:00"), [], [], boot("08:00"))).toBeNull();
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

  it("keeps the newspaper name of a Google News item and adds none to the others", () => {
    const gn = "https://news.google.com/rss/articles/CBMi?oc=5";
    const [t] = sanitizeTopics([topic("p", { items: [{ source: "google_news", url: gn, title: "Bài", publishedAt: null, publisher: " Báo Tuổi Trẻ " }, { source: "vnexpress", url: "https://vnexpress.net/a.html", title: "Tin", publisher: 5 }] })]);
    expect(t.items[0]).toEqual({ source: "google_news", url: gn, title: "Bài", publishedAt: null, publisher: "Báo Tuổi Trẻ" });
    expect(t.items[1]).not.toHaveProperty("publisher");
  });

  it("keeps a well-formed scoreParts and drops a malformed one", () => {
    const parts = { recency: 34.4349, breadth: 25, velocity: 15, audience: 25, penalty: 0.7 };
    const [good, bad, none] = sanitizeTopics([topic("g", { scoreParts: parts, score: 3 }), topic("b", { scoreParts: { ...parts, penalty: "x" }, score: 2 }), topic("n", { score: 1 })]);
    expect(good.scoreParts).toEqual({ ...parts, recency: 34.43 });
    expect(bad).not.toHaveProperty("scoreParts");
    expect(none).not.toHaveProperty("scoreParts");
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
    const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", slots: [], dataDir: data, ask: async (p) => (asked.push(p), `ANSWER for ${p}`) });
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
      dir: tool.dir, python: tool.python, model: "gemini-x", slots: [], dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")),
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
    const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", slots: [], dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")) });
    const { run } = await runOnce(svc);
    expect(run.ok).toBe(true);
    expect(tool.calls().some((c) => c.endsWith("apply --skip"))).toBe(true);
    expect(svc.snapshot().topics).toHaveLength(3);
    expect(svc.snapshot().gemini).toBe(false);
    svc.close();
  });

  it("reports a run where every feed failed, refuses a second run while one is going, and keeps the clock", async () => {
    const tool = fakeTool({ "draft.fixture.json": DRAFT }, { collectExit: 3 });
    const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", slots: [540, 1260], dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")), now: () => Date.parse("2026-12-04T00:30:00Z") });
    await svc.init();
    expect(svc.snapshot().nextRunAt).toBe("2026-12-04T00:32:00.000Z"); // opened after the 21:00 slot: catches it up after the 2-minute grace
    expect(svc.snapshot().slots).toEqual(["09:00", "21:00"]);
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

describe("TrendRadarService timer", () => {
  it("catches up a missed slot after the boot grace, once, and a restart in the afternoon starts nothing", async () => {
    const tool = fakeTool({ "runs.fixture.json": RUNS, "draft.fixture.json": DRAFT, "final.fixture.json": FINAL });
    const data = mkdtempSync(path.join(tmpdir(), "trends-data-"));
    let t = vn("08:30");
    const make = () => new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", slots: SLOTS, dataDir: data, now: () => t });

    const svc = make();
    await svc.init();
    t = vn("08:31");
    svc.tick();
    expect(svc.snapshot().current).toBeNull(); // still inside the grace
    t = vn("08:32");
    const done = new Promise<TrendRun>((resolve) => svc.once("finished", resolve));
    svc.tick();
    expect(svc.snapshot().current).toMatchObject({ trigger: "timer" });
    expect((await done).ok).toBe(true);
    svc.tick();
    expect(svc.snapshot().current).toBeNull(); // covered now
    svc.close();

    t = vn("14:00"); // closed and opened again
    const again = make();
    await again.init();
    t = vn("14:05");
    again.tick();
    expect(again.snapshot().current).toBeNull();
    expect(again.snapshot().nextRunAt).toBe(new Date(vn("21:00")).toISOString());
    again.close();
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
  // 2026-12-06 11:05 UTC = 18:05 Vietnam: only the 09:00 slot has come.
  const now = Date.parse("2026-12-06T11:05:00Z");

  it("counts runs, agy batches, source failures and missed timer slots per Vietnam day", () => {
    const runs = [
      run("2026-12-06T08:00:00Z", { ok: false, error: "Mọi nguồn đều lỗi", topics: undefined }), // 15:00, failed (newest first)
      run("2026-12-06T02:00:30Z", { classifiedTopics: 80, feedsOk: 24, classify: { batches: 3, answered: 2 } }), // 09:00
      run("2026-12-05T14:00:30Z"), // 21:00 on the 5th
    ];
    const rep = buildReport(runs, now, { slots: SLOTS, days: 3, failingFeeds: ["znews-xa-hoi"] });
    expect(rep.slots).toEqual(["09:00", "21:00"]);
    expect(rep.days.map((d) => d.date)).toEqual(["2026-12-05", "2026-12-06"]);
    expect(rep.days[1]).toMatchObject({
      runs: 2,
      failedRuns: 1,
      expected: 1,
      missed: 0,
      topics: 200,
      classifiedShare: 0.4,
      agyAsked: 6,
      agyAnswered: 5,
      feedChecks: 26,
      feedFailures: 2,
    });
    expect(rep.warnings.join("\n")).toMatch(/Lượt thu gần nhất lỗi/);
    expect(rep.warnings.join("\n")).toMatch(/1 nguồn đang lỗi: znews-xa-hoi/);
    expect(rep.warnings.join("\n")).toMatch(/Mới 40% chủ đề/);
  });

  it("counts a slot with no good run as missed", () => {
    const late = Date.parse("2026-12-06T14:40:00Z"); // 21:40: both slots have come
    const rep = buildReport([run("2026-12-06T02:00:30Z"), run("2026-12-05T14:00:30Z")], late, { slots: SLOTS, days: 1 });
    expect(rep.days[0]).toMatchObject({ expected: 2, missed: 1 });
    expect(rep.warnings.join("\n")).toMatch(/Lỡ 1 mốc/);
  });

  it("does not call slots before the first timer run missed, and flags a silent dashboard", () => {
    const manual = run("2026-12-06T03:00:00Z", { trigger: "manual" });
    const first = buildReport([manual], now, { slots: SLOTS });
    expect(first.days[0].expected).toBeNull(); // the timer has never fired: nothing to miss

    const overnight = Date.parse("2026-12-06T23:00:00Z"); // 06:00 next day, 20 hours on: the app was simply closed overnight
    expect(buildReport([run("2026-12-06T03:00:00Z")], overnight, { slots: SLOTS }).warnings.join("\n")).not.toMatch(/Đã hơn/);
    const days = Date.parse("2026-12-07T04:00:00Z"); // 25 hours on
    const stale = buildReport([run("2026-12-06T03:00:00Z")], days, { slots: SLOTS });
    expect(stale.warnings.join("\n")).toMatch(/Đã hơn 24 giờ chưa có lượt thu nào/);
  });

  it("counts missed slots one by one: two runs by hand in the morning do not cover 21:00", () => {
    const late = Date.parse("2026-12-06T14:40:00Z"); // 21:40
    const runs = [run("2026-12-06T03:00:00Z", { trigger: "manual" }), run("2026-12-06T01:30:00Z", { trigger: "manual" }), run("2026-12-05T14:00:30Z")];
    expect(buildReport(runs, late, { slots: SLOTS, days: 1 }).days[0]).toMatchObject({ expected: 2, missed: 1 });
  });

  it("does not count a run the CEO stopped as a failure", () => {
    const stopped = run("2026-12-06T08:00:00Z", { ok: false, error: "Đã dừng.", userStopped: true, topics: undefined });
    const rep = buildReport([stopped, run("2026-12-06T02:00:30Z")], now, { slots: SLOTS, days: 1 });
    expect(rep.days[0].failedRuns).toBe(0);
    expect(rep.warnings.join("\n")).not.toMatch(/Lượt thu gần nhất lỗi/);
  });

  it("fits the Telegram text in 580 characters with today's line and every warning, even after a long error", () => {
    const runs = [run("2026-12-06T08:00:00Z", { ok: false, error: "x".repeat(400), topics: undefined })];
    for (let d = 0; d < 7; d++) runs.push(run(`2026-12-0${6 - d > 0 ? 6 - d : 1}T02:00:30Z`.replace(/2026-12-0(\d)/, (_m, n) => `2026-12-0${n}`)));
    const rep = buildReport(runs, now, { slots: SLOTS, days: 7, failingFeeds: ["a", "b", "c"] });
    const text = formatTelegramReport(rep);
    expect(text.length).toBeLessThanOrEqual(580);
    expect(text).toContain("06/12");
    expect(text).toMatch(/Cảnh báo: Lượt thu gần nhất lỗi/);
    expect(text).toMatch(/3 nguồn đang lỗi/);
    expect(text.indexOf("05/12")).toBeLessThan(text.indexOf("06/12")); // earlier days above today
  });

  it("prints one line per day and the warnings", () => {
    const text = formatReport(buildReport([run("2026-12-06T05:00:30Z", { classifiedTopics: 180 })], now, { slots: SLOTS, failingFeeds: ["a"] }));
    expect(text).toContain("06/12 · 1 lượt");
    expect(text).toContain("200 chủ đề (20 mới)");
    expect(text).toContain("phân loại 90%");
    expect(text).toContain("agy 3/3 lô");
    expect(text).toContain("Cảnh báo: 1 nguồn đang lỗi: a");
  });
});

describe("stopping a run", () => {
  it("stops the run in progress without calling it a failure, and the timer does not start it again", async () => {
    const tool = fakeTool({ "runs.fixture.json": RUNS, "draft.fixture.json": DRAFT, "request.fixture.json": REQUEST, "final.fixture.json": FINAL });
    const t = vn("09:05");
    const svc = new TrendRadarService({
      dir: tool.dir, python: tool.python, model: "gemini-x", slots: SLOTS, dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")), now: () => t,
      ask: (_p, signal) => new Promise((_res, rej) => signal.addEventListener("abort", () => rej(new Error("aborted")))),
    });
    expect(() => svc.stopRun()).toThrow(/Không có lượt thu nào/);
    const done = new Promise<TrendRun>((resolve) => svc.once("finished", resolve));
    svc.startRun("manual");
    while (svc.snapshot().current?.step !== "classify") await new Promise((r) => setTimeout(r, 20));
    expect(svc.stopRun()).toEqual({ stopped: true });
    const run = await done;
    expect(run).toMatchObject({ ok: false, error: "Đã dừng.", userStopped: true });
    expect(svc.attentionCount()).toBe(1); // only the failing source of the fixture, not the stop
    // A run stopped for the 09:00 slot owes nothing more for it.
    expect(catchUpAt(vn("09:30"), SLOTS, [run], vn("09:00"))).toBeNull();
    svc.close();
  });
});

describe("daily report", () => {
  it("is emitted 30 minutes after the last slot (21:30) while the timer is on, with the text Telegram gets", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.parse("2026-12-06T10:00:00Z")); // 17:00 Vietnam
      const tool = fakeTool({ "runs.fixture.json": RUNS, "draft.fixture.json": DRAFT, "final.fixture.json": FINAL });
      const svc = new TrendRadarService({ dir: tool.dir, python: tool.python, model: "gemini-x", slots: [540, 1260], dataDir: mkdtempSync(path.join(tmpdir(), "trends-data-")) });
      const got: string[] = [];
      svc.on("report", (_report, body: string) => got.push(body));
      await svc.init();
      await vi.advanceTimersByTimeAsync(3.5 * 3_600_000); // 20:30 — not yet
      expect(got).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(61 * 60_000); // 21:31
      // The 21:00 run may still be going; the report waits for it.
      for (let i = 0; i < 5 && !got.length; i++) {
        await svc.idle();
        await vi.advanceTimersByTimeAsync(60_000);
      }
      expect(got).toHaveLength(1);
      expect(got[0]).toContain("06/12");
      expect(got[0].length).toBeLessThanOrEqual(580);
      svc.close();
    } finally {
      vi.useRealTimers();
    }
  });
});
