import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createTelegramNotifier } from "../dashboard/telegram.js";
import type { TrendRun } from "../integrations/trendRadar.js";
import { buildReport, formatReport, formatTelegramReport } from "../integrations/trendReport.js";
import { parseSlots } from "../integrations/trendSlots.js";

/**
 * Prints the Trend Radar tab's measurements per day (runs, missed timer slots,
 * share of topics Gemini classified, agy batches, failing sources) from the
 * history the dashboard keeps in data/trendradar/runs.json.
 *   npm run trends:report                 last 7 days
 *   npm run trends:report -- --days 3     fewer or more days (1–30)
 *   npm run trends:report -- --send       also send it to Telegram
 */
async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return undefined;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const at = args.indexOf("--days");
  const days = at >= 0 ? Number(args[at + 1]) : 7;
  const runs = await readJson(path.resolve(process.cwd(), "data", "trendradar", "runs.json"));
  if (!Array.isArray(runs) || !runs.length) return console.log("Chưa có lượt thu nào (data/trendradar/runs.json trống hoặc chưa có). Bấm Thu ngay trên tab Xu hướng trước.");

  // The sources failing right now are the tool's own record of its latest run.
  const toolDir = process.env.TRENDRADAR_DIR?.trim();
  const feeds = toolDir ? await readJson(path.join(toolDir, "data", "runs.json")) : undefined;
  let failing: string[] = [];
  if (Array.isArray(feeds)) {
    const list = feeds.filter((r): r is { runId: string; feedId: string; ok: boolean } => !!r && typeof r.runId === "string" && typeof r.feedId === "string");
    const latest = list.reduce((m, r) => (r.runId > m ? r.runId : m), "");
    failing = list.filter((r) => r.runId === latest && r.ok !== true).map((r) => r.feedId);
  }
  const report = buildReport(runs as TrendRun[], Date.now(), { slots: parseSlots(process.env.TRENDRADAR_SLOTS), days: Number.isFinite(days) ? days : 7, failingFeeds: failing });
  console.log(formatReport(report));
  if (args.includes("--send")) {
    const send = createTelegramNotifier();
    if (!send) return console.log("Chưa cấu hình Telegram (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID) nên không gửi.");
    send("Xu hướng · Báo cáo", formatTelegramReport(report), "/trends");
    await send.flush();
    console.log("Đã gửi Telegram.");
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
