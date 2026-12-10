import { mkdir, mkdtemp, writeFile, access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyCleanup, planCleanup } from "../src/integrations/video/cleanup.js";

const exists = (p: string) => access(p).then(() => true, () => false);
const DAY = 86_400_000;

async function put(root: string, rel: string, size = 10) {
  const f = path.join(root, rel);
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, "x".repeat(size));
}

describe("Auto Video cleanup", () => {
  it("lists only orphans and the leftovers of old finished builds, and removes just those", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "cleanup-"));
    const now = Date.now();
    const old = new Date(now - 5 * DAY).toISOString();
    const fresh = new Date(now - DAY).toISOString();
    await put(root, "vid-orphan/a.wav", 100);
    await put(root, "notes/readme.txt"); // not a video folder: never touched
    // A styled film that stopped 5 days ago.
    await put(root, "vid-styled/film-abc.mp4");
    await put(root, "vid-styled/narration-1.wav");
    await put(root, "vid-styled/film/index.html");
    await put(root, "vid-styled/film/poster.jpg");
    await put(root, "vid-styled/film/subtitles_vi.srt");
    await put(root, "vid-styled/film/film.mp4", 50);
    await put(root, "vid-styled/film/out/stem_music.wav", 200);
    await put(root, "vid-styled/film-review/frame.jpg", 30);
    await put(root, "vid-styled/highlight/src.mp4", 40); // work folder of the cut with real goals
    await put(root, "vid-styled/film-hl-abc12345.mp4"); // the cut itself stays
    // The same, but ended yesterday; and one still running.
    await put(root, "vid-fresh/film-abc.mp4");
    await put(root, "vid-fresh/film/out/x.wav", 200);
    await put(root, "vid-running/film-abc.mp4");
    await put(root, "vid-running/film/out/x.wav", 200);
    // An approved collab video.
    await put(root, "vid-collab/final.mp4");
    await put(root, "vid-collab/thumbnail.png");
    await put(root, "vid-collab/scene-1-a.wav");
    await put(root, "vid-collab/muse-clip-1.mp4", 70);
    await put(root, "vid-collab/muse-tmp-zz/a.mp4", 20);
    await put(root, "vid-collab/review/f.jpg", 20);
    // Stopped without ever making a cut: nothing to clear.
    await put(root, "vid-nocut/muse-clip-1.mp4", 70);
    const jobs = [
      { id: "vid-styled", stage: "stopped" as const, engine: "styled", output: "film-abc.mp4", updatedAt: old },
      { id: "vid-fresh", stage: "stopped" as const, engine: "styled", output: "film-abc.mp4", updatedAt: fresh },
      { id: "vid-running", stage: "producing" as const, engine: "styled", output: "film-abc.mp4", updatedAt: old },
      { id: "vid-collab", stage: "approved" as const, engine: "collab", output: "final.mp4", updatedAt: old },
      { id: "vid-nocut", stage: "stopped" as const, engine: "collab", updatedAt: old },
    ];
    const plan = await planCleanup(root, jobs, { nowMs: now, busy: new Set(["vid-running"]) });
    const rels = plan.items.map((x) => path.relative(root, x.path)).sort();
    expect(rels).toEqual(["vid-collab/muse-clip-1.mp4", "vid-collab/muse-tmp-zz", "vid-collab/review", "vid-orphan", "vid-styled/film-review", "vid-styled/film/film.mp4", "vid-styled/film/out", "vid-styled/highlight"].sort());
    expect(plan.totalBytes).toBe(100 + 70 + 20 + 20 + 30 + 50 + 200 + 40);
    const freed = await applyCleanup(root, plan.items);
    expect(freed).toBe(plan.totalBytes);
    for (const keep of ["notes/readme.txt", "vid-styled/film-abc.mp4", "vid-styled/film-hl-abc12345.mp4", "vid-styled/narration-1.wav", "vid-styled/film/index.html", "vid-styled/film/poster.jpg", "vid-styled/film/subtitles_vi.srt", "vid-fresh/film/out/x.wav", "vid-running/film/out/x.wav", "vid-collab/final.mp4", "vid-collab/thumbnail.png", "vid-collab/scene-1-a.wav", "vid-nocut/muse-clip-1.mp4"]) {
      expect(await exists(path.join(root, keep)), keep).toBe(true);
    }
    expect(await exists(path.join(root, "vid-orphan"))).toBe(false);
    expect(await exists(path.join(root, "vid-styled/film/out"))).toBe(false);
  });

  it("refuses to remove anything outside the jobs folder", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "cleanup-"));
    const outside = await mkdtemp(path.join(os.tmpdir(), "outside-"));
    await put(outside, "keep.txt");
    expect(await applyCleanup(root, [{ path: path.join(root, "..", path.basename(outside), "keep.txt"), bytes: 10, reason: "orphan" }, { path: root, bytes: 1, reason: "orphan" }])).toBe(0);
    expect(await exists(path.join(outside, "keep.txt"))).toBe(true);
  });
});
