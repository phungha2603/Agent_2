import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../store/atomicWrite.js";
import { UserError } from "../orchestrator/scheduler.js";
import { childEnv } from "./video/env.js";
import { catchUpAt } from "./trendRadar.js";
import { formatSlot, nextSlot } from "./trendSlots.js";

/**
 * The FootPredict Maxwell tool (a Python project of its own, outside this
 * repo: see its SPEC.md) as a dashboard tab. This side keeps the clock, runs
 * the tool's commands in order and shows the JSON it writes; every rule about
 * data, models, settlement and prices is the tool's.
 */

export const FB_LEAGUES = ["E0", "D1", "I1"] as const;
export const FB_MARKETS = ["ah", "ou_goals", "ou_corners"] as const;
export const FB_PERIODS = ["ht", "ft"] as const;
export type FbMarket = (typeof FB_MARKETS)[number];
export type FbPeriod = (typeof FB_PERIODS)[number];
const SIDES: Record<FbMarket, [string, string]> = { ah: ["home", "away"], ou_goals: ["over", "under"], ou_corners: ["over", "under"] };

export interface FbSide {
  side: string;
  win: number;
  halfWin: number;
  push: number;
  halfLoss: number;
  loss: number;
  fair: number | null;
  /** Only where a price is known. */
  ev?: number;
  /** The same expected value once the team news is counted; only where the tool has such news. */
  evLineup?: number;
}
/** The tool's verdict on one price: bet, consider or skip, and the reasons it gives. */
export interface FbAdvice {
  verdict: "bet" | "consider" | "skip";
  side: string | null;
  ev: number | null;
  reasons: string[];
}
export interface FbPrice {
  line: number;
  prices: Record<string, number>;
  margin: number | null;
  sides: FbSide[];
  pick: string | null;
  advice?: FbAdvice;
}
/** An open bookmaker quote of the ledger, priced again in this prediction. */
export interface FbCellQuote extends FbPrice {
  id: string;
  book: string;
  takenAt: string;
}
/** Where the cell moves once the team news is counted; the cell's own numbers do not include it. */
export interface FbLineupShift {
  expected: number;
  shift: number;
  mainLine: number | null;
  sides: { side: string; fair: number | null; fairShift: number | null }[];
}
export interface FbTeamNews {
  matches: number;
  lineup: number | null;
  absence: number | null;
  signal: number;
  missing: { name: string; share: number }[];
}
export interface FbCell {
  status: "ok" | "degraded" | "unavailable";
  evidence: "market" | "baseline" | "derived";
  expected: number | null;
  mainLine: number | null;
  lines: { line: number; sides: FbSide[] }[];
  market: FbPrice | null;
  quotes: FbCellQuote[];
  lineup?: FbLineupShift;
  reason?: string;
}
export interface FbMatch {
  id: string;
  league: string;
  date: string;
  kickoffUtc: string | null;
  home: string;
  away: string;
  warnings: string[];
  /** `lineups`: the official starting elevens are in; `injuries`: only the list of absent players. */
  lineups?: { basis: "lineups" | "injuries"; fetchedAt: string; home: FbTeamNews; away: FbTeamNews };
  markets: Record<FbMarket, Record<FbPeriod, FbCell>>;
}
export interface FbBacktestCell {
  league: string;
  market: FbMarket;
  period: FbPeriod;
  evidence: FbCell["evidence"];
  n: number;
  pmfLogLoss: { model: number; baseline0: number; baseline1: number } | null;
  /** The same measure on the test seasons alone. */
  pmfLogLossTest: { n: number; model: number; baseline0: number; baseline1: number } | null;
  vsMarket: { n: number; model: number; market: number; margin: number; noSkill: number } | null;
  economics: { minEdge: number; bets: number; roi: number | null; roiLow: number | null; roiHigh: number | null } | null;
  ece: number | null;
  mechanisms: { name: string; on: boolean; gain: number | null }[];
  verdict: string;
}
export interface FbQuote {
  id: string;
  matchId: string;
  league: string;
  date: string;
  home: string;
  away: string;
  market: FbMarket;
  period: FbPeriod;
  line: number;
  prices: Record<string, number>;
  book: string;
  takenAt: string;
  margin: number | null;
  /** The model's view when the quote came in; the tool never recomputes it. */
  evaluation: { evaluatedAt: string; late: boolean; dataThrough: string; sides: FbSide[]; pick: string | null } | null;
  settlement: { settledAt: string; value: number; sides: { side: string; state: string; profit: number }[] } | null;
  status: "open" | "settled" | "no_result" | "void";
}
export interface FbLedgerRow {
  league: string;
  market: FbMarket;
  period: FbPeriod;
  quotes: number;
  settled: number;
  picks: number;
  profit: number;
  roi: number | null;
  roiLow: number | null;
  roiHigh: number | null;
  margin: number | null;
  noSkill: number | null;
  logLoss: { n: number; model: number; market: number } | null;
}

export type FbStep = "update" | "api" | "settle" | "predict" | "backtest";
/** When the official line-ups of a kickoff are fetched again if the first try did not find them. */
export const LINEUP_RETRY_MIN = 10;
export interface FbRun {
  id: string;
  trigger: "timer" | "manual";
  /** `daily`: update → api-pull (when a key is set) → settle → predict (+ backtest when it is missing or old). `backtest`: the walk-forward alone. `lineup`: api-pull → predict shortly before kickoff, for the official line-ups. */
  kind: "daily" | "backtest" | "lineup";
  startedAt: string;
  endedAt?: string;
  step?: FbStep;
  ok?: boolean;
  error?: string;
  userStopped?: boolean;
  matches?: number;
  /** Files the source did not give this time; the run went on with the files it already had. */
  failedFiles?: string[];
  /** What the API-Football step did; `error` when it failed (the run then went on without it). */
  api?: { requests: number; quotes: number; labels: number; failed: number; error?: string; lineups?: number; injuries?: number; budgetExhausted?: boolean; unmapped?: string[] };
  /** The kickoffs a `lineup` run serves; a restart rebuilds the retry bookkeeping from them. */
  kickoffs?: string[];
}

export interface FbPredictStatus {
  rev: number;
  /** False until the tool has its command line (`maxwell/__main__.py`): nothing can run yet. */
  ready: boolean;
  /** True when what is shown is the sample files of the tool's contract, not a real run. */
  sample: boolean;
  slots: string[];
  /** True when the daily run also pulls from API-Football (results the season files lack, bookmaker odds, team news). */
  api: boolean;
  nextRunAt: string | null;
  /** When the next pre-kickoff run (official line-ups) is due; null when there is none or it is off. */
  nextLineupAt: string | null;
  check: { ok: boolean; problems: string[]; checkedAt: string } | null;
  current: FbRun | null;
  runs: FbRun[];
}

export interface FbPredictSnapshot extends FbPredictStatus {
  dir: string;
  predictions: { generatedAt: string; today: string; dataThrough: Record<string, string | null>; minEdge: number; matches: FbMatch[] } | null;
  backtest: { generatedAt: string; evalSeasons: string[]; testSeasons: string[]; ablation: boolean; cells: FbBacktestCell[] } | null;
  ledger: { quotes: FbQuote[]; summary: FbLedgerRow[] };
}

export interface FbPredictDeps {
  dir: string;
  /** What runs `-m maxwell …`; default is the tool's own `py` script. */
  python?: string;
  /** Minutes of the Vietnam day the timer runs at; empty = runs are started by hand only. */
  slots: number[];
  /** True when API_FOOTBALL_KEY is set: the daily run then also calls the tool's `api-pull`. */
  apiPull?: boolean;
  /** Minutes before each kickoff to fetch the official line-ups (api-pull → predict); unset = off. */
  lineupLeadMin?: number;
  dataDir?: string;
  now?: () => number;
}

export interface FbQuoteInput {
  matchId: string;
  market: string;
  period: string;
  line: number;
  prices: Record<string, unknown>;
  book?: string;
}

const MAX_RUNS = 60;
const TICK_MS = 60_000;
const BACKTEST_MAX_AGE_MS = 7 * 86_400_000;
const STEP_TIMEOUT_MS: Record<FbStep, number> = { update: 10 * 60_000, api: 15 * 60_000, settle: 2 * 60_000, predict: 5 * 60_000, backtest: 15 * 60_000 };
/** The only secret the tool is ever given, and only for its `api-pull` command. */
const API_KEY_ENV = "API_FOOTBALL_KEY";
const ADVICE_REASONS = new Set(["no_edge", "lineup_against", "new_team", "stale_data", "degraded_cell", "ledger_negative", "backtest_negative", "ledger_positive", "backtest_positive", "unproven"]);
const MAX_MATCHES = 120;
const MAX_QUOTES = 2000;
const STATES = new Set(["win", "halfWin", "push", "halfLoss", "loss"]);
const REJECT_TEXT: Record<string, string> = {
  bad_id: "mã kèo không hợp lệ",
  out_of_scope: "giải, loại cược hoặc hiệp nằm ngoài phạm vi",
  bad_date: "ngày trận không hợp lệ",
  unknown_team: "công cụ không biết tên đội này",
  bad_line: "mốc phải là bội số của 0,25 và nằm trong lưới của loại cược",
  bad_prices: "giá phải là số lớn hơn 1",
  bad_book: "tên nhà cái chỉ gồm chữ, số, dấu chấm, gạch",
  bad_time: "thời điểm lấy kèo không hợp lệ",
  id_conflict: "mã kèo đã có với nội dung khác",
  unknown_id: "không có kèo mang mã này",
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v.filter((x) => obj(x)) as Record<string, unknown>[]) : []);
const isMarket = (v: unknown): v is FbMarket => (FB_MARKETS as readonly unknown[]).includes(v);
const isPeriod = (v: unknown): v is FbPeriod => (FB_PERIODS as readonly unknown[]).includes(v);
const ID_RE = /^[A-Za-z0-9_-]{1,96}$/;

function sides(raw: unknown, market: FbMarket): FbSide[] {
  const out: FbSide[] = [];
  for (const s of list(raw)) {
    if (!SIDES[market].includes(s.side as string)) continue;
    const p = ["win", "halfWin", "push", "halfLoss", "loss"].map((k) => num(s[k]));
    if (p.some((x) => x === null)) continue;
    const ev = num(s.ev);
    const evLineup = num(s.evLineup);
    out.push({ side: s.side as string, win: p[0]!, halfWin: p[1]!, push: p[2]!, halfLoss: p[3]!, loss: p[4]!, fair: num(s.fair), ...(ev === null ? {} : { ev }), ...(evLineup === null ? {} : { evLineup }) });
  }
  return out.slice(0, 2);
}

function prices(raw: unknown, market: FbMarket): Record<string, number> {
  const out: Record<string, number> = {};
  const src = obj(raw) ?? {};
  for (const side of SIDES[market]) {
    const p = num(src[side]);
    if (p !== null && p > 1) out[side] = p;
  }
  return out;
}

function advice(raw: unknown, market: FbMarket): FbAdvice | undefined {
  const a = obj(raw);
  const verdict = (["bet", "consider", "skip"] as const).find((v) => v === a?.verdict);
  if (!a || !verdict) return undefined;
  const reasons = (Array.isArray(a.reasons) ? a.reasons : []).filter((r): r is string => typeof r === "string" && ADVICE_REASONS.has(r)).slice(0, 8);
  return { verdict, side: SIDES[market].includes(a.side as string) ? (a.side as string) : null, ev: num(a.ev), reasons };
}

function priceBlock(raw: unknown, market: FbMarket): FbPrice | null {
  const b = obj(raw);
  const line = num(b?.line);
  if (!b || line === null) return null;
  const pick = SIDES[market].includes(b.pick as string) ? (b.pick as string) : null;
  const adv = advice(b.advice, market);
  return { line, prices: prices(b.prices, market), margin: num(b.margin), sides: sides(b.sides, market), pick, ...(adv ? { advice: adv } : {}) };
}

function cellQuotes(raw: unknown, market: FbMarket): FbCellQuote[] {
  const out: FbCellQuote[] = [];
  for (const q of list(raw)) {
    const block = priceBlock(q, market);
    const id = text(q.id, 96);
    if (block && ID_RE.test(id)) out.push({ ...block, id, book: text(q.book, 32), takenAt: text(q.takenAt, 20) });
  }
  return out.slice(0, 20);
}

function lineupShift(raw: unknown, market: FbMarket): FbLineupShift | undefined {
  const l = obj(raw);
  const expected = num(l?.expected);
  const shift = num(l?.shift);
  if (!l || expected === null || shift === null) return undefined;
  const moved = list(l.sides)
    .filter((s) => SIDES[market].includes(s.side as string))
    .map((s) => ({ side: s.side as string, fair: num(s.fair), fairShift: num(s.fairShift) }))
    .slice(0, 2);
  return { expected, shift, mainLine: num(l.mainLine), sides: moved };
}

function teamNews(raw: unknown): FbTeamNews | null {
  const t = obj(raw);
  const signal = num(t?.signal);
  if (!t || signal === null) return null;
  const missing = list(t.missing)
    .map((p) => ({ name: text(p.name, 40), share: num(p.share) ?? 0 }))
    .filter((p) => p.name)
    .slice(0, 12);
  return { matches: num(t.matches) ?? 0, lineup: num(t.lineup), absence: num(t.absence), signal, missing };
}

function matchLineups(raw: unknown): FbMatch["lineups"] {
  const l = obj(raw);
  const basis = (["lineups", "injuries"] as const).find((b) => b === l?.basis);
  const home = teamNews(l?.home);
  const away = teamNews(l?.away);
  return l && basis && home && away ? { basis, fetchedAt: text(l.fetchedAt, 20), home, away } : undefined;
}

function cell(raw: unknown, market: FbMarket, period: FbPeriod): FbCell {
  const c = obj(raw);
  const evidence = (["market", "baseline", "derived"] as const).find((e) => e === c?.evidence) ?? "derived";
  if (!c || (c.status !== "ok" && c.status !== "degraded")) {
    return { status: "unavailable", evidence, expected: null, mainLine: null, lines: [], market: null, quotes: [], ...(text(c?.reason, 80) ? { reason: text(c?.reason, 80) } : {}) };
  }
  const lines = list(c.lines)
    .map((l) => ({ line: num(l.line), sides: sides(l.sides, market) }))
    .filter((l): l is { line: number; sides: FbSide[] } => l.line !== null && l.sides.length === 2)
    .slice(0, 40);
  void period;
  const shift = lineupShift(c.lineup, market);
  return { status: c.status, evidence, expected: num(c.expected), mainLine: num(c.mainLine), lines, market: priceBlock(c.market, market), quotes: cellQuotes(c.quotes, market), ...(shift ? { lineup: shift } : {}), ...(text(c.reason, 80) ? { reason: text(c.reason, 80) } : {}) };
}

/**
 * The tool's predictions as the page may show them. The tool is written by
 * agents and team names come from a file on the web, so nothing is passed
 * through as found: every field is typed and capped.
 */
export function sanitizePredictions(raw: unknown): FbPredictSnapshot["predictions"] {
  const doc = obj(raw);
  if (!doc || doc.schemaVersion !== 1) return null;
  const through = obj(doc.dataThrough) ?? {};
  const matches: FbMatch[] = [];
  for (const m of list(doc.matches)) {
    const id = text(m.id, 96);
    const league = text(m.league, 4);
    const home = text(m.home, 60);
    const away = text(m.away, 60);
    if (!ID_RE.test(id) || !(FB_LEAGUES as readonly string[]).includes(league) || !home || !away || !/^\d{4}-\d{2}-\d{2}$/.test(text(m.date, 10))) continue;
    const src = obj(m.markets) ?? {};
    const markets = Object.fromEntries(
      FB_MARKETS.map((mk) => [mk, Object.fromEntries(FB_PERIODS.map((p) => [p, cell(obj(src[mk])?.[p], mk, p)]))]),
    ) as FbMatch["markets"];
    const lineups = matchLineups(m.lineups);
    matches.push({
      id,
      league,
      date: text(m.date, 10),
      kickoffUtc: text(m.kickoffUtc, 20) || null,
      home,
      away,
      warnings: (Array.isArray(m.warnings) ? m.warnings : []).map((w) => text(w, 80)).filter(Boolean).slice(0, 8),
      ...(lineups ? { lineups } : {}),
      markets,
    });
    if (matches.length >= MAX_MATCHES) break;
  }
  return {
    generatedAt: text(doc.generatedAt, 20),
    today: text(doc.today, 10),
    dataThrough: Object.fromEntries(FB_LEAGUES.map((l) => [l, text(through[l], 10) || null])),
    minEdge: num(doc.minEdge) ?? 0,
    matches,
  };
}

export function sanitizeBacktest(raw: unknown): FbPredictSnapshot["backtest"] {
  const doc = obj(raw);
  if (!doc || doc.schemaVersion !== 1) return null;
  const cells: FbBacktestCell[] = [];
  for (const c of list(doc.cells)) {
    const league = text(c.league, 4);
    if (!(FB_LEAGUES as readonly string[]).includes(league) || !isMarket(c.market) || !isPeriod(c.period)) continue;
    const ll = obj(c.pmfLogLoss);
    const lt = obj(c.pmfLogLossTest);
    const four = lt ? [num(lt.n), num(lt.model), num(lt.baseline0), num(lt.baseline1)] : [];
    const vm = obj(c.vsMarket);
    const ec = obj(c.economics);
    const three = ll ? [num(ll.model), num(ll.baseline0), num(ll.baseline1)] : [];
    const vs = vm ? [num(vm.n), num(vm.model), num(vm.market), num(vm.margin), num(vm.noSkill)] : [];
    cells.push({
      league,
      market: c.market,
      period: c.period,
      evidence: (["market", "baseline", "derived"] as const).find((e) => e === c.evidence) ?? "derived",
      n: num(c.n) ?? 0,
      pmfLogLoss: three.length && three.every((x) => x !== null) ? { model: three[0]!, baseline0: three[1]!, baseline1: three[2]! } : null,
      pmfLogLossTest: four.length && four.every((x) => x !== null) ? { n: four[0]!, model: four[1]!, baseline0: four[2]!, baseline1: four[3]! } : null,
      vsMarket: vs.length && vs.every((x) => x !== null) ? { n: vs[0]!, model: vs[1]!, market: vs[2]!, margin: vs[3]!, noSkill: vs[4]! } : null,
      economics: ec ? { minEdge: num(ec.minEdge) ?? 0, bets: num(ec.bets) ?? 0, roi: num(ec.roi), roiLow: num(ec.roiLow), roiHigh: num(ec.roiHigh) } : null,
      ece: num(obj(c.calibration)?.ece),
      mechanisms: list(c.mechanisms).map((m) => ({ name: text(m.name, 30), on: m.on === true, gain: num(m.gain) })).filter((m) => m.name).slice(0, 6),
      verdict: text(c.verdict, 40),
    });
    if (cells.length >= 18) break;
  }
  const seasons = (v: unknown) => (Array.isArray(v) ? v.map((s) => text(s, 6)).filter(Boolean).slice(0, 20) : []);
  return { generatedAt: text(doc.generatedAt, 20), evalSeasons: seasons(doc.evalSeasons), testSeasons: seasons(doc.testSeasons), ablation: doc.ablation === true, cells };
}

export function sanitizeLedger(raw: unknown): FbPredictSnapshot["ledger"] {
  const doc = obj(raw);
  if (!doc || doc.schemaVersion !== 1) return { quotes: [], summary: [] };
  const quotes: FbQuote[] = [];
  for (const q of list(doc.quotes)) {
    const id = text(q.id, 64);
    const line = num(q.line);
    if (!ID_RE.test(id) || !isMarket(q.market) || !isPeriod(q.period) || line === null) continue;
    if (!(FB_LEAGUES as readonly string[]).includes(text(q.league, 4))) continue;
    const market = q.market;
    const ev = obj(q.evaluation);
    const st = obj(q.settlement);
    const value = num(st?.value);
    quotes.push({
      id,
      matchId: text(q.matchId, 96),
      league: text(q.league, 4),
      date: text(q.date, 10),
      home: text(q.home, 60),
      away: text(q.away, 60),
      market,
      period: q.period,
      line,
      prices: prices(q.prices, market),
      book: text(q.book, 32),
      takenAt: text(q.takenAt, 20),
      margin: num(q.margin),
      evaluation: ev
        ? { evaluatedAt: text(ev.evaluatedAt, 20), late: ev.late === true, dataThrough: text(ev.dataThrough, 10), sides: sides(ev.sides, market), pick: SIDES[market].includes(ev.pick as string) ? (ev.pick as string) : null }
        : null,
      settlement:
        st && value !== null
          ? {
              settledAt: text(st.settledAt, 20),
              value,
              sides: list(st.sides)
                .filter((s) => SIDES[market].includes(s.side as string) && STATES.has(s.state as string) && num(s.profit) !== null)
                .map((s) => ({ side: s.side as string, state: s.state as string, profit: s.profit as number }))
                .slice(0, 2),
            }
          : null,
      status: (["open", "settled", "no_result", "void"] as const).find((s) => s === q.status) ?? "open",
    });
  }
  const summary: FbLedgerRow[] = [];
  for (const r of list(doc.summary)) {
    if (!(FB_LEAGUES as readonly string[]).includes(text(r.league, 4)) || !isMarket(r.market) || !isPeriod(r.period)) continue;
    const ll = obj(r.logLoss);
    const three = ll ? [num(ll.n), num(ll.model), num(ll.market)] : [];
    summary.push({
      league: text(r.league, 4),
      market: r.market,
      period: r.period,
      quotes: num(r.quotes) ?? 0,
      settled: num(r.settled) ?? 0,
      picks: num(r.picks) ?? 0,
      profit: num(r.profit) ?? 0,
      roi: num(r.roi),
      roiLow: num(r.roiLow),
      roiHigh: num(r.roiHigh),
      margin: num(r.margin),
      noSkill: num(r.noSkill),
      logLoss: three.length && three.every((x) => x !== null) ? { n: three[0]!, model: three[1]!, market: three[2]! } : null,
    });
    if (summary.length >= 18) break;
  }
  // Newest quote first.
  return { quotes: quotes.sort((a, b) => b.takenAt.localeCompare(a.takenAt) || b.id.localeCompare(a.id)).slice(0, MAX_QUOTES), summary };
}

export class FbPredictService extends EventEmitter {
  private readonly python: string;
  private readonly stateDir: string;
  private readonly now: () => number;
  private runs: FbRun[] = [];
  private current: FbRun | null = null;
  private abort: AbortController | null = null;
  private timer: NodeJS.Timeout | null = null;
  private bootMs = 0;
  /** Changes whenever the files the page shows were read again; the page reloads its data only then. */
  private dataRev = 0;
  /** Pre-kickoff runs already started, by kickoff time: how many and when the last one began. */
  private lineupTries = new Map<string, { n: number; at: number }>();
  /** One quote command at a time, and never beside a run: the tool holds a lock on its data folder. */
  private busy = false;
  private seq = 0;
  private predictions: FbPredictSnapshot["predictions"] = null;
  private backtest: FbPredictSnapshot["backtest"] = null;
  private ledger: FbPredictSnapshot["ledger"] = { quotes: [], summary: [] };
  private sample = false;
  private lastCheck: FbPredictSnapshot["check"] = null;
  private closed = false;

  constructor(private readonly deps: FbPredictDeps) {
    super();
    this.python = deps.python ?? path.join(deps.dir, "py");
    this.stateDir = deps.dataDir ?? path.resolve(process.cwd(), "data", "fbpredict");
    this.now = deps.now ?? Date.now;
  }

  async init(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(path.join(this.stateDir, "runs.json"), "utf8"));
      this.runs = Array.isArray(parsed) ? (parsed.filter((r) => obj(r)) as FbRun[]) : [];
    } catch {
      this.runs = [];
    }
    // A restart must not repeat the line-up fetch a run already made for a kickoff still ahead.
    for (const r of this.runs) {
      if (r.kind !== "lineup") continue;
      for (const k of Array.isArray(r.kickoffs) ? r.kickoffs : []) {
        if (typeof k !== "string" || !(Date.parse(k) > this.now())) continue;
        const prev = this.lineupTries.get(k);
        this.lineupTries.set(k, { n: (prev?.n ?? 0) + 1, at: Math.max(prev?.at ?? 0, Date.parse(r.startedAt)) });
      }
    }
    for (const r of this.runs) {
      if (!r.endedAt) Object.assign(r, { endedAt: this.iso(), ok: false, error: "Dashboard đã dừng khi lượt này đang chạy." });
    }
    await this.reload();
    if (this.ready()) void this.check();
    this.bootMs = this.now();
    if (this.deps.slots.length || (this.deps.lineupLeadMin && this.deps.apiPull)) {
      this.timer = setInterval(() => this.tick(), TICK_MS);
      this.timer.unref();
    }
  }

  /** The tool can run once it has its command line; before that the page shows the contract's sample files. */
  private ready(): boolean {
    return existsSync(path.join(this.deps.dir, "maxwell", "__main__.py"));
  }

  /** The API-Football step runs when a key is set and the tool already has that part (its `apisync.py`). */
  private apiReady(): boolean {
    return this.deps.apiPull === true && existsSync(path.join(this.deps.dir, "maxwell", "apisync.py"));
  }

  snapshot(): FbPredictSnapshot {
    return { ...this.statusSnapshot(), dir: this.deps.dir, predictions: this.predictions, backtest: this.backtest, ledger: this.ledger };
  }

  /** Everything but the three data files: what the page is sent on each change; it reloads the rest when `rev` moves. */
  statusSnapshot(): FbPredictStatus {
    const next = this.nextRunMs();
    const lineup = this.lineupDue();
    return {
      rev: this.dataRev,
      ready: this.ready(),
      sample: this.sample,
      slots: this.deps.slots.map(formatSlot),
      api: this.apiReady(),
      nextRunAt: next ? new Date(next).toISOString() : null,
      nextLineupAt: lineup ? new Date(lineup.at).toISOString() : null,
      check: this.lastCheck,
      current: this.current,
      runs: this.runs.slice(0, 10),
    };
  }

  /** The tool's own `check`: configuration reads and every season file is there — no network. */
  private checkInFlight: Promise<FbPredictSnapshot["check"]> | null = null;
  check(): Promise<FbPredictSnapshot["check"]> {
    return (this.checkInFlight ??= this.runCheck().finally(() => {
      this.checkInFlight = null;
    }));
  }

  private async runCheck(): Promise<FbPredictSnapshot["check"]> {
    if (!this.ready()) {
      this.lastCheck = { ok: false, problems: ["Công cụ chưa có dòng lệnh (thiếu maxwell/__main__.py): chờ Công ty AI viết xong Goal 5."], checkedAt: this.iso() };
    } else {
      const r = await this.exec(["check"], 60_000);
      const parsed = obj(r.json);
      const problems = (Array.isArray(parsed?.problems) ? parsed!.problems : []).map((p) => text(p, 200)).filter(Boolean).slice(0, 20);
      this.lastCheck = { ok: r.code === 0 && parsed?.ok === true, problems: problems.length ? problems : r.code === 0 ? [] : [r.error ?? `Lệnh check thoát với mã ${r.code}.`], checkedAt: this.iso() };
    }
    this.emit("change");
    return this.lastCheck;
  }

  /** Starts a run and returns at once; the page follows it through `change` events. */
  startRun(trigger: FbRun["trigger"] = "manual", kind: FbRun["kind"] = "daily", opts: { kickoffs?: string[] } = {}): FbRun {
    if (!this.ready()) throw new UserError("Công cụ chưa có dòng lệnh (thiếu maxwell/__main__.py). Trang đang hiện dữ liệu mẫu.");
    if (this.current || this.busy) throw new UserError("Đang chạy — chờ lượt này xong đã.");
    const run: FbRun = { id: `run-${this.now()}`, trigger, kind, startedAt: this.iso() };
    if (opts.kickoffs?.length) run.kickoffs = [...opts.kickoffs];
    this.current = run;
    this.abort = new AbortController();
    this.emit("change");
    void this.finish(run, this.abort.signal);
    return run;
  }

  stopRun(): { stopped: boolean } {
    if (!this.current || !this.abort) throw new UserError("Không có lượt nào đang chạy.");
    this.current.userStopped = true;
    this.abort.abort();
    return { stopped: true };
  }

  /**
   * Records a bookmaker's quote the owner typed in (line and prices for one
   * cell of one upcoming match). The match itself is taken from the tool's
   * own predictions, never from the request.
   */
  async addQuote(input: FbQuoteInput): Promise<FbQuote> {
    const match = this.predictions?.matches.find((m) => m.id === input.matchId);
    if (!match || this.sample) throw new UserError("Không tìm thấy trận này trong danh sách sắp đá.");
    if (!isMarket(input.market) || !isPeriod(input.period)) throw new UserError("Loại cược hoặc hiệp không hợp lệ.");
    const line = Number(input.line);
    if (!Number.isFinite(line) || Math.abs(line * 4 - Math.round(line * 4)) > 1e-9) throw new UserError("Mốc phải là bội số của 0,25 (ví dụ -0.75, 2.5, 9).");
    const given: Record<string, number> = {};
    for (const side of SIDES[input.market]) {
      const raw = input.prices?.[side];
      if (raw === undefined || raw === null || raw === "") continue;
      const p = Number(raw);
      if (!Number.isFinite(p) || p <= 1 || p > 1000) throw new UserError("Giá phải là số thập phân lớn hơn 1 (ví dụ 1.92).");
      given[side] = p;
    }
    if (!Object.keys(given).length) throw new UserError("Nhập giá của ít nhất một cửa.");
    const book = (input.book ?? "").trim() || "1xbet";
    if (!/^[A-Za-z0-9_.-]{1,32}$/.test(book)) throw new UserError("Tên nhà cái chỉ gồm chữ không dấu, số, dấu chấm, gạch (tối đa 32 ký tự).");
    const takenAt = `${this.iso().slice(0, 19)}Z`;
    const id = `q-${takenAt.replace(/[-:]/g, "")}-${String(++this.seq % 100).padStart(2, "0")}`;
    const quote = { id, league: match.league, date: match.date, home: match.home, away: match.away, market: input.market, period: input.period, line, prices: given, book, takenAt };
    await this.oddsAdd([quote]);
    const saved = this.ledger.quotes.find((q) => q.id === id);
    if (!saved) throw new Error("Công cụ không ghi kèo vào sổ.");
    return saved;
  }

  /** Marks a quote as void (typed wrong): it stays in the ledger but no longer counts. */
  async voidQuote(id: string): Promise<{ voided: boolean }> {
    const found = this.ledger.quotes.find((q) => q.id === id);
    if (!found || this.sample) throw new UserError("Không có kèo mang mã này.");
    if (found.status === "void") throw new UserError("Kèo này đã huỷ rồi.");
    await this.oddsAdd([{ id, void: true }]);
    return { voided: true };
  }

  private async oddsAdd(quotes: Record<string, unknown>[]): Promise<void> {
    if (!this.ready()) throw new UserError("Công cụ chưa có dòng lệnh (thiếu maxwell/__main__.py).");
    if (this.current || this.busy) throw new UserError("Công cụ đang chạy — thử lại sau khi lượt này xong.");
    this.busy = true;
    const file = path.join(this.stateDir, `quotes-${this.now()}.json`);
    try {
      await mkdir(this.stateDir, { recursive: true });
      await writeFileAtomic(file, JSON.stringify({ schemaVersion: 1, quotes }));
      const r = await this.exec(["odds-add", "--file", file], 5 * 60_000);
      if (r.code === 4) throw new UserError("Công cụ đang có một lượt chạy khác giữ khoá (data/.lock).");
      if (r.code !== 0) throw new Error(`Lệnh odds-add thoát với mã ${r.code}${r.error ? `: ${r.error}` : ""}`);
      const rejected = list(obj(r.json)?.rejected);
      if (rejected.length) {
        const reason = text(rejected[0].reason, 40);
        throw new UserError(`Công cụ từ chối kèo: ${REJECT_TEXT[reason] ?? reason}.`);
      }
    } finally {
      await rm(file, { force: true });
      this.busy = false;
      await this.reload().catch(() => undefined);
      this.emit("change");
    }
  }

  /** What needs a look, for the count on the page switcher: a tool that is not ready to run, a failed last run. Nothing before the tool exists. */
  attentionCount(): number {
    if (!this.ready()) return 0;
    const last = this.runs[0];
    return (this.lastCheck?.ok === false ? 1 : 0) + (last && last.ok === false && !last.userStopped ? 1 : 0);
  }

  async idle(): Promise<void> {
    while (this.current) await new Promise((r) => this.once("finished", r));
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.abort?.abort();
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** The daily runs in the shape the shared slot rule reads (a backtest alone does not cover a slot). */
  private daily() {
    return this.runs.filter((r) => r.kind === "daily").map(({ id, trigger, startedAt, endedAt, ok, error, userStopped }) => ({ id, trigger, startedAt, endedAt, ok, error, userStopped }));
  }

  tick(): void {
    if (this.closed || !this.ready() || this.current || this.busy) return;
    for (const k of this.lineupTries.keys()) if (Date.parse(k) <= this.now()) this.lineupTries.delete(k);
    const at = this.deps.slots.length ? catchUpAt(this.now(), this.deps.slots, this.daily(), this.bootMs) : null;
    if (at !== null && this.now() >= at) return void this.startRun("timer");
    const due = this.lineupDue();
    if (!due || this.now() < due.at) return;
    for (const k of due.kickoffs) this.lineupTries.set(k, { n: (this.lineupTries.get(k)?.n ?? 0) + 1, at: this.now() });
    this.startRun("timer", "lineup", { kickoffs: due.kickoffs });
  }

  /**
   * The next pre-kickoff run: `lineupLeadMin` before a kickoff of an upcoming
   * match, and once more 10 minutes before it when a match of that kickoff
   * still has no official line-ups (they come out 20–40 minutes before).
   * `kickoffs` are every kickoff that run serves.
   */
  private lineupDue(): { at: number; kickoffs: string[] } | null {
    const lead = this.deps.lineupLeadMin;
    if (!lead || !this.apiReady() || this.sample || !this.predictions) return null;
    const now = this.now();
    const groups = new Map<string, FbMatch[]>();
    for (const m of this.predictions.matches) {
      const k = m.kickoffUtc && Date.parse(m.kickoffUtc) > now ? m.kickoffUtc : null;
      if (k) groups.set(k, [...(groups.get(k) ?? []), m]);
    }
    const dues: { at: number; kickoff: string }[] = [];
    for (const [kickoff, matches] of groups) {
      const ko = Date.parse(kickoff);
      const tried = this.lineupTries.get(kickoff);
      const retry = ko - LINEUP_RETRY_MIN * 60_000;
      if (!tried) dues.push({ at: ko - lead * 60_000, kickoff });
      else if (tried.n === 1 && tried.at < retry && matches.some((m) => m.lineups?.basis !== "lineups")) dues.push({ at: retry, kickoff });
    }
    if (!dues.length) return null;
    const at = Math.min(...dues.map((d) => d.at));
    // One run serves every kickoff already due when it starts.
    return { at, kickoffs: dues.filter((d) => d.at <= Math.max(at, now)).map((d) => d.kickoff) };
  }

  private nextRunMs(): number | null {
    if (!this.deps.slots.length || !this.ready()) return null;
    return catchUpAt(this.now(), this.deps.slots, this.daily(), this.bootMs) ?? nextSlot(this.now(), this.deps.slots);
  }

  private async finish(run: FbRun, signal: AbortSignal): Promise<void> {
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
    run.matches = this.predictions?.matches.length ?? 0;
    this.runs = [run, ...this.runs].slice(0, MAX_RUNS);
    this.current = null;
    this.abort = null;
    try {
      await mkdir(this.stateDir, { recursive: true });
      await writeFileAtomic(path.join(this.stateDir, "runs.json"), JSON.stringify(this.runs, null, 2));
    } catch (err) {
      console.warn(`FbPredict: không ghi được lịch sử lượt chạy: ${(err as Error).message}`);
    }
    this.emit("change");
    this.emit("finished", run);
  }

  private async pipeline(run: FbRun, signal: AbortSignal): Promise<void> {
    const step = async (name: FbStep, args: string[]) => {
      run.step = name;
      this.emit("change");
      const r = await this.exec(args, STEP_TIMEOUT_MS[name], signal);
      if (r.code === 4) throw new Error("Công cụ đang có một lượt chạy khác giữ khoá (data/.lock).");
      if (r.code !== 0) throw new Error(`Lệnh ${name} thoát với mã ${r.code}${r.error ? `: ${r.error}` : ""}`);
      return obj(r.json) ?? {};
    };
    if (run.kind === "backtest") return void (await step("backtest", ["backtest"]));
    if (run.kind === "lineup") {
      await this.apiPull(run, signal);
      if (run.api?.error) throw new Error(`Bước API-Football lỗi (${run.api.error}).`);
      return void (await step("predict", ["predict"]));
    }
    const updated = await step("update", ["update"]);
    const failed = list(updated.failed).map((f) => text(f.file, 40)).filter(Boolean).slice(0, 40);
    if (failed.length) run.failedFiles = failed;
    if (this.apiReady()) await this.apiPull(run, signal);
    await step("settle", ["settle"]);
    await step("predict", ["predict"]);
    const age = this.backtest?.generatedAt && !this.sample ? this.now() - Date.parse(this.backtest.generatedAt) : Infinity;
    if (!(age < BACKTEST_MAX_AGE_MS)) await step("backtest", ["backtest"]);
  }

  /**
   * API-Football only adds to what the season files give, so a failure here is
   * noted on the run and the day's predictions go on. A tool whose command
   * line does not know `api-pull` yet (`usage`) is not a failure.
   */
  private async apiPull(run: FbRun, signal: AbortSignal): Promise<void> {
    run.step = "api";
    this.emit("change");
    const r = await this.exec(["api-pull"], STEP_TIMEOUT_MS.api, signal, [API_KEY_ENV]);
    if (signal.aborted) throw new Error("Đã dừng.");
    if (r.code === 4) throw new Error("Công cụ đang có một lượt chạy khác giữ khoá (data/.lock).");
    const pulled = obj(r.json) ?? {};
    if (r.code === 0) {
      const unmapped = (Array.isArray(pulled.unmapped) ? pulled.unmapped : []).filter((s): s is string => typeof s === "string").map((s) => text(s, 80)).filter(Boolean).slice(0, 20);
      run.api = { requests: num(pulled.requests) ?? 0, quotes: num(obj(pulled.quotes)?.added) ?? 0, labels: num(pulled.labels) ?? 0, failed: list(pulled.failed).length, lineups: num(pulled.lineups) ?? 0, injuries: num(pulled.injuries) ?? 0, budgetExhausted: pulled.budgetExhausted === true, unmapped };
    }
    else if (obj(pulled.error)?.code !== "usage") run.api = { requests: 0, quotes: 0, labels: 0, failed: 0, error: `mã ${r.code}${r.error ? `: ${r.error}` : ""}`.slice(0, 300) };
  }

  /** Reads what the tool last wrote; before the tool can run, the sample files of its contract. */
  private async reload(): Promise<void> {
    const readJson = async (file: string): Promise<unknown> => {
      try {
        return JSON.parse(await readFile(file, "utf8"));
      } catch {
        return undefined;
      }
    };
    this.sample = !this.ready();
    const at = this.sample
      ? (name: string) => path.join(this.deps.dir, "tests", "samples", `${name}.sample.json`)
      : (name: string) => path.join(this.deps.dir, "data", `${name}.json`);
    const [p, b, l] = await Promise.all([readJson(at("predictions")), readJson(at("backtest")), readJson(at("ledger"))]);
    this.predictions = sanitizePredictions(p);
    this.backtest = sanitizeBacktest(b);
    this.ledger = sanitizeLedger(l);
    const voidIds = new Set(this.ledger.quotes.filter((q) => q.status === "void").map((q) => q.id));
    if (voidIds.size && this.predictions) {
      for (const m of this.predictions.matches) {
        for (const market of Object.values(m.markets)) {
          for (const cell of Object.values(market)) cell.quotes = cell.quotes?.filter((q) => !voidIds.has(q.id));
        }
      }
    }
    this.dataRev += 1;
  }

  private exec(args: string[], timeoutMs: number, signal?: AbortSignal, keep: string[] = []): Promise<{ code: number; json?: unknown; error?: string }> {
    return new Promise((resolve) => {
      execFile(
        this.python,
        ["-m", "maxwell", ...args],
        { cwd: this.deps.dir, timeout: timeoutMs, signal, maxBuffer: 4 * 1024 * 1024, env: childEnv({ PYTHONDONTWRITEBYTECODE: "1" }, { keep }) },
        (err, stdout, stderr) => {
          const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
          let json: unknown;
          const last = String(stdout).trim().split("\n").pop() ?? "";
          try {
            json = last ? JSON.parse(last) : undefined;
          } catch {
            json = undefined;
          }
          const message = text(obj(obj(json)?.error)?.message, 300);
          const tail = String(stderr).trim().split("\n").pop()?.slice(0, 300);
          const timedOut = Boolean(err && (err as { killed?: boolean }).killed && !signal?.aborted);
          resolve({ code, json, error: code === 0 ? undefined : timedOut ? `Quá thời gian chờ (${Math.round(timeoutMs / 60_000)} phút).` : message || tail || (err as Error | null)?.message.slice(0, 300) });
        },
      );
    });
  }
}
