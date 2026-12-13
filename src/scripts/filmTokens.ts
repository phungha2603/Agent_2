import { readFile, readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { formatSessionSinks, sessionSinks } from "../integrations/video/filmTokens.js";

/**
 * Prints where the tokens of a styled film's build went: the biggest tool
 * results and how long each stayed in the context, read from the transcript
 * Claude Code keeps of the build session. Reads only; changes nothing.
 *   npm run video:film-tokens                 the three newest films
 *   npm run video:film-tokens -- ooae hajn    the films whose id ends so
 *   npm run video:film-tokens -- --all ooae   every session of the film (build and fixes), not only the largest
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const every = args.includes("--all");
  const only = args.filter((a) => !a.startsWith("--"));
  const root = path.join(os.homedir(), ".claude", "projects");
  // Claude Code names a session folder after the working directory, every character that is not a letter or a digit turned into "-".
  const prefix = path.join(process.cwd(), "data", "video", "jobs").replace(/[^A-Za-z0-9]/g, "-");
  const dirs = (await readdir(root).catch(() => [] as string[])).filter((d) => d.startsWith(`${prefix}-vid-`) && d.endsWith("-film")).sort();
  const picked = only.length ? dirs.filter((d) => only.some((x) => d.endsWith(`${x}-film`))) : dirs.slice(-3);
  if (!picked.length) return console.log(`Không thấy bản ghi phiên dựng nào ở ${root} cho ${only.join(", ") || "thư mục này"}.`);
  for (const dir of picked) {
    const files = await Promise.all(
      (await readdir(path.join(root, dir))).filter((f) => f.endsWith(".jsonl")).map(async (f) => ({ f, size: (await stat(path.join(root, dir, f))).size })),
    );
    files.sort((a, b) => b.size - a.size);
    for (const { f } of every ? files : files.slice(0, 1)) {
      const lines = (await readFile(path.join(root, dir, f), "utf8")).split("\n");
      const id = dir.slice(prefix.length + 1, -"-film".length);
      console.log(`${formatSessionSinks(`${id.slice(-4)} · phiên ${f.slice(0, 8)}`, sessionSinks(lines))}\n`);
    }
  }
  console.log("Cách đọc: một kết quả công cụ được trả tiền lúc vào ngữ cảnh rồi được đọc lại ở mọi lượt sau đó, nên phần gánh = số ký tự × số lượt nó nằm lại (tới lần nén ngữ cảnh kế tiếp).");
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
