import { SCENES_GUESS, durationOf } from "./script.js";
import type { VideoDuration, VideoFormat, VideoStage } from "./types.js";

/**
 * Time estimates for the queue: how long until each video next needs the
 * CEO (a review gate) or is published. One video runs at a time, so a queued
 * video starts when the ones before it reach their gate. Stage lengths come
 * from this machine's own history (median of recent runs) and fall back to
 * rough defaults until there is some.
 */

export type Engine = "lumreels" | "collab" | "styled";

export const FLOW: Record<Engine, VideoStage[]> = {
  collab: ["researching", "writing", "script_review", "producing", "image_review", "animating", "editing", "rendering", "polishing", "seo", "final_review", "publishing", "published"],
  lumreels: ["researching", "writing", "script_review", "producing", "seo", "final_review", "publishing", "published"],
  // Lemo-Opuscar: the voice, then Claude builds the whole film in the producing stage.
  styled: ["researching", "writing", "script_review", "producing", "seo", "final_review", "publishing", "published"],
};

const GATES: VideoStage[] = ["script_review", "image_review", "final_review", "approved", "published"];
const INTERRUPTED: VideoStage[] = ["failed", "paused", "stopped"];
/** Stages whose length grows with the number of scenes; their history is kept per scene. */
const PER_SCENE: VideoStage[] = ["producing", "animating", "rendering"];
const HISTORY = 10;
const MAX_STAGE_SEC = 6 * 3600;
const MAX_STYLED_PRODUCING_SEC = 12 * 3600;

export interface EtaJob {
  id: string;
  stage: VideoStage;
  engine?: Engine;
  format: VideoFormat;
  duration?: VideoDuration;
  script?: { scenes: unknown[] };
  work?: { done: number; total: number };
  stageLog?: { stage: VideoStage; at: string }[];
}

export interface Eta {
  /** When the video reaches `gate`. */
  at: string;
  gate: VideoStage;
  /** When it starts, for a video still waiting in the queue. */
  startsAt?: string;
}

const engineOf = (j: EtaJob): Engine => j.engine ?? "collab";
const scenesOf = (j: EtaJob) => j.script?.scenes.length || SCENES_GUESS[durationOf(j)];
const perScene = (j: EtaJob, s: VideoStage) => PER_SCENE.includes(s) && !(s === "producing" && (engineOf(j) === "lumreels" || engineOf(j) === "styled"));

function fallback(j: EtaJob, stage: VideoStage, parallel: number): number {
  const e = engineOf(j);
  const n = scenesOf(j);
  const batches = Math.ceil(n / Math.max(1, parallel));
  switch (stage) {
    case "researching":
      return e === "collab" ? 420 : 60;
    case "writing":
      return e === "collab" ? 540 : 100;
    case "producing":
      if (e === "lumreels") return 480;
      if (e === "styled") return 3600;
      return 15 * n + batches * 120;
    case "animating":
      // Long scenes take several clips in a row; the history per scene learns how often.
      return batches * 300;
    case "editing":
      return 90;
    case "rendering":
      return 30 + 5 * n;
    case "polishing":
      return 240;
    case "seo":
      return 45;
    case "publishing":
      return 120;
    default:
      return 0;
  }
}

/** Median seconds (per scene where it applies) of each engine's stages, from finished stage runs. */
export function learn(jobs: EtaJob[]): Map<string, number> {
  const samples = new Map<string, number[]>();
  for (const j of jobs) {
    const log = j.stageLog ?? [];
    const engine = engineOf(j);
    const flow = FLOW[engine];
    const completed = new Set<VideoStage>();
    for (let i = 0; i + 1 < log.length; i++) {
      const { stage, at } = log[i];
      const next = log[i + 1];
      // Only a clean first-pass forward run counts: pauses, stops, failures, repeats and partial redos skew the estimate.
      if (INTERRUPTED.includes(next.stage) || GATES.includes(stage) || INTERRUPTED.includes(stage)) continue;
      if (next.stage === stage) continue;
      const curIdx = flow.indexOf(stage);
      const nextIdx = flow.indexOf(next.stage);
      if (curIdx < 0 || nextIdx <= curIdx) continue;
      const resumed = i > 0 && INTERRUPTED.includes(log[i - 1].stage);
      const redo = completed.has(stage);
      completed.add(stage);
      if (resumed || redo) continue;
      let sec = (Date.parse(next.at) - Date.parse(at)) / 1000;
      const maxSec = engine === "styled" && stage === "producing" ? MAX_STYLED_PRODUCING_SEC : MAX_STAGE_SEC;
      if (!Number.isFinite(sec) || !(sec > 0) || sec > maxSec) continue;
      if (perScene(j, stage)) sec /= scenesOf(j);
      const key = `${engine}:${stage}`;
      const list = samples.get(key) ?? [];
      list.push(sec);
      samples.set(key, list);
    }
  }
  const out = new Map<string, number>();
  for (const [key, list] of samples) {
    const recent = list.slice(-HISTORY).sort((a, b) => a - b);
    out.set(key, recent[Math.floor(recent.length / 2)]);
  }
  return out;
}

function stageSec(j: EtaJob, stage: VideoStage, learned: Map<string, number>, parallel: number): number {
  const known = learned.get(`${engineOf(j)}:${stage}`);
  if (known === undefined) return fallback(j, stage, parallel);
  return perScene(j, stage) ? known * scenesOf(j) : known;
}

/** Seconds from now until the job reaches its next gate, and which gate. */
export function remaining(j: EtaJob, opts: { now: number; running: boolean; learned: Map<string, number>; parallel: number; seo: boolean }): { sec: number; gate: VideoStage } {
  const flow = FLOW[engineOf(j)].filter((s) => opts.seo || s !== "seo");
  let i = flow.indexOf(j.stage);
  if (i < 0) return { sec: 0, gate: j.stage };
  let sec = 0;
  for (let first = true; i < flow.length && !GATES.includes(flow[i]); i++, first = false) {
    let s = stageSec(j, flow[i], opts.learned, opts.parallel);
    if (first) {
      if (j.work && j.work.total > 0) s *= 1 - Math.min(1, j.work.done / j.work.total);
      else if (opts.running) {
        const began = [...(j.stageLog ?? [])].reverse().find((e) => e.stage === j.stage);
        if (began) s -= (opts.now - Date.parse(began.at)) / 1000;
      }
      // A stage running past its estimate still has some time left.
      s = Math.max(s, Math.min(30, stageSec(j, flow[i], opts.learned, opts.parallel) * 0.1));
    }
    sec += s;
  }
  return { sec, gate: flow[Math.min(i, flow.length - 1)] };
}

/** Estimates for the running video and every queued one, in queue order. */
export function estimates(all: EtaJob[], running: string | null, queued: string[], opts: { now?: number; parallel?: number; seo: boolean }): Record<string, Eta> {
  const now = opts.now ?? Date.now();
  const learned = learn(all);
  const parallel = opts.parallel ?? 1;
  const out: Record<string, Eta> = {};
  let t = now;
  for (const id of running ? [running, ...queued] : queued) {
    const j = all.find((x) => x.id === id);
    if (!j) continue;
    const r = remaining(j, { now, running: id === running, learned, parallel, seo: opts.seo });
    const startsAt = id === running ? undefined : new Date(t).toISOString();
    t += r.sec * 1000;
    out[id] = { at: new Date(t).toISOString(), gate: r.gate, startsAt };
  }
  return out;
}
