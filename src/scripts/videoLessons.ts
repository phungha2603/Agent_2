import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { LESSON_SEEDS } from "../integrations/video/lessonSeeds.js";
import { VideoLessons } from "../integrations/video/lessons.js";

/**
 * Video lessons from the command line (data/video/lessons.json).
 *   npm run video:lessons -- list   the lessons by stage and status
 *   npm run video:lessons -- seed   load the first batch as pending proposals (once; the dashboard must be off)
 */
const dir = path.resolve(process.cwd(), "data", "video");
const lessons = new VideoLessons(path.join(dir, "lessons.json"));

const dashboardOn = (): Promise<boolean> =>
  new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port: Number(process.env.DASHBOARD_PORT ?? 4000) });
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });

async function main(): Promise<void> {
  const cmd = process.argv[2];
  if (cmd === "list") {
    await lessons.init();
    const all = lessons.list();
    if (!all.length) return console.log("Chưa có bài học nào.");
    for (const stage of ["script", "build"] as const) {
      for (const status of ["accepted", "pending", "dismissed"] as const) {
        const rows = all.filter((l) => l.stage === stage && l.status === status);
        if (!rows.length) continue;
        console.log(`\n[${stage}] ${status} (${rows.length})`);
        for (const l of rows) console.log(`  ${l.id} · gặp ${l.sources.length} lần · ${l.text}`);
      }
    }
    return;
  }
  if (cmd === "seed") {
    if (await dashboardOn()) throw new Error("Tắt dashboard trước khi nạp (dashboard đang giữ danh sách bài học trong bộ nhớ và sẽ ghi đè).");
    await lessons.init();
    const raw: unknown = await readFile(path.join(dir, "jobs.json"), "utf8").then(JSON.parse, () => []);
    const jobs = (Array.isArray(raw) ? raw : []) as { id: string; topic?: string; script?: { title?: string } }[];
    const items = LESSON_SEEDS.map((s) => ({
      stage: s.stage,
      text: s.text,
      evidence: s.evidence,
      sources: s.tails.flatMap((t) => {
        const job = jobs.find((j) => j.id.endsWith(`-${t}`));
        if (!job) {
          console.warn(`Không tìm thấy video ...-${t}, bỏ qua.`);
          return [];
        }
        return [{ jobId: job.id, title: job.script?.title || job.topic || job.id }];
      }),
    }));
    console.log(`Đã thêm ${await lessons.seed(items)} bài (chờ duyệt).`);
    return;
  }
  throw new Error("Dùng: npm run video:lessons -- list | seed");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
