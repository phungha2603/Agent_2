import type { TrendRun } from "./trendRadar.js";
import { DAY_MS, dayStart, formatSlot, longestGapMs, slotTimes, VN_OFFSET_MS } from "./trendSlots.js";

/**
 * Daily measurements of the Trend Radar tab, computed from the run history
 * the service already keeps: the same numbers feed the page, the end-of-day
 * Telegram message and `npm run trends:report`. Days are Vietnam calendar days.
 */

export interface TrendReportDay {
  /** YYYY-MM-DD in Vietnam time. */
  date: string;
  runs: number;
  failedRuns: number;
  /** Timer slots that had come by then that day; null when the timer is off or the day is before the first timer run. */
  expected: number | null;
  /** Slots with no good run to show for them: the dashboard stayed closed or the machine asleep. */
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
  /** Timer times of day, e.g. ["09:00", "21:00"]; empty = timer off. */
  slots: string[];
  days: TrendReportDay[];
  warnings: string[];
}

const vnDate = (ms: number) => new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 10);

export function buildReport(runs: TrendRun[], nowMs: number, opts: { slots: number[]; days?: number; failingFeeds?: string[] }): TrendReport {
  const dayCount = Math.max(1, Math.min(opts.days ?? 7, 30));
  const todayStart = dayStart(nowMs);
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
    if (opts.slots.length && date >= firstTimerDate) {
      const times = slotTimes(start, opts.slots).filter((t) => t <= nowMs);
      // Slots before the one the first timer run answered are from when the timer was still off.
      const first = date === firstTimerDate ? Math.max(0, times.filter((t) => t <= firstTimerMs).length - 1) : 0;
      expected = times.length - first;
    }
    const checks = good.reduce((n, r) => n + (r.feedsTotal ?? 0), 0);
    const okChecks = good.reduce((n, r) => n + (r.feedsOk ?? 0), 0);
    days.push({
      date,
      runs: mine.length,
      failedRuns: mine.length - good.length,
      expected,
      missed: expected === null ? 0 : Math.max(0, expected - good.length),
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
  const gapHours = (longestGapMs(opts.slots) * 2) / 3_600_000;
  if (opts.slots.length && latest && nowMs - Date.parse(latest.startedAt) > gapHours * 3_600_000) {
    warnings.push(`Đã hơn ${gapHours} giờ chưa có lượt thu nào: dashboard có đang chạy không?`);
  }
  const missed = days.reduce((n, d) => n + d.missed, 0);
  if (missed) warnings.push(`Lỡ ${missed} mốc hẹn giờ trong ${days.length} ngày (dashboard không mở hoặc máy ngủ).`);
  const lastShare = [...days].reverse().find((d) => d.classifiedShare !== null)?.classifiedShare;
  if (lastShare !== null && lastShare !== undefined && lastShare < 0.5) {
    warnings.push(`Mới ${Math.round(lastShare * 100)}% chủ đề trên tab đã được Gemini phân loại; mỗi lượt chỉ phân loại tối đa 120 chủ đề, cân nhắc tăng classify.maxBatchesPerRun.`);
  }
  if (opts.failingFeeds?.length) warnings.push(`${opts.failingFeeds.length} nguồn đang lỗi: ${opts.failingFeeds.slice(0, 6).join(", ")}${opts.failingFeeds.length > 6 ? "…" : ""}`);

  return { generatedAt: new Date(nowMs).toISOString(), slots: opts.slots.map(formatSlot), days, warnings };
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
