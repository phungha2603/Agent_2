import { extractJson, withLanguage } from "./script.js";
import type { AiLookShot } from "./aiLook.js";
import type { CollabState } from "./collab.js";
import { langOf, type ClipFlag, type Shot, type VideoJob } from "./types.js";

/** A collab video: its script, scenes and what each scene was made from. */
type FixJob = VideoJob & { collab?: CollabState };

/**
 * Fixing what gives a finished collab video away as AI, after rea-video:
 *
 *   review    a light model looks at the first and last frame of every shot
 *             (rea-video measured pixels only) and says what a viewer would
 *             notice: deformed hands or objects, plastic texture, a picture
 *             that does not match the narration, rea-video labels that are wrong.
 *   propose   a strong model turns that into one fix per problem, the
 *             cheapest that works: cut the bad stretch, remake the clip,
 *             edit or redraw the picture, change the cut.
 *   apply     the CEO picks fixes; edited pictures come back for approval
 *             before Muse makes clips; the render is checked once more.
 */

export type FixKind = "cut" | "clip" | "image_edit" | "image_redraw" | "edit";

export const FIX_KINDS: Record<FixKind, string> = {
  cut: "Cắt bỏ đoạn hỏng",
  clip: "Muse làm lại clip",
  image_edit: "Sửa ảnh (Neon)",
  image_redraw: "Vẽ lại ảnh (Neon)",
  edit: "Sửa cách dựng",
};

export interface ShotReview {
  /** 1-based, as in rea-video's report. */
  shot: number;
  scene?: number;
  verdict: "ok" | "minor" | "major";
  /** What a viewer would notice, in Vietnamese. */
  tells: string[];
  /** The picture does not show what the narration says. */
  mismatch?: string;
  /** rea-video's label for this shot is wrong (e.g. a HyperFrames diagram called a giveaway). */
  reaWrong?: string;
}

export interface FixItem {
  id: string;
  scene: number;
  kind: FixKind;
  severity: "major" | "minor";
  problem: string;
  /** The note sent with the fix: to Gemini/Muse/Claude, in Vietnamese. */
  fix: string;
  /** cut: seconds into the whole video. */
  from?: number;
  to?: number;
}

export interface AiFixState {
  status: "analyzing" | "ready" | "applying" | "rechecking" | "done" | "failed";
  at: string;
  error?: string;
  review?: ShotReview[];
  summary?: string;
  items?: FixItem[];
  /** The fixes the CEO chose; their scenes are the ones rechecked. */
  applied?: string[];
  /** Per changed scene (1-based) before the fix: picture, rea-video score and the light model's verdict. */
  before?: Record<string, { image?: string; ai?: number; verdict?: ShotReview["verdict"]; tells?: string[] }>;
  /** The recheck of the changed scenes after the new render (one round, never applied automatically). */
  after?: Record<string, { image?: string; ai?: number; verdict?: ShotReview["verdict"]; tells?: string[] }>;
}

const pad = (n: number) => String(n).padStart(3, "0");
/** rea-video's frames of a shot: `shots/shot_001_first.jpg`, `…_last.jpg`. */
export const shotFrames = (shot: number) => [`shot_${pad(shot)}_first.jpg`, `shot_${pad(shot)}_last.jpg`];

const sceneFacts = (job: FixJob, scene?: number) => {
  if (!scene) return "";
  const sc = job.script?.scenes[scene - 1];
  const st = job.collab?.scenes[scene - 1];
  return [
    sc ? `narration: ${sc.lines.map((l) => l.text).join(" ")}` : "",
    st?.graphic ? "made as: HyperFrames motion graphics (drawn in code on purpose, not a giveaway)" : st?.request ? `picture request: ${st.request}` : "",
  ]
    .filter(Boolean)
    .map((l) => `  ${l}`)
    .join("\n");
};

/** The light model's look at a few shots; their frames are in its folder. */
export function reviewPrompt(job: FixJob, shots: { n: number; s: AiLookShot }[]): string {
  const what = langOf(job) === "en" ? "a finished English video" : "a finished Vietnamese video";
  return withLanguage(job, `AI-LOOK REVIEW: You review shots of ${what} (${job.format === "short" ? "vertical 9:16" : job.format === "long" ? "16:9" : "1:1"}, title "${job.script?.title ?? job.topic}"). A pixel-statistics tool (rea-video) scored each shot but nobody has looked at the pictures. Open every image file listed below (they are in your current folder) and look at them before you answer.
Most pictures and clips are AI-made on purpose (Gemini pictures, Muse clips); HyperFrames scenes are motion graphics drawn in code on purpose. The question is what an ordinary viewer on a phone would notice as fake.

${shots
  .map(
    ({ n, s }) =>
      `Shot ${n} (${s.start.toFixed(1)}–${s.end.toFixed(1)} s${s.scene ? `, scene ${s.scene}` : ""}) — files: ${shotFrames(n).join(", ")}
  rea-video: ${s.label}, AI ${Math.round(s.ai * 100)}%${s.evidence.length ? `; ${s.evidence.slice(0, 3).join("; ")}` : ""}
${sceneFacts(job, s.scene)}`,
  )
  .join("\n")}

For each shot report, in Vietnamese:
- verdict: "ok" (nothing a viewer would notice), "minor" (noticeable on a second look) or "major" (obvious at a glance)
- tells: what exactly gives it away (deformed hands or fingers, an object with impossible parts, plastic or waxy skin, warped background, text or logo artefacts, morphing between the first and last frame); empty when none
- mismatch: if the picture does not show what the narration says (a bicycle where the narration is about a motorbike), say so; else ""
- reaWrong: if rea-video's label is clearly wrong for this shot, say why in one sentence; else ""
Answer with exactly one \`\`\`json block:
{"shots": [{"shot": ${shots[0]?.n ?? 1}, "verdict": "minor", "tells": ["..."], "mismatch": "", "reaWrong": ""}]}`);
}

export function parseReview(text: string, want: { n: number; s: AiLookShot }[]): ShotReview[] {
  const o = extractJson(text) as any;
  const got: any[] = Array.isArray(o?.shots) ? o.shots : [];
  return want.map(({ n, s }) => {
    const x = got.find((g) => Number(g?.shot) === n);
    if (!x) throw new Error(`no review for shot ${n}`);
    const verdict = ["ok", "minor", "major"].includes(x.verdict) ? x.verdict : "minor";
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    return {
      shot: n,
      scene: s.scene,
      verdict,
      tells: (Array.isArray(x.tells) ? x.tells : []).map(str).filter(Boolean).slice(0, 6),
      mismatch: str(x.mismatch) || undefined,
      reaWrong: str(x.reaWrong) || undefined,
    };
  });
}

/** The strong model's fix plan, from the review and what each scene was made from. */
export function proposePrompt(job: FixJob, review: ShotReview[], common: string[]): string {
  const scenes = (job.script?.scenes ?? []).map((sc, i) => {
    const st = job.collab?.scenes[i];
    const a = job.scenes?.[i];
    const shots = review.filter((r) => r.scene === i + 1);
    return `Scene ${i + 1}${st?.graphic ? " (HyperFrames diagram, drawn in code on purpose)" : ""}: ${a ? `${a.durationSec.toFixed(1)} s` : ""}
  narration: ${sc.lines.map((l) => l.text).join(" ")}
  picture request: ${st?.request ?? "—"}
  clip moves: ${(st?.motions ?? (st?.motion ? [st.motion] : [])).join(" | ") || "—"}
  review: ${shots.length ? shots.map((r) => `shot ${r.shot} ${r.verdict}${r.tells.length ? `: ${r.tells.join("; ")}` : ""}${r.mismatch ? `; mismatch: ${r.mismatch}` : ""}${r.reaWrong ? `; rea-video wrong: ${r.reaWrong}` : ""}`).join(" / ") : "no shot reviewed"}`;
  });
  const what = langOf(job) === "en" ? "a finished English video" : "a finished Vietnamese video";
  return withLanguage(job, `AI-LOOK FIX PLAN: You fix what gives away ${what} as AI-made, before the owner publishes it. A reviewer looked at the frames of every shot; its findings are below with what each scene was made from.
Title: ${job.script?.title ?? job.topic}
${common.length ? `Whole-video signs from the pixel tool (usually encoding, not something a picture or clip fix changes): ${common.join("; ")}\n` : ""}
${scenes.join("\n")}

For each real problem, choose the cheapest fix that removes it:
- "cut": the problem is a short stretch inside a clip (a hand morphing for a second): the editor stops using that stretch. Give "from" and "to" in seconds of the whole video, around the problem.
- "clip": the whole clip moves wrongly (morphing, warping, unnatural motion) but the picture is fine: Muse makes the clip again; "fix" says what should move and changes ONE thing from the clip's request, the one that answers the fault: a face or object that drifts → name it in the lock line with what it must not do; warped hands → a simpler hand action, or the hands out of the main action; a camera that jumps or swings round → the camera locked off, or one move with its start and its end; the background changes → lock one landmark of it; nothing moves → one physical action with its seconds.
- "image_edit": the picture is right but one detail gives it away (fingers, a lever, a texture): Gemini edits the attached picture keeping everything else; "fix" says exactly what to change. A new picture means new clips too.
- "image_redraw": the picture shows the wrong thing or is wrong overall: Gemini draws it again; "fix" says what it must show.
- "edit": the cut, captions, text cards or sound effects feel machine-made: the editor changes the plan; "fix" says what to change.
Skip shots judged "ok", HyperFrames diagrams, rea-video labels the reviewer called wrong, and the whole-video encoding signs. At most one fix per scene and kind. Never propose a fix only to raise a score.
Write "problem" and "fix" in Vietnamese; "fix" is the note itself, concrete enough to act on with no other context.
Answer with "summary" (two or three Vietnamese sentences: how AI-looking the video is and what matters most) and exactly one \`\`\`json block:
{"summary": "...", "items": [{"scene": 1, "kind": "image_edit", "severity": "major", "problem": "...", "fix": "...", "from": null, "to": null}]}`);
}

export function parseProposal(text: string, sceneCount: number): { summary: string; items: FixItem[] } {
  const o = extractJson(text) as any;
  if (!o || !Array.isArray(o.items)) throw new Error('missing "items"');
  const raw: any[] = o.items;
  const seen = new Set<string>();
  const items: FixItem[] = [];
  for (const x of raw) {
    const scene = Number(x?.scene);
    const kind = String(x?.kind) as FixKind;
    if (!Number.isInteger(scene) || scene < 1 || scene > sceneCount || !(kind in FIX_KINDS)) continue;
    const fix = typeof x?.fix === "string" ? x.fix.trim() : "";
    if (!fix || seen.has(`${scene}:${kind}`)) continue;
    seen.add(`${scene}:${kind}`);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    items.push({
      id: `${scene}-${kind}`,
      scene,
      kind,
      severity: x?.severity === "minor" ? "minor" : "major",
      problem: typeof x?.problem === "string" ? x.problem.trim() : "",
      fix,
      ...(kind === "cut" ? { from: num(x?.from), to: num(x?.to) } : {}),
    });
  }
  const summary = typeof o?.summary === "string" ? o.summary.trim() : "";
  return { summary, items };
}

/**
 * A stretch of the video (seconds) as bans on the clip windows the cut
 * showed there: for each shot of the scene that plays a clip in that time,
 * the part of the clip it plays, padded a little, is marked unusable.
 */
export function cutFlags(sceneStart: number, shots: Shot[], from: number, to: number, note: string, pad = 0.3): { clip: number; flag: ClipFlag }[] {
  const out: { clip: number; flag: ClipFlag }[] = [];
  let t = sceneStart;
  for (const s of shots) {
    const a = Math.max(from, t);
    const b = Math.min(to, t + s.sec);
    if (s.source === "clip" && b > a) {
      const rate = s.rate ?? 1;
      const start = (s.from ?? 0) + (a - t) * rate;
      const end = (s.from ?? 0) + (b - t) * rate;
      out.push({ clip: s.clip ?? 0, flag: { from: Math.max(0, start - pad), to: end + pad, note } });
    }
    t += s.sec;
  }
  return out;
}

/** The script's scenes the chosen fixes touch, in order. */
export const fixedScenes = (items: FixItem[]) => [...new Set(items.map((i) => i.scene))].sort((a, b) => a - b);

