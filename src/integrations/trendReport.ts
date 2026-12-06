import type { TrendRun } from "./trendRadar.js";

/**
 * Daily measurements of the Trend Radar tab, computed from the run history
 * the service already keeps: the same numbers feed the page, the end-of-day
 * Telegram message and `npm run trends:report`. Days are Vietnam calendar days.
 */

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

export interface TrendReportDay {
  /** YYYY-MM-DD in Vietnam time. */
  date: string;
  runs: number;
  failedRuns: number;
  /** Timer slots that should have run that day; null when the timer is off or the day is before the first recorded run. */
  expected: number | null;
  /** Timer slots with no timer run: the dashboard was off or the machine asleep. */
  missed: number;
  /** Topics the page showed after the day's last good run, and how many of them were new. */
  topics: number | null;
  newTopics: number | null;
  /** Share (0–1) of those topics Gemini had classified. */
  classifiedShare: number | null;
  /** Gemini (agy) batches asked and answered over the day. */
  agyAsked: number;
  agyAnswered: number;
  /** Source checks (one per feed per good run) and how many failed. */
  feedChecks: number;
  feedFailures: number;
}

export interface TrendReport {
  generatedAt: string;
  intervalHours: number;
  days: TrendReportDay[];
  warnings: string[];
}

const vnDate = (ms: number) => new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 10);

/** How many timer slots a day has had by `untilMs` (the whole day when it is over). */
function slotsByNow(dayStartMs: number, untilMs: number, intervalHours: number): number {
  const stepMs = intervalHours * 3_600_000;
  const span = Math.min(untilMs, dayStartMs + DAY_MS - 1) - dayStartMs;
  return Math.floor(span / stepMs) + 1;
}

export function buildReport(runs: TrendRun[], nowMs: number, opts: { intervalHours: number; days?: number; failingFeeds?: string[] }): TrendReport {
  const dayCount = Math.max(1, Math.min(opts.days ?? 7, 30));
  const todayStart = Math.floor((nowMs + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
  const finished = runs.filter((r) => r.endedAt && Number.isFinite(Date.parse(r.startedAt)));
  const firstRunMs = finished.reduce((m, r) => Math.min(m, Date.parse(r.startedAt)), Infinity);
  const firstDate = Number.isFinite(firstRunMs) ? vnDate(firstRunMs) : "9999-12-31";
  // Slots before the first timer run (the timer was still off) are not "missed".
  const firstTimerMs = finished.filter((r) => r.trigger === "timer").reduce((m, r) => Math.min(m, Date.parse(r.startedAt)), Infinity);
  const firstTimerDate = Number.isFinite(firstTimerMs) ? vnDate(firstTimerMs) : "9999-12-31";

  const days: TrendReportDay[] = [];
  for (let i = dayCount - 1; i >= 0; i--) {
    const start = todayStart - i * DAY_MS;
    const date = vnDate(start);
    const mine = finished.filter((r) => vnDate(Date.parse(r.startedAt)) === date).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const good = mine.filter((r) => r.ok);
    const lastGood = good[good.length - 1];
    let expected: number | null = null;
    if (opts.intervalHours > 0 && date >= firstTimerDate) {
      expected = slotsByNow(start, nowMs, opts.intervalHours);
      if (date === firstTimerDate) expected -= Math.floor((firstTimerMs - start) / (opts.intervalHours * 3_600_000));
    }
    const timerRuns = mine.filter((r) => r.trigger === "timer").length;
    const checks = good.reduce((n, r) => n + (r.feedsTotal ?? 0), 0);
    const okChecks = good.reduce((n, r) => n + (r.feedsOk ?? 0), 0);
    days.push({
      date,
      runs: mine.length,
      failedRuns: mine.length - good.length,
      expected,
      missed: expected === null ? 0 : Math.max(0, expected - timerRuns),
      topics: lastGood?.topics ?? null,
      newTopics: lastGood?.newTopics ?? null,
      classifiedShare: lastGood && lastGood.topics && lastGood.classifiedTopics !== undefined ? lastGood.classifiedTopics / lastGood.topics : null,
      agyAsked: mine.reduce((n, r) => n + (r.classify?.batches ?? 0), 0),
      agyAnswered: mine.reduce((n, r) => n + (r.classify?.answered ?? 0), 0),
      feedChecks: checks,
      feedFailures: checks - okChecks,
    });
  }

  // Days before the first recorded run say nothing; drop them (but keep today).
  const shown = days.filter((d) => d.date >= firstDate);
  days.splice(0, days.length, ...(shown.length ? shown : days.slice(-1)));

  const warnings: string[] = [];
  const latest = [...finished].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (latest && latest.ok === false) warnings.push(`Lượt thu gần nhất lỗi: ${latest.error ?? "không rõ lý do"}`);
  if (opts.intervalHours > 0 && latest && nowMs - Date.parse(latest.startedAt) > opts.intervalHours * 2 * 3_600_000) {
    warnings.push(`Đã hơn ${opts.intervalHours * 2} giờ chưa có lượt thu nào: dashboard có đang chạy không?`);
  }
  const missed = days.reduce((n, d) => n + d.missed, 0);
  if (missed) warnings.push(`Lỡ ${missed} mốc hẹn giờ trong ${days.length} ngày (dashboard tắt hoặc máy ngủ).`);
  const lastShare = [...days].reverse().find((d) => d.classifiedShare !== null)?.classifiedShare;
  if (lastShare !== null && lastShare !== undefined && lastShare < 0.5) {
    warnings.push(`Mới ${Math.round(lastShare * 100)}% chủ đề trên tab đã được Gemini phân loại; mỗi lượt chỉ phân loại tối đa 120 chủ đề, cân nhắc tăng classify.maxBatchesPerRun.`);
  }
  if (opts.failingFeeds?.length) warnings.push(`${opts.failingFeeds.length} nguồn đang lỗi: ${opts.failingFeeds.slice(0, 6).join(", ")}${opts.failingFeeds.length > 6 ? "…" : ""}`);

  return { generatedAt: new Date(nowMs).toISOString(), intervalHours: opts.intervalHours, days, warnings };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** One line per day, newest last; the same text goes to the terminal and to Telegram. */
export function formatDay(d: TrendReportDay): string {
  const [, m, day] = d.date.split("-");
  const parts = [`${day}/${m}`];
  parts.push(d.expected === null ? `${d.runs} lượt` : `${d.runs} lượt (lỡ ${d.missed}/${d.expected} mốc)`);
  if (d.failedRuns) parts.push(`${d.failedRuns} lượt lỗi`);
  parts.push(d.topics === null ? "chưa có chủ đề" : `${d.topics} chủ đề${d.newTopics ? ` (${d.newTopics} mới)` : ""}`);
  if (d.classifiedShare !== null) parts.push(`phân loại ${pct(d.classifiedShare)}`);
  parts.push(`agy ${d.agyAnswered}/${d.agyAsked} lô`);
  parts.push(d.feedChecks ? `nguồn lỗi ${d.feedFailures}/${d.feedChecks} (${pct(d.feedFailures / d.feedChecks)})` : "nguồn lỗi —");
  return parts.join(" · ");
}

export function formatReport(report: TrendReport): string {
  const lines = report.days.map(formatDay);
  if (report.warnings.length) lines.push("", ...report.warnings.map((w) => `Cảnh báo: ${w}`));
  return lines.join("\n");
}
