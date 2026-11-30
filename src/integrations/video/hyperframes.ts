import { spawn } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Agent } from "../../types.js";
import type { PromptLibrary } from "./promptLibrary.js";
import type { SceneKind, VideoFormat } from "./types.js";

/**
 * Compare / process scenes as motion graphics built with HyperFrames
 * (github.com/heygen-com/hyperframes, Apache-2.0): HTML + GSAP rendered to
 * MP4. Claude (CLI, with tools, in a folder of its own) starts from one of
 * the ready blocks of the HyperFrames catalog — charts, stat counters,
 * checklists, hand-drawn pipelines — puts the scene's Vietnamese text and
 * numbers in, looks at snapshots and renders. A scene takes a few minutes
 * and some Claude quota; rendering itself is seconds.
 *
 * Telemetry is off (HYPERFRAMES_NO_TELEMETRY), `hyperframes add` is never
 * used (it writes to the clipboard): blocks are copied from the registry.
 */

process.env.HYPERFRAMES_NO_TELEMETRY = "1";

export interface HyperframesScene {
  scene: number;
  seconds: number;
  format: VideoFormat;
  kind: SceneKind;
  narration: string;
  onScreenText?: string;
  graphic?: { title: string; items: string[] };
  visual?: string;
  videoTitle: string;
  /** The CEO's note when this scene is redone. */
  note?: string;
}

export interface HyperframesOpts {
  /** The HyperFrames repo clone: docs (skills/) and the block registry. */
  repo: string;
  /** The `hyperframes` CLI (LumReels ships one). */
  bin: string;
  library?: PromptLibrary;
  model?: string;
}

const SIZE: Record<VideoFormat, [number, number]> = { short: [1080, 1920], square: [1080, 1080], long: [1920, 1080] };

/** Catalog blocks that fit explainer scenes. */
export const HF_BLOCKS: [string, string][] = [
  ["data-chart", "animated bar + line chart, staggered reveal, value labels"],
  ["mk-line-graph", "one or two lines draw on, dots pop, value labels ride the draw front"],
  ["mk-progress-stat", "big number counts up, label, progress track fills to value/max, caption"],
  ["mk-specs-list", "checklist rows slide in staggered with an accent underline sweep"],
  ["hw-pipeline", "hand-drawn boxes with handwritten labels joined by curved connectors, drawn in sequence (steps, cause → effect)"],
  ["flowchart-vertical", "portrait decision tree, sticky-note nodes, SVG connectors"],
  ["bar-chart-race", "ranked bars grow and overtake each other over time"],
  ["split-flap-board", "departure-board letters flip to a word or number"],
  ["hw-title", "handwritten title writes itself on"],
  ["mk-background", "soft drifting gradient backdrop for any of the above"],
];

const LAYOUT: Record<VideoFormat, string> = {
  short:
    "Vertical 1080×1920 phone video. Keep the graphic between 18% and 56% of the height: above 17% our video draws its own label, the band from 58% to 74% is where our captions are drawn, and the bottom quarter is covered by the platform's buttons.",
  square: "Square 1080×1080. Keep the graphic between 18% and 66% of the height: our label sits above, captions below.",
  long: "Horizontal 1920×1080. Keep the graphic between 18% and 78% of the height: our label sits above, captions below.",
};

export function hyperframesScenePrompt(s: HyperframesScene, o: HyperframesOpts & { outFile: string }): string {
  const [w, h] = SIZE[s.format];
  const ideas = o.library?.pick(`${s.kind} ${s.kind === "compare" ? "comparison versus side by side chart bars" : "steps process flow diagram sequence pipeline"} ${s.visual ?? ""} explainer`, 4) ?? [];
  // The scene's takeaway is drawn by our video as a label above the graphic: the graphic must not repeat it.
  const text = [s.graphic?.title, ...(s.graphic?.items ?? [])].filter((t): t is string => Boolean(t) && t !== s.onScreenText);
  const blocks = o.repo ? path.join(o.repo, "registry", "blocks") : "";
  return `HYPERFRAMES SCENE: Build scene ${s.scene} of a Vietnamese explainer video ("${s.videoTitle}") as a HyperFrames composition and render it to MP4. You work alone in this folder (already a HyperFrames project from \`hyperframes init\`); nobody answers questions.
What the scene says (Vietnamese narration, recorded separately — your video has NO sound): "${s.narration}"
Kind: ${s.kind === "compare" ? "a comparison (two or more things side by side, before/after, A vs B)" : s.kind === "process" ? "a process (steps in order, cause → effect)" : s.kind}.
Text that may appear on screen, exactly as written (full Vietnamese diacritics), and no other words or numbers: ${text.length ? text.map((t) => `"${t}"`).join(", ") : "none — make it a wordless diagram"}.${s.onScreenText ? ` Our video already shows "${s.onScreenText}" as a label above your graphic: do not write it again.` : ""}
${s.note ? `The owner's note on the previous version (must be done): ${s.note}\n` : ""}
Frame: ${w}×${h}, exactly ${s.seconds.toFixed(1)} s long (data-duration on the root). ${LAYOUT[s.format]}
Look: clean editorial motion graphics that sit between real photographs — a dark charcoal (#141518) or warm off-white ground, one accent colour (#f5c451), large legible type in a font with full Vietnamese diacritics (Be Vietnam Pro from Google Fonts, falling back to "Helvetica Neue", Arial). Calm, purposeful motion: the key element arrives in the first second, then builds in step with the narration; nothing flashing, no glossy 3D, no logos, no emoji.

How:
1. Read ${o.repo}/skills/hyperframes/SKILL.md and ${o.repo}/skills/hyperframes-cli/SKILL.md for how a composition is written and checked. Ignore what they say about telemetry, usage notes, feedback, events, preview servers, share, publish, cloud and upgrades: none of that here.
2. Start from one block of the catalog when one fits (copy its HTML from ${blocks}/<name>/<name>.html into compositions/ and adapt size, text, data and timing — do not run \`hyperframes add\`, it overwrites the owner's clipboard):
${HF_BLOCKS.map(([n, d]) => `   - ${n}: ${d}`).join("\n")}
3. Run the CLI as \`${o.bin} <command>\` in this folder: \`lint\`, then \`check --json\` until clean, then \`snapshot --at 0.5,${(s.seconds / 2).toFixed(1)},${Math.max(0.5, s.seconds - 0.5).toFixed(1)}\` and open the PNGs with Read: check the diacritics render, nothing is cut off, the layout rule above holds. Fix and look again.
4. Render: \`${o.bin} render --quality looks -o ${o.outFile}\`.
${
  ideas.length
    ? `Ideas from a library of videos Claude wrote as code (adapt the idea, never the content). The full library (${o.library!.count} prompts) is ${o.library!.file} — Grep it if you want more.\n${ideas.map((p) => `- [${p.category}] ${p.prompt.replace(/\s+/g, " ").slice(0, 420)}`).join("\n")}\n`
    : ""
}Finish with one line: RENDERED: ${o.outFile}`;
}

const run = (bin: string, args: string[], cwd: string) =>
  new Promise<void>((resolve, reject) => {
    let err = "";
    const p = spawn(bin, args, { cwd, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" } });
    p.stderr.on("data", (c) => (err = (err + c).slice(-600)));
    p.on("error", (e) => reject(new Error(`Không chạy được HyperFrames (${e.message}).`)));
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`hyperframes init lỗi: ${err.trim()}`))));
  });

/** Builds and renders one scene into `outFile`; the work folder is kept so a redo starts from it. */
export async function renderHyperframesScene(claude: Agent, s: HyperframesScene, workDir: string, outFile: string, o: HyperframesOpts, signal?: AbortSignal): Promise<void> {
  const exists = (p: string) => access(p).then(() => true, () => false);
  if (!(await exists(path.join(workDir, "index.html")))) {
    await mkdir(path.dirname(workDir), { recursive: true });
    await run(o.bin, ["init", path.basename(workDir), "--skip-skills"], path.dirname(workDir));
  }
  await claude.send(hyperframesScenePrompt(s, { ...o, outFile }), { title: `${s.videoTitle} · cảnh ${s.scene}` }, {
    cwd: workDir,
    tools: "Read,Write,Edit,Bash,Glob,Grep",
    permitTools: true,
    maxTurns: 60,
    timeoutSec: 30 * 60,
    model: o.model,
    signal,
  });
  if (!(await exists(outFile))) throw new Error("Claude không dựng ra được file video của cảnh sơ đồ.");
}
