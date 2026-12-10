import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { HeavyLock } from "./heavy.js";
import type { CutGoal, GoalEvent, HighlightApi, HighlightCut, Highlights } from "./highlights.js";

/**
 * Cutting the goals of an official highlight into a styled film (picture B of docs/plan-video-highlight-in-film.md):
 * a 1080x1200 crop of the match over the scene that tells the goal, the narration kept, the match sound 18 dB under it.
 */

/** Window of a goal in the film, in seconds. */
export const WIN_MIN = 3;
export const WIN_MAX = 6;
/** The box the match is shown in: between the source tag at the top and the subtitle at the bottom of the 1080x1920 film. */
export const BOX = { w: 1080, h: 1200, y: 250 };
/** Width of the middle of a 16:9 frame (1080 high) that fills the box: 1080 * 1080 / 1200. */
export const CROP_W = 972;
export const UNDER_VOICE_DB = 18;
export const MUSIC_DUCK = 0.5;
export const RAMP = 0.2;
export const LABEL = { x: 24, yFromBoxBottom: 76 };

/** What the placement reads of narration.json. */
export interface Narration {
  scenes: { scene: number; start: number; end: number }[];
  words: { text: string; start: number; end: number }[];
}
export interface Located { goal: number; start: number; end: number }
export interface Placed { goal: number; scene: number; from: number; to: number }

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const sec = (n: number): string => n.toFixed(3);

/**
 * The last JSON array in a model's reply: fenced blocks last to first, then bare top-level arrays last to first.
 * (extractJson of script.ts only knows objects, and the models do answer with a bare array, even two of them
 * when they correct themselves: the last one is the answer.)
 */
export function lastJsonArray(text: string): unknown[] | undefined {
  const tryParse = (raw: string): unknown[] | undefined => {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v : undefined;
    } catch {
      return undefined;
    }
  };
  const fences = [...text.matchAll(/```(?:json)?[ \t]*(?:\r?\n|(?=[{[]))([\s\S]*?)```/gi)];
  for (let i = fences.length - 1; i >= 0; i--) {
    const v = tryParse(fences[i][1].trim());
    if (v) return v;
  }
  const spans: [number, number][] = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"' && depth > 0) inStr = true;
    else if (c === "[") {
      if (depth === 0) start = i;
      depth++;
    } else if (c === "]" && depth > 0) {
      depth--;
      if (depth === 0) spans.push([start, i + 1]);
    }
  }
  for (let i = spans.length - 1; i >= 0; i--) {
    const v = tryParse(text.slice(spans[i][0], spans[i][1]));
    if (v) return v;
  }
  return undefined;
}

const goalLine = (g: GoalEvent, i: number): string => `${i + 1}. ${g.minute}${g.extra ? `+${g.extra}` : ""}' ${g.player} (${g.team}), ${g.detail}`;

/** Asks Gemini (which opens the video file) for the seconds of each goal. */
export function locatePrompt(goals: GoalEvent[], fileName: string): string {
  return `Open the video file ${fileName} (a football match highlights video) and watch it. These goals were scored in the match:
${goals.map(goalLine).join("\n")}

For each goal, find where its main live shot sits in the video: start = 2-3 seconds before the ball goes in (the build-up of the play), end = 1-2 seconds after the ball hits the net. Use the real-speed live shot, not the slow-motion replay, and not a long celebration. Give seconds from the start of the video. Answer with exactly one \`\`\`json block: [{"goal":1,"start":0.0,"end":0.0,"note":"what you see"}]`;
}

/** The goals Gemini placed that make sense: a known goal, inside the video, 2-12 seconds long, one answer per goal. */
export function parseLocate(text: string, goals: GoalEvent[], durationSec: number): Located[] {
  const out: Located[] = [];
  for (const x of lastJsonArray(text) ?? []) {
    const o = x as Record<string, unknown>;
    const goal = num(o?.goal);
    const start = num(o?.start);
    const end = num(o?.end);
    if (goal === undefined || start === undefined || end === undefined) continue;
    if (!Number.isInteger(goal) || goal < 1 || goal > goals.length || out.some((y) => y.goal === goal)) continue;
    if (start < 0 || end > durationSec || end - start < 2 || end - start > 12) continue;
    out.push({ goal, start, end });
  }
  return out;
}

/** Asks Claude (no tools) which scene tells each goal and where in it the match picture goes. */
export function placePrompt(narration: Narration, goals: GoalEvent[]): string {
  const scenes = narration.scenes
    .map((s) => {
      const ws = narration.words.filter((w) => w.start >= s.start && w.start < s.end);
      return `Scene ${s.scene} [${sec(s.start).slice(0, -1)}-${sec(s.end).slice(0, -1)}s]: ${ws.map((w) => `${w.text}@${sec(w.start).slice(0, -1)}`).join(" ")}`;
    })
    .join("\n");
  return `Below is the narration of a short Vietnamese football explainer film, with each word's start time (word@seconds), split into scenes.
The match had these goals:
${goals.map(goalLine).join("\n")}

For each goal choose a time window [from,to] in the film where a real-match goal clip will replace the picture while the narration keeps playing. Rules: the window must be ${WIN_MIN}-${WIN_MAX} seconds long; it must lie inside ONE scene (from >= scene start, to <= scene end); windows must not overlap; it should start when the narration begins describing that goal's build-up or the goal itself (not when the player is merely mentioned for another reason, e.g. a save or a statistic), and the moment the goal is scored should fall inside the window. If a scene is too short for two goals, shift the earlier clip so both fit, each at least ${WIN_MIN} seconds. A goal the narration never tells is left out. Answer with exactly one \`\`\`json block (only the final answer, no earlier draft): [{"goal":1,"scene":0,"from":0.0,"to":0.0,"why":"..."}]

${scenes}`;
}

/** The windows Claude chose, checked by code (it is not trusted): inside a real scene, 3-6 s, in order, not overlapping, one per goal. */
export function parsePlace(text: string, narration: Narration, goals: GoalEvent[]): Placed[] {
  const cand: Placed[] = [];
  for (const x of lastJsonArray(text) ?? []) {
    const o = x as Record<string, unknown>;
    const goal = num(o?.goal);
    const scene = num(o?.scene);
    let from = num(o?.from);
    let to = num(o?.to);
    if (goal === undefined || scene === undefined || from === undefined || to === undefined) continue;
    if (!Number.isInteger(goal) || goal < 1 || goal > goals.length) continue;
    const sc = narration.scenes.find((s) => s.scene === scene);
    if (!sc) continue;
    from = Math.max(from, sc.start);
    to = Math.min(to, sc.end);
    if (to - from > WIN_MAX) to = from + WIN_MAX;
    if (to - from < WIN_MIN - 0.05) continue; // 73.05 clamped to a scene starting at 73.054 is still 3 seconds
    cand.push({ goal, scene, from, to });
  }
  cand.sort((a, b) => a.from - b.from);
  const out: Placed[] = [];
  for (const c of cand) {
    if (out.some((y) => y.goal === c.goal)) continue;
    const last = out[out.length - 1];
    if (last && c.from < last.to) continue;
    out.push(c);
  }
  return out;
}

/**
 * The part of the highlight that fills a window: as long as the window and ending where Gemini's shot ends
 * (a second or two after the ball is in), so the moment of the goal is always inside it.
 */
export function sourceRange(win: { from: number; to: number }, loc: { start: number; end: number }): { srcStart: number; srcEnd: number } {
  const len = win.to - win.from;
  const srcEnd = Math.max(loc.end, len);
  return { srcStart: Math.max(0, srcEnd - len), srcEnd };
}

/** ffmpeg arguments that put each goal's match picture over `base` (the film's picture) and the credit label under it; no audio. */
export function cutVideoArgs(o: { base: string; src: string; label: string; goals: Pick<CutGoal, "from" | "to" | "srcStart">[]; out: string }): string[] {
  const inputs = ["-i", o.base];
  for (const g of o.goals) inputs.push("-ss", sec(g.srcStart), "-t", sec(g.to - g.from), "-i", o.src);
  inputs.push("-i", o.label);
  const labelIdx = o.goals.length + 1;
  const parts: string[] = [];
  let prev = "[0:v]";
  o.goals.forEach((g, i) => {
    parts.push(`[${i + 1}:v]setpts=PTS-STARTPTS+${sec(g.from)}/TB,crop=${CROP_W}:1080,scale=${BOX.w}:${BOX.h},format=yuv420p[c${i + 1}]`);
    parts.push(`${prev}[c${i + 1}]overlay=0:${BOX.y}:enable='between(t,${sec(g.from)},${sec(g.to)})':eof_action=pass[o${i + 1}]`);
    prev = `[o${i + 1}]`;
  });
  o.goals.forEach((g, i) => {
    parts.push(`${prev}[${labelIdx}:v]overlay=${LABEL.x}:${BOX.y + BOX.h - LABEL.yFromBoxBottom}:enable='between(t,${sec(g.from)},${sec(g.to)})'[l${i + 1}]`);
    prev = `[l${i + 1}]`;
  });
  return ["-y", "-loglevel", "error", ...inputs, "-filter_complex", parts.join(";"), "-map", prev, "-c:v", "libx264", "-preset", "fast", "-crf", "15", "-r", "24", "-pix_fmt", "yuv420p", o.out];
}

/** File name of a cut in the job folder: stable for the same highlight and goals, and a name `filePath` serves. */
export function cutName(videoId: string, goals: Pick<CutGoal, "from" | "to">[]): string {
  const hash = createHash("sha1").update(`${videoId}|${goals.map((g) => `${sec(g.from)}-${sec(g.to)}`).join(",")}`).digest("hex").slice(0, 8);
  return `film-hl-${hash}.mp4`;
}

// ---------------- the queue that makes the cuts ----------------

/** What a cut needs of a job; from VideoService.cutSource. */
export interface CutJob { id: string; dir: string; output?: string; engine?: string; stage: string; published: boolean; title: string }
export type Run = (cmd: string, args: string[], signal: AbortSignal) => Promise<{ stdout: string }>;
export interface HighlightCutDeps {
  highlights: Pick<Highlights, "state" | "cut" | "setCut" | "verified">;
  api: Pick<HighlightApi, "events">;
  job: (id: string) => CutJob | undefined;
  /** Lemo-Opuscar folder: core/render/mux.sh and .venv/bin/python. */
  lib: string;
  /** VIDEO_YTDLP, default "yt-dlp". */
  ytdlp: string;
  ffmpeg: string;
  ffprobe?: string;
  /** Gemini through agy, which opens the files. */
  locate: (prompt: string, files: string[], signal: AbortSignal) => Promise<string>;
  /** Claude, no tools. */
  place: (prompt: string, signal: AbortSignal) => Promise<string>;
  /** Runs a program; tests replace it. */
  run?: Run;
  lock?: HeavyLock;
  notify?: (jobId: string, title: string, body: string) => void;
  now?: () => number;
}

/** What the dashboard supplies besides the highlights, the API and the job (config.ts buildHighlightCutTools). */
export type HighlightCutTools = Omit<HighlightCutDeps, "highlights" | "api" | "job" | "notify">;

/** A failure with a sentence for the CEO. */
class CutError extends Error {}

const defaultRun: Run = (cmd, args, signal) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], signal });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out = (out + d).slice(-200_000)));
    child.stderr.on("data", (d) => (err = (err + d).slice(-20_000)));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) return resolve({ stdout: out });
      const last = err.trim().split("\n").filter(Boolean).pop() ?? `mã thoát ${code}`;
      reject(Object.assign(new Error(`${path.basename(cmd)}: ${last}`), { code }));
    });
  });

const STEMS = ["voice", "music", "foley", "accents"];
const goalName = (g: GoalEvent): string => `${g.minute}${g.extra ? `+${g.extra}` : ""}' ${g.player}`;
const MIX_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "highlightMix.py");

/** Makes, one video at a time, the film with the real goals cut in; the state lives in Highlights (`cut`). */
export class HighlightCuts {
  private queue: { jobId: string; kind: "verify" | "cut"; force: boolean }[] = [];
  private running?: { jobId: string; kind: "verify" | "cut"; ac: AbortController };
  private pump?: Promise<void>;
  private readonly now: () => number;
  private readonly runCmd: Run;

  constructor(private readonly deps: HighlightCutDeps) {
    this.now = deps.now ?? Date.now;
    this.runCmd = deps.run ?? defaultRun;
  }

  busy(jobId: string): boolean {
    return this.running?.jobId === jobId || this.queue.some((q) => q.jobId === jobId);
  }

  private has(jobId: string, kind: "verify" | "cut"): boolean {
    return (this.running?.jobId === jobId && this.running.kind === kind) || this.queue.some((q) => q.jobId === jobId && q.kind === kind);
  }

  private enqueue(jobId: string, kind: "verify" | "cut", force: boolean): void {
    this.queue.push({ jobId, kind, force });
    this.pump ??= this.drain().finally(() => (this.pump = undefined));
  }

  /** Puts a video in line. Already in line or running: ignored. A film that has a cut: only with `force` (the "Làm lại" button). */
  request(jobId: string, force = false): void {
    if (this.has(jobId, "cut")) return;
    if (!force && this.deps.highlights.cut(jobId)) return;
    this.enqueue(jobId, "cut", force);
  }

  /** Has Gemini look at the videos waiting in the job's highlight state (`pending`). Already in line or running: ignored. */
  verify(jobId: string): void {
    if (this.has(jobId, "verify")) return;
    this.enqueue(jobId, "verify", false);
  }

  close(): void {
    this.queue = [];
    this.running?.ac.abort();
  }

  private async drain(): Promise<void> {
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      const ac = new AbortController();
      this.running = { jobId: next.jobId, kind: next.kind, ac };
      try {
        if (next.kind === "verify") await this.look(next.jobId, ac.signal);
        else await this.make(next.jobId, ac.signal);
      } catch (e) {
        if (!ac.signal.aborted) console.warn(`${next.kind === "verify" ? "Xác nhận highlight" : "Bản có highlight"} của video ${next.jobId}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        this.running = undefined;
      }
    }
  }

  /** Downloads the small copy of each waiting video, in order, and asks Gemini for the goals; the first video that has one becomes the job's highlight. A tool that fails (yt-dlp, agy blocked) leaves the rest waiting for the next tick. */
  private async look(jobId: string, signal: AbortSignal): Promise<void> {
    const d = this.deps;
    const job = d.job(jobId);
    const st = d.highlights.state(jobId);
    if (!job || !st?.fixture || !st.pending?.length) return;
    const events = await d.api.events(st.fixture.id);
    const dir = path.join(job.dir, "highlight-check");
    for (const cand of [...st.pending]) {
      if (signal.aborted) return;
      if (!events.length) {
        await d.highlights.verified(jobId, cand.videoId, { ok: false, reason: "Trận không có bàn thắng" });
        continue;
      }
      let located: Located[];
      try {
        await rm(dir, { recursive: true, force: true });
        await mkdir(dir, { recursive: true });
        const file = path.join(dir, "src360.mp4");
        await this.exec(d.ytdlp, ["-f", "bv*[height<=360]+ba/b[height<=360]", "--no-playlist", "--merge-output-format", "mp4", "-o", file, `https://youtu.be/${cand.videoId}`], signal, "yt-dlp");
        const duration = Number((await this.exec(d.ffprobe ?? d.ffmpeg.replace(/ffmpeg(\.exe)?$/, "ffprobe$1"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], signal)).stdout.trim());
        if (!Number.isFinite(duration) || duration <= 0) throw new CutError("Không đọc được độ dài video đã tải.");
        located = parseLocate(await d.locate(locatePrompt(events, path.basename(file)), [file], signal), events, duration);
      } catch (e) {
        if (!signal.aborted) console.warn(`Xác nhận highlight ${cand.videoId} của video ${jobId}: ${e instanceof Error ? e.message : String(e)}`);
        return;
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
      if (signal.aborted) return;
      if (located.length) {
        await d.highlights.verified(jobId, cand.videoId, { ok: true, goals: located.map((l) => ({ ...events[l.goal - 1], start: l.start, end: l.end })) });
        return;
      }
      await d.highlights.verified(jobId, cand.videoId, { ok: false, reason: "Gemini không thấy bàn thắng nào trong video" });
    }
  }

  private async make(jobId: string, signal: AbortSignal): Promise<void> {
    const d = this.deps;
    const job = d.job(jobId);
    const st = d.highlights.state(jobId);
    const item = st?.items[0];
    if (!job || !st || !item) return;
    const base: HighlightCut = { status: "making", videoId: item.videoId, channelTitle: item.channelTitle, from: job.output ?? "", goals: [], skipped: [], at: new Date(this.now()).toISOString() };
    let cur = base;
    const set = async (patch: Partial<HighlightCut>) => {
      cur = { ...cur, ...patch, at: new Date(this.now()).toISOString() };
      if (!signal.aborted) await d.highlights.setCut(jobId, cur);
    };
    const work = path.join(job.dir, "highlight");
    try {
      await set({ step: "Kiểm tra phim" });
      const film = path.join(job.dir, "film");
      if (job.engine !== "styled" || !job.output) throw new CutError("Chỉ làm được cho phim phong cách đã dựng xong.");
      if (!existsSync(path.join(film, "narration.json"))) throw new CutError("Phim không có narration.json nên không biết cảnh nào nói về bàn thắng.");
      if (!existsSync(path.join(film, "out", "video.mp4")) || STEMS.some((n) => !existsSync(path.join(film, "out", "stems", `${n}.wav`)))) {
        throw new CutError("Phim đã được dọn file trung gian (film/out) nên không làm được bản có highlight.");
      }
      const narration = JSON.parse(await readFile(path.join(film, "narration.json"), "utf8")) as Narration;
      const fixture = st.fixture;
      if (!fixture) throw new CutError("Chưa nhận ra trận đấu của video này.");

      await set({ step: "Lấy danh sách bàn thắng" });
      const events = await d.api.events(fixture.id);
      if (!events.length) throw new CutError("Trận không có bàn thắng.");

      await rm(work, { recursive: true, force: true });
      await mkdir(work, { recursive: true });
      await set({ step: "Tải highlight" });
      const src360 = path.join(work, "src360.mp4");
      const src = path.join(work, "src.mp4");
      // Gemini already found the goals when it checked a video whose title does not say highlight: no second look, no small copy.
      const known: Located[] = (item.verified?.goals ?? []).flatMap((g) => {
        const i = events.findIndex((e) => e.minute === g.minute && e.extra === g.extra && e.player === g.player);
        return i < 0 ? [] : [{ goal: i + 1, start: g.start, end: g.end }];
      });
      for (const [height, out] of (known.length ? [[1080, src]] : [[360, src360], [1080, src]]) as [number, string][]) {
        await this.exec(d.ytdlp, ["-f", `bv*[height<=${height}]+ba/b[height<=${height}]`, "--no-playlist", "--merge-output-format", "mp4", "-o", out, `https://youtu.be/${item.videoId}`], signal, "yt-dlp");
      }
      let located = known;
      if (!known.length) {
        const duration = Number((await this.exec(d.ffprobe ?? d.ffmpeg.replace(/ffmpeg(\.exe)?$/, "ffprobe$1"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src360], signal)).stdout.trim());
        if (!Number.isFinite(duration) || duration <= 0) throw new CutError("Không đọc được độ dài video highlight đã tải.");
        await set({ step: "Gemini tìm bàn thắng trong highlight" });
        located = parseLocate(await d.locate(locatePrompt(events, path.basename(src360)), [src360], signal), events, duration);
      }
      if (!located.length) throw new CutError("Gemini không tìm thấy bàn thắng nào trong highlight.");
      const skipped = events.filter((_, i) => !located.some((l) => l.goal === i + 1)).map((g) => `${goalName(g)}: không thấy trong highlight`);

      await set({ step: "Claude ghép bàn thắng với cảnh", skipped });
      const withShot = located.map((l) => ({ ...l, event: events[l.goal - 1] }));
      const placed = parsePlace(await d.place(placePrompt(narration, withShot.map((x) => x.event)), signal), narration, withShot.map((x) => x.event));
      if (!placed.length) throw new CutError("Không cảnh nào của phim nói về bàn thắng của trận.");
      for (const w of withShot.filter((_, i) => !placed.some((p) => p.goal === i + 1))) skipped.push(`${goalName(w.event)}: không có cảnh phù hợp (cần ${WIN_MIN}-${WIN_MAX} giây trong một cảnh)`);
      const goals: CutGoal[] = placed.map((p) => {
        const w = withShot[p.goal - 1];
        return { ...w.event, scene: p.scene, from: p.from, to: p.to, ...sourceRange(p, w) };
      });

      const name = cutName(item.videoId, goals);
      const render = async () => {
        await set({ step: "Dựng hình và tiếng", goals, skipped });
        const clips: { wav: string; from: number; to: number }[] = [];
        for (const [i, g] of goals.entries()) {
          const wav = path.join(work, `clip${i + 1}.wav`);
          await this.exec(d.ffmpeg, ["-y", "-loglevel", "error", "-ss", g.srcStart.toFixed(3), "-t", (g.to - g.from).toFixed(3), "-i", src, "-vn", "-ac", "2", "-ar", "48000", wav], signal);
          clips.push({ wav, from: g.from, to: g.to });
        }
        const mix = path.join(work, "mix.wav");
        const label = path.join(work, "label.png");
        const font = path.join(film, "fonts", "BeVietnamPro-Medium.ttf");
        const spec = path.join(work, "spec.json");
        await writeFile(spec, JSON.stringify({ stems: path.join(film, "out", "stems"), clips, label: { text: `Highlight: ${item.channelTitle}`, font: existsSync(font) ? font : null, out: label }, out: mix, underDb: UNDER_VOICE_DB, musicDuck: MUSIC_DUCK, ramp: RAMP }));
        await this.exec(path.join(d.lib, ".venv", "bin", "python"), ["-I", MIX_SCRIPT, spec], signal, "highlightMix");
        const video = path.join(work, "video.mp4");
        await this.exec(d.ffmpeg, cutVideoArgs({ base: path.join(film, "out", "video.mp4"), src, label, goals, out: video }), signal);
        await this.exec("sh", [path.join(d.lib, "core", "render", "mux.sh"), video, mix, path.join(job.dir, name), "24", "0"], signal, "mux.sh");
        if (!existsSync(path.join(job.dir, name)) || (await stat(path.join(job.dir, name))).size === 0) throw new CutError("Không ra được file phim có highlight.");
      };
      await (d.lock ? d.lock.run(render, signal) : render());

      await set({ status: "ready", step: undefined, file: name, goals, skipped });
      d.notify?.(jobId, "Auto Video · Có bản phim kèm highlight", `${job.title}\n${goals.length} bàn: ${goals.map(goalName).join(", ")}\nVào khối "Chia sẻ đường dẫn" để duyệt: chỉ trang chia sẻ, cả YouTube/Facebook, hay bỏ.`);
    } catch (e) {
      if (signal.aborted) return;
      const msg = e instanceof Error ? e.message : String(e);
      await set({ status: "failed", error: msg });
      d.notify?.(jobId, "Auto Video · Không làm được bản có highlight", `${job.title}\n${msg}`);
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async exec(cmd: string, args: string[], signal: AbortSignal, name?: string): Promise<{ stdout: string }> {
    try {
      return await this.runCmd(cmd, args, signal);
    } catch (e) {
      if (signal.aborted) throw e;
      const code = (e as { code?: unknown }).code;
      if (code === "ENOENT") {
        throw new CutError(name === "yt-dlp" ? "Chưa cài yt-dlp (brew install yt-dlp)." : `Không chạy được ${path.basename(cmd)}: không tìm thấy chương trình.`);
      }
      const msg = e instanceof Error ? e.message : String(e);
      throw new CutError(name === "yt-dlp" ? `${msg}. YouTube có thể đã đổi: thử brew upgrade yt-dlp.` : msg);
    }
  }
}
