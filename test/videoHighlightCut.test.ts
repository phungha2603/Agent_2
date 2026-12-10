import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  HighlightCuts, cutName, cutVideoArgs, lastJsonArray, locatePrompt, parseLocate, parsePlace, placePrompt, sourceRange, type CutJob, type Narration,
} from "../src/integrations/video/highlightCut.js";
import type { GoalEvent, HighlightCut, HighlightState } from "../src/integrations/video/highlights.js";

/** The real answers of the trial of 2026-12-09 (docs/plan-video-highlight-in-film.md, section 5). */
const GEMINI_REPLY = "[{\"goal\":1,\"start\":35.0,\"end\":39.5,\"note\":\"Robertson receives the ball on the left wing and pulls it back for Kudus, who scores with an overhead kick into the net.\"},{\"goal\":2,\"start\":80.0,\"end\":84.5,\"note\":\"Declan Rice delivers a free kick from the right into the box and Gabriel heads it into the net.\"}]\n";
const CLAUDE_REPLY = "[{\"goal\":1,\"scene\":5,\"from\":43.2,\"to\":48.9,\"why\":\"Narration describes the build-up (Gordon's cross, Donnarumma's poor punch) and Fermin Lopez heading into the empty net at 47.5-48.8s; the window starts at the cross and the goal lands inside it.\"},{\"goal\":2,\"scene\":8,\"from\":73.8,\"to\":77.3,\"why\":\"Haaland's equaliser is narrated at 73.82-75.13s, so the goal falls inside the window. The window ends before Raphinha's goal is narrated, so the two clips do not overlap.\"},{\"goal\":3,\"scene\":8,\"from\":77.4,\"to\":79.4,\"why\":\"Scene 8 is too short for two full 3-6s windows: it runs 73.05-79.41, which is 6.36s. Both goals can't fit at 3s or more each. Raphinha's goal is narrated at 77.69-78.63s, and the window is capped by the scene end at 79.41. This gives a 2.0s clip, which breaks the 3s minimum.\"}]\n\nScene 8 can't hold two valid windows, so the Raphinha entry above breaks the rules. Here is a corrected answer that shifts goal 2 earlier and gives each clip exactly 3s:\n\n[{\"goal\":1,\"scene\":5,\"from\":43.2,\"to\":48.9,\"why\":\"Build-up starts with Gordon's cross at 42.9-43.3s and Donnarumma's weak punch. Fermin Lopez heads in at about 47.5-48.8s, which falls inside the window.\"},{\"goal\":2,\"scene\":8,\"from\":73.05,\"to\":76.05,\"why\":\"Haaland's equaliser is narrated at 73.82-75.13s and the clip starts at the scene start. The goal falls inside the window, which ends 3.0s later.\"},{\"goal\":3,\"scene\":8,\"from\":76.2,\"to\":79.2,\"why\":\"Raphinha's 2-1 is narrated at 77.69-78.63s and falls inside the 3.0s window. It starts after goal 2's window ends, so the two don't overlap.\"}]\n";

const spurs: GoalEvent[] = [
  { minute: 37, extra: null, team: "Tottenham", player: "M. Kudus", detail: "Normal Goal" },
  { minute: 74, extra: null, team: "Arsenal", player: "Gabriel", detail: "Normal Goal" },
];
const barca: GoalEvent[] = [
  { minute: 34, extra: null, team: "Barcelona", player: "Fermin Lopez", detail: "Normal Goal" },
  { minute: 73, extra: null, team: "Manchester City", player: "Erling Haaland", detail: "Normal Goal" },
  { minute: 78, extra: null, team: "Barcelona", player: "Raphinha", detail: "Normal Goal" },
];
const narration: Narration = {
  scenes: [
    { scene: 4, start: 27.327, end: 38.591 },
    { scene: 5, start: 38.591, end: 49.67 },
    { scene: 6, start: 49.67, end: 64.304 },
    { scene: 8, start: 73.054, end: 79.412 },
  ],
  words: [
    { text: "Fermin", start: 47.2, end: 47.5 },
    { text: "Lopez", start: 47.5, end: 47.9 },
    { text: "Raphinha", start: 63.2, end: 63.6 },
    { text: "Haaland", start: 73.82, end: 74.2 },
  ],
};

describe("lastJsonArray", () => {
  it("takes the last fenced block", () => {
    expect(lastJsonArray('draft ```json\n[1]\n``` final ```json\n[2, 3]\n```')).toEqual([2, 3]);
  });
  it("takes the last bare array when there is no fence, even with brackets inside strings", () => {
    expect(lastJsonArray('[{"a":"x]y"}] and then [{"a":2}]')).toEqual([{ a: 2 }]);
  });
  it("is undefined when there is none", () => {
    expect(lastJsonArray("no json here")).toBeUndefined();
    expect(lastJsonArray("```json\n{\"a\":1}\n```")).toBeUndefined();
  });
});

describe("locate", () => {
  it("numbers the goals and names the file", () => {
    const p = locatePrompt(spurs, "src360.mp4");
    expect(p).toContain("src360.mp4");
    expect(p).toContain("1. 37' M. Kudus (Tottenham)");
    expect(p).toContain("2. 74' Gabriel (Arsenal)");
    expect(p).toContain("```json");
  });
  it("reads the real Gemini answer", () => {
    expect(parseLocate(GEMINI_REPLY, spurs, 120)).toEqual([{ goal: 1, start: 35, end: 39.5 }, { goal: 2, start: 80, end: 84.5 }]);
  });
  it("drops a shot past the end of the video, a 1 second shot, an unknown goal and a repeated goal", () => {
    const text = JSON.stringify([
      { goal: 1, start: 35, end: 39.5 }, { goal: 1, start: 50, end: 54 }, { goal: 2, start: 118, end: 125 },
      { goal: 3, start: 10, end: 14 }, { goal: 2, start: 20, end: 21 }, { goal: 2, start: -1, end: 4 },
    ]);
    expect(parseLocate(text, spurs, 120)).toEqual([{ goal: 1, start: 35, end: 39.5 }]);
  });
});

describe("place", () => {
  it("shows the goals and the words with their seconds", () => {
    const p = placePrompt(narration, barca);
    expect(p).toContain("1. 34' Fermin Lopez (Barcelona)");
    expect(p).toContain("Scene 5 [38.59-49.67s]");
    expect(p).toContain("Lopez@47.50");
    expect(p).toContain("3-6 seconds");
  });
  it("takes the last array of the real Claude answer, which corrected its first one", () => {
    expect(parsePlace(CLAUDE_REPLY, { ...narration, scenes: narration.scenes }, barca).map((x) => [x.goal, x.scene, x.from, x.to])).toEqual([
      [1, 5, 43.2, 48.9], [2, 8, 73.054, 76.05], [3, 8, 76.2, 79.2],
    ]);
  });
  it("cuts a window to its scene, to 6 seconds, and drops a short, overlapping, unknown or repeated one", () => {
    const text = JSON.stringify([
      { goal: 1, scene: 5, from: 45, to: 52 },
      { goal: 2, scene: 8, from: 73.2, to: 80 },
      { goal: 3, scene: 8, from: 77, to: 79 },
      { goal: 3, scene: 99, from: 1, to: 5 },
      { goal: 1, scene: 6, from: 50, to: 55 },
    ]);
    expect(parsePlace(text, narration, barca).map((x) => [x.goal, x.scene, +x.from.toFixed(2), +x.to.toFixed(2)])).toEqual([[1, 5, 45, 49.67], [2, 8, 73.2, 79.2]]);
  });
  it("drops a window that overlaps the one before it", () => {
    const text = JSON.stringify([{ goal: 2, scene: 8, from: 73.1, to: 77 }, { goal: 3, scene: 8, from: 75, to: 79 }]);
    expect(parsePlace(text, narration, barca).map((x) => x.goal)).toEqual([2]);
  });
});

describe("sourceRange", () => {
  it("is as long as the window and ends where the shot ends", () => {
    expect(sourceRange({ from: 73.05, to: 76.05 }, { start: 80, end: 84.5 })).toEqual({ srcStart: 81.5, srcEnd: 84.5 });
  });
  it("never starts before the video", () => {
    expect(sourceRange({ from: 10, to: 16 }, { start: 0.5, end: 3 })).toEqual({ srcStart: 0, srcEnd: 6 });
  });
});

describe("cutVideoArgs", () => {
  const args = cutVideoArgs({
    base: "/job/film/out/video.mp4", src: "/job/highlight/src.mp4", label: "/job/highlight/label.png", out: "/job/highlight/video.mp4",
    goals: [{ from: 73.05, to: 76.05, srcStart: 81.5 }, { from: 76.2, to: 79.2, srcStart: 36 }],
  });
  const graph = args[args.indexOf("-filter_complex") + 1];
  it("has the base, one source per goal and the label as inputs, in that order", () => {
    const inputs = args.flatMap((a, i) => (a === "-i" ? [args[i + 1]] : []));
    expect(inputs).toEqual(["/job/film/out/video.mp4", "/job/highlight/src.mp4", "/job/highlight/src.mp4", "/job/highlight/label.png"]);
    expect(args.slice(args.indexOf("-ss"), args.indexOf("-ss") + 4)).toEqual(["-ss", "81.500", "-t", "3.000"]);
  });
  it("crops the middle of the frame to the box and shows each goal only in its window", () => {
    expect(graph).toContain("crop=972:1080,scale=1080:1200");
    expect(graph).toContain("overlay=0:250:enable='between(t,73.050,76.050)'");
    expect(graph).toContain("overlay=0:250:enable='between(t,76.200,79.200)'");
    expect(graph).toContain("setpts=PTS-STARTPTS+76.200/TB");
    expect(graph).toContain("overlay=24:1374:enable='between(t,73.050,76.050)'");
  });
  it("maps the last overlay and writes 24 fps h264", () => {
    expect(args[args.indexOf("-map") + 1]).toBe("[l2]");
    expect(args).toContain("libx264");
    expect(args.at(-1)).toBe("/job/highlight/video.mp4");
  });
});

describe("cutName", () => {
  it("is stable for the same highlight and goals, differs otherwise, and is a servable file name", () => {
    const g = [{ from: 43.2, to: 48.9 }];
    expect(cutName("GS6lpBFoaK0", g)).toBe(cutName("GS6lpBFoaK0", g));
    expect(cutName("GS6lpBFoaK0", g)).not.toBe(cutName("8B_ivV8GEVU", g));
    expect(cutName("GS6lpBFoaK0", g)).not.toBe(cutName("GS6lpBFoaK0", [{ from: 43.2, to: 48.0 }]));
    expect(cutName("GS6lpBFoaK0", g)).toMatch(/^film-hl-[0-9a-f]{8}\.mp4$/);
    expect(cutName("GS6lpBFoaK0", g)).toMatch(/^[\w.-]+\.(png|jpg|jpeg|webp|wav|mp4)$/);
  });
});

describe("HighlightCuts", () => {
  const JOB = "vid-barca";
  const LOCATE_ALL = JSON.stringify([{ goal: 1, start: 35, end: 39.5 }, { goal: 2, start: 80, end: 84.5 }, { goal: 3, start: 20, end: 24 }]);
  const state = (): HighlightState => ({
    status: "found", dismissed: [], fixture: { id: 1635626, league: 2, kickoff: "2026-12-08T20:00:00Z", home: { id: 529, name: "Barcelona" }, away: { id: 50, name: "Manchester City" }, score: [2, 1] },
    items: [{ videoId: "GS6lpBFoaK0", title: "HIGHLIGHTS", channelId: "UCx", channelTitle: "Arsenal", publishedAt: "2026-12-08T22:30:00Z", durationSec: 120, mode: "embed", source: "auto", addedAt: "2026-12-09T00:00:00Z" }],
  });

  async function setup(over: { withOut?: boolean; locate?: (p: string) => Promise<string>; run?: (cmd: string, args: string[]) => Promise<{ stdout: string }> | undefined; events?: GoalEvent[]; state?: () => HighlightState } = {}) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "hlcut-"));
    const film = path.join(dir, "film");
    await mkdir(path.join(film, "out", "stems"), { recursive: true });
    await writeFile(path.join(film, "narration.json"), JSON.stringify(narration));
    if (over.withOut !== false) {
      await writeFile(path.join(film, "out", "video.mp4"), "x");
      for (const n of ["voice", "music", "foley", "accents"]) await writeFile(path.join(film, "out", "stems", `${n}.wav`), "x");
    }
    const job: CutJob = { id: JOB, dir, output: "film-a.mp4", engine: "styled", stage: "final_review", published: false, title: "Barca hạ Man City 2-1" };
    let cut: HighlightCut | undefined;
    const sets: string[] = [];
    const verifiedCalls: { videoId: string; result: { ok: boolean; goals?: { minute: number; start: number; end: number }[]; reason?: string } }[] = [];
    const highlights = {
      state: () => (over.state ? over.state() : state()),
      verified: async (_id: string, videoId: string, result: any) => { verifiedCalls.push({ videoId, result }); },
      cut: () => cut,
      setCut: async (_id: string, c: HighlightCut | undefined) => { cut = c; if (c) sets.push(c.status); },
    };
    const calls: { cmd: string; args: string[] }[] = [];
    const placeCalls: string[] = [];
    const notified: [string, string][] = [];
    const make = (file: string) => writeFile(file, "x");
    const run = async (cmd: string, args: string[]) => {
      calls.push({ cmd, args });
      const custom = over.run?.(cmd, args);
      if (custom) return custom;
      if (cmd === "yt-dlp") await make(args[args.indexOf("-o") + 1]);
      else if (cmd.endsWith("ffprobe")) return { stdout: "120.0\n" };
      else if (cmd === "ffmpeg") await make(args[args.length - 1]);
      else if (cmd === "sh") await make(args[3]);
      return { stdout: "" };
    };
    const cuts = new HighlightCuts({
      highlights, api: { events: async () => over.events ?? barca }, job: (id) => (id === JOB ? job : undefined),
      lib: "/lib", ytdlp: "yt-dlp", ffmpeg: "ffmpeg", run,
      locate: over.locate ?? (async () => LOCATE_ALL),
      place: async (prompt) => (placeCalls.push(prompt), CLAUDE_REPLY),
      notify: (_id, title, body) => notified.push([title, body]),
    });
    const done = () => vi.waitFor(() => expect(cuts.busy(JOB)).toBe(false));
    return { cuts, calls, placeCalls, notified, sets, done, dir, verifiedCalls, get cut() { return cut; } };
  }

  it("makes the cut: downloads twice, asks Gemini then Claude, mixes, builds the picture and muxes", async () => {
    const t = await setup();
    t.cuts.request(JOB);
    await t.done();
    expect(t.cut).toMatchObject({ status: "ready", videoId: "GS6lpBFoaK0", from: "film-a.mp4", channelTitle: "Arsenal" });
    expect(t.cut?.goals.map((g) => [g.minute, g.scene, +g.from.toFixed(2), +g.to.toFixed(2)])).toEqual([[34, 5, 43.2, 48.9], [73, 8, 73.05, 76.05], [78, 8, 76.2, 79.2]]);
    expect(t.cut?.file).toBe(cutName("GS6lpBFoaK0", t.cut!.goals));
    expect(existsSync(path.join(t.dir, t.cut!.file!))).toBe(true);
    expect(t.cut?.skipped).toEqual([]);
    const order = t.calls.map((c) => (c.cmd === "yt-dlp" ? "yt-dlp" : c.cmd.endsWith("python") ? "python" : c.cmd.endsWith("ffprobe") ? "ffprobe" : c.cmd === "sh" ? "mux" : c.args.includes("-vn") ? "wav" : "picture"));
    expect(order).toEqual(["yt-dlp", "yt-dlp", "ffprobe", "wav", "wav", "wav", "python", "picture", "mux"]);
    expect(t.calls[0].args.join(" ")).toContain("height<=360");
    expect(t.calls[1].args.join(" ")).toContain("height<=1080");
    expect(t.calls.at(-1)!.args.slice(-2)).toEqual(["24", "0"]);
    expect(t.notified).toHaveLength(1);
    expect(t.notified[0][0]).toMatch(/Có bản phim kèm highlight/);
    expect(t.sets[0]).toBe("making");
    expect(await readdir(t.dir)).not.toContain("highlight");
  });

  it("fails with a sentence when the film's intermediate files are gone, before touching any program", async () => {
    const t = await setup({ withOut: false });
    t.cuts.request(JOB);
    await t.done();
    expect(t.cut).toMatchObject({ status: "failed", error: expect.stringMatching(/dọn file trung gian/) });
    expect(t.calls).toEqual([]);
    expect(t.notified[0][0]).toMatch(/Không làm được/);
  });

  it("tells the CEO to install yt-dlp when it is missing", async () => {
    const t = await setup({ run: (cmd) => (cmd === "yt-dlp" ? Promise.reject(Object.assign(new Error("spawn yt-dlp ENOENT"), { code: "ENOENT" })) : undefined) });
    t.cuts.request(JOB);
    await t.done();
    expect(t.cut).toMatchObject({ status: "failed", error: "Chưa cài yt-dlp (brew install yt-dlp)." });
  });

  it("suggests upgrading yt-dlp when a download fails", async () => {
    const t = await setup({ run: (cmd) => (cmd === "yt-dlp" ? Promise.reject(new Error("yt-dlp: ERROR: unable to extract")) : undefined) });
    t.cuts.request(JOB);
    await t.done();
    expect(t.cut?.error).toMatch(/brew upgrade yt-dlp/);
  });

  it("fails when Gemini cannot be reached and does not ask Claude", async () => {
    const t = await setup({ locate: async () => { throw new Error("agy bị chặn"); } });
    t.cuts.request(JOB);
    await t.done();
    expect(t.cut).toMatchObject({ status: "failed", error: "agy bị chặn" });
    expect(t.placeCalls).toHaveLength(0);
  });

  it("keeps the goals it could not cut in, with the reason", async () => {
    const t = await setup({ locate: async () => JSON.stringify([{ goal: 1, start: 35, end: 39.5 }, { goal: 2, start: 80, end: 84.5 }]) });
    t.cuts.request(JOB);
    await t.done();
    expect(t.cut?.status).toBe("ready");
    expect(t.cut?.goals.map((g) => g.minute)).toEqual([34, 73]);
    expect(t.cut?.skipped).toEqual(["78' Raphinha: không thấy trong highlight"]);
  });

  describe("looking at videos whose title does not say highlight", () => {
    const cand = (videoId: string) => ({ videoId, title: "Barcelona 2-1 Man City | LaLiga", channelId: "UCx", channelTitle: "LALIGA", publishedAt: "2026-12-08T22:30:00Z", durationSec: 120, mode: "embed" as const, kind: "plain" as const });
    const waiting = (...ids: string[]): (() => HighlightState) => () => ({ ...state(), items: [], status: "searching", pending: ids.map(cand) });
    const calledWith = (t: { calls: { cmd: string; args: string[] }[] }, text: string) => t.calls.filter((c) => c.cmd === "yt-dlp" && c.args.join(" ").includes(text));

    it("asks Gemini about each waiting video in turn and stops at the first with goals, leaving no folder behind", async () => {
      let asked = 0;
      const t = await setup({ state: waiting("plainVideo01", "plainVideo02", "plainVideo03"), locate: async () => (++asked === 1 ? "[]" : LOCATE_ALL) });
      t.cuts.verify(JOB);
      await t.done();
      expect(t.verifiedCalls.map((c) => [c.videoId, c.result.ok])).toEqual([["plainVideo01", false], ["plainVideo02", true]]);
      expect(t.verifiedCalls[0].result.reason).toBe("Gemini không thấy bàn thắng nào trong video");
      expect(t.verifiedCalls[1].result.goals).toMatchObject([{ ...barca[0], start: 35, end: 39.5 }, { ...barca[1], start: 80, end: 84.5 }, { ...barca[2], start: 20, end: 24 }]);
      expect(calledWith(t, "plainVideo03")).toHaveLength(0);
      expect(calledWith(t, "height<=360")).toHaveLength(2);
      expect(await readdir(t.dir)).not.toContain("highlight-check");
    });

    it("leaves every video waiting when a tool fails", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const t = await setup({ state: waiting("plainVideo01"), run: (cmd) => (cmd === "yt-dlp" ? Promise.reject(new Error("yt-dlp: ERROR: boom")) : undefined) });
      t.cuts.verify(JOB);
      await t.done();
      expect(t.verifiedCalls).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(await readdir(t.dir)).not.toContain("highlight-check");
      warn.mockRestore();
    });

    it("rejects them all without a download when the match had no goals", async () => {
      const t = await setup({ state: waiting("plainVideo01", "plainVideo02"), events: [] });
      t.cuts.verify(JOB);
      await t.done();
      expect(t.verifiedCalls.map((c) => [c.videoId, c.result.ok, c.result.reason])).toEqual([["plainVideo01", false, "Trận không có bàn thắng"], ["plainVideo02", false, "Trận không có bàn thắng"]]);
      expect(t.calls).toEqual([]);
    });

    it("looks once however many times it is asked", async () => {
      let asked = 0;
      const t = await setup({ state: waiting("plainVideo01"), locate: async () => (++asked, "[]") });
      t.cuts.verify(JOB);
      t.cuts.verify(JOB);
      await t.done();
      expect(asked).toBe(1);
    });

    it("cuts from the seconds Gemini already found: no small copy, no second look", async () => {
      let asked = 0;
      const verified = { goals: [{ ...barca[0], start: 35, end: 39.5 }, { ...barca[1], start: 80, end: 84.5 }, { ...barca[2], start: 20, end: 24 }], at: "2026-12-09T00:00:00Z" };
      const t = await setup({ state: () => ({ ...state(), items: [{ ...state().items[0], kind: "plain", verified }] }), locate: async () => (++asked, "[]") });
      t.cuts.request(JOB);
      await t.done();
      expect(asked).toBe(0);
      expect(calledWith(t, "height<=360")).toHaveLength(0);
      expect(calledWith(t, "height<=1080")).toHaveLength(1);
      expect(t.calls.some((c) => c.cmd.endsWith("ffprobe"))).toBe(false);
      expect(t.cut?.status).toBe("ready");
      expect(t.cut?.goals.map((g) => g.minute)).toEqual([34, 73, 78]);
      expect(t.cut?.skipped).toEqual([]);
    });

    it("keeps the goals of a checked video that the match list no longer has out of the cut", async () => {
      const verified = { goals: [{ ...barca[0], start: 35, end: 39.5 }, { minute: 90, extra: 4, team: "X", player: "Nobody", detail: "Normal Goal", start: 50, end: 54 }], at: "2026-12-09T00:00:00Z" };
      const t = await setup({ state: () => ({ ...state(), items: [{ ...state().items[0], kind: "plain", verified }] }) });
      t.cuts.request(JOB);
      await t.done();
      expect(t.cut?.goals.map((g) => g.minute)).toEqual([34]);
      expect(t.cut?.skipped).toEqual(["73' Erling Haaland: không thấy trong highlight", "78' Raphinha: không thấy trong highlight"]);
    });
  });

  it("runs a video once however many times it is asked, and again only when forced", async () => {
    const t = await setup();
    t.cuts.request(JOB);
    t.cuts.request(JOB);
    await t.done();
    expect(t.placeCalls).toHaveLength(1);
    t.cuts.request(JOB);
    await t.done();
    expect(t.placeCalls).toHaveLength(1);
    t.cuts.request(JOB, true);
    await t.done();
    expect(t.placeCalls).toHaveLength(2);
  });
});
