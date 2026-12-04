import { randomBytes } from "node:crypto";
import { rename, unlink, writeFile } from "node:fs/promises";

/**
 * Writes by creating a sibling temp file and renaming it over the target.
 * rename() is atomic on the same filesystem, so a crash or kill mid-write
 * (e.g. Ctrl+C at exactly the wrong moment) can never leave the target
 * truncated or empty — a reader always sees either the old complete
 * content or the new complete content, never something in between that
 * fails JSON.parse.
 */
const writing = new Map<string, Promise<unknown>>();

export function writeFileAtomic(targetPath: string, content: string): Promise<void> {
  // One write at a time per file, in call order: two concurrent saves of the same record can't interleave their temp/rename steps.
  const run = (writing.get(targetPath) ?? Promise.resolve()).then(
    () => writeNow(targetPath, content),
    () => writeNow(targetPath, content),
  );
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  writing.set(targetPath, tail);
  void tail.then(() => {
    if (writing.get(targetPath) === tail) writing.delete(targetPath);
  });
  return run;
}

async function writeNow(targetPath: string, content: string): Promise<void> {
  const rand = randomBytes(4).toString("hex");
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${rand}`;
  try {
    await writeFile(tmpPath, content, "utf8");
    await rename(tmpPath, targetPath);
  } catch (err) {
    // Also when writeFile itself failed halfway (disk full): the partial temp file must not stay behind.
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}
