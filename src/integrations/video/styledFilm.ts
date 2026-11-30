import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Agent } from "../../types.js";
import type { PromptLibrary } from "./promptLibrary.js";
import type { Script, VideoFormat } from "./types.js";

/**
 * Films in one of the code-made styles of Lemo-Opuscar
 * (github.com/lemomo-ai/lemo-opuscar): watercolour, blueprint, risograph,
 * chalkboard… drawn entirely in code (canvas / WebGL rendered frame by
 * frame), scored from free sample libraries — no image or video model, so
 * nothing to look "AI".
 *
 * Claude (CLI, with tools) directs and builds the film in a project folder
 * of the job, following the library's guides and the style's STYLE.md, on
 * our approved script and our recorded Vietnamese narration. A film takes
 * long (often an hour) and a large share of Claude's quota.
 *
 * Licences: the library's code is MIT; its guides and STYLE.md files are
 * CC BY-NC 4.0 and are only read from the local clone, never copied here;
 * films made with it may be used commercially (its LICENSE).
 */

export interface FilmStyle {
  slug: string;
  name: string;
  category: string;
  line: string;
  uses: string[];
}

/** The styles of the library, minus those that need an outside image generator (✦). */
export async function listStyles(lib: string): Promise<FilmStyle[]> {
  const dirs = await readdir(path.join(lib, "styles")).catch(() => [] as string[]);
  const out: FilmStyle[] = [];
  for (const d of dirs) {
    if (d.startsWith("_")) continue;
    try {
      const j = JSON.parse(await readFile(path.join(lib, "styles", d, "style.json"), "utf8"));
      if (Array.isArray(j.needs) && j.needs.includes("image-generation")) continue;
      out.push({ slug: String(j.slug ?? d), name: String(j.en ?? d), category: String(j.category_en ?? ""), line: String(j.line ?? ""), uses: Array.isArray(j.uses) ? j.uses.map(String) : [] });
    } catch {
      // a folder without style.json is not a style
    }
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

const SIZE: Record<VideoFormat, string> = { short: "1080x1920 (vertical)", square: "1080x1080 (square)", long: "1920x1080 (horizontal)" };

export function styledFilmPrompt(o: { lib: string; style: FilmStyle; project: string; script: Script; format: VideoFormat; seconds: number; library?: PromptLibrary }): string {
  const scenes = o.script.scenes.map((s, i) => ({ scene: i + 1, narration: s.lines.map((l) => l.text).join(" "), onScreenText: s.onScreenText || undefined, picture: s.visual }));
  return `STYLED FILM: Make a finished short film in the "${o.style.name}" style of the Lemo-Opuscar library (${o.lib}) for a Vietnamese explainer channel. You work alone: the brief below is complete, nobody answers questions — never ask, never wait for a storyboard approval.

Read first: ${o.lib}/AGENTS.md, ${o.lib}/DIRECTOR.md, ${o.lib}/TECHNIQUE.md, ${o.lib}/core/README.md and ${o.lib}/styles/${o.style.slug}/STYLE.md. Follow them (treatment, look frames, produce, self-check), except where this brief already answers their questions. Never edit anything inside ${o.lib}; work only in ${o.project} (LIB=${o.lib}).

Brief:
- Story: the approved script below. Keep its scenes and the order of the narration; the picture follows what is said. Facts, numbers and names only from the script; no logos, brands or real people.
- Language: Vietnamese. Every word on screen is Vietnamese with full diacritics, in a font that has them (e.g. Be Vietnam Pro, Noto Sans, Noto Serif); no Chinese or English lines even where STYLE.md shows two languages.
- Voice: already recorded — ${o.project}/narration.wav (${o.seconds.toFixed(1)} s). Do not synthesize another voice and do not transcribe it: line and word timings are in ${o.project}/narration.json (seconds from the start). The film lasts the narration plus about one second.
- Subtitles: burned in, Vietnamese, timed from narration.json, styled as STYLE.md says, never covering the key action; also write subtitles_vi.srt.
- Frame: ${SIZE[o.format]} — pass --size to every render tool and lay the page out from innerWidth × innerHeight. 24 fps.
- Music and sound: score and foley in the style's sound palette, the voice on top (duck under it); loudness about −14 LUFS as TECHNIQUE.md says. Only samples the library fetches (record them in CREDITS).
- Deliver: ${o.project}/film.mp4. Before rendering the whole film, look at stills from every scene and fix what does not match STYLE.md or this brief.
${o.library ? `- Ideas: a library of ${o.library.count} prompts for videos Claude wrote as code is at ${o.library.file}; Grep it for motion or explainer ideas when useful (adapt, never copy).\n` : ""}
Script (JSON): ${JSON.stringify({ title: o.script.title, scenes })}

Finish with one line: FILM: ${o.project}/film.mp4`;
}

/** Builds the film; returns its path. The project folder stays, so a retry continues from what was built. */
export async function buildStyledFilm(
  claude: Agent,
  o: { lib: string; style: FilmStyle; project: string; script: Script; format: VideoFormat; seconds: number; library?: PromptLibrary; model?: string },
  signal?: AbortSignal,
): Promise<string> {
  await claude.send(styledFilmPrompt(o), { title: `${o.script.title} · ${o.style.name}` }, {
    cwd: o.project,
    tools: "Read,Write,Edit,Bash,Glob,Grep",
    permitTools: true,
    maxTurns: 400,
    timeoutSec: 3 * 3600,
    model: o.model,
    signal,
  });
  const film = path.join(o.project, "film.mp4");
  if (!(await access(film).then(() => true, () => false))) throw new Error("Claude chưa dựng ra film.mp4 — xem nhật ký, chạy lại để làm tiếp từ thư mục dự án.");
  return film;
}
