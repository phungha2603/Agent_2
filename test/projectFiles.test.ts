import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createTask } from "../src/orchestrator/pipeline.js";
import { collectProjectFiles, PER_FILE_CHARS } from "../src/orchestrator/projectFiles.js";

describe("a file too big to include whole", () => {
  it("is cut, flagged, and keeps real-line excerpts around the thing the guide names beyond the cut", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pf-"));
    const lines = Array.from({ length: 12_000 }, (_, i) => (i === 11_000 ? "def rebuild_index(store):" : `x_${i} = ${i}`));
    writeFileSync(path.join(dir, "big.py"), lines.join("\n") + "\n");
    const task = createTask("Fix big.py");
    task.context.architectureSpec = "Change `rebuild_index` in big.py so it skips empty stores.\nFILES: big.py";
    const [file] = await collectProjectFiles(task, dir);
    expect(file.path).toBe("big.py");
    expect(file.truncated).toBe(true);
    expect(file.content.length).toBeLessThan(PER_FILE_CHARS + 21_000);
    expect(file.content).toContain("[lines 109"); // 11,001 - 25 → line 10,977 (1-based) region
    expect(file.content).toContain("def rebuild_index(store):");
    expect(file.content).not.toContain("x_6000 = 6000"); // the rest of the cut part stays out
  });
});
