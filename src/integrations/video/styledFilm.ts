import { agyNeedsCeo } from "../../agents/antigravity.js";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { Agent, TokenUsage } from "../../types.js";
import { AUDIENCE, referenceBlock } from "./brief.js";
import type { CollabCtx, CollabWho } from "./collab.js";
import type { PromptLibrary } from "./promptLibrary.js";
import { FILM_WORDS, durationOf, extractJson, lengthOf, photosOf, withLanguage, withSetting } from "./script.js";
import { claudeWorkSandboxProfile } from "./sandbox.js";
import { SAY } from "./pronounce.js";
import { FILM_PHOTOS, isMainPhoto, viewerOf, type PhotoRules, type ViewerRules } from "./viewerRules.js";
import { lessonBlock, type LessonRef } from "./lessonBlock.js";
import { sourceTag, type SourceRef } from "./newsSources.js";
import { langOf, type Audience, type Language, type Script, type SourcePhoto, type VideoDuration, type VideoFormat, type VideoJob } from "./types.js";

/**
 * Films in one of the code-made styles of Lemo-Opuscar
 * (github.com/lemomo-ai/lemo-opuscar): watercolour, blueprint, risograph,
 * chalkboard… drawn entirely in code (canvas / WebGL rendered frame by
 * frame), scored from free sample libraries — no image or video model, so
 * nothing to look "AI".
 *
 * Before the script, Claude and Gemini settle the style and how the film
 * will look in it (styleDebate). Claude (CLI, with tools) then directs and
 * builds the film in a project folder of the job, following the library's
 * guides and the style's STYLE.md, on our approved script and our recorded
 * Vietnamese narration. A film takes long (often an hour) and a large share
 * of Claude's quota, so Gemini looks at frames of it and Claude fixes what
 * it found once (filmReviewPrompt, fixStyledFilm).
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
  /** What the style's own demo is drawn with; a three.js film costs more to build and to render. */
  engine?: StyleEngine;
}

export type StyleEngine = "3d" | "webgl" | "2d";

const SAFE_SLUG = /^[a-z0-9-]+$/;

/** Category in the library's style.json whose films are rendered with three.js. */
const STYLE_3D_CATEGORY = "3D & Miniature";
/**
 * Category whose styles are cut from real footage, photographs or archive material: the AIs never
 * choose one by themselves (the owner still can, and then has to bring the material).
 */
export const FOOTAGE_CATEGORY = "Edit & Documentary";
export const autoStyles = (styles: FilmStyle[]): FilmStyle[] => styles.filter((s) => s.category !== FOOTAGE_CATEGORY);

const engines = new Map<string, StyleEngine | undefined>();

/**
 * The engine is read off the code of the style's demo (the library's style.json does not say):
 * 26 demos use three.js although only 8 styles sit in the 3D category. Kept per folder for the
 * life of the process; a style without its demo installed falls back to its category.
 */
async function engineOf(dir: string, category: string): Promise<StyleEngine | undefined> {
  if (engines.has(dir)) return engines.get(dir);
  let src = "";
  for (const f of await readdir(path.join(dir, "demo")).catch(() => [] as string[])) {
    if (!/\.(html|m?js)$/.test(f)) continue;
    const file = path.join(dir, "demo", f);
    if (((await stat(file).catch(() => undefined))?.size ?? Infinity) > 2_000_000) continue;
    src += await readFile(file, "utf8").catch(() => "");
  }
  const kind: StyleEngine | undefined = !src
    ? category === STYLE_3D_CATEGORY
      ? "3d"
      : undefined
    : /from\s+['"]three['"]|three\.module|\/three\/|THREE\./.test(src)
      ? "3d"
      : /getContext\(\s*['"]webgl2?['"]|gl_FragColor|gl_Position/.test(src)
        ? "webgl"
        : "2d";
  engines.set(dir, kind);
  return kind;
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
      const slug = String(j.slug ?? d);
      if (!SAFE_SLUG.test(slug)) continue;
      const category = String(j.category_en ?? "");
      const engine = await engineOf(path.join(lib, "styles", d), category);
      out.push({ slug, name: String(j.en ?? d), category, line: String(j.line ?? ""), uses: Array.isArray(j.uses) ? j.uses.map(String) : [], ...(engine ? { engine } : {}) });
    } catch {
      // a folder without style.json is not a style
    }
  }
  return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** What Claude spent on one styled film, per step of the work; only Claude (Gemini and Muse are not counted). */
export interface StyledUsage {
  total: TokenUsage;
  /** Calls whose tokens are known / calls the CLI could not tell (an aborted or failed call). */
  calls: number;
  unmeasured: number;
  byStep: Record<string, TokenUsage & { calls: number; unmeasured?: number }>;
}

const NO_USE: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 };
const plus = (a: TokenUsage, b: TokenUsage): TokenUsage => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, turns: a.turns + b.turns });

/** Adds one Claude call to a film's usage; `used` undefined = the call ended without the CLI reporting tokens. */
export function addUsage(st: StyledState, step: string, used: TokenUsage | undefined): void {
  const u = (st.usage ??= { total: { ...NO_USE }, calls: 0, unmeasured: 0, byStep: {} });
  const was = u.byStep[step] ?? { ...NO_USE, calls: 0 };
  if (!used) {
    u.unmeasured++;
    u.byStep[step] = { ...was, unmeasured: (was.unmeasured ?? 0) + 1 };
    return;
  }
  u.total = plus(u.total, used);
  u.calls++;
  u.byStep[step] = { ...was, ...plus(was, used), calls: was.calls + 1 };
}

/** Claude as the styled film uses it: every call asks for its tokens and is added to the film's usage under `step()`. */
export function countingClaude(claude: Agent, st: () => StyledState | undefined, step: () => string, changed?: () => void): Agent {
  return {
    role: claude.role,
    async send(prompt, context, opts) {
      try {
        const res = await claude.send(prompt, context, { ...opts, wantUsage: true });
        const s = st();
        if (s) addUsage(s, step(), res.usage);
        changed?.();
        return res;
      } catch (err) {
        const s = st();
        if (s) addUsage(s, step(), undefined);
        changed?.();
        throw err;
      }
    },
  };
}

/** A styled film's state on its job. `slug` is "" until the AIs have chosen. */
/**
 * The silence before the last scene and the closing picture held after the last word. Measured on six films
 * (2026-12-09): only 1.6–1.8 s passed between the last word and the last frame and the music fell from about
 * −31 to −50 dBFS inside it, which viewers felt as a cut-off ending.
 */
export const CLOSE_PAUSE_SEC = 1;
export const OUTRO_SEC = 3;

/** The viewer rules a new styled film gets: Vietnamese films of a length that has a target. */
export function newViewerRules(o: { format: VideoFormat; duration?: VideoDuration; language?: Language }): ViewerRules | undefined {
  if (langOf(o) !== "vi") return undefined;
  const words = FILM_WORDS[durationOf(o)];
  const z = safeZone(o.format);
  const safeWidth = FRAME[o.format].w - z.left - z.right;
  const { max, main, check, pair, upscale } = FILM_PHOTOS;
  return { ...(words ? { words } : {}), sight: 1, say: SAY.map((e) => ({ ...e })), photos: { max, main, check, pair, minWidth: Math.ceil((main * safeWidth) / upscale) } };
}

export interface StyledState {
  slug: string;
  name: string;
  /** Made under the ending rules of 2026-12-09: a pause before the last scene and an outro after the last word. Films built before it have none and are never rebuilt for it. */
  ending?: 1;
  /** What the viewer-feedback rules fix for this film (viewerRules.ts); copied at the order, so a film without it keeps the older rules. */
  viewer?: ViewerRules;
  /** Set in the form: the script review is approved by itself, the video runs on to the final review. */
  autoApprove?: boolean;
  /** Claude's token use over the whole making of this film. */
  usage?: StyledUsage;
  /** Who chose the style: the AIs, or the owner (in the form or at the script review). */
  by?: "ai" | "ceo";
  /** How the film will look in the style, agreed by Claude and Gemini (Vietnamese): the script and the build follow it. */
  idea?: string;
  agreed?: boolean;
  /** Without agreement: who had the last word (Gemini rules between the two last proposals). */
  ruledBy?: "gemini";
  /** Turns the side that spoke most took. */
  rounds?: number;
  /** The style the other side held last, or the winner's second choice. */
  runnerUp?: { slug: string; name: string; why: string };
  /** Where each scene falls in the narration (seconds), kept for the YouTube chapters. */
  spans?: { scene: number; start: number; end: number }[];
  /** Hash of what film.mp4 was built from: a retry does not build it again. */
  builtKey?: string;
  /** The brief a build was last started for: the same one again is a retry that goes on from its files. */
  buildingKey?: string;
  /**
   * The looks at the build of `key` (Gemini, plus what code measured in round 1): per round, what was found and what
   * Claude answered after fixing. `clean` = the last look found nothing; `done` = no further look is due (clean, the
   * round cap, or it could not look). `maxRounds` = the cap of this cut when it is not FILM_REVIEW_ROUNDS (one round
   * after the owner's own fix).
   */
  review?: { key: string; at: string; rounds: { issues: FilmIssue[]; answer: string }[]; clean: boolean; done: boolean; maxRounds?: number };
  /** The owner's note at the final review that Claude is to fix in the built film, script and voice kept; cleared once done. */
  ceoFix?: string;
  /** The owner's notes fixed in the built film so far: a later rebuild is told them again. */
  filmNotes?: string[];
  /** The lessons this film was made with, fixed when each stage began (docs/plan-video-lessons.md). */
  lessons?: { script?: LessonRef[]; build?: LessonRef[] };
  /** When lessons were last drawn from this film. */
  lessonsAt?: string;
  /** The measured mix of the film as it stands. */
  mix?: { lufs: number; truePeak: number };
  /** Photographs the geometry check saw of a film with the photo rules: how many large ones were shown and the median share of the safe width they filled. */
  photos?: { shown: number; medianShare: number };
}

// ---------------- the style and the look: Claude ↔ Gemini ----------------

/** Turns each side gets, the blind first choice included. */
export const STYLE_TURNS = 5;
/** Rounds of Gemini looking at the built film and Claude fixing what it found. */
export const FILM_REVIEW_ROUNDS = 4;
/** Turns each side gets once both chose the same style blind: only the look is left to merge. */
export const SAME_STYLE_TURNS = 2;
const GUIDE_CHARS = 11000;
/** The sections of a STYLE.md a choice of style turns on: what it is, its type, its motion, its native moves, its pitfalls. */
const GUIDE_SECTIONS = [1, 4, 5, 8, 9];

/**
 * What the two sides read of a style's guide. The guides run to about 13,000 characters in eleven
 * numbered sections, so a cut at a fixed length lost the native moves and the pitfalls.
 */
export function guideExcerpt(text: string, max = GUIDE_CHARS): string {
  const parts = text.split(/^(?=## \d+\.)/m);
  const picked = parts.filter((part) => GUIDE_SECTIONS.includes(Number(/^## (\d+)\./.exec(part)?.[1])));
  if (picked.length < 2) return text.slice(0, max);
  return ((parts[0].startsWith("## ") ? "" : parts[0]) + picked.join("")).slice(0, max);
}

/**
 * Section 6 of the research brief ("what it looks like in real life"): the physical reference the
 * drawings are made from. "" when the brief has no such section.
 */
export function realitySection(brief: string, max = 6000): string {
  const heads = [...brief.matchAll(/^[ \t]*(?:#+[ \t]*)?(?:\*\*)?6[.)][ \t].*$/gm)];
  const m = heads.find((h) => /ngoài đời|trông|real life|looks? like/i.test(h[0])) ?? heads[heads.length - 1];
  return m ? brief.slice(m.index).trim().slice(0, max) : "";
}

const BRIEF_CHARS = 12000;
/** The brief as the style talk reads it: cut to length, but never without its section 6, which the look is built on. */
function briefForStyle(brief: string): string {
  if (brief.length <= BRIEF_CHARS) return brief;
  const looks = realitySection(brief, 5000);
  return looks && brief.indexOf(looks.slice(0, 200)) + looks.length > BRIEF_CHARS ? `${brief.slice(0, BRIEF_CHARS - looks.length)}\n[…]\n${looks}` : brief.slice(0, BRIEF_CHARS);
}

interface Proposal {
  style: string;
  why: string;
  idea: string;
  alternates: string[];
  agree: boolean;
}

const ENGINE_TAG: Record<StyleEngine, string> = { "3d": " [3D, three.js: heavier to build and render]", webgl: " [WebGL]", "2d": " [2D canvas]" };
const catalog = (styles: FilmStyle[]) => styles.map((s) => `- ${s.slug} · ${s.name} [${s.category}]${s.engine ? ENGINE_TAG[s.engine] : ""} — ${s.line}${s.uses.length ? ` Suited to: ${s.uses.join(", ")}.` : ""}`).join("\n");
/** From the second turn on: the styles in question in full, every other one by name (both sides read the full list on their first turn). */
function shortCatalog(styles: FilmStyle[], full: string[]): string {
  const rest = styles.filter((s) => !full.includes(s.slug));
  const cats = [...new Set(rest.map((s) => s.category))];
  return [catalog(styles.filter((s) => full.includes(s.slug))), ...(rest.length ? ["Every other style, by name:", ...cats.map((c) => `[${c}] ${rest.filter((s) => s.category === c).map((s) => `${s.slug} · ${s.name}`).join("; ")}`)] : [])].join("\n");
}

const IDEA_FIELD = `the visual direction in Vietnamese, 4–7 sentences: the world everything is drawn in; how the 3–6 things of the brief's section 6 look in this style; the one recurring element that carries the viewer from scene to scene; how numbers and key terms are shown; the opening image`;

const head = (job: VideoJob, brief: string, role: string) =>
  `You are ${role} of a Vietnamese explainer channel. The film is drawn in code (canvas / WebGL animation rendered frame by frame${photosOf(job) ? (viewerOf(job)?.photos ? ", with real photographs from the news sources as the main picture of every scene about a real place, person or thing; the style lives in the photograph's border and in the strokes drawn over it" : ", with a few real photographs or logos from the news sources placed in the style's world") : " — no photographs"}; never a generated picture) in ONE style of the Lemo-Opuscar library, over a narration recorded from a script that will be written after this choice.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${job.audience ? `Audience: ${AUDIENCE[job.audience].rule}\n` : ""}${job.notes ? `Notes from the channel owner: ${job.notes}\n` : ""}--- Research brief ---
${briefForStyle(brief)}
`;

const ROLE: Record<"claude" | "gemini", string> = { claude: "the director who will build the film", gemini: "the art director" };

/** The first turn, blind: each side chooses without seeing the other. `fixed` = the owner chose the style, only the look is open. */
export function stylePickPrompt(o: { job: VideoJob; brief: string; styles: FilmStyle[]; who: "claude" | "gemini"; fixed?: FilmStyle; guide?: string }): string {
  return withSetting(o.job, withLanguage(o.job, `STYLE PICK: ${head(o.job, o.brief, ROLE[o.who])}${
    o.fixed
      ? `--- The style, chosen by the owner (not open) ---\n${catalog([o.fixed])}\n${o.guide ? `--- Its guide (excerpt) ---\n${o.guide}\n` : ""}
Say how this film will look in that style.`
      : `--- Styles (slug · name [category] — its demo film. Suited to) ---\n${catalog(o.styles)}

Choose the style that explains THIS topic best, and say how the film will look in it. Judge by what the topic has to show (a mechanism, a comparison, a sequence, numbers, a place, a story), by the audience, by the frame, and by whether it stays readable on a phone for the whole length — not by which is the most striking.`
  }
Answer with exactly one \`\`\`json block:
{"style": "${o.fixed?.slug ?? "<slug>"}",${o.fixed ? "" : ' "alternates": ["<second choice slug>", "<third>"],'} "why": "2–3 Vietnamese sentences: why this ${o.fixed ? "look" : "style"} for this topic", "idea": "${IDEA_FIELD}"}`));
}

const proposalText = (p: Proposal, styles: FilmStyle[]) => `Style: ${p.style} (${styles.find((s) => s.slug === p.style)?.name ?? p.style})\nWhy: ${p.why}\nVisual direction: ${p.idea}`;

/** A later turn: accept the other side's proposal as written, or answer with one of your own. */
export function styleAnswerPrompt(o: { job: VideoJob; brief: string; styles: FilmStyle[]; who: "claude" | "gemini"; mine: Proposal; theirs: Proposal; guides: string; turnsLeft: number; fixed?: FilmStyle; /** The last turn of a talk about one style: an answer that is not a yes is the final look. */ closes?: boolean }): string {
  const other = o.who === "claude" ? "Gemini, the art director" : "Claude, the director who will build the film";
  return withSetting(o.job, withLanguage(o.job, `STYLE DEBATE: ${head(o.job, o.brief, ROLE[o.who])}--- ${o.fixed ? "The style, chosen by the owner (not open)" : "Styles (slug · name [category] — its demo film. Suited to)"} ---
${o.fixed ? catalog([o.fixed]) : shortCatalog(o.styles, [o.mine.style, o.theirs.style, ...o.mine.alternates, ...o.theirs.alternates])}
--- Your proposal so far ---
${proposalText(o.mine, o.styles)}
--- The proposal of ${other} ---
${proposalText(o.theirs, o.styles)}
${o.guides ? `--- The library's guide of the style${o.fixed ? "" : "s in question"} (excerpt${o.fixed ? "" : "s"}) ---\n${o.guides}\n` : ""}
The film is made only once both of you hold the same ${o.fixed ? "visual direction" : "style and the same visual direction"}. You have ${o.turnsLeft} turn${o.turnsLeft === 1 ? "" : "s"} left, this one included.
Compare the two proposals on what the viewer will understand, not on whose it is: where theirs explains the topic better, take it — holding on to your own for its own sake wastes a turn. Where yours is better, say what theirs would get wrong for this topic.
- "agree": true — the film is made ${o.fixed ? "with" : "in their style with"} their visual direction exactly as written above. Repeat their style; "idea" may be "".
- "agree": false — your new proposal: ${o.fixed ? "" : "their style, yours or a third from the list, with "}the full visual direction (their idea with your changes worked in counts as a new proposal, and is the quickest way to meet).${o.closes ? `\nBoth of you already hold the same style and this is the last turn: with "agree": false, write the one visual direction that takes the best of both proposals — the film is made with it exactly as you write it, with no further turn.` : ""}
Answer with exactly one \`\`\`json block:
{"agree": false, "style": "${o.fixed?.slug ?? "<slug>"}", "why": "2–3 Vietnamese sentences", "idea": "${IDEA_FIELD}"}`));
}

/** No agreement within the turns: Gemini rules between the two proposals as they last stood. */
export function styleRulingPrompt(o: { job: VideoJob; brief: string; styles: FilmStyle[]; claude: Proposal; gemini: Proposal; guides: string; fixed?: FilmStyle; turns?: number }): string {
  return withSetting(o.job, withLanguage(o.job, `STYLE RULING: ${head(o.job, o.brief, "the art director")}--- Proposal A: Claude, the director who will build the film ---
${proposalText(o.claude, o.styles)}
--- Proposal B: yours ---
${proposalText(o.gemini, o.styles)}
${o.guides ? `--- The library's guide of the style${o.fixed ? "" : "s in question"} (excerpt${o.fixed ? "" : "s"}) ---\n${o.guides}\n` : ""}
After ${o.turns ?? STYLE_TURNS} turns each the two of you did not meet, and the decision is now yours alone. Rule as a judge would, not as the author of B: the film is made with exactly one of the two proposals as written — the one with which a viewer on a phone understands this topic best, and that code can really draw.
Answer with exactly one \`\`\`json block:
{"choice": "A" or "B", "why": "2–3 Vietnamese sentences: what decided it"}`));
}

/**
 * A reply sometimes carries several ```json blocks — a first one cut short,
 * then "here is the complete one". The last block that reads is the answer.
 */
function lastUsable<T>(text: string, read: (o: any) => T): T {
  const blocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  if (blocks.length < 2) return read(extractJson(text));
  let first: unknown;
  for (const raw of blocks.reverse()) {
    try {
      return read(JSON.parse(raw));
    } catch (err) {
      first ??= err;
    }
  }
  throw first;
}

export function parseRuling(text: string): { choice: "claude" | "gemini"; why: string } {
  return lastUsable(text, (o) => {
    const c = str(o?.choice).toUpperCase();
    if (c !== "A" && c !== "B") throw new Error('"choice" must be "A" or "B"');
    return { choice: c === "A" ? ("claude" as const) : ("gemini" as const), why: str(o?.why).slice(0, 800) };
  });
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseProposal(text: string, styles: FilmStyle[], theirs?: Proposal): Proposal {
  return lastUsable(text, (o) => {
    const style = str(o?.style).toLowerCase();
    if (!styles.some((s) => s.slug === style)) throw new Error(`"style" must be one of the listed slugs, got "${style}"`);
    // A yes to another style than the one on the table is not a yes.
    const agree = Boolean(theirs) && o?.agree === true && style === theirs!.style;
    const idea = str(o?.idea).slice(0, 2500);
    if (!agree && idea.length < 40) throw new Error('"idea" is missing: the full visual direction is needed');
    const alternates = (Array.isArray(o?.alternates) ? o.alternates : []).map((a: unknown) => str(a).toLowerCase()).filter((a: string) => a !== style && styles.some((s) => s.slug === a));
    return { style, why: str(o?.why).slice(0, 800), idea, alternates, agree };
  });
}

/**
 * Claude and Gemini settle the style and the visual direction: both choose
 * blind first, then answer each other in turn, each side at most STYLE_TURNS
 * times, until one accepts the other's proposal as written. Without that,
 * Gemini rules between the two last proposals and the owner is told.
 */
export async function styleDebate(o: {
  job: VideoJob;
  brief: string;
  styles: FilmStyle[];
  lib: string;
  fixed?: FilmStyle;
  /** Claude's model for these turns (the film's builder). */
  model?: string;
  ctx: CollabCtx;
}): Promise<Pick<StyledState, "slug" | "name" | "idea" | "agreed" | "ruledBy" | "rounds" | "runnerUp">> {
  const { ctx, job, styles } = o;
  // Left to themselves the AIs choose among the styles code can draw whole: one cut from real footage is the owner's to pick.
  const pool = o.fixed ? [o.fixed] : autoStyles(styles).length ? autoStyles(styles) : styles;
  if (!pool.length) throw new Error("Lemo-Opuscar không còn phong cách nào dùng được.");
  const guideOf = async (slug: string) => (SAFE_SLUG.test(slug) ? guideExcerpt(await readFile(path.join(o.lib, "styles", slug, "STYLE.md"), "utf8").catch(() => "")) : "");
  const send = async (who: "claude" | "gemini", prompt: string): Promise<string> => {
    const text =
      who === "claude"
        ? (await ctx.claude.send(prompt, { title: job.topic }, { signal: ctx.signal, model: o.model ?? ctx.claudeModel })).content
        : ctx.visual
          ? await ctx.visual(prompt)
          : (await ctx.gemini.send(prompt, { title: job.topic }, { signal: ctx.signal, model: ctx.geminiModel })).content;
    if (!text.trim()) throw new Error(`${NAME[who]} trả lời rỗng.`);
    return text.trim();
  };
  const turn = async (who: "claude" | "gemini", prompt: string, theirs?: Proposal): Promise<Proposal> => {
    let text = await send(who, prompt);
    let p: Proposal;
    try {
      p = parseProposal(text, pool, theirs);
    } catch (err) {
      if (ctx.signal?.aborted) throw err;
      text = await send(who, `${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`);
      try {
        p = parseProposal(text, pool, theirs);
      } catch (err2) {
        throw new Error(`${NAME[who]} trả lời không dùng được sau 2 lần: ${(err2 as Error).message}`);
      }
    }
    ctx.record({ stage: "style", who, text: p.agree ? `ĐỒNG Ý với đề xuất của ${NAME[who === "claude" ? "gemini" : "claude"]} (${nameOf(p.style)}).${p.why ? ` ${p.why}` : ""}` : `${o.fixed ? "" : `Phong cách: ${nameOf(p.style)}\n`}${p.why ? `Lý do: ${p.why}\n` : ""}Hướng hình: ${p.idea}` });
    return p;
  };
  const nameOf = (slug: string) => pool.find((s) => s.slug === slug)?.name ?? slug;
  const done = (final: Proposal, other: Proposal, agreed: boolean, rounds: number) => {
    const second = other.style !== final.style ? { slug: other.style, why: other.why } : final.alternates.find((x) => x !== final.style) ? { slug: final.alternates.find((x) => x !== final.style)!, why: "" } : undefined;
    return { slug: final.style, name: nameOf(final.style), idea: final.idea, agreed, rounds, runnerUp: second ? { ...second, name: nameOf(second.slug) } : undefined };
  };

  ctx.log(o.fixed ? `Claude và Gemini mỗi bên tự viết hướng hình cho phong cách "${o.fixed.name}"…` : `Claude và Gemini mỗi bên tự chọn phong cách từ ${pool.length} phong cách (chưa xem lựa chọn của nhau)…`);
  const fixedGuide = o.fixed ? await guideOf(o.fixed.slug) : undefined;
  const first = (who: "claude" | "gemini") => turn(who, stylePickPrompt({ job, brief: o.brief, styles: pool, who, fixed: o.fixed, guide: fixedGuide }));
  const [c, g] = await Promise.all([first("claude"), first("gemini")]);
  if (!o.fixed) ctx.log(c.style === g.style ? `Cả hai cùng chọn "${nameOf(c.style)}" — bàn tiếp để thống nhất hướng hình.` : `Claude chọn "${nameOf(c.style)}", Gemini chọn "${nameOf(g.style)}" — bàn tiếp.`);
  const standing = { claude: c, gemini: g };
  const used = { claude: 1, gemini: 1 };
  // The same style from both blind turns leaves only the look to merge: two turns each, and the last answer may close it.
  const same = c.style === g.style;
  const turns = same ? SAME_STYLE_TURNS : STYLE_TURNS;
  let next: "claude" | "gemini" = "gemini";
  while (used[next] < turns) {
    const other: "claude" | "gemini" = next === "gemini" ? "claude" : "gemini";
    const n = ++used[next];
    const closes = same && n === turns && used[other] === turns;
    ctx.log(`Lượt ${n}/${turns} của ${NAME[next]}: xét đề xuất của ${NAME[other]}…`);
    const guides = (await Promise.all([...new Set([standing[next].style, standing[other].style])].map(async (slug) => ({ slug, text: await guideOf(slug) })))).filter((x) => x.text).map((x) => `[${x.slug}]\n${x.text}`).join("\n\n");
    const reply = await turn(next, styleAnswerPrompt({ job, brief: o.brief, styles: pool, who: next, mine: standing[next], theirs: standing[other], guides, turnsLeft: turns - n + 1, fixed: o.fixed, closes }), standing[other]);
    if (reply.agree) {
      const final = standing[other];
      ctx.log(`${NAME[next]} đồng ý với ${NAME[other]} ở lượt ${n}: ${o.fixed ? "hướng hình đã thống nhất" : `phong cách "${nameOf(final.style)}"`}.`);
      return done(final, standing[next], true, Math.max(used.claude, used.gemini));
    }
    // Later turns name no second choices: the ones of the blind turn stand.
    standing[next] = { ...reply, alternates: reply.alternates.length ? reply.alternates : standing[next].alternates };
    if (closes && reply.style === standing[other].style) {
      ctx.log(`${NAME[next]} gộp hai hướng hình thành bản chốt ở lượt ${n} (cả hai đã cùng chọn phong cách "${nameOf(reply.style)}").`);
      return done(standing[next], standing[other], true, n);
    }
    next = other;
  }
  ctx.log(`⚠ Sau ${turns} lượt mỗi bên, Claude và Gemini vẫn chưa cùng ý — Gemini quyết định giữa hai đề xuất cuối…`);
  const guides = (await Promise.all([...new Set([standing.claude.style, standing.gemini.style])].map(async (slug) => ({ slug, text: await guideOf(slug) })))).filter((x) => x.text).map((x) => `[${x.slug}]\n${x.text}`).join("\n\n");
  const prompt = styleRulingPrompt({ job, brief: o.brief, styles: pool, claude: standing.claude, gemini: standing.gemini, guides, fixed: o.fixed, turns });
  let ruling: { choice: "claude" | "gemini"; why: string };
  try {
    ruling = parseRuling(await send("gemini", prompt));
  } catch (err) {
    if (ctx.signal?.aborted || agyNeedsCeo(err)) throw err;
    ruling = parseRuling(await send("gemini", `${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`));
  }
  const won = ruling.choice;
  const lost = won === "claude" ? "gemini" : "claude";
  ctx.record({ stage: "style", who: "gemini", text: `QUYẾT ĐỊNH: dùng đề xuất của ${NAME[won]}${o.fixed ? "" : ` (${nameOf(standing[won].style)})`}.${ruling.why ? ` ${ruling.why}` : ""}` });
  ctx.log(`Gemini quyết định: dùng đề xuất của ${NAME[won]}${o.fixed ? "" : ` — phong cách "${nameOf(standing[won].style)}"`}. Bạn xem và đổi được ở bước duyệt kịch bản.`);
  return { ...done(standing[won], standing[lost], false, turns), ruledBy: "gemini" };
}

const NAME: Record<CollabWho, string> = { claude: "Claude", gemini: "Gemini", muse: "Muse" };

/** The frame of each format, in pixels. */
export const FRAME: Record<VideoFormat, { w: number; h: number }> = { short: { w: 1080, h: 1920 }, square: { w: 1080, h: 1080 }, long: { w: 1920, h: 1080 } };
const SHAPE: Record<VideoFormat, string> = { short: "vertical", square: "square", long: "horizontal" };
const sizeOf = (f: VideoFormat) => `${FRAME[f].w}x${FRAME[f].h}`;
const SIZE: Record<VideoFormat, string> = { short: `${sizeOf("short")} (${SHAPE.short})`, square: `${sizeOf("square")} (${SHAPE.square})`, long: `${sizeOf("long")} (${SHAPE.long})` };

/**
 * Where text may sit, in pixels from each edge. On a vertical film the apps that play it (Shorts,
 * Reels) lay their own title, caption and buttons over the edges; `lowerRight` is the column of
 * buttons. `subtitle` and `drawing` are shares of the height: the band of the subtitle box, and
 * where the main drawing ends above it.
 */
export interface SafeZone {
  left: number;
  right: number;
  top: number;
  bottom: number;
  lowerRight?: { from: number; right: number };
  subtitle: [number, number];
  drawing: number;
}

export function safeZone(format: VideoFormat): SafeZone {
  const { w, h } = FRAME[format];
  if (format === "short") return { left: 56, right: 56, top: 150, bottom: 280, lowerRight: { from: 0.55, right: 130 }, subtitle: [0.74, 0.84], drawing: 0.72 };
  return { left: Math.round(w * 0.05), right: Math.round(w * 0.05), top: Math.round(h * 0.05), bottom: Math.round(h * 0.05), subtitle: [0.88, 0.95], drawing: 0.86 };
}

/** The safe zone as the geometry check takes it on its command line. */
export const safeArg = (format: VideoFormat): string => {
  const z = safeZone(format);
  return [z.left, z.top, z.right, z.bottom, ...(z.lowerRight ? [z.lowerRight.from, z.lowerRight.right] : [])].join(",");
};

/** The id the page gives the subtitle box in window.TEXTS, and the name of the geometry check copied into each project. */
export const SUBTITLE_ID = "__subtitle__";
/**
 * Measured on five builds (npm run video:film-tokens, 13/12/2026): whole-file reads of the demo engine, of the
 * tools the pipeline hands over and of files the session had just written made up most of what a build carried
 * from turn to turn, while its visible text was about 5K characters — so the rule is about reading, not about wording.
 */
export const READ_RULE =
  "Reading: whatever a command prints or a file read returns stays in your context to the end of the session and is paid for again on every later turn, so read narrowly. " +
  "The guides named above are read whole, once. Any other code — the style's demo page and engine, an earlier film, the library's scripts — is searched, not read: `cp` it when you want it as a base, `grep -n` for the functions you need, then read only those line ranges; never print a whole file of more than about 200 lines, and never the same lines twice. " +
  "A file you wrote in this session is already in your context: change it with Edit instead of reading it back. " +
  "film-check.mjs, mixkit.py, commons-photo.mjs and the scripts under core/render are programs to run, not to study: the first 30 lines of each say how to call it. " +
  "Keep command output short: pipe long output through `tail` or `grep` for the lines that decide, and run ffmpeg with `-hide_banner -loglevel error` unless you need its report.";

export const FILM_CHECK = "film-check.mjs";
/** The names of the photographs large enough to be a scene's main picture, one per line: the geometry check measures only those. */
export const MAIN_PHOTOS = "main-photos.txt";
/** What the geometry check takes to measure photograph sizes; empty for a film without the photo rules. */
export const photoArgs = (r: PhotoRules | undefined, project: string): string => (r ? ` --photos ${r.check},${r.pair} --main ${q(`${project}/${MAIN_PHOTOS}`)}` : "");
/** What the pipeline hands every build so the builder need not read narration.json or write the mixing plumbing again: a sheet of the scenes, and numpy helpers for the mix (mixKit.py). */
export const SCENES_SHEET = "SCENES.md";
export const MIX_KIT = "mixkit.py";

/** The scenes of the approved script with the seconds the narration gives them, as one page to read instead of parsing narration.json. */
export function sceneSheet(script: Script, spans: { scene: number; start: number; end: number; pauseBefore?: number; trigger?: { words: string; at: number } }[], seconds: number, outro?: { start: number; end: number; sourceLine?: string }, sources?: { refs: SourceRef[]; lang: Language }): string {
  const out = [`# Scenes of the film (${seconds.toFixed(1)} s)`, "", "Written by the pipeline from the approved script and narration.json; the seconds are from the start of the narration. Do not edit.", ""];
  for (const [i, sc] of script.scenes.entries()) {
    const sp = spans.find((x) => x.scene === i + 1);
    out.push(`## Scene ${i + 1} · ${sp ? `${sp.start.toFixed(2)}–${sp.end.toFixed(2)} s` : "?"}${sc.beat ? ` · ${sc.beat}` : ""}${outro && i === script.scenes.length - 1 ? " · close" : ""}`);
    if (sp?.pauseBefore) out.push(`- silence before: ${sp.pauseBefore} s (music and foley fall near-silent)`);
    out.push(`- said: ${sc.lines.map((l) => l.text).join(" ")}`);
    if (sp?.trigger) out.push(`- trigger: "${sp.trigger.words}" is said at ${sp.trigger.at.toFixed(2)} s: it starts showing 0.25–0.45 s before and is readable by 0.4 s after`);
    if (sc.onScreenText) out.push(`- on-screen text: ${sc.onScreenText}`);
    const tag = sources ? sourceTag(sc.source, sources.refs, sources.lang) : undefined;
    if (tag) out.push(`- source tag: ${tag}`);
    out.push(`- show: ${sc.visual}`, "");
  }
  if (outro) out.push(`## Outro · ${outro.start.toFixed(2)}–${outro.end.toFixed(2)} s`, "- the narration has ended: the closing picture completes and holds; nothing new arrives; the score resolves to its final cadence and decays to silence on the last frame", ...(outro.sourceLine ? [`- source line: ${outro.sourceLine}`] : []), "");
  return out.join("\n");
}

/** The note a change of style leaves for the script writers; the builder gets the style itself, not the request to change it. */
export const STYLE_CHANGE = "Đổi phong cách phim sang ";
export const isStyleChange = (note: string): boolean => note.startsWith(STYLE_CHANGE);

/** The scene as the builder gets it: what is said, what is drawn, and the words the drawing has to meet. */
const filmScenes = (script: Script, refs?: SourceRef[], lang: Language = "vi") =>
  script.scenes.map((s, i) => ({ scene: i + 1, kind: s.kind, beat: s.beat, sourceTag: sourceTag(s.source, refs, lang), narration: s.lines.map((l) => l.text).join(" "), onScreenText: s.onScreenText || undefined, picture: s.visual, showsWhenSaid: s.triggerWord }));

export type FilmBrief = {
  /** Photograph sizes of a film with the viewer rules; the build brief and the viewers' prompts read the numbers from here. */
  photoRules?: PhotoRules;
  /** The film is read with the sound off too (viewerRules.ts `sight`): key texts are labels fixed to the things they name. */
  sight?: boolean;
  /** Lessons the owner approved for the build, as plain texts; not part of the build key. */
  lessons?: string[];
  /** Seconds of closing picture after the last word (films made under the ending rules). */
  outro?: number;
  /** The owner's sources that were read (ids S1…S5), so a scene's "source" becomes a credit on screen. */
  sources?: SourceRef[];
  /** The line of sources shown during the outro; only on films with an outro. */
  sourceLine?: string;
  language?: Language;
  lib: string;
  style: FilmStyle;
  project: string;
  script: Script;
  format: VideoFormat;
  seconds: number;
  idea?: string;
  /** The owner's requests on earlier versions of this video: on the script (it already follows them) and on the build itself. */
  notes?: string[];
  /** What the owner wrote when ordering the video. */
  ownerNotes?: string;
  audience?: Audience;
  /** rea-video's breakdown of a video the owner wants this one to feel like. */
  referenceBrief?: string;
  /** The mood the owner or the script asks of the score. */
  musicMood?: string;
  /** Section 6 of the research brief: what the things really look like. */
  reality?: string;
  /** A folder of fonts with Vietnamese diacritics, ready to copy (read-only for the builder). */
  fontsDir?: string;
  /** Whether the geometry check (FILM_CHECK) lies in the project folder. */
  check?: boolean;
  /** Whether SCENES.md and mixkit.py (what the pipeline hands every build) lie in the project folder. */
  kit?: boolean;
  library?: PromptLibrary;
  /** Real photographs the film may show: the ones downloaded from the sources (film/sources/photos.json) and Wikimedia Commons through commons-photo.mjs. */
  photos?: { items: SourcePhoto[]; commons: boolean };
};

/**
 * Notes for the styles built with three.js, written against the library's own three.js (r170, not the newer API
 * that general-purpose three.js guides assume): the page is seeked frame by frame, so anything
 * driven by a real-time clock would break the film.
 */
const THREE_NOTES = `- 3D notes (three.js r170, the version in the library's node_modules; THREE.Timer, HDRLoader and other newer APIs do not exist in it):
  · Time: the page is seeked, never played. Drive every animation from the t passed to window.render(t) — mixer.setTime(t) for AnimationMixer clips, a function of t for everything else. No requestAnimationFrame, setAnimationLoop, Clock or wall-clock time.
  · Mixer order: call the mixer first, then set any procedural bone or object pose; the mixer overwrites poses written before it.
  · Lights: point and spot intensity is in candela with inverse-square falloff, so values run to the hundreds (PointLight(0xffffff, 100, 20)), not 1. RectAreaLight lights only MeshStandardMaterial and MeshPhysicalMaterial, casts no shadow and needs RectAreaLightUniformsLib.init() once before the first render.
  · Environment: set texture.mapping = THREE.EquirectangularReflectionMapping and assign scene.environment directly (no PMREMGenerator for an equirect file); scale it with scene.environmentIntensity, since material.envMapIntensity does not affect scene.environment.
  · Shadows: renderer.shadowMap.enabled = true. Fit the directional light's shadow camera (left/right/top/bottom, near/far) to each shot and call updateProjectionMatrix() after changing it. Fight acne with a small negative shadow.bias (about -0.0001) and shadow.normalBias (about 0.02). A spot light's shadow fov comes from angle × shadow.focus, and a point or spot shadow far from light.distance: set those, not shadow.camera.fov or far.
  · Contact shadow: there is no ContactShadows class; fake it with a plane carrying a radial-gradient texture.
`;

/** Where a finished film's mix must land: the target is −14 LUFS, and a true peak above this clips on some players. */
export const MIX_TARGET = { lufs: -14, tolerance: 2.5, maxTruePeak: -1 };

/**
 * How far under the voice the other layers sit, in short-term loudness (LU, 3 s windows) while the voice speaks.
 * Measured on a film whose pen foley passed the old "−14 dB RMS" rule and still drowned the voice: median 11 LU under,
 * 4 LU at its nearest, sounding all through the speech, in the same 1–5 kHz band as the consonants.
 */
export const STEM_RULES = { musicUnder: [14, 18], foleyUnder: [20, 24], foleyClosest: 12, tolerance: 2 } as const;

/**
 * One layer against the voice, over the windows where the voice speaks (within 15 LU of its own average):
 * the median and the worst gap in LU (positive = how far under, so smaller is closer), and a problem when it sits too close.
 */
export function stemProblems(
  voice: { integrated: number; s: number[] },
  other: { s: number[] },
  under: readonly [number, number],
  what: string,
  closest?: number,
): { median: number; closestGap: number; closestAt: number; problem?: string } {
  const gaps: { gap: number; at: number }[] = [];
  const n = Math.min(voice.s.length, other.s.length);
  for (let i = 0; i < n; i++) {
    if (voice.s[i] > -70 && voice.s[i] >= voice.integrated - 15) gaps.push({ gap: voice.s[i] - other.s[i], at: i / 10 });
  }
  if (!gaps.length) return { median: Infinity, closestGap: Infinity, closestAt: 0 };
  const sorted = gaps.map((g) => g.gap).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const near = gaps.reduce((a, b) => (b.gap < a.gap ? b : a));
  const bits: string[] = [];
  if (median < under[0] - STEM_RULES.tolerance) bits.push(`${what} chỉ thấp hơn giọng ${median.toFixed(1)} LU (trung vị khi giọng đang nói; mục tiêu ${under[0]}–${under[1]})`);
  if (closest !== undefined && near.gap < closest) bits.push(`lúc gần giọng nhất chỉ thấp hơn ${near.gap.toFixed(1)} LU ở giây ${near.at.toFixed(1)} (không được gần hơn ${closest})`);
  return { median, closestGap: near.gap, closestAt: near.at, ...(bits.length ? { problem: bits.join("; ") } : {}) };
}

/** What is wrong with a finished film's measured mix, or undefined when it is within the target. */
export function mixProblem(m: { lufs: number; truePeak: number } | undefined): string | undefined {
  if (!m) return undefined;
  const bits: string[] = [];
  if (Math.abs(m.lufs - MIX_TARGET.lufs) > MIX_TARGET.tolerance) bits.push(`độ ồn tổng ${m.lufs.toFixed(1)} LUFS, mục tiêu ${MIX_TARGET.lufs} ±${MIX_TARGET.tolerance}`);
  if (m.truePeak > MIX_TARGET.maxTruePeak) bits.push(`đỉnh âm ${m.truePeak.toFixed(1)} dBTP, vượt ${MIX_TARGET.maxTruePeak}`);
  return bits.length ? bits.join("; ") : undefined;
}

/** ffmpeg astats output (ametadata print), one RMS level in dBFS per 0.1 s window; silence (-inf) counts as −120. */
export function parseRmsSeries(text: string): number[] {
  return [...text.matchAll(/lavfi\.astats\.Overall\.RMS_level=(-?inf|-?[\d.]+)/gi)].map((m) => (/inf/i.test(m[1]) ? -120 : Number(m[1])));
}

/** What is wrong with the stretch after the last word of a film with an outro, or undefined when it is held and resolves. */
export function endingProblem(o: { duration: number; voiceEnd: number; outro: number; rms: number[] }): string | undefined {
  const bits: string[] = [];
  const after = o.duration - o.voiceEnd;
  if (after < o.outro - 0.5) bits.push(`Phim hết ${after.toFixed(1)} giây sau chữ cuối, cần khoảng ${o.outro} giây đuôi phim`);
  if (o.rms.length >= 3) {
    const tail = o.rms.slice(-3).reduce((a, b) => a + b, 0) / 3;
    if (tail > -38) bits.push(`Tiếng bị cắt ở khung cuối (${tail.toFixed(0)} dBFS): nhạc phải tắt dần tới khung cuối`);
    const half = o.rms.slice(0, Math.ceil(o.rms.length / 2)).sort((a, b) => a - b);
    if (half[Math.floor(half.length / 2)] < -55) bits.push("Đuôi phim gần như im lặng: nhạc chưa có nốt kết");
  }
  return bits.length ? bits.join("; ") : undefined;
}

/**
 * Sound goals for the builder, in one voice with the library's own master (mux.sh normalises to
 * −14 LUFS and limits the true peak itself, and prints what it measured) and with the style's
 * foley. The one number that departs from the library on purpose is the music bed: its guides put
 * the voice 10 dB over the music, which is loud under an explainer that speaks almost throughout.
 * Gemini reviews the picture and cannot judge the mix, so the pipeline measures the finished film too.
 */
const soundCraft = (mood?: string, outro?: number) => `- Sound craft (the voice is the foreground; everything else serves it):
  · Score: in the instruments of STYLE.md's sound palette, never a generic piano and strings; instrumental, no lyrics, no drop or crescendo that competes with the voice. ${mood ? `The mood asked for: "${mood.slice(0, 200)}" — keep the style's instruments. ` : ""}${outro ? 'Let it open a little before the voice and resolve over the outro (see "The ending").' : "Let it open a little before the voice and tail off at the end."}
  · Levels while the voice speaks are short-term loudness (EBU R128, 3 s windows, K-weighted — e.g. \`ffmpeg -i stem.wav -af ebur128 -f null -\`), not RMS: the music bed ${STEM_RULES.musicUnder[0]}–${STEM_RULES.musicUnder[1]} LU under the voice (this replaces the 10 dB of TECHNIQUE.md and STYLE.md: an explainer speaks almost throughout); the style's material foley ${STEM_RULES.foleyUnder[0]}–${STEM_RULES.foleyUnder[1]} LU under, and in no 3-second window closer than ${STEM_RULES.foleyClosest} LU; accents 8–12 dB under by their own RMS. Why: the hiss of a pen or chalk sits in the 1–5 kHz band of the consonants and, on a phone speaker that drops the voice's low end, sounds far louder than its RMS says.
  · Ducking: ease the music down about 0.3 s before the first word and back up over about 0.6 s after the last; cut 2–4 kHz on the music so the voice has room. Do the same to the material foley: duck it 4–6 dB under each phrase with the same ramps, back up in the gaps, and cut about 6 dB between 2 and 4 kHz.
  · Two kinds of effects. Material foley is the style itself (pencil on paper, chalk, bricks, water, wind — the sounds STYLE.md ties to what is drawn, driven from window.EV): keep its character as STYLE.md describes, but it lives in the gaps — under a phrase it is a texture, not a voice of its own; thin it out (fewer events) where it runs under speech for long stretches. Accents (a whoosh, a pop, a tick as a number lands) mark what carries information — a trigger, a key number, a change of scene: at most 0.5 s long, 10–20 ms ahead of the picture, and not on every small move.
  · Stems: besides the mix, your mixing script writes \`out/stems/voice.wav\`, \`music.wav\`, \`foley.wav\` (material foley and ambience) and \`accents.wav\`, same sample rate and length as the mix, after every gain, duck and EQ and before the limiter. The pipeline measures them against the levels above; a missing stem is reported as a fault. Measure foley.wav against voice.wav yourself before muxing.
  · Silence: let music and foley fall to near-silence over each "pauseBefore" of narration.json, or, without one, in one or two short dips before the turn of the story. The narration itself is never cut.
  · Master: the film leaves through \`sh core/render/mux.sh\`, which normalises to −14 LUFS in two passes, limits the true peak and prints what it measured. Read those numbers: outside −14 ±${MIX_TARGET.tolerance} LUFS or above ${MIX_TARGET.maxTruePeak.toFixed(1)} dBTP means the mix itself is too hot or clipping — fix the mix and mux again. No loudness pass of your own.
`;

/** Quote paths containing spaces or shell metacharacters so shell commands stay safe. */
const q = (p: string) => (/[\s"'$`\\]/.test(p) ? JSON.stringify(p) : p);

function safeZoneLine(format: VideoFormat): string {
  const z = safeZone(format);
  const band = `${Math.round(z.subtitle[0] * 100)} % and ${Math.round(z.subtitle[1] * 100)} % of the height`;
  return format === "short"
    ? `- Safe zone (every label and number, the subtitle box and the point each scene is about stay inside it): the apps that play a vertical film lay their own title, caption and buttons over its edges. Keep at least ${z.left} px from the left and right edges, ${z.top} px from the top, ${z.bottom} px from the bottom, and ${z.lowerRight!.right} px from the right edge below ${Math.round(z.lowerRight!.from * 100)} % of the height. The subtitle box sits between ${band}; the main drawing ends above ${Math.round(z.drawing * 100)} %, so the two never meet.`
    : `- Safe zone (every label and number, the subtitle box and the point each scene is about stay inside it): at least 5 % of the frame from every edge (${z.left} px left and right, ${z.top} px top and bottom). The subtitle box sits between ${band}; the main drawing ends above ${Math.round(z.drawing * 100)} %, so the two never meet.`;
}

/** Said to a reviewer of a film that may show real photographs, so that a photograph is not reported as a fault in itself. */
const photoReview = (big?: boolean, own?: boolean): string =>
  `in code, with real photographs from news sources or Wikimedia Commons placed in it on purpose (a photograph is not a fault, and neither is a screenshot of a news headline shown with its credit; one without a readable credit line, stretched, recoloured, ${big ? "" : "covering the whole frame, "}or a headline too small or too short to read is${big ? "; so is a scene's main photograph left small, far below the width of the frame, where it could be large" : ""}${own ? "; a photograph the owner attached may carry no credit line — that is not a fault" : ""})`;

/** The brief's section on real photographs: what may be shown, how it is placed and credited, and where the pictures lie. */
/** The size rule of the main photograph, in pixels of this format's safe zone. */
function bigPhotoRule(r: PhotoRules, format: VideoFormat, project: string): string {
  const z = safeZone(format);
  const { w, h } = FRAME[format];
  const px = Math.round(r.main * (w - z.left - z.right));
  return `A photograph marked [main] is the main picture of its scene: at least ${Math.round(r.main * 100)}% of the safe width wide (${px} px of ${w - z.left - z.right}), as tall as the drawing area allows (down to ${Math.round(z.drawing * h)} px), inside the safe zone${z.lowerRight ? " (the right margin is wider in the lower part)" : ""}. Crop it, never stretch it. Give it life: push in or drift 3–6% while it is shown. The style lives in its border (paper edge, tape, pin, frame) and in the strokes drawn over it (circle, arrow, label, number). It may be smaller only as one of a before/after pair (each at least ${Math.round(r.pair * 100)}% of the safe width), as a logo, as a headline screenshot, or when it is not marked [main]. Declare every photograph in window.TEXTS as {id: "photo:<file as in photos.json>", text: "", x0, y0, x1, y1, pass: true, photo: true} (logo: true for a logo, headline: true for a headline screenshot): the check reads its width from there and lists the names of the [main] ones in ${q(`${project}/${MAIN_PHOTOS}`)}.`;
}

function photoSection(o: FilmBrief): string {
  const all = o.photos?.items ?? [];
  const own = all.filter((p) => p.kind === "own");
  const items = all.filter((p) => p.kind !== "own");
  const ownBlock = own.length
    ? `  · The owner attached ${own.length} photograph${own.length > 1 ? "s" : ""} of their own (sources/own-*, kind "own" in photos.json). They come first: a scene whose "visual" names one, or whose narration is about the thing in it, shows it — instead of drawing that thing and instead of a news photograph of the same thing. Follow "use for" where it is given. Leave one out only when no scene is about it, and name the ones you left out in your final answer. No credit line on screen for these, unless "credit" is given: then exactly that text, as a credit line (credit: true). Each one used gets a CREDITS line: \`photo: sources/<file> | owner | attached by the owner | -\`.\n${own.map((p) => `    · sources/${p.file}${isMainPhoto(p, o.photoRules) ? " [main]" : ""} · ${(p.caption ?? "").replace(/\s+/g, " ")}${p.credit ? ` · credit: ${p.credit}` : ""}${p.use ? ` · use for: ${p.use}` : ""}`).join("\n")}\n`
    : "";
  const list = items.slice(0, 24).map((p) => `  · sources/${p.file}${isMainPhoto(p, o.photoRules) ? " [main]" : ""} · ${p.site} · ${(p.caption || p.alt || p.kind).replace(/\s+/g, " ").slice(0, 100)}`).join("\n");
  return `- Real photographs: the owner allows real photographs and logos in this film, never pictures made by an AI. ${items.length ? `${items.length} were downloaded from the news pages given as sources (the list is sources/photos.json, the pictures lie in ${q(`${o.project}/sources`)}):\n${list}\n  ` : own.length ? "" : "None could be downloaded from the sources. "}${o.photos?.commons ? `Pictures that fit a scene but are not in the list (a general view, an object) come from Wikimedia Commons: \`node commons-photo.mjs "<english search words>"\` run in ${q(o.project)} saves a few into sources/commons and adds them to photos.json with their author and licence. ` : ""}This script and this tool are the only ways a photograph reaches the film: download nothing else from the web.
${ownBlock}  · Look at a picture (Read it) before you use it. A scene whose "visual" says "photo: …", or whose narration names the very thing, event, person or team in a picture, may show it; a scene with nothing fitting is drawn as usual. ${o.photoRules ? `At most one photograph per scene (two only for a before/after pair) and ${o.photoRules.max} in the whole film.` : "At most one photograph per scene and six in the whole film."}
  · ${o.photoRules ? bigPhotoRule(o.photoRules, o.format, o.project) : "A photograph is an object inside the style's world — printed and taped on the page, pinned to the board, framed in the scene, as STYLE.md's materials allow — never filling the frame."} Keep it as it is: no stretching, no recolouring, no editing of its content, a logo with its own proportions and colours. It arrives and leaves with the scene's trigger like any other element.
${items.some((p) => p.kind === "headline") ? `  · Headline screenshots (sources/headline-*.png, kind "headline" in photos.json): a cut of the article's own page — section, headline, author and date. Show it as an object of the style's world (a clipping, a printout, a phone screen), never filling the frame, never recoloured or retouched, for at least 2.5 s, and mark the words the narration quotes (underline or highlight in the style's own mark). Its credit reads "Ảnh chụp: <site>, <date>" ("Screenshot: …" in English). At most two in the film, apart from the ${o.photoRules ? o.photoRules.max : "six"} photographs. If a screenshot is unreadable, cut off or covered by the site's own interface, draw a headline card instead: the outlet's name, the exact headline and the date from photos.json in the style's own type — never a paraphrase, never the outlet's logo redrawn. Its CREDITS line: \`photo: sources/<file> | <site> | © <site>, ảnh chụp tiêu đề, trích dẫn tin tức | <page url>\`.
` : ""}  · A credit line is on screen as long as a photograph is: "Ảnh: <site>" (or "Ảnh: <author> / Wikimedia Commons, <licence>"; in English "Photo: …"), small, inside the safe zone, declared in window.TEXTS with pass: true and credit: true.
  · Every photograph used gets one line in CREDITS, exactly: \`photo: sources/<file> | <site or author> | <licence, or "© <site>, news quotation"> | <page url>\`.
`;
}

/** The command that checks the page's text boxes against the safe zone, as the builder runs it. */
const checkCommand = (o: Pick<FilmBrief, "project" | "lib" | "format" | "photoRules">) => `node ${q(`${o.project}/${FILM_CHECK}`)} ${q(o.project)} --lib ${q(o.lib)} --size ${sizeOf(o.format)} --safe ${safeArg(o.format)}${photoArgs(o.photoRules, o.project)}`;

export function styledFilmPrompt(
  o: FilmBrief & {
    /** Files already in the project folder. */
    existing?: string[];
    /** They are of an unfinished run of this same brief (a retry); otherwise of an earlier version of the film. */
    resumed?: boolean;
  },
): string {
  if (!SAFE_SLUG.test(o.style.slug)) throw new Error(`Invalid style slug: "${o.style.slug}"`);
  const en = langOf(o) === "en";
  const srt = en ? "subtitles_en.srt" : "subtitles_vi.srt";
  const fonts = o.fontsDir ? ` Fonts ${en ? "" : "with Vietnamese diacritics "}lie ready in ${q(o.fontsDir)}, their licence texts beside them: copy the files you use into ${q(`${o.project}/fonts`)} instead of downloading, and fetch another face only when STYLE.md calls for a kind that is not there.` : "";
  const langLine = en
    ? `- Language: English. Every word on screen is natural English in a clean, readable font matching STYLE.md; no Vietnamese or Chinese lines even where STYLE.md shows two languages.${fonts}`
    : `- Language: Vietnamese. Every word on screen is Vietnamese with full diacritics, in a font that has them (e.g. Be Vietnam Pro, Noto Sans, Noto Serif); no Chinese or English lines even where STYLE.md shows two languages.${fonts}`;
  const notes = (o.notes ?? []).filter((n) => !isStyleChange(n));
  const ideas = o.library?.pick(`${o.script.title} ${o.style.name} ${o.script.scenes.map((s) => s.visual).join(" ")}`, 3) ?? [];
  const three = o.style.engine === "3d" || o.style.category === STYLE_3D_CATEGORY;
  return withLanguage(o, `STYLED FILM: Make a finished short film in the "${o.style.name}" style of the Lemo-Opuscar library (${q(o.lib)}) for ${en ? "an English" : "a Vietnamese"} explainer channel. You work alone: the brief below is complete, nobody answers questions — never ask, never wait for a storyboard approval.

Guides, in this order of authority: this brief, then the style's STYLE.md, then DIRECTOR.md and TECHNIQUE.md.
Read first: ${q(`${o.lib}/AGENTS.md`)}, ${q(`${o.lib}/DIRECTOR.md`)}, ${q(`${o.lib}/TECHNIQUE.md`)}, ${q(`${o.lib}/core/README.md`)} and ${q(`${o.lib}/styles/${o.style.slug}/STYLE.md`)}. Follow them (treatment, look frames, produce, self-check) wherever this brief is silent. Never edit anything inside ${q(o.lib)}; work only in ${q(o.project)} (LIB=${JSON.stringify(o.lib)}).
${READ_RULE}
Where this brief overrules the guides:
- Their questions to the user and their voice, speech-recognition and subtitle-grouping steps: all answered below (the voice is recorded, timed and cut into subtitle cues).
- Maps: nothing of DIRECTOR.md section 13 applies. This channel is ${en ? "published from Vietnam" : "Vietnamese"}. Use no "China view" boundary data and no map service of China; draw no dashed line in the sea, no disputed border and no territorial claim of any country. A world or regional view is coastlines and terrain only, without national borders. If Vietnam's own territory has to be shown, follow Vietnam's official map: the mainland together with the Hoàng Sa and Trường Sa archipelagos, the sea named Biển Đông.
- Frame rate: 24 fps for every style, whatever STYLE.md or DIRECTOR.md set (pass 24 to --fps and to mux.sh).
- Sound levels: the numbers under "Sound craft" below, not the voice-to-music ratio of TECHNIQUE.md or STYLE.md.
- Subtitle position and margins: the safe zone below, not the placement STYLE.md gives for a horizontal frame (its type, colours and the way text arrives stay).
${
  o.existing?.length
    ? `${
        o.resumed
          ? `This project folder already holds files of an earlier run of this same brief that did not finish (${o.existing.slice(0, 30).join(", ")}): look at them first and go on from the step that is not done, instead of writing finished work again.`
          : `This project folder already holds the work of an earlier version of this film (${o.existing.slice(0, 30).join(", ")}), made for a script, notes or a style that have changed since: this brief is the one that counts. Keep what still fits — fonts and samples already fetched, your tools, and, where the style is the same, the parts of the page the new script does not touch — and build the rest again.`
      } narration.wav, narration.json and ${srt} were written again just now and are the ones to use.\n`
    : ""
}
Brief:
- Story: the approved script below. Keep its scenes and the order of the narration; the picture follows what is said. Facts, numbers and names only from the script; ${o.photos ? "no logos, brands or real people except in the photographs below" : "no logos, brands or real people"}.
${o.audience ? `- Audience: ${AUDIENCE[o.audience].rule} It decides how many labels a drawing carries and how technical they are.\n` : ""}${o.idea ? `- Visual direction, settled with the art director before the script was written (the script's pictures were written to it — your treatment starts from it): ${o.idea}\n` : ""}${o.reality ? `- What the things really look like — section 6 of the research brief, the reference for shapes, parts, cross-sections and proportions (what is said and written on screen still comes from the script alone):\n${o.reality.split("\n").map((l) => `  ${l}`).join("\n")}\n` : ""}${o.ownerNotes ? `- The owner's notes when ordering this video (do what concerns the picture, the sound or the subtitles): ${o.ownerNotes.slice(0, 1500)}\n` : ""}${notes.length ? `- The owner's notes on earlier versions of this video (the script already follows them; do every one that concerns the picture, the sound or the subtitles):\n${notes.map((n) => `  · ${n.slice(0, 600)}`).join("\n")}\n` : ""}${o.referenceBrief ? `- ${referenceBlock(o.referenceBrief.slice(0, 6000), "edit")}\n` : ""}${langLine}
- Voice: already recorded — ${q(`${o.project}/narration.wav`)} (${o.seconds.toFixed(1)} s). Do not synthesize another voice, do not transcribe it, do not cut or stretch it. ${o.outro ? `The film lasts the narration plus the outro: ${o.outro} s after the last word (narration.json "outro"), so it ends at about ${(o.seconds + o.outro).toFixed(1)} s.` : "The film lasts the narration plus about one second."}
- Timings: ${q(`${o.project}/narration.json`)}, in seconds from the start. "scenes": when each scene's narration starts and ends, for most a "trigger" — the words that name what the scene shows ("showsWhenSaid" below) and the second they are said — and, on a scene the script marks as a turn or a peak, "pauseBefore": the seconds of silence put in before it. "cues": the subtitles, already grouped (each holds at least 1.8 s and its spoken time plus 0.6 s). "lines" and "words": the same narration in short phrases and single words.${o.kit ? ` ${q(`${o.project}/${SCENES_SHEET}`)} lists every scene with its seconds, trigger, pause and what it shows: read it instead of parsing narration.json. ${q(`${o.project}/${MIX_KIT}`)} is ready-made plumbing for your mixing script (numpy, scipy, soundfile; run it with ${q(`${o.lib}/.venv/bin/python`)}): load_voice, spoken_mask, quiet_mask, duck, place, bp/lp/hp, write_stems, write_mix, gap_lu — its docstring shows the shape. The music, the foley and the accents themselves are still yours, in the instruments of the style.` : ""}
- Trigger contract: each scene's picture runs over its own stretch, never before its scene starts. What the trigger words name — the thing itself and any word or number drawn on it — begins to appear 0.25–0.45 s BEFORE the trigger second and stands complete and readable 0.4 s after it at the latest. Nothing that belongs to a trigger is half-drawn or half-written 0.6 s after it.
- "onScreenText" in the script is the scene's one hero number or key term: draw it once, as part of the picture and in the style's own type — not as a card or dark bar laid over the top, and not a second time beside the same words in the picture. Smaller labels on a diagram come from "picture".${o.sight ? `\n- Every key text is a label fixed to the thing it names (on the photograph, beside the bar, under the person), shown at its trigger word as above, and on screen at least 2 seconds. Capital letters at least 5% of the frame's short side tall (54 px on a 1080-wide frame), so a phone reads it. The picture shows the thing itself, as the script's "picture" says, not a figure of speech standing in for it.` : ""}
- "kind" says what a scene's picture does (concept, compare, process, example, motion); "beat" marks the turn of the story or its peak, where the silence before it is yours to use.
${o.outro ? `- The ending (the last scene and the outro): the last scene is the close — the line the viewer leaves with. Before it the narration pauses (its "pauseBefore"): let the music and the foley fall away there so the line lands in near silence, then bring the score back under it. Over the outro nothing new arrives: the closing picture completes and holds — the film's main elements gathered into one final composition, or the opening picture returning changed by what the film showed — with only quiet ambient drift. The score reaches a final cadence in the style's instruments within the outro and decays naturally to silence on the last frame: never cut it off, never let it go silent before the outro is half over. The subtitles end with the voice. No end card, no call to subscribe, no channel logo.${o.sourceLine ? `\n  During the outro a small line reads exactly ${JSON.stringify(o.sourceLine)}: in the style's quiet type, inside the safe zone, away from the closing picture's focus, declared in window.TEXTS with pass: true and credit: true.` : ""}\n` : ""}${o.script.scenes.some((sc) => sourceTag(sc.source, o.sources, langOf(o))) ? `- Source tags: a scene with "sourceTag" shows it as written, small (about the size of a photograph's credit line), in the style's quiet type, inside the safe zone and clear of the subtitle box, from the scene's trigger (or its start) to its end; declare it in window.TEXTS with pass: true and credit: true. A scene that also shows a photograph may put its credit and the tag on one line.\n` : ""}- Motion craft (every scene; the narration is the clock, so none of this moves a trigger):
  · Easing by role: things that appear decelerate into place (ease-out); things that leave accelerate away (ease-in); things that move within the frame ease in and out. Linear only for loops and continuous drift.
  · Duration follows size and distance: a small mark moving a short way takes a fraction of a second; a full-frame move or a heavy object takes more (add about a third when distance or area doubles). Heavy things start slowly and overshoot little; light ones snap and may bounce.
  · A group never appears all at once: start its members 0.05–0.1 s apart, nearest the focus first, and finish the group within about 0.8 s. Anchor it on its trigger: the thing the words name leads, as the trigger contract says, and the rest follow within half a second.
  · No element travels more than a third of the frame without an intermediate beat; with three or more elements, at most about a third is in motion at once and the rest hold.
  · Three layers: the hero move the eye follows; supporting motion that reacts to it (a shadow, a label settling 2–3 frames late); quiet ambient drift that never asks for attention.
  · Never let the whole frame stand still for 2.5 s or more while the voice speaks: once a drawing or a label is complete, keep the scene alive in the style's own way — mark the phrase being said, add the next small detail, let the supporting layer settle or the camera drift slowly. A full hold belongs only to the silence before a beat and to the outro. The pipeline measures this on the finished film.
- Subtitles: burned in, ${en ? "English" : "Vietnamese"}, one of narration.json's "cues" at a time, from its "start" to its "end" (its "lines" are a two-line wrap for this frame — wrap again if the style's subtitle type runs wider or narrower, or splits a compound word, but keep the timing), styled as STYLE.md says, never covering the key action. ${srt} is already written from the same cues: keep it in step if you change one.
- Frame: ${SIZE[o.format]} at 24 fps — pass --size ${sizeOf(o.format)} to every render tool and lay the page out from innerWidth × innerHeight.
${safeZoneLine(o.format)}
- File size: grain and texture are fixed to the surface they belong to (the paper, the wall, the film stock) — no noise over the whole frame that changes on every frame of the page, which makes a one-minute film weigh a hundred megabytes. Film grain, where the style wants it, is the grain argument of mux.sh (0 for flat vector looks). A one-minute film should come out near 25–35 MB.
- Music and sound: score and foley in the style's sound palette, the voice on top. Only samples the library fetches; record every sample library and every font with its licence in CREDITS.
${o.photos ? photoSection(o) : ""}${soundCraft(o.musicMood, o.outro)}${three ? THREE_NOTES : ""}- Before the full render — video.mjs runs over the whole film only once all of this holds:
  1. The page defines window.TEXTS(t): for every text on screen at second t, {id, text, x0, y0, x1, y1} in frame pixels, as core/README.md describes, and the subtitle box as {id: "${SUBTITLE_ID}", text, x0, y0, x1, y1, pass: true} whenever a subtitle shows (pass: true keeps readcheck from timing it — its hold is set by the cues). Credit lines (source tags, photo credits, the outro's source line) carry credit: true as well: they are not timed for reading, but the check holds them to the safe zone, off other text and out from under the subtitles.
  2. \`node core/render/readcheck.mjs\` on the project with --size ${sizeOf(o.format)} passes.
${o.check ? `  3. \`${checkCommand(o)}\` reports nothing: no text outside the safe zone, under the subtitle box or over other text for longer than 0.75 s. Fix the layout, never the check — the pipeline runs its own copy on the finished film.\n  4.` : "  3."} You have looked at stills from every scene and fixed what does not match STYLE.md or this brief.
- Deliver: ${q(`${o.project}/film.mp4`)}; ${srt}; CREDITS; and ${q(`${o.project}/poster.jpg`)} — the film's strongest single frame WITHOUT subtitles (the page's clean view), with calm room for a title: it becomes the thumbnail.
${ideas.length ? `- Ideas: the three prompts nearest this film from a library of ${o.library!.count} prompts for videos Claude wrote as code (adapt a layout or a move, never copy names, brands or people):\n${ideas.map((p) => `  · [${p.category}] ${p.prompt.replace(/\s+/g, " ").slice(0, 220)}`).join("\n")}\n  The whole library is at ${q(o.library!.file)}: Grep it only if these do not help.\n` : o.library ? `- Ideas: a library of ${o.library.count} prompts for videos Claude wrote as code is at ${q(o.library.file)}; Grep it for motion or explainer ideas when useful (adapt, never copy).\n` : ""}
${lessonBlock(o.lessons ?? [], "build")}Script (JSON): ${JSON.stringify({ title: o.script.title, scenes: filmScenes(o.script, o.sources, langOf(o)) })}

Finish with one line: FILM: ${q(`${o.project}/film.mp4`)}`);
}

const BUILD = { tools: "Read,Write,Edit,Bash,Glob,Grep", permitTools: true } as const;
const missing = (film: string) => access(film).then(() => false, () => true);
const filmSandbox = (o: FilmBrief) =>
  claudeWorkSandboxProfile({
    workDir: o.project,
    readDirs: [o.lib, ...(o.library ? [path.dirname(o.library.file)] : []), ...(o.fontsDir ? [o.fontsDir] : [])],
  });

/** What the pipeline itself puts into a project folder: anything else there is the work of an earlier run. */
const OURS = new Set(["narration.wav", "narration.json", "subtitles_vi.srt", "subtitles_en.srt", FILM_CHECK, MAIN_PHOTOS, "sources", "commons-photo.mjs", SCENES_SHEET, MIX_KIT]);

/** Builds the film; returns its path. The project folder stays, so a retry continues from what was built. */
export async function buildStyledFilm(claude: Agent, o: FilmBrief & { model?: string; resumed?: boolean }, signal?: AbortSignal): Promise<string> {
  const existing = (await readdir(o.project).catch(() => [] as string[])).filter((f) => !OURS.has(f) && !f.startsWith(".")).sort();
  await claude.send(styledFilmPrompt({ ...o, existing }), { title: `${o.script.title} · ${o.style.name}` }, { cwd: o.project, ...BUILD, sandboxProfile: filmSandbox(o), maxTurns: 400, timeoutSec: 3 * 3600, model: o.model, signal });
  const film = path.join(o.project, "film.mp4");
  if (await missing(film)) throw new Error("Claude chưa dựng ra film.mp4 — xem nhật ký, chạy lại để làm tiếp từ thư mục dự án.");
  return film;
}

// ---------------- the subtitles, grouped before the build ----------------

export interface FilmCue {
  scene: number;
  start: number;
  end: number;
  text: string;
  /** The text wrapped to at most two lines for the frame. */
  lines: string[];
}

/** Characters a subtitle line holds on each frame, at a size still readable on a phone. */
const CUE_LINE: Record<VideoFormat, number> = { short: 34, square: 38, long: 52 };
const CUE_MIN_SEC = 1.8;
const CUE_AFTER_SEC = 0.6;
const BREAK = /[,.;:!?…]$/;

/**
 * The narration's short caption phrases grouped into subtitle cues, so the builder does not write
 * that grouping again for every film: phrases join up to a pause, a sentence end or the end of
 * their scene, a group too long for two lines splits at the comma nearest its middle, and each
 * cue holds at least 1.8 s and its spoken time + 0.6 s (the library's reading rule) without
 * running into the next.
 */
export function filmCues(lines: { scene: number; text: string; start: number; end: number }[], seconds: number, format: VideoFormat): FilmCue[] {
  const max = CUE_LINE[format];
  type Line = (typeof lines)[number];
  const textOf = (g: Line[]) => g.map((l) => l.text.trim()).join(" ");
  const wrap = (g: Line[]): string[] => {
    const text = textOf(g);
    if (text.length <= max) return [text];
    // Break after punctuation first, then where two caption phrases meet, then at any word.
    const ends = new Set<number>();
    let n = 0;
    for (const l of g.slice(0, -1)) ends.add((n += l.text.trim().split(/\s+/).length));
    const w = text.split(" ");
    let best: { score: number; a: string; b: string } | undefined;
    for (let k = 1; k < w.length; k++) {
      const a = w.slice(0, k).join(" ");
      const b = w.slice(k).join(" ");
      const score = Math.max(a.length, b.length) + (BREAK.test(a) ? 0 : ends.has(k) ? 5 : 14) + (Math.max(a.length, b.length) > max ? 100 : 0);
      if (!best || score < best.score) best = { score, a, b };
    }
    return best ? [best.a, best.b] : [text];
  };
  const fits = (g: Line[]) => wrap(g).every((l) => l.length <= max);
  const split = (g: Line[]): Line[][] => {
    if (g.length < 2 || fits(g)) return [g];
    const total = textOf(g).length;
    let best = { score: Infinity, k: 1 };
    for (let k = 1; k < g.length; k++) {
      const a = textOf(g.slice(0, k));
      const score = Math.abs(a.length - total / 2) + (BREAK.test(a) ? 0 : 25);
      if (score < best.score) best = { score, k };
    }
    return [...split(g.slice(0, best.k)), ...split(g.slice(best.k))];
  };
  const groups: Line[][] = [];
  let cur: Line[] = [];
  for (const [i, l] of lines.entries()) {
    const next = lines[i + 1];
    cur.push(l);
    if (!next || next.scene !== l.scene || next.start - l.end >= 0.4 || /[.!?…]$/.test(l.text.trim())) {
      groups.push(...split(cur));
      cur = [];
    }
  }
  const cues = groups.map((g) => ({ scene: g[0].scene, said: g[0].start, saidEnd: g[g.length - 1].end, start: Math.max(0, g[0].start - 0.15), end: 0, text: textOf(g), lines: wrap(g) }));
  // Backwards: a cue may start a little before its words (never before the cue before it has been said) to hold long enough without overlapping the next.
  let nextStart = seconds + 1;
  for (let i = cues.length - 1; i >= 0; i--) {
    const c = cues[i];
    const need = Math.max(CUE_MIN_SEC, c.saidEnd - c.said + CUE_AFTER_SEC);
    const lo = i ? cues[i - 1].saidEnd + 0.05 : 0;
    c.start = Math.max(lo, Math.min(c.start, nextStart - 0.04 - need));
    c.end = Math.max(c.start + 0.3, Math.min(nextStart - 0.04, Math.max(c.start + need, c.saidEnd + 0.9)));
    nextStart = c.start;
  }
  return cues.map((c) => ({ scene: c.scene, start: +c.start.toFixed(3), end: +c.end.toFixed(3), text: c.text, lines: c.lines }));
}

const srtTime = (sec: number) => {
  const ms = Math.round(sec * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export const cuesSrt = (cues: FilmCue[]): string => cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.lines.join("\n")}\n`).join("\n");

// ---------------- a second pair of eyes on the build ----------------

/** One frame of the built film, with what the viewer hears while it shows. */
export interface FilmFrame {
  file: string;
  scene: number; // 1-based
  at: number;
  /** The subtitle on screen at that second. */
  said: string;
  /** Set on the frame taken just after the scene's trigger words: what they name must be visible. */
  trigger?: string;
  /** The frame is taken in the outro, after the last word. */
  outro?: true;
  picture: string;
}

export interface FilmIssue {
  scene: number;
  at: number;
  problem: string;
  fix: string;
  /** "check" = measured by code over the whole film (text boxes, black frames, the mix), not seen by the reviewer. */
  source?: "check";
}

/** Seconds after a scene's trigger words at which its frame is taken: past the 0.4 s the builder has to finish what they name. */
export const TRIGGER_LOOK_SEC = 0.85;

/**
 * The seconds a film is looked at: per scene, just after its trigger words
 * (or a third in) and near its end; one frame a scene once the film is long.
 */
export function reviewTimes(scenes: { start: number; end: number; triggerAt?: number }[], many = 16): { scene: number; at: number; trigger: boolean }[] {
  const out: { scene: number; at: number; trigger: boolean }[] = [];
  for (const [i, sc] of scenes.entries()) {
    const len = sc.end - sc.start;
    let first: number;
    let trigger = false;
    if (sc.triggerAt !== undefined) {
      const hi = Math.max(sc.start, sc.end - 0.15);
      const lo = Math.max(sc.start, sc.triggerAt);
      first = Math.min(hi, Math.max(lo, sc.triggerAt + TRIGGER_LOOK_SEC));
      const at = +first.toFixed(2);
      trigger = first >= sc.triggerAt && at >= sc.triggerAt;
      out.push({ scene: i + 1, at, trigger });
    } else {
      first = sc.start + len * 0.35;
      out.push({ scene: i + 1, at: +first.toFixed(2), trigger: false });
    }
    const late = sc.start + len * 0.85;
    if (scenes.length <= many && late - first >= 1.5) out.push({ scene: i + 1, at: +late.toFixed(2), trigger: false });
  }
  return out;
}

/** The mistakes both kinds of review look for, as one list: what a viewer on a phone would see. */
const reviewList = (en: boolean, format: VideoFormat, when: "frame" | "moment", tags = false) => {
  const z = safeZone(format);
  return `${en ? "- English on screen that is wrong: a misspelt word, boxes or question marks in place of letters, a line in another language, a subtitle that says something else than what is heard." : "- Vietnamese on screen that is wrong: a missing or misplaced diacritic, a misspelt word, boxes or question marks in place of letters, a line in another language, a subtitle that says something else than what is heard."}
- Text cut off by the frame, running over other text or over the drawing, or too small to read on a phone.
${format === "short" ? `- Text or the subtitle where the app's own interface covers it on a vertical video: in the bottom ${Math.round((z.bottom / FRAME.short.h) * 100)} % of the frame, in the top ${Math.round((z.top / FRAME.short.h) * 100)} %, or against the right edge in the lower half.\n` : ""}- A subtitle that covers the thing the scene is about, or no subtitle at all while the narration runs.
- A picture that does not show what the narration says — and, ${when === "frame" ? "on a frame marked with trigger words" : "at a trigger second"}, the thing they name not on screen yet.
- A map or globe that draws a dashed line in the sea, a disputed border or one country's territorial claim: report it always, it must not be published.
- A ${when} that is empty, broken or plainly unfinished, or drawn in another look than the rest.${tags ? "\n- A source tag or photo credit that is missing or unreadable." : ""}`;
};

const SIGHT_REVIEW = "- With the sound off: a scene whose point cannot be got from its picture and key words (a figure of speech nobody would read, a missing key text, a key text too small to read on a phone).";

export function filmReviewPrompt(o: { sight?: boolean; /** Photographs are meant to be large (viewer rules). */ bigPhotos?: boolean; /** The owner attached photographs of their own (they may have no credit line). */ ownPhotos?: boolean; language?: Language; /** The film may show real photographs. */ photos?: boolean; title: string; style: FilmStyle; format: VideoFormat; idea?: string; frames: FilmFrame[]; /** Earlier rounds: what was reported and what the builder answered. */ earlier?: { issues: FilmIssue[]; answer: string }[] }): string {
  const en = langOf(o) === "en";
  return withLanguage(o, `FILM REVIEW: You are the second pair of eyes on a finished ${en ? "English" : "Vietnamese"} explainer film (${SIZE[o.format]}, title "${o.title}"). It was drawn ${o.photos ? photoReview(o.bigPhotos, o.ownPhotos) : "entirely in code"}, in the "${o.style.name}" style (${o.style.line || o.style.category}), by one builder who has only checked its own work. Open every image file listed below (they are in your current folder) and look at each before you answer.
${o.idea ? `Agreed visual direction: ${o.idea}\n` : ""}
${o.frames
  .map((f) => `${path.basename(f.file)} — ${f.outro ? `outro, ${f.at.toFixed(1)} s (the narration has ended)` : `scene ${f.scene}, ${f.at.toFixed(1)} s`}\n  ${f.outro ? "heard and subtitled now: nothing" : `heard and subtitled now: "${f.said}"`}\n  the scene should show: ${f.picture}${f.trigger ? `\n  the words "${f.trigger}" were said ${TRIGGER_LOOK_SEC} s before this frame: what they name must be complete in it` : ""}`)
  .join("\n")}

Report only what a viewer on a phone would see as a mistake:
${reviewList(en, o.format, "frame")}${o.sight ? `\n${SIGHT_REVIEW}` : ""}
The style is deliberate: its palette, texture, simplification and sparse frames are not mistakes. When a frame is fine, leave it out.
${o.earlier?.length ? `--- Earlier rounds: your notes and what the builder answered after fixing ---\n${o.earlier.map((r, k) => `Round ${k + 1}:\n${r.issues.map((x, n) => `${n + 1}. Scene ${x.scene}, ${x.at.toFixed(1)} s — ${x.problem}`).join("\n")}\nBuilder: ${r.answer.slice(-1500) || "(no answer)"}`).join("\n")}\nThese frames are of the film as it is now. Report what is still wrong or newly wrong; a note the builder declined with a sound reason is closed — do not raise it again.\n` : ""}
Answer in Vietnamese with exactly one \`\`\`json block ("issues": [] when nothing is wrong):
{"issues": [{"file": "${path.basename(o.frames[0]?.file ?? "frame-01.jpg")}", "problem": "what is wrong, precisely — quote the wrong text", "fix": "what it should be"}]}`);
}

export function parseFilmReview(text: string, frames: FilmFrame[]): FilmIssue[] {
  const o = extractJson(text) as any;
  if (!Array.isArray(o?.issues)) throw new Error('"issues" must be an array');
  const by = new Map(frames.map((f) => [path.basename(f.file).toLowerCase(), f]));
  return o.issues.flatMap((x: any) => {
    const raw = str(x?.file).replace(/\\/g, "/");
    const f = by.get(path.basename(raw).toLowerCase());
    const problem = str(x?.problem).slice(0, 400);
    return f && problem ? [{ scene: f.scene, at: f.at, problem, fix: str(x?.fix).slice(0, 400) }] : [];
  });
}

/** A scene of the built film as the whole-film reviewer is told about it: its stretch, what is said, what it should show. */
export interface WatchScene {
  scene: number;
  start: number;
  end: number;
  said: string;
  picture: string;
  /** The words that name what the scene shows, and the second they are said. */
  trigger?: { words: string; at: number };
  /** The small credit the scene should carry ("Nguồn: Dân trí, 09/12/2026"). */
  sourceTag?: string;
}

/**
 * The review of a reviewer who watches the whole film as a video with its sound, instead of
 * looking at single frames: the same mistakes, plus the ones only a video shows — motion, the
 * meeting of picture and voice, the sound itself.
 */
export function filmWatchPrompt(o: { sight?: boolean; bigPhotos?: boolean; ownPhotos?: boolean; /** A film with an outro: the closing picture held after the last word. */ outro?: { start: number; end: number; sourceLine?: string }; language?: Language; /** The film may show real photographs. */ photos?: boolean; title: string; style: FilmStyle; format: VideoFormat; idea?: string; seconds: number; scenes: WatchScene[]; earlier?: { issues: FilmIssue[]; answer: string }[] }): string {
  const en = langOf(o) === "en";
  return withLanguage(o, `FILM REVIEW: You are the second pair of eyes on a finished ${en ? "English" : "Vietnamese"} explainer film (${SIZE[o.format]}, ${o.seconds.toFixed(0)} seconds, title "${o.title}"), attached as a video. It was drawn ${o.photos ? photoReview(o.bigPhotos, o.ownPhotos) : "entirely in code"}, in the "${o.style.name}" style (${o.style.line || o.style.category}), by one builder who has only checked its own work. Watch the whole video from start to end, with its sound, before you answer.
${o.idea ? `Agreed visual direction: ${o.idea}\n` : ""}
The scenes, in seconds from the start of the video:
${o.scenes
  .map((sc) => `scene ${sc.scene} (${sc.start.toFixed(1)}–${sc.end.toFixed(1)} s)\n  heard and subtitled: "${sc.said}"\n  should show: ${sc.picture}${sc.sourceTag ? ` · source tag "${sc.sourceTag}"` : ""}${sc.trigger ? `\n  the words "${sc.trigger.words}" are said at ${sc.trigger.at.toFixed(1)} s: what they name must be on screen by then` : ""}`)
  .join("\n")}${o.outro ? `\noutro (${o.outro.start.toFixed(1)}–${o.outro.end.toFixed(1)} s)\n  the narration has ended: the closing picture holds and the music resolves${o.outro.sourceLine ? `; a small line reads "${o.outro.sourceLine}"` : ""}` : ""}

Report only what a viewer on a phone would see or hear as a mistake:
${reviewList(en, o.format, "moment", o.scenes.some((sc) => sc.sourceTag))}
- Motion: the picture standing completely still for more than about 2.5 s while the narration goes on, a move that stutters or jumps, a flash or a black frame between scenes.
- Picture against voice: a label or drawing that arrives clearly after the words that name it, or is gone before it can be read.
${o.sight ? `${SIGHT_REVIEW}\n` : ""}- Sound: a voice that is cut off or distorted, music or effects that cover the narration, an effect plainly out of step with what happens on screen.
${o.outro ? `- The ending: the last line should land and the film then hold and resolve for about ${(o.outro.end - o.outro.start).toFixed(0)} seconds. Report a film that stops abruptly (picture or music cut while still moving), an outro that is a dead still frame in silence, or new information arriving in it.\n` : ""}The style is deliberate: its palette, texture, simplification, sparse frames and movement held on purpose (stop-motion steps, a hold on a finished drawing) are not mistakes. When a moment is fine, leave it out.
${o.earlier?.length ? `--- Earlier rounds: your notes and what the builder answered after fixing ---\n${o.earlier.map((r, k) => `Round ${k + 1}:\n${r.issues.map((x, n) => `${n + 1}. Scene ${x.scene}, ${x.at.toFixed(1)} s — ${x.problem}`).join("\n")}\nBuilder: ${r.answer.slice(-1500) || "(no answer)"}`).join("\n")}\nThis video is the film as it is now. Report what is still wrong or newly wrong; a note the builder declined with a sound reason is closed — do not raise it again.\n` : ""}
Answer in Vietnamese with exactly one \`\`\`json block ("issues": [] when nothing is wrong), "at" being the second of the video where the mistake shows:
{"issues": [{"at": 12.5, "problem": "what is wrong, precisely — quote the wrong text", "fix": "what it should be"}]}`);
}

/** The issues of a whole-film look: each second is placed in the scene that is on screen then. */
export function parseFilmWatch(text: string, scenes: { start: number; end: number }[], seconds: number): FilmIssue[] {
  const o = extractJson(text) as any;
  if (!Array.isArray(o?.issues)) throw new Error('"issues" must be an array');
  return o.issues.flatMap((x: any) => {
    const raw = Number(x?.at);
    const problem = str(x?.problem).slice(0, 400);
    if (!Number.isFinite(raw) || raw < 0 || !problem) return [];
    const at = +Math.min(raw, seconds).toFixed(1);
    const k = scenes.findIndex((sc) => at >= sc.start && at < sc.end);
    return [{ scene: (k < 0 ? scenes.length : k + 1) || 1, at, problem, fix: str(x?.fix).slice(0, 400) }];
  });
}

/**
 * Who found what the builder is to fix: a reviewer who saw single frames, one who watched the
 * whole film with its sound, or the channel owner after watching it.
 */
export type FixMode = "frames" | "video" | "ceo";

export function filmFixPrompt(o: FilmBrief & { issues: FilmIssue[]; mode?: FixMode; /** Your closing notes of the earlier fix rounds. */ earlier?: string[] }): string {
  const en = langOf(o) === "en";
  const srt = en ? "subtitles_en.srt" : "subtitles_vi.srt";
  const mode = o.mode ?? "frames";
  const measured = o.issues.some((x) => x.source === "check");
  const who = {
    frames: "A second reviewer looked at frames of it and found the problems below.",
    video: "A second reviewer watched the entire rendered video, with its sound, from start to finish and found the problems below.",
    ceo: "The channel owner has watched it and asks for the changes below. The script and the voice are approved and stay as they are: this is a fix of the build, not a new film.",
  }[mode];
  const how = {
    frames: `For each: grab that frame of film.mp4 and look at it yourself first. The reviewer saw single frames, so a note can be wrong (a drawing caught mid-animation, a subtitle between two lines): fix what is really there, leave what is not`,
    video: `For each: look at film.mp4 around that second yourself first — several frames from about a second before it to a second after, since the reviewer saw the film move and heard it. "Caught mid-animation" is no answer to a note about timing: a label that arrives late, text still being written after its words were said, a still stretch, a sound that covers the voice are real when the frames around the second show them. Fix what is really there, leave what is not`,
    ceo: `Do every one of them: the owner's word decides, also where it departs from STYLE.md. Where a request is unclear, take the reading that changes least. Look at the frames concerned before and after your change`,
  }[mode];
  const list = o.issues.map((x, k) => (mode === "ceo" ? `${k + 1}. ${x.problem}` : `${k + 1}. Scene ${x.scene}, at ${x.at.toFixed(1)} s${x.source === "check" ? " [measured by code]" : ""} — ${x.problem}${x.fix ? ` → ${x.fix}` : ""}`)).join("\n");
  return withLanguage(o, `STYLED FILM FIX: You built the film ${q(`${o.project}/film.mp4`)} in the "${o.style.name}" style of the Lemo-Opuscar library (${q(o.lib)}); its sources are in ${q(o.project)}, where you are. ${who} You work alone: never ask.

${list}

${how}, and where one note points at a cause that affects other scenes (a font ${en ? "with missing glyphs" : "without Vietnamese diacritics"}, a subtitle band over the action), fix it everywhere.
${measured ? `A note marked [measured by code] was not seen by an eye: a script read every text box the page reports (window.TEXTS) against the safe zone, or ffmpeg measured the film (black frames, stretches where the whole frame stands still while the voice speaks, loudness, and the stems in out/stems: music and foley against the voice, short-term loudness — fix the levels in your mixing script, write the stems again, then mux again). The numbers are exact — move or resize the text, or correct what the page reports if the box is wrong; text the viewer is not meant to read in full may carry pass: true; a credit line keeps credit: true.\n` : ""}${o.earlier?.length ? `What you answered in the earlier round${o.earlier.length > 1 ? "s" : ""} (a fix made then stays made; a note you declined then and that is back needs a second look):\n${o.earlier.map((a, k) => `Round ${k + 1}: ${a.slice(-1200)}`).join("\n")}\n` : ""}${o.photos ? `The film may show real photographs and logos from sources/photos.json (and Wikimedia Commons through commons-photo.mjs): keep the rules of the build — a credit line on screen for each${o.photos.items.some((p) => p.kind === "own") ? " (the owner's attached photographs, sources/own-*, carry a credit only where one was given)" : ""}, a line in CREDITS, no stretching or recolouring, ${o.photoRules ? `at most one per scene (two for a before/after pair), a scene's main photograph [main] at least ${Math.round(o.photoRules.main * 100)}% of the safe width` : "never filling the frame, at most one per scene"}.\n` : ""}${lessonBlock(o.lessons ?? [], "build")}Keep everything else as it is: the narration (${q(`${o.project}/narration.wav`)} and narration.json are not yours to change)${o.outro ? " and the pause before the close and the outro (narration.json \"outro\") with its closing picture and final cadence" : ""}, the style, the scenes that have no note, ${SIZE[o.format]}, 24 fps, the loudness${mode === "ceo" ? " unless a request is about it" : ""}. Never edit anything inside ${q(o.lib)}.
${safeZoneLine(o.format)}
Render the film again to ${q(`${o.project}/film.mp4`)} through mux.sh, look at the frames you fixed, and update ${srt} if a subtitle changed${mode === "ceo" ? ` and ${q(`${o.project}/poster.jpg`)} (a frame without subtitles) if the look of the film changed` : ""}.${o.check ? ` Before that render, \`${checkCommand(o)}\` must report nothing (when the page defines window.TEXTS).` : ""}

Finish with one line per note — "1. Đã sửa — …" or "1. Không sửa — …" (why) — then: FILM: ${q(`${o.project}/film.mp4`)}`);
}

/** Claude continues in the project folder and fixes what was found; returns its closing notes. */
export async function fixStyledFilm(claude: Agent, o: FilmBrief & { issues: FilmIssue[]; mode?: FixMode; earlier?: string[]; model?: string }, signal?: AbortSignal): Promise<string> {
  const res = await claude.send(filmFixPrompt(o), { title: `${o.script.title} · ${o.mode === "ceo" ? "sửa theo yêu cầu" : "sửa theo góp ý"}` }, { cwd: o.project, ...BUILD, sandboxProfile: filmSandbox(o), maxTurns: 150, timeoutSec: 3600, model: o.model, signal });
  if (await missing(path.join(o.project, "film.mp4"))) throw new Error("Sau khi sửa không còn film.mp4 — xem nhật ký, chạy lại để làm tiếp từ thư mục dự án.");
  return res.content.trim();
}

// ---------------- what code can measure on a built film ----------------

/** A defect the geometry check (film-check.mjs) found in the page's text boxes. */
export interface CheckDefect {
  kind: "outside" | "subtitle" | "overlap" | "small";
  at: number;
  /** "small": the photograph's width as a share of the safe width. */
  share?: number;
  seconds: number;
  text: string;
  other?: string;
  edge?: string;
}

/** What film-check.mjs --json printed: undefined when it could not check, or when the output is not its report. */
export function parseFilmCheck(out: string): { defects: CheckDefect[]; subtitleSeen: boolean; photos: { id: string; share: number }[] } | undefined {
  try {
    const o = JSON.parse(out.slice(out.indexOf("{")));
    if (o?.checked !== true || !Array.isArray(o.defects)) return undefined;
    const defects = o.defects.flatMap((d: any): CheckDefect[] =>
      ["outside", "subtitle", "overlap", "small"].includes(d?.kind) && Number.isFinite(Number(d?.at)) ? [{ kind: d.kind, at: Number(d.at), seconds: Number(d.seconds) || 0, text: str(d.text).slice(0, 80), other: str(d.other).slice(0, 80) || undefined, edge: str(d.edge) || undefined, share: Number.isFinite(Number(d.share)) ? Number(d.share) : undefined }] : [],
    );
    const photos = Array.isArray(o.photos) ? o.photos.flatMap((x: any) => (str(x?.id) && Number.isFinite(Number(x?.share)) ? [{ id: str(x.id), share: Number(x.share) }] : [])) : [];
    return { defects, subtitleSeen: o.subtitleSeen === true, photos };
  } catch {
    return undefined;
  }
}

const EDGE_VI: Record<string, string> = { left: "mép trái", right: "mép phải", top: "mép trên", bottom: "mép dưới" };

/** The measured defects as notes for the builder, the longest-lasting first; a film has at most `max` of them in one round. */
/** The start of the note about a main photograph shown small; the metrics leave these out of the text-position count. */
export const SMALL_PHOTO_NOTE = 'Ảnh "';

export function checkIssues(defects: CheckDefect[], scenes: { start: number; end: number }[], max = 12, mainShare = FILM_PHOTOS.main): FilmIssue[] {
  const sceneAt = (t: number) => {
    const k = scenes.findIndex((sc) => t >= sc.start && t < sc.end);
    return (k < 0 ? scenes.length : k + 1) || 1;
  };
  return [...defects]
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, max)
    .sort((a, b) => a.at - b.at)
    .map((d) => {
      const span = `trong ${d.seconds.toFixed(1)} giây`;
      const edge = EDGE_VI[d.edge ?? ""] ?? "mép khung";
      const text =
        d.kind === "small"
          ? { problem: `${SMALL_PHOTO_NOTE}${d.text.replace(/^photo:/, "")}" chỉ rộng ${Math.round((d.share ?? 0) * 100)}% bề ngang vùng an toàn ${span}`, fix: `Phóng ảnh chính lên ít nhất ${Math.round(mainShare * 100)}% bề ngang vùng an toàn (cắt khung, không kéo méo)` }
          : d.kind === "subtitle"
          ? { problem: `Chữ "${d.text}" bị hộp phụ đề đè lên ${span}`, fix: "Dời chữ và hình lên trên dải phụ đề" }
          : d.kind === "overlap"
            ? { problem: `Chữ "${d.text}" đè lên chữ "${d.other ?? ""}" ${span}`, fix: "Tách hai khối chữ ra, hoặc cho hiện lệch thời điểm" }
            : d.text === SUBTITLE_ID
              ? { problem: `Hộp phụ đề nằm ngoài vùng an toàn (${edge}) ${span}`, fix: "Dời hộp phụ đề vào dải dành cho nó" }
              : { problem: `Chữ "${d.text}" nằm ngoài vùng an toàn (${edge}) ${span}`, fix: "Dời hoặc thu nhỏ để cả khối chữ nằm trong vùng an toàn" };
      return { scene: sceneAt(d.at), at: +d.at.toFixed(1), ...text, source: "check" as const };
    });
}

/** The stretches ffmpeg's blackdetect printed, in seconds. */
export function parseBlack(log: string): { start: number; end: number }[] {
  return [...log.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)].map((m) => ({ start: Number(m[1]), end: Number(m[2]) }));
}

/** A still stretch: the whole frame unchanged at ffmpeg's default noise (−60 dB) for at least this long. Why 0.001: docs/plan-video-lessons.md, section 3. */
export const FREEZE = { noise: 0.001, minSec: 2.5 } as const;
/** The start of every freeze note, so the metrics can tell it from a note about where text sits. */
export const FREEZE_NOTE = "Cả khung hình đứng yên";

/** The stretches ffmpeg's freezedetect printed, in seconds; a freeze still running at the end of the film has no end line. */
export function parseFreeze(log: string, fallbackEnd: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let open: number | undefined;
  for (const m of log.matchAll(/lavfi\.freezedetect\.freeze_(start|end):\s*([\d.]+)/g)) {
    const v = Number(m[2]);
    if (m[1] === "start") {
      if (open !== undefined) out.push({ start: open, end: Math.max(open, fallbackEnd) });
      open = v;
    } else if (open !== undefined) {
      out.push({ start: open, end: v });
      open = undefined;
    }
  }
  if (open !== undefined) out.push({ start: open, end: Math.max(open, fallbackEnd) });
  return out;
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Notes for the stretches where the whole frame stands still while the voice is speaking (the silence before a beat and the outro are not counted). */
export function freezeIssues(
  stills: { start: number; end: number }[],
  spans: { scene: number; start: number; end: number; pauseBefore?: number }[],
  black: { start: number; end: number }[],
  max = 6,
): FilmIssue[] {
  // The silence put before scene k+1 sits at the end of scene k: it is not voice.
  const voice = spans.map((sp, k) => ({ scene: sp.scene, start: sp.start, end: sp.end - (spans[k + 1]?.pauseBefore ?? 0) }));
  return stills
    .filter((s) => black.reduce((n, b) => n + overlap(s.start, s.end, b.start, b.end), 0) <= 0.5 * (s.end - s.start))
    .map((s) => ({ ...s, voiced: voice.reduce((n, v) => n + overlap(s.start, s.end, v.start, v.end), 0), scene: voice.find((v) => overlap(s.start, s.end, v.start, v.end) > 0)?.scene ?? 1 }))
    .filter((s) => s.voiced >= FREEZE.minSec)
    .sort((a, b) => b.voiced - a.voiced)
    .slice(0, max)
    .sort((a, b) => a.start - b.start)
    .map((s) => ({
      scene: s.scene,
      at: +s.start.toFixed(1),
      problem: `${FREEZE_NOTE} ${(s.end - s.start).toFixed(1)} giây (giây ${s.start.toFixed(1)} tới ${s.end.toFixed(1)}) trong khi giọng vẫn đọc`,
      fix: "Giữ cảnh chuyển động: đánh dấu cụm đang được đọc, vẽ thêm chi tiết nhỏ, hoặc cho lớp chuyển động nền chạy; chỉ đứng yên ở quãng lặng trước beat và ở đuôi phim",
      source: "check" as const,
    }));
}

/** The numbers of the notes the builder declined: its answer has a line "N. Không sửa — …" (the pattern filmFixPrompt asks for). Anything else counts as fixed. */
export function declinedNotes(answer: string): number[] {
  return answer.split("\n").flatMap((l) => {
    const m = /^\s*(\d+)\.\s*Không sửa/.exec(l);
    return m ? [Number(m[1])] : [];
  });
}
