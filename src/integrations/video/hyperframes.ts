import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Agent } from "../../types.js";
import { childEnv } from "./env.js";
import type { PromptLibrary } from "./promptLibrary.js";
import type { Language, SceneKind, VideoFormat } from "./types.js";
import { withLanguage } from "./script.js";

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
  /** Absent = Vietnamese labels. */
  language?: Language;
  scene: number;
  seconds: number;
  format: VideoFormat;
  kind: SceneKind;
  narration: string;
  onScreenText?: string;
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
    "Vertical 1080×1920 phone video. Keep the graphic between 18% and 56% of the height: the top is covered by the platform's tabs, the band from 58% to 74% is where our captions are drawn, and the bottom quarter is covered by the platform's buttons.",
  square: "Square 1080×1080. Keep the graphic between 18% and 66% of the height: captions are drawn below.",
  long: "Horizontal 1920×1080. Keep the graphic between 18% and 78% of the height: captions are drawn below.",
};

const SAFE_PATH_RE = /^[A-Za-z0-9_./:@+-]+$/;
const quotePath = (p: string) => (SAFE_PATH_RE.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`);

export function hyperframesScenePrompt(s: HyperframesScene, o: HyperframesOpts & { outFile: string }): string {
  const [w, h] = SIZE[s.format];
  const ideas = o.library?.pick(`${s.kind} ${s.kind === "compare" ? "comparison versus side by side chart bars" : "steps process flow diagram sequence pipeline"} ${s.visual ?? ""} explainer`, 4) ?? [];
  const blocks = o.repo ? path.join(o.repo, "registry", "blocks") : "";
  const skillMain = o.repo ? path.join(o.repo, "skills", "hyperframes", "SKILL.md") : "";
  const skillCli = o.repo ? path.join(o.repo, "skills", "hyperframes-cli", "SKILL.md") : "";
  return withLanguage(s, `HYPERFRAMES SCENE: Build scene ${s.scene} of a Vietnamese explainer video ("${s.videoTitle}") as a HyperFrames composition and render it to MP4. You work alone in this folder (already a HyperFrames project from \`hyperframes init\`); nobody answers questions.
What the scene says (Vietnamese narration, recorded separately — your video has NO sound): "${s.narration}"
Kind: ${s.kind === "compare" ? "a comparison (two or more things side by side, before/after, A vs B)" : s.kind === "process" ? "a process (steps in order, cause → effect)" : s.kind}.
Label it: every axis, bar, box, arrow or shape that stands for something carries a short Vietnamese label of at most 3 words right on or beside it (e.g. "Nhiệt độ", "Lực phanh", "Phanh động cơ"), so nobody has to guess what a shape means. Take the words and numbers from the narration only — no invented figures, no sentences.${s.onScreenText ? ` Give the diagram the one-line title "${s.onScreenText}" at its top (our video draws no label over this scene).` : ""}
${s.note ? `The owner's note on the previous version (must be done): ${s.note}\n` : ""}
Frame: ${w}×${h}, exactly ${s.seconds.toFixed(1)} s long (data-duration on the root). ${LAYOUT[s.format]}
Look: clean editorial motion graphics that sit between real photographs — a dark charcoal (#141518) or warm off-white ground, one accent colour (#f5c451), large legible type in a font with full Vietnamese diacritics (Be Vietnam Pro from Google Fonts, falling back to "Helvetica Neue", Arial). Calm, purposeful motion: the key element arrives in the first second, then builds in step with the narration; nothing flashing, no glossy 3D, no logos, no emoji.

How:
1. Read ${quotePath(skillMain)} and ${quotePath(skillCli)} for how a composition is written and checked. Ignore what they say about telemetry, usage notes, feedback, events, preview servers, share, publish, cloud and upgrades: none of that here.
2. Start from one block of the catalog when one fits (copy its HTML from ${quotePath(blocks)}/<name>/<name>.html into compositions/ and adapt size, text, data and timing — do not run \`hyperframes add\`, it overwrites the owner's clipboard):
${HF_BLOCKS.map(([n, d]) => `   - ${n}: ${d}`).join("\n")}
3. Run the CLI as \`${quotePath(o.bin)} <command>\` in this folder: \`lint\`, then \`check --json\` until clean, then \`snapshot --at 0.5,${(s.seconds / 2).toFixed(1)},${Math.max(0.5, s.seconds - 0.5).toFixed(1)}\` and open the PNGs with Read: check the diacritics render, nothing is cut off, the layout rule above holds. Fix and look again.
4. Render: \`${quotePath(o.bin)} render --quality looks -o ${quotePath(o.outFile)}\`.
${
  ideas.length
    ? `Ideas from a library of videos Claude wrote as code (adapt the idea, never the content). The full library (${o.library!.count} prompts) is ${quotePath(o.library!.file)} — Grep it if you want more.\n${ideas.map((p) => `- [${p.category}] ${p.prompt.replace(/\s+/g, " ").slice(0, 420)}`).join("\n")}\n`
    : ""
}Finish with one line: RENDERED: ${o.outFile}`);
}

const INIT_TIMEOUT_MS = 60_000;

const run = (bin: string, args: string[], cwd: string, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("đã dừng"));
    let err = "";
    let timedOut = false;
    let aborted = false;
    const p = spawn(bin, args, {
      cwd,
      stdio: ["ignore", "ignore", "pipe"],
      env: childEnv({ HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" }),
    });
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const terminate = () => {
      p.kill("SIGTERM");
      killTimer ??= setTimeout(() => p.kill("SIGKILL"), 5000);
      killTimer.unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, INIT_TIMEOUT_MS);
    const stop = () => {
      aborted = true;
      terminate();
    };
    const cleanup = () => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", stop);
    };
    signal?.addEventListener("abort", stop, { once: true });
    p.stderr.on("data", (c) => (err = (err + c).slice(-600)));
    p.on("error", (e) => {
      cleanup();
      reject(new Error(`Không chạy được HyperFrames (${e.message}).`));
    });
    p.on("close", (code) => {
      cleanup();
      if (aborted) reject(new Error("đã dừng"));
      else if (timedOut) reject(new Error("hyperframes init quá thời gian (60s)."));
      else if (code === 0) resolve();
      else reject(new Error(`hyperframes init lỗi: ${err.trim()}`));
    });
  });

const sbStr = (p: string) => `"${p.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function expandPaths(p: string): string[] {
  const abs = path.resolve(p);
  const out = new Set<string>([abs]);
  // Resolve symlinks (e.g. /var -> /private/var on macOS), walking up to the nearest existing ancestor.
  let cur = abs;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(cur);
      out.add(tail.length ? path.join(real, ...tail.reverse()) : real);
      break;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
  return [...out];
}

/** Builds a macOS Seatbelt profile that confines Claude CLI builds to workDir, outFile, /tmp and ~/.claude. */
export function buildHyperframesSandboxProfile(workDir: string, outFile: string, o: Pick<HyperframesOpts, "repo" | "library">): string {
  const home = os.homedir();
  const subpaths = (paths: string[]) => [...new Set(paths.flatMap(expandPaths))].map((p) => `(subpath ${sbStr(p)})`);
  const literals = (paths: string[]) => [...new Set(paths.flatMap(expandPaths))].map((p) => `(literal ${sbStr(p)})`);

  const dataDirs = [path.resolve(process.cwd(), "data")];
  const resolvedWork = path.resolve(workDir);
  const marker = `${path.sep}data${path.sep}video${path.sep}jobs${path.sep}`;
  const idx = resolvedWork.lastIndexOf(marker);
  if (idx !== -1) dataDirs.push(resolvedWork.slice(0, idx + `${path.sep}data`.length));

  const readAllow = [
    ...(o.repo ? subpaths([o.repo]) : []),
    ...(o.library?.file ? literals([o.library.file]) : []),
  ];
  const rwAllow = [
    ...subpaths([workDir, "/tmp", "/private/tmp", os.tmpdir(), "/dev", path.join(home, ".claude")]),
    ...literals([outFile, path.join(home, ".claude.json"), path.join(home, ".claude.json.lock")]),
  ];
  const denySecrets = subpaths([
    path.join(home, ".ssh"),
    path.join(home, ".aws"),
    path.join(home, ".gnupg"),
  ]);

  return [
    "(version 1)",
    "(allow default)",
    '(deny file-write* (subpath "/"))',
    `(deny file-read-data file-write* ${subpaths(dataDirs).join(" ")})`,
    ...(readAllow.length ? [`(allow file-read* ${readAllow.join(" ")})`] : []),
    `(allow file-read* file-write* ${rwAllow.join(" ")})`,
    `(deny file-read* file-write* ${denySecrets.join(" ")})`,
  ].join("\n");
}

/** Builds and renders one scene into `outFile`; the work folder is kept so a redo starts from it. */
export async function renderHyperframesScene(claude: Agent, s: HyperframesScene, workDir: string, outFile: string, o: HyperframesOpts, signal?: AbortSignal): Promise<void> {
  const exists = (p: string) => access(p).then(() => true, () => false);
  if (!(await exists(path.join(workDir, "index.html")))) {
    await mkdir(path.dirname(workDir), { recursive: true });
    await run(o.bin, ["init", path.basename(workDir), "--skip-skills"], path.dirname(workDir), signal);
  }
  const sandboxProfile =
    process.platform === "darwin" && process.env.VIDEO_CLAUDE_SANDBOX !== "off"
      ? buildHyperframesSandboxProfile(workDir, outFile, o)
      : undefined;
  await claude.send(hyperframesScenePrompt(s, { ...o, outFile }), { title: `${s.videoTitle} · cảnh ${s.scene}` }, {
    cwd: workDir,
    tools: "Read,Write,Edit,Bash,Glob,Grep",
    permitTools: true,
    maxTurns: 60,
    timeoutSec: 30 * 60,
    model: o.model,
    signal,
    sandboxProfile,
  });
  if (!(await exists(outFile))) throw new Error("Claude không dựng ra được file video của cảnh sơ đồ.");
}
