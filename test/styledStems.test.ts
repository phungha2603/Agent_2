import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VideoService } from "../src/integrations/video/service.js";
import { parseShortTerm } from "../src/integrations/video/music.js";
import { STEM_RULES, stemProblems } from "../src/integrations/video/styledFilm.js";

describe("parseShortTerm", () => {
  it("reads ffmpeg's ametadata lines, silence as -120", () => {
    const text = "frame:0 pts:0 pts_time:0\nlavfi.r128.S=-70.000\nframe:1 pts:4800 pts_time:0.1\nlavfi.r128.S=-18.5\nlavfi.r128.S=-inf\nlavfi.r128.S=-20.25\n";
    expect(parseShortTerm(text)).toEqual([-70, -18.5, -120, -20.25]);
  });
});

describe("stemProblems", () => {
  const voice = { integrated: -17, s: Array.from({ length: 100 }, (_, i) => (i < 80 ? -18 : -90)) };
  const near = (gap: number, nearest?: { at: number; gap: number }) => ({ s: voice.s.map((v, i) => (v < -70 ? -60 : v - (nearest && i === nearest.at ? nearest.gap : gap))) });

  it("flags the measured gold film: median 11 LU under, nearest 4 LU", () => {
    const r = stemProblems(voice, near(11.3, { at: 30, gap: 4.4 }), STEM_RULES.foleyUnder, "Tiếng động chất liệu", STEM_RULES.foleyClosest);
    expect(r.problem).toMatch(/11\.3 LU/);
    expect(r.problem).toMatch(/giây 3\.0/);
    expect(r.closestAt).toBe(3);
  });

  it("passes a foley 22 LU under that never comes nearer than 14", () => {
    const r = stemProblems(voice, near(22, { at: 10, gap: 14 }), STEM_RULES.foleyUnder, "Tiếng động chất liệu", STEM_RULES.foleyClosest);
    expect(r.problem).toBeUndefined();
  });

  it("ignores windows where the voice is silent", () => {
    // The foley is loud only where the voice is silent: not a fault.
    const other = { s: voice.s.map((v) => (v < -70 ? -10 : v - 22)) };
    expect(stemProblems(voice, other, STEM_RULES.foleyUnder, "x", STEM_RULES.foleyClosest).problem).toBeUndefined();
  });

  it("judges the music by its median only", () => {
    expect(stemProblems(voice, near(15, { at: 5, gap: 6 }), STEM_RULES.musicUnder, "Nhạc nền").problem).toBeUndefined();
    expect(stemProblems(voice, near(9), STEM_RULES.musicUnder, "Nhạc nền").problem).toMatch(/Nhạc nền/);
  });
});

const sineWav = (amp: number, sec = 6, rate = 48_000) => {
  const n = rate * sec;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * amp * 32767), 44 + i * 2);
  return b;
};

describe("measureStems (the stems a builder leaves in out/stems)", () => {
  const stems = async (levels: Record<string, number>) => {
    const project = await mkdtemp(path.join(os.tmpdir(), "stems-"));
    await mkdir(path.join(project, "out", "stems"), { recursive: true });
    for (const [n, a] of Object.entries(levels)) await writeFile(path.join(project, "out", "stems", `${n}.wav`), sineWav(a));
    return project;
  };
  const measure = (project: string) => {
    const svc: any = Object.create(VideoService.prototype);
    svc.deps = {};
    svc.log = () => {};
    return svc.measureStems({}, project, () => 1) as Promise<{ scene: number; problem: string; source: string }[]>;
  };

  it("reports missing stems as a fault of the build", async () => {
    const issues = await measure(await stems({ voice: 0.3 }));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ source: "check" });
    expect(issues[0].problem).toContain("out/stems/foley.wav");
  });

  it("reports a foley only 6 LU under the voice, and music that is too close", async () => {
    const issues = await measure(await stems({ voice: 0.3, foley: 0.15, music: 0.12 }));
    expect(issues.map((i) => i.problem).join("\n")).toMatch(/Tiếng động chất liệu chỉ thấp hơn giọng/);
    expect(issues.map((i) => i.problem).join("\n")).toMatch(/Nhạc nền chỉ thấp hơn giọng/);
  });

  it("is silent when foley sits 30 LU and music 18 LU under the voice", async () => {
    expect(await measure(await stems({ voice: 0.3, foley: 0.01, music: 0.04 }))).toEqual([]);
  });
});
