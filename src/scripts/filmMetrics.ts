import { readFile } from "node:fs/promises";
import path from "node:path";
import { METRIC_TARGETS, filmMetrics, formatFilmMetrics, type MetricJob } from "../integrations/video/filmMetrics.js";
import { measureMix } from "../integrations/video/music.js";

/**
 * Prints the seven indicators of every built styled film (first-round notes, declined notes, fix
 * rounds, the mix, Claude's turns and tokens, the owner's fixes) from data/video/jobs.json, so a
 * film built after a change of the prompts can be set beside the ones before it.
 *   npm run video:film-metrics                 every built styled film
 *   npm run video:film-metrics -- --measure    also measure the mix of films that carry no measurement (ffmpeg, a few seconds each)
 *   npm run video:film-metrics -- 7krp         only the videos whose id ends so
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const measure = args.includes("--measure");
  const only = args.filter((a) => !a.startsWith("--"));
  const dir = path.resolve(process.cwd(), "data", "video");
  const raw: unknown = await readFile(path.join(dir, "jobs.json"), "utf8").then(JSON.parse, () => undefined);
  const jobs = (Array.isArray(raw) ? raw : []) as (MetricJob & { output?: string })[];
  const picked = jobs.filter((j) => j.styled?.builtKey && (!only.length || only.some((x) => j.id.endsWith(x))));
  if (!picked.length) return console.log("Chưa có phim phong cách nào đã dựng xong (data/video/jobs.json).");
  console.log(`Phim phong cách: 7 chỉ số của ${picked.length} phim (cũ nhất trước)\n`);
  for (const job of picked.reverse()) {
    if (measure && job.styled && !job.styled.mix && job.output) job.styled.mix = await measureMix(path.join(dir, "jobs", job.id, job.output)).catch(() => undefined);
    const m = filmMetrics(job);
    if (m) console.log(`${formatFilmMetrics(m)}\n`);
  }
  const real = (list: (typeof picked)) => {
    const v = list.map((j) => filmMetrics(j)?.round1?.real).filter((x): x is number => x !== undefined);
    return `${v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1).replace(".", ",") : "—"} lỗi thật mỗi phim (${v.length} phim)`;
  };
  const withLessons = picked.filter((j) => (j.styled?.lessons?.build?.length ?? 0) > 0);
  console.log(`Lỗi thật ở vòng 1: có bài học dựng: ${real(withLessons)}; không có: ${real(picked.filter((j) => !withLessons.includes(j)))}\n`);
  console.log(`Mục tiêu:\n${METRIC_TARGETS.map((t) => `  ${t}`).join("\n")}`);
  console.log("\nChỉ số 1 với phim dựng trước khi có máy đo: đếm theo từ khoá trong ghi chú của Gemini (cắt, tràn, đè, mép…), nên là ước lượng.");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
