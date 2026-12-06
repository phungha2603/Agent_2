import { appendFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { existsSync } from "node:fs";
import path from "node:path";
import type { CallRecord } from "../agents/limited.js";
import { redactSecrets } from "./redact.js";

const LOG_DIR = path.resolve(process.cwd(), "data/calls");

/** One file per task (or plan): full prompts and outputs are large, so they stay out of the task record. */
function fileFor(id: string): string {
  // "plan:x" and a task whose id sanitises to "plan_x" must not share a file; "~" can never come out of the sanitiser.
  const name = id.startsWith("plan:") ? `plan~${id.slice(5).replace(/[^a-zA-Z0-9._-]/g, "_")}` : id.replace(/[^a-zA-Z0-9._-]/g, "_");
  return path.join(LOG_DIR, `${name}.jsonl`);
}
/** Where plan logs were written before the "plan~" prefix; still read so existing history stays visible. */
const legacyFile = (id: string) => path.join(LOG_DIR, `${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.jsonl`);

/** A prompt carries the whole project context; past this the drawer is unusable and data/calls/ grows without bound. */
const MAX_FIELD_CHARS = 400_000;
const keep = (text: string | undefined): string | undefined => {
  if (text === undefined) return undefined;
  const safe = redactSecrets(text);
  return safe.length > MAX_FIELD_CHARS ? `${safe.slice(0, MAX_FIELD_CHARS)}\n…[cut: ${safe.length - MAX_FIELD_CHARS} more characters]` : safe;
};

const appending = new Map<string, Promise<unknown>>();

export async function appendCall(record: CallRecord): Promise<void> {
  await mkdir(LOG_DIR, { recursive: true });
  const file = fileFor(record.taskId);
  const line = `${JSON.stringify({ ...record, prompt: keep(record.prompt), output: keep(record.output), error: keep(record.error) })}\n`;
  // One append at a time per file, so two calls ending together can't interleave the bytes of their lines.
  const run = (appending.get(file) ?? Promise.resolve()).then(
    () => appendFile(file, line, "utf8"),
    () => appendFile(file, line, "utf8"),
  );
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  appending.set(file, tail);
  void tail.then(() => {
    if (appending.get(file) === tail) appending.delete(file);
  });
  return run;
}

/** `summary`: prompts and outputs are dropped as each line is read (their sizes kept), so a long list never holds every task's full text at once. */
export async function readCalls(id: string, opts: { summary?: boolean } = {}): Promise<(CallRecord & { promptChars?: number; outputChars?: number })[]> {
  let file = fileFor(id);
  if (!existsSync(file) && id.startsWith("plan:") && existsSync(legacyFile(id))) file = legacyFile(id);
  const gz = `${file}.gz`;
  if (!existsSync(file) && !existsSync(gz)) return [];
  const out: (CallRecord & { promptChars?: number; outputChars?: number })[] = [];
  const text = existsSync(file) ? await readFile(file, "utf8") : gunzipSync(await readFile(gz)).toString("utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as CallRecord;
      const rec: CallRecord = { ...parsed, ok: parsed.ok ?? !parsed.error };
      out.push(opts.summary ? { ...rec, prompt: "", output: "", promptChars: rec.prompt?.length ?? 0, outputChars: rec.output?.length ?? 0 } : rec);
    } catch {
      // A line cut off by a crash mid-append — skip it, keep the rest.
    }
  }
  return out;
}

/**
 * Compresses the call logs of tasks that finished more than `olderThanDays` days ago (a log is mostly repeated
 * prompt text and shrinks to a fraction). Reading goes on working: readCalls opens the .gz when it must.
 */
export async function compressCallLogs(finishedTaskIds: string[], olderThanDays: number, now = Date.now()): Promise<number> {
  let n = 0;
  for (const id of finishedTaskIds) {
    const file = fileFor(id);
    const st = await stat(file).catch(() => undefined);
    if (!st || now - st.mtimeMs < olderThanDays * 24 * 60 * 60 * 1000) continue;
    try {
      await writeFile(`${file}.gz`, gzipSync(await readFile(file)));
      await rm(file);
      n++;
    } catch {
      // Leave the plain log in place if anything went wrong.
    }
  }
  return n;
}
