import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FbPredictService, sanitizeBacktest, sanitizeLedger, sanitizePredictions, type FbRun } from "../src/integrations/fbPredict.js";

const side = (name: string, over: Record<string, unknown> = {}) => ({ side: name, win: 0.5, halfWin: 0, push: 0, halfLoss: 0, loss: 0.5, fair: 2, ...over });
const cellOf = (a: string, b: string, over: Record<string, unknown> = {}) => ({ status: "ok", evidence: "baseline", expected: 0.4, mainLine: -0.5, lines: [{ line: -0.5, sides: [side(a), side(b)] }], market: null, quotes: [], ...over });
const match = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  league: "E0",
  date: "2026-12-05",
  kickoffUtc: "2026-12-05T15:00:00Z",
  home: "Aston Villa",
  away: "Crystal Palace",
  warnings: [],
  markets: {
    ah: { ht: cellOf("home", "away"), ft: cellOf("home", "away", { evidence: "market", market: { source: "Avg", line: -0.5, prices: { home: 1.8, away: 2.05 }, margin: 0.04, sides: [side("home", { ev: -0.1 }), side("away", { ev: 0.025 })], pick: null } }) },
    ou_goals: { ht: cellOf("over", "under"), ft: cellOf("over", "under") },
    ou_corners: { ht: { status: "unavailable", evidence: "derived", expected: null, mainLine: null, lines: [], market: null, quotes: [], reason: "no_data" }, ft: cellOf("over", "under") },
  },
  ...over,
});
const PREDICTIONS = { schemaVersion: 1, generatedAt: "2026-12-04T08:00:12Z", today: "2026-12-04", dataThrough: { E0: "2026-12-03", D1: "2026-11-29", I1: null }, minEdge: 0.03, matches: [match("e0-20261205-aston-villa-crystal-palace")] };
const BACKTEST = {
  schemaVersion: 1,
  generatedAt: "2026-12-04T08:00:12Z",
  evalSeasons: ["1920", "2526"],
  testSeasons: ["2526"],
  ablation: false,
  cells: [
    { league: "E0", market: "ah", period: "ft", evidence: "market", n: 2660, pmfLogLoss: { model: 1.942, baseline0: 2.0573, baseline1: 1.9471 }, vsMarket: { n: 2659, model: 0.7013, market: 0.6931, margin: 0.0393, noSkill: -0.0378 }, economics: { minEdge: 0.03, bets: 1669, roi: -0.0007, roiLow: -0.0421, roiHigh: 0.0436 }, calibration: { ece: 0.0119, bins: [] }, mechanisms: [{ name: "shots_blend", on: true, gain: null }], verdict: "better_than_baseline1" },
    { league: "E0", market: "ou_corners", period: "ht", evidence: "derived", n: 0, pmfLogLoss: null, vsMarket: null, economics: null, calibration: null, mechanisms: [], verdict: "unverified" },
    { league: "SP1", market: "ah", period: "ft", n: 1 },
  ],
};

/**
 * A stand-in for the tool: `py -m maxwell <command>` copies prepared files into
 * data/ and logs every call. `odds-add` turns the quotes file it was given
 * into a ledger, or rejects it when REJECT is set.
 */
function fakeTool(opts: { ready?: boolean; predictExit?: number; reject?: string; failed?: boolean; api?: boolean; apiExit?: number } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "fake-fb-"));
  mkdirSync(path.join(dir, "maxwell"));
  mkdirSync(path.join(dir, "tests", "samples"), { recursive: true });
  if (opts.ready !== false) writeFileSync(path.join(dir, "maxwell", "__main__.py"), "");
  if (opts.api) writeFileSync(path.join(dir, "maxwell", "apisync.py"), "");
  writeFileSync(path.join(dir, "predictions.fixture.json"), JSON.stringify(PREDICTIONS));
  writeFileSync(path.join(dir, "backtest.fixture.json"), JSON.stringify(BACKTEST));
  writeFileSync(path.join(dir, "tests", "samples", "predictions.sample.json"), JSON.stringify({ ...PREDICTIONS, matches: [match("e0-20261205-sample-a-sample-b", { home: "Sample A", away: "Sample B" })] }));
  const py = path.join(dir, "py");
  writeFileSync(
    py,
    `#!/bin/bash
mkdir -p data
echo "$*" >> calls.log
echo "$3 \${API_FOOTBALL_KEY:-none}" >> env.log
case "$3" in
  api-pull)
    if [ "${opts.apiExit ?? 0}" != "0" ]; then echo '{"ok": false, "command": "api-pull", "error": {"code": "${opts.apiExit === 2 ? "usage" : "data"}", "message": "${opts.apiExit === 2 ? "lệnh lạ: api-pull" : "API-Football không trả lời"}"}}'; exit ${opts.apiExit ?? 0}; fi
    echo '{"ok": true, "command": "api-pull", "requests": 81, "budgetExhausted": false, "fixtureFiles": 3, "odds": 54, "injuries": 2, "lineups": 0, "players": 386, "stats": 27, "labels": 27, "unmapped": ["E0:999:New Team FC"], "failed": [{"request": "odds__fixture-1", "error": "HTTP 500"}], "quotes": {"added": 12, "unchanged": 0, "rejected": []}}' ;;
  check) echo '{"ok": true, "command": "check", "problems": [], "seasonFiles": 30}' ;;
  update) echo '{"ok": true, "command": "update", "downloaded": [], "kept": 27, "failed": ${opts.failed ? '[{"file": "D1_2627.csv", "error": "HTTP 503"}]' : "[]"}}' ;;
  settle) echo '{"ok": true, "command": "settle", "settled": 0, "open": 0, "noResult": 0}' ;;
  predict)
    if [ "${opts.predictExit ?? 0}" != "0" ]; then echo '{"ok": false, "command": "predict", "error": {"code": "data", "message": "thiếu file E0_2627.csv"}}'; exit ${opts.predictExit ?? 0}; fi
    cp predictions.fixture.json data/predictions.json; echo '{"ok": true, "command": "predict", "matches": 1, "warnings": []}' ;;
  backtest) cp backtest.fixture.json data/backtest.json; echo '{"ok": true, "command": "backtest", "cells": 18}' ;;
  odds-add)
    cp "$5" data/quotes-seen.json
    if [ -n "${opts.reject ?? ""}" ]; then echo '{"ok": true, "command": "odds-add", "added": 0, "unchanged": 0, "voided": 0, "rejected": [{"id": "x", "reason": "${opts.reject ?? ""}"}]}'; exit 0; fi
    node -e '
      const fs = require("fs");
      const input = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).quotes;
      let ledger = { schemaVersion: 1, minEdge: 0.03, quotes: [], summary: [] };
      try { ledger = JSON.parse(fs.readFileSync("data/ledger.json", "utf8")); } catch {}
      for (const q of input) {
        if (q.void) { ledger.quotes.find((x) => x.id === q.id).status = "void"; continue; }
        ledger.quotes.push({ ...q, matchId: "e0-20261205-aston-villa-crystal-palace", margin: 0.03, evaluation: { evaluatedAt: q.takenAt, late: false, dataThrough: "2026-12-03", sides: [{ side: "home", win: 0.5, halfWin: 0, push: 0, halfLoss: 0, loss: 0.5, fair: 2, ev: 0.05 }], pick: "home" }, settlement: null, status: "open" });
      }
      fs.writeFileSync("data/ledger.json", JSON.stringify(ledger));
    ' "$5"
    echo '{"ok": true, "command": "odds-add", "added": 1, "unchanged": 0, "voided": 0, "rejected": []}' ;;
  *) exit 2 ;;
esac
`,
  );
  chmodSync(py, 0o755);
  const calls = () => (existsSync(path.join(dir, "calls.log")) ? readFileSync(path.join(dir, "calls.log"), "utf8").trim().split("\n").map((l) => l.split(" ")[2]) : []);
  const envSeen = () => readFileSync(path.join(dir, "env.log"), "utf8").trim().split("\n");
  return { dir, calls, envSeen };
}

const service = (dir: string, over: Record<string, unknown> = {}) => new FbPredictService({ dir, slots: [], dataDir: mkdtempSync(path.join(tmpdir(), "fb-state-")), now: () => Date.parse("2026-12-04T01:00:00Z"), ...over });
async function runOnce(svc: FbPredictService, kind: FbRun["kind"] = "daily"): Promise<FbRun> {
  const done = new Promise<FbRun>((resolve) => svc.once("finished", resolve));
  svc.startRun("manual", kind);
  return done;
}

describe("FbPredict: what the page is given", () => {
  it("keeps typed, capped fields and drops what does not belong", () => {
    const p = sanitizePredictions({ ...PREDICTIONS, matches: [match("ok-1"), match("bad id!"), match("ok-2", { league: "SP1" }), match("ok-3", { home: "<img src=x>".repeat(20) }), "junk"] })!;
    expect(p.matches.map((m) => m.id)).toEqual(["ok-1", "ok-3"]);
    expect(p.matches[1].home.length).toBe(60);
    expect(p.dataThrough).toEqual({ E0: "2026-12-03", D1: "2026-11-29", I1: null });
    const ft = p.matches[0].markets.ah.ft;
    expect(ft.market).toMatchObject({ line: -0.5, prices: { home: 1.8, away: 2.05 }, pick: null });
    expect(ft.market!.sides[1].ev).toBe(0.025);
    expect(p.matches[0].markets.ou_corners.ht).toMatchObject({ status: "unavailable", lines: [], reason: "no_data" });
    expect(sanitizePredictions({ schemaVersion: 2, matches: [] })).toBeNull();
    expect(sanitizePredictions("x")).toBeNull();
  });

  it("passes the advice and the team-news shift, typed, and drops what it does not know", () => {
    const advice = { verdict: "consider", side: "away", ev: 0.1665, reasons: ["unproven", "<b>x</b>", 7] };
    const block = { line: -0.75, prices: { home: 1.87, away: 1.96 }, margin: 0.045, sides: [side("home", { ev: -0.2154, evLineup: -0.233 }), side("away", { ev: 0.1482, evLineup: 0.1665 })], pick: "away" };
    const news = (over: Record<string, unknown> = {}) => ({ matches: 10, lineup: null, absence: -0.0233, signal: -0.021, missing: [{ name: "Viery", share: 0.644 }, { name: "", share: 0.2 }, "junk"], ...over });
    const ft = cellOf("home", "away", {
      market: { ...block, source: "Avg", advice: { ...advice, verdict: "all-in" } },
      quotes: [{ ...block, id: "af-27faf7e26370c7aff6fe632e", book: "1xbet", takenAt: "2026-12-07T04:04:19Z", advice }, { ...block, id: "bad id!" }, { id: "no-line" }],
      lineup: { expected: 0.407, shift: -0.039, mainLine: -0.25, sides: [{ side: "home", fair: 2.151, fairShift: 0.045 }, { side: "away", fair: 1.869, fairShift: -0.035 }, { side: "draw", fair: 3 }] },
    });
    const ht = cellOf("home", "away", { lineup: { expected: "0.4", shift: 0 } });
    const p = sanitizePredictions({
      ...PREDICTIONS,
      matches: [
        match("with-news", { lineups: { basis: "injuries", fetchedAt: "2026-12-07T01:00:00Z", home: news(), away: news({ missing: [] }) }, markets: { ...match("x").markets, ah: { ht, ft } } }),
        match("bad-news", { lineups: { basis: "rumour", fetchedAt: "2026-12-07T01:00:00Z", home: news(), away: news() } }),
      ],
    })!;
    const cell = p.matches[0].markets.ah.ft;
    expect(cell.market!.advice).toBeUndefined();
    expect(cell.market!.sides.map((s) => s.evLineup)).toEqual([-0.233, 0.1665]);
    expect(cell.quotes).toHaveLength(1);
    expect(cell.quotes[0]).toMatchObject({ id: "af-27faf7e26370c7aff6fe632e", book: "1xbet", line: -0.75, advice: { verdict: "consider", side: "away", ev: 0.1665, reasons: ["unproven"] } });
    expect(cell.lineup).toEqual({ expected: 0.407, shift: -0.039, mainLine: -0.25, sides: [{ side: "home", fair: 2.151, fairShift: 0.045 }, { side: "away", fair: 1.869, fairShift: -0.035 }] });
    expect(p.matches[0].markets.ah.ht.lineup).toBeUndefined();
    expect(p.matches[0].markets.ou_goals.ft).toMatchObject({ quotes: [] });
    expect(p.matches[0].lineups).toMatchObject({ basis: "injuries", home: { matches: 10, lineup: null, signal: -0.021, missing: [{ name: "Viery", share: 0.644 }] }, away: { missing: [] } });
    expect(p.matches[1].lineups).toBeUndefined();
  });

  it("reads the backtest cells and the ledger, and ignores rows outside the scope", () => {
    const b = sanitizeBacktest(BACKTEST)!;
    expect(b.cells).toHaveLength(2);
    expect(b.cells[0]).toMatchObject({ league: "E0", market: "ah", period: "ft", ece: 0.0119, verdict: "better_than_baseline1", economics: { bets: 1669 } });
    expect(b.cells[1]).toMatchObject({ n: 0, pmfLogLoss: null, vsMarket: null, economics: null });
    const l = sanitizeLedger({
      schemaVersion: 1,
      quotes: [
        { id: "q-1", matchId: "m", league: "E0", date: "2026-12-02", home: "A", away: "B", market: "ou_goals", period: "ft", line: 2.75, prices: { over: 1.95, under: 1.9, home: 3 }, book: "1xbet", takenAt: "2026-12-02T10:00:00Z", margin: 0.04, evaluation: null, settlement: { settledAt: "2026-12-03T01:00:00Z", value: 2, sides: [{ side: "over", state: "loss", profit: -1 }, { side: "under", state: "hack", profit: 1 }] }, status: "settled" },
        { id: "q-2", market: "1x2", period: "ft", line: 0 },
      ],
      summary: [{ league: "E0", market: "ou_goals", period: "ft", quotes: 1, settled: 1, picks: 0, profit: 0, roi: null, logLoss: { n: 1, model: 0.7, market: 0.69 } }],
    });
    expect(l.quotes).toHaveLength(1);
    expect(l.quotes[0].prices).toEqual({ over: 1.95, under: 1.9 });
    expect(l.quotes[0].settlement!.sides).toEqual([{ side: "over", state: "loss", profit: -1 }]);
    expect(l.summary[0].logLoss).toEqual({ n: 1, model: 0.7, market: 0.69 });
    expect(sanitizeLedger(undefined)).toEqual({ quotes: [], summary: [] });
  });
});

describe("FbPredict: running the tool", () => {
  it("runs update, settle, predict in order, then the backtest that is missing", async () => {
    const tool = fakeTool();
    const svc = service(tool.dir);
    await svc.init();
    const run = await runOnce(svc);
    expect(run).toMatchObject({ ok: true, kind: "daily", matches: 1 });
    expect(tool.calls().filter((c) => c !== "check")).toEqual(["update", "settle", "predict", "backtest"]);
    const snap = svc.snapshot();
    expect(snap).toMatchObject({ ready: true, sample: false, current: null });
    expect(snap.predictions!.matches[0].home).toBe("Aston Villa");
    expect(snap.backtest!.cells).toHaveLength(2);
    expect(svc.attentionCount()).toBe(0);
    svc.close();
  });

  it("skips a fresh backtest, and runs it alone when asked", async () => {
    const tool = fakeTool();
    mkdirSync(path.join(tool.dir, "data"));
    cpSync(path.join(tool.dir, "backtest.fixture.json"), path.join(tool.dir, "data", "backtest.json"));
    const svc = service(tool.dir);
    await svc.init();
    await runOnce(svc);
    expect(tool.calls().filter((c) => c !== "check")).toEqual(["update", "settle", "predict"]);
    await runOnce(svc, "backtest");
    expect(tool.calls().filter((c) => c !== "check").slice(3)).toEqual(["backtest"]);
    svc.close();
  });

  it("pulls from API-Football between update and settle, and gives the key to that command alone", async () => {
    const before = process.env.API_FOOTBALL_KEY;
    process.env.API_FOOTBALL_KEY = "test-key";
    try {
      const tool = fakeTool({ api: true });
      const svc = service(tool.dir, { apiPull: true });
      await svc.init();
      expect(svc.snapshot().api).toBe(true);
      const run = await runOnce(svc);
      expect(run).toMatchObject({ ok: true, api: { requests: 81, quotes: 12, labels: 27, failed: 1, lineups: 0, injuries: 2, budgetExhausted: false, unmapped: ["E0:999:New Team FC"] } });
      expect(tool.calls().filter((c) => c !== "check")).toEqual(["update", "api-pull", "settle", "predict", "backtest"]);
      expect(tool.envSeen().filter((l) => !l.startsWith("check"))).toEqual(["update none", "api-pull test-key", "settle none", "predict none", "backtest none"]);
      svc.close();

      const broken = fakeTool({ api: true, apiExit: 3 });
      const svc2 = service(broken.dir, { apiPull: true });
      await svc2.init();
      const run2 = await runOnce(svc2);
      expect(run2.ok).toBe(true);
      expect(run2.api!.error).toContain("API-Football không trả lời");
      expect(broken.calls().filter((c) => c !== "check")).toEqual(["update", "api-pull", "settle", "predict", "backtest"]);
      expect(svc2.attentionCount()).toBe(0);
      svc2.close();

      // Between two Goals the tool has the module but not the command yet: no error is shown for that.
      const early = fakeTool({ api: true, apiExit: 2 });
      const svc5 = service(early.dir, { apiPull: true });
      await svc5.init();
      const run5 = await runOnce(svc5);
      expect(run5.ok).toBe(true);
      expect(run5.api).toBeUndefined();
      svc5.close();

      // A key without the tool's API part, or the part without a key: the step is left out.
      const old = fakeTool();
      const svc3 = service(old.dir, { apiPull: true });
      await svc3.init();
      expect(svc3.snapshot().api).toBe(false);
      await runOnce(svc3);
      const noKey = fakeTool({ api: true });
      const svc4 = service(noKey.dir);
      await svc4.init();
      await runOnce(svc4);
      for (const t of [old, noKey]) expect(t.calls()).not.toContain("api-pull");
      svc3.close();
      svc4.close();
    } finally {
      if (before === undefined) delete process.env.API_FOOTBALL_KEY;
      else process.env.API_FOOTBALL_KEY = before;
    }
  });

  it("fetches the official line-ups before kickoff, and once more when they were not out yet", async () => {
    const tool = fakeTool({ api: true });
    mkdirSync(path.join(tool.dir, "data"));
    cpSync(path.join(tool.dir, "predictions.fixture.json"), path.join(tool.dir, "data", "predictions.json"));
    cpSync(path.join(tool.dir, "backtest.fixture.json"), path.join(tool.dir, "data", "backtest.json"));
    let now = Date.parse("2026-12-05T14:30:00Z"); // kickoff 15:00
    const svc = service(tool.dir, { apiPull: true, lineupLeadMin: 25, now: () => now });
    await svc.init();
    svc.tick();
    expect(svc.snapshot()).toMatchObject({ current: null, nextLineupAt: "2026-12-05T14:35:00.000Z" });
    now = Date.parse("2026-12-05T14:36:00Z");
    let done = new Promise<FbRun>((resolve) => svc.once("finished", resolve));
    svc.tick();
    expect(await done).toMatchObject({ kind: "lineup", trigger: "timer", ok: true, kickoffs: ["2026-12-05T15:00:00Z"] });
    expect(tool.calls().filter((c) => c !== "check")).toEqual(["api-pull", "predict"]);
    svc.tick();
    expect(svc.snapshot()).toMatchObject({ current: null, nextLineupAt: "2026-12-05T14:50:00.000Z" });
    now = Date.parse("2026-12-05T14:51:00Z");
    done = new Promise<FbRun>((resolve) => svc.once("finished", resolve));
    svc.tick();
    await done;
    now = Date.parse("2026-12-05T14:55:00Z");
    svc.tick();
    expect(svc.snapshot()).toMatchObject({ current: null, nextLineupAt: null });
    expect(tool.calls().filter((c) => c !== "check")).toEqual(["api-pull", "predict", "api-pull", "predict"]);
    svc.close();

    // Without the key or with the option off there are no such runs.
    const off = service(tool.dir, { lineupLeadMin: 25, now: () => Date.parse("2026-12-05T14:40:00Z") });
    await off.init();
    expect(off.snapshot().nextLineupAt).toBeNull();
    off.close();
  });

  it("reports the tool's own error message and counts the failure", async () => {
    const tool = fakeTool({ predictExit: 3, failed: true });
    const svc = service(tool.dir);
    await svc.init();
    const run = await runOnce(svc);
    expect(run.ok).toBe(false);
    expect(run.error).toContain("thoát với mã 3");
    expect(run.error).toContain("thiếu file E0_2627.csv");
    expect(run.failedFiles).toEqual(["D1_2627.csv"]);
    expect(svc.attentionCount()).toBe(1);
    expect(() => svc.stopRun()).toThrow("Không có lượt nào đang chạy");
    svc.close();
  });

  it("shows the contract's sample files and runs nothing before the tool has a command line", async () => {
    const tool = fakeTool({ ready: false });
    const svc = service(tool.dir, { slots: [60] });
    await svc.init();
    const snap = svc.snapshot();
    expect(snap).toMatchObject({ ready: false, sample: true, nextRunAt: null });
    expect(snap.predictions!.matches[0].home).toBe("Sample A");
    expect(() => svc.startRun()).toThrow("chưa có dòng lệnh");
    svc.tick();
    expect(svc.snapshot().current).toBeNull();
    await expect(svc.addQuote({ matchId: "e0-20261205-sample-a-sample-b", market: "ah", period: "ft", line: -0.5, prices: { home: 1.9 } })).rejects.toThrow("Không tìm thấy trận");
    expect((await svc.check())!.ok).toBe(false);
    expect(svc.attentionCount()).toBe(0);
    expect(tool.calls()).toEqual([]);
    svc.close();
  });

  it("the timer starts the slot that is owed, once", async () => {
    const tool = fakeTool();
    let now = Date.parse("2026-12-04T01:05:00Z"); // 08:05 in Vietnam
    const svc = service(tool.dir, { slots: [8 * 60], now: () => now });
    await svc.init();
    svc.tick();
    expect(svc.snapshot().current).toBeNull(); // boot grace
    now += 3 * 60_000;
    const done = new Promise<FbRun>((resolve) => svc.once("finished", resolve));
    svc.tick();
    expect((await done).trigger).toBe("timer");
    svc.tick();
    expect(svc.snapshot().current).toBeNull();
    expect(svc.snapshot().nextRunAt).toBe("2026-12-05T01:00:00.000Z");
    svc.close();
  });
});

describe("FbPredict: quotes the owner types in", () => {
  it("sends the match from the predictions, not from the request, and reads the ledger back", async () => {
    const tool = fakeTool();
    const svc = service(tool.dir);
    await svc.init();
    await runOnce(svc);
    const quote = await svc.addQuote({ matchId: "e0-20261205-aston-villa-crystal-palace", market: "ah", period: "ht", line: -0.25, prices: { home: "1.93", away: 1.91, over: 9 } });
    const sent = JSON.parse(readFileSync(path.join(tool.dir, "data", "quotes-seen.json"), "utf8"));
    expect(sent.schemaVersion).toBe(1);
    expect(sent.quotes[0]).toMatchObject({ league: "E0", date: "2026-12-05", home: "Aston Villa", away: "Crystal Palace", market: "ah", period: "ht", line: -0.25, prices: { home: 1.93, away: 1.91 }, book: "1xbet", takenAt: "2026-12-04T01:00:00Z" });
    expect(sent.quotes[0].id).toMatch(/^q-20261204T010000Z-\d\d$/);
    expect(quote).toMatchObject({ status: "open", evaluation: { pick: "home" } });
    expect(svc.snapshot().ledger.quotes).toHaveLength(1);

    await svc.voidQuote(quote.id);
    expect(svc.snapshot().ledger.quotes[0].status).toBe("void");
    await expect(svc.voidQuote("q-none")).rejects.toThrow("Không có kèo");
    svc.close();
  });

  it("refuses bad input before the tool is called, and explains the tool's refusal", async () => {
    const tool = fakeTool({ reject: "bad_line" });
    const svc = service(tool.dir);
    await svc.init();
    await runOnce(svc);
    const base = { matchId: "e0-20261205-aston-villa-crystal-palace", market: "ou_goals", period: "ft", line: 2.5, prices: { over: 1.9 } };
    await expect(svc.addQuote({ ...base, matchId: "nope" })).rejects.toThrow("Không tìm thấy trận");
    await expect(svc.addQuote({ ...base, market: "1x2" })).rejects.toThrow("không hợp lệ");
    await expect(svc.addQuote({ ...base, line: 2.6 })).rejects.toThrow("bội số của 0,25");
    await expect(svc.addQuote({ ...base, prices: { over: 1 } })).rejects.toThrow("lớn hơn 1");
    await expect(svc.addQuote({ ...base, prices: { home: 1.9 } })).rejects.toThrow("ít nhất một cửa");
    await expect(svc.addQuote({ ...base, book: "a b" })).rejects.toThrow("Tên nhà cái");
    expect(tool.calls()).not.toContain("odds-add");
    await expect(svc.addQuote(base)).rejects.toThrow("Công cụ từ chối kèo: mốc phải là bội số");
    svc.close();
  });
});

describe("FbPredict: restarts, timer and data cleanup", () => {
  const withData = (tool: ReturnType<typeof fakeTool>, extra: Record<string, unknown> = {}) => {
    mkdirSync(path.join(tool.dir, "data"), { recursive: true });
    cpSync(path.join(tool.dir, "predictions.fixture.json"), path.join(tool.dir, "data", "predictions.json"));
    cpSync(path.join(tool.dir, "backtest.fixture.json"), path.join(tool.dir, "data", "backtest.json"));
    for (const [name, doc] of Object.entries(extra)) writeFileSync(path.join(tool.dir, "data", `${name}.json`), JSON.stringify(doc));
  };
  const lineupRun = { id: "run-1", kind: "lineup", trigger: "timer", startedAt: "2026-12-05T14:36:00.000Z", endedAt: "2026-12-05T14:37:00.000Z", ok: true, kickoffs: ["2026-12-05T15:00:00Z"] };

  it("reads FBPREDICT_LINEUP_LEAD: empty means 25, none and off turn it off, a bad number is refused", async () => {
    vi.stubEnv("FBPREDICT_DIR", "/tmp/x");
    vi.stubEnv("FBPREDICT_SLOTS", "");
    try {
      const { buildFbPredictDeps } = await import("../src/config.js");
      for (const [value, want] of [["", 25], ["none", undefined], ["off", undefined], ["0", undefined], ["40", 40]] as const) {
        vi.stubEnv("FBPREDICT_LINEUP_LEAD", value);
        expect(buildFbPredictDeps()!.lineupLeadMin).toBe(want);
      }
      vi.stubEnv("FBPREDICT_LINEUP_LEAD", "5");
      expect(() => buildFbPredictDeps()).toThrow("FBPREDICT_LINEUP_LEAD");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("starts the timer for the line-up runs alone, with no daily slot", async () => {
    const tool = fakeTool({ api: true });
    withData(tool);
    const svc = service(tool.dir, { slots: [], apiPull: true, lineupLeadMin: 25, now: () => Date.parse("2026-12-05T14:36:00Z") });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await svc.init();
      vi.advanceTimersByTime(60_000);
      expect(svc.snapshot().current?.kind).toBe("lineup");
    } finally {
      vi.useRealTimers();
    }
    await svc.idle();
    svc.close();
  });

  it("after a restart does not repeat the first try, and keeps the retry", async () => {
    const tool = fakeTool({ api: true });
    withData(tool);
    const dataDir = mkdtempSync(path.join(tmpdir(), "fb-state-"));
    writeFileSync(path.join(dataDir, "runs.json"), JSON.stringify([lineupRun]));
    const svc = service(tool.dir, { dataDir, apiPull: true, lineupLeadMin: 25, now: () => Date.parse("2026-12-05T14:40:00Z") });
    await svc.init();
    expect(svc.snapshot().nextLineupAt).toBe("2026-12-05T14:50:00.000Z");
    svc.close();
  });

  it("survives a runs.json that is not a list of runs", async () => {
    const tool = fakeTool();
    const dataDir = mkdtempSync(path.join(tmpdir(), "fb-state-"));
    writeFileSync(path.join(dataDir, "runs.json"), JSON.stringify({ x: 1 }));
    const a = service(tool.dir, { dataDir });
    await a.init();
    expect(a.snapshot().runs).toEqual([]);
    a.close();
    writeFileSync(path.join(dataDir, "runs.json"), JSON.stringify([1, null, { ...lineupRun, kickoffs: undefined }]));
    const b = service(tool.dir, { dataDir });
    await b.init();
    expect(b.snapshot().runs).toHaveLength(1);
    b.close();
  });

  it("takes a voided quote off the cell it was priced in, and refuses to void it twice", async () => {
    const tool = fakeTool();
    const block = { line: -0.5, prices: { home: 1.9, away: 1.95 }, margin: 0.03, sides: [side("home"), side("away")], pick: null };
    const quote = { id: "q-x", book: "1xbet", takenAt: "2026-12-04T07:00:00Z", ...block };
    const pred = { ...PREDICTIONS, matches: [match("e0-20261205-aston-villa-crystal-palace", { markets: { ...match("x").markets, ah: { ht: cellOf("home", "away"), ft: cellOf("home", "away", { quotes: [quote] }) } } })] };
    const ledgerQuote = { id: "q-x", matchId: "e0-20261205-aston-villa-crystal-palace", league: "E0", date: "2026-12-05", home: "A", away: "B", market: "ah", period: "ft", line: -0.5, prices: { home: 1.9, away: 1.95 }, book: "1xbet", takenAt: "2026-12-04T07:00:00Z", margin: 0.03, evaluation: null, settlement: null, status: "open" };
    withData(tool, { predictions: pred, ledger: { schemaVersion: 1, quotes: [ledgerQuote], summary: [] } });
    const svc = service(tool.dir);
    await svc.init();
    const ids = () => svc.snapshot().predictions!.matches[0].markets.ah.ft.quotes!.map((q) => q.id);
    expect(ids()).toEqual(["q-x"]);
    await svc.voidQuote("q-x");
    expect(ids()).toEqual([]);
    await expect(svc.voidQuote("q-x")).rejects.toThrow("đã huỷ");
    svc.close();
  });

  it("keeps the newest 2000 quotes, drops other leagues, and reads the test-season log-loss", () => {
    const row = (i: number, over: Record<string, unknown> = {}) => ({ id: `q-${i}`, matchId: "m", league: "E0", date: "2026-12-02", home: "A", away: "B", market: "ah", period: "ft", line: -0.5, prices: { home: 1.9, away: 1.95 }, book: "1xbet", takenAt: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString().replace(".000", ""), status: "open", ...over });
    const quotes = Array.from({ length: 2001 }, (_, i) => row(i));
    const l = sanitizeLedger({ schemaVersion: 1, quotes: [...quotes, row(9000, { league: "SP1" })], summary: [] });
    expect(l.quotes).toHaveLength(2000);
    expect(l.quotes[0].id).toBe("q-2000");
    expect(l.quotes.some((q) => q.league === "SP1")).toBe(false);
    const b = sanitizeBacktest({ ...BACKTEST, cells: [{ ...BACKTEST.cells[0], pmfLogLossTest: { n: 100, model: 1.9, baseline0: 2, baseline1: 1.95 } }, BACKTEST.cells[1]] })!;
    expect(b.cells[0].pmfLogLossTest).toEqual({ n: 100, model: 1.9, baseline0: 2, baseline1: 1.95 });
    expect(b.cells[1].pmfLogLossTest).toBeNull();
  });

  it("runs one check at a time", async () => {
    const tool = fakeTool();
    const svc = service(tool.dir);
    await svc.init();
    await svc.check();
    const n = tool.calls().filter((c) => c === "check").length;
    await Promise.all([svc.check(), svc.check()]);
    expect(tool.calls().filter((c) => c === "check").length).toBe(n + 1);
    svc.close();
  });

  it("sends the page a small status, and a new rev only when the data files were read again", async () => {
    const tool = fakeTool();
    const svc = service(tool.dir);
    await svc.init();
    expect(svc.statusSnapshot()).not.toHaveProperty("predictions");
    const start = svc.statusSnapshot().rev;
    const seen: number[] = [];
    svc.on("change", () => seen.push(svc.statusSnapshot().rev));
    await runOnce(svc);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen.slice(0, -1).every((r) => r === start)).toBe(true);
    expect(seen[seen.length - 1]).toBe(start + 1);
    expect(JSON.stringify(svc.statusSnapshot()).length).toBeLessThan(20_000);
    await svc.addQuote({ matchId: "e0-20261205-aston-villa-crystal-palace", market: "ah", period: "ht", line: -0.25, prices: { home: 1.93, away: 1.91 } });
    expect(svc.statusSnapshot().rev).toBe(start + 2);
    svc.close();
  });
});
