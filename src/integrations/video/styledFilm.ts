import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Agent, TokenUsage } from "../../types.js";
import type { CollabCtx, CollabWho } from "./collab.js";
import type { PromptLibrary } from "./promptLibrary.js";
import { extractJson, lengthOf, withLanguage, withSetting } from "./script.js";
import { claudeWorkSandboxProfile } from "./sandbox.js";
import { langOf, type Language, type Script, type VideoFormat, type VideoJob } from "./types.js";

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
}

const SAFE_SLUG = /^[a-z0-9-]+$/;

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
      out.push({ slug, name: String(j.en ?? d), category: String(j.category_en ?? ""), line: String(j.line ?? ""), uses: Array.isArray(j.uses) ? j.uses.map(String) : [] });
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
export interface StyledState {
  slug: string;
  name: string;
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
  /**
   * Gemini's looks at the build of `key`: per round, what it found and what Claude answered after fixing.
   * `clean` = its last look found nothing; `done` = no further look is due (clean, the round cap, or it could not look).
   */
  review?: { key: string; at: string; rounds: { issues: FilmIssue[]; answer: string }[]; clean: boolean; done: boolean };
}

// ---------------- the style and the look: Claude ↔ Gemini ----------------

/** Turns each side gets, the blind first choice included. */
export const STYLE_TURNS = 5;
/** Rounds of Gemini looking at the built film and Claude fixing what it found. */
export const FILM_REVIEW_ROUNDS = 4;
const GUIDE_CHARS = 6000;

interface Proposal {
  style: string;
  why: string;
  idea: string;
  alternates: string[];
  agree: boolean;
}

const catalog = (styles: FilmStyle[]) => styles.map((s) => `- ${s.slug} · ${s.name} [${s.category}] — ${s.line}${s.uses.length ? ` Suited to: ${s.uses.join(", ")}.` : ""}`).join("\n");

const IDEA_FIELD = `the visual direction in Vietnamese, 4–7 sentences: the world everything is drawn in; how the 3–6 things of the brief's section 6 look in this style; the one recurring element that carries the viewer from scene to scene; how numbers and key terms are shown; the opening image`;

const head = (job: VideoJob, brief: string, role: string) =>
  `You are ${role} of a Vietnamese explainer channel. The film is drawn entirely in code (canvas / WebGL animation rendered frame by frame — no photographs, no generated pictures) in ONE style of the Lemo-Opuscar library, over a narration recorded from a script that will be written after this choice.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${job.notes ? `Notes from the channel owner: ${job.notes}\n` : ""}--- Research brief ---
${brief.slice(0, 12000)}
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
export function styleAnswerPrompt(o: { job: VideoJob; brief: string; styles: FilmStyle[]; who: "claude" | "gemini"; mine: Proposal; theirs: Proposal; guides: string; turnsLeft: number; fixed?: FilmStyle }): string {
  const other = o.who === "claude" ? "Gemini, the art director" : "Claude, the director who will build the film";
  return withSetting(o.job, withLanguage(o.job, `STYLE DEBATE: ${head(o.job, o.brief, ROLE[o.who])}--- ${o.fixed ? "The style, chosen by the owner (not open)" : "Styles (slug · name [category] — its demo film. Suited to)"} ---
${catalog(o.fixed ? [o.fixed] : o.styles)}
--- Your proposal so far ---
${proposalText(o.mine, o.styles)}
--- The proposal of ${other} ---
${proposalText(o.theirs, o.styles)}
${o.guides ? `--- The library's guide of the style${o.fixed ? "" : "s in question"} (excerpt${o.fixed ? "" : "s"}) ---\n${o.guides}\n` : ""}
The film is made only once both of you hold the same ${o.fixed ? "visual direction" : "style and the same visual direction"}. You have ${o.turnsLeft} turn${o.turnsLeft === 1 ? "" : "s"} left, this one included.
Compare the two proposals on what the viewer will understand, not on whose it is: where theirs explains the topic better, take it — holding on to your own for its own sake wastes a turn. Where yours is better, say what theirs would get wrong for this topic.
- "agree": true — the film is made ${o.fixed ? "with" : "in their style with"} their visual direction exactly as written above. Repeat their style; "idea" may be "".
- "agree": false — your new proposal: ${o.fixed ? "" : "their style, yours or a third from the list, with "}the full visual direction (their idea with your changes worked in counts as a new proposal, and is the quickest way to meet).
Answer with exactly one \`\`\`json block:
{"agree": false, "style": "${o.fixed?.slug ?? "<slug>"}", "why": "2–3 Vietnamese sentences", "idea": "${IDEA_FIELD}"}`));
}

/** No agreement within the turns: Gemini rules between the two proposals as they last stood. */
export function styleRulingPrompt(o: { job: VideoJob; brief: string; styles: FilmStyle[]; claude: Proposal; gemini: Proposal; guides: string; fixed?: FilmStyle }): string {
  return withSetting(o.job, withLanguage(o.job, `STYLE RULING: ${head(o.job, o.brief, "the art director")}--- Proposal A: Claude, the director who will build the film ---
${proposalText(o.claude, o.styles)}
--- Proposal B: yours ---
${proposalText(o.gemini, o.styles)}
${o.guides ? `--- The library's guide of the style${o.fixed ? "" : "s in question"} (excerpt${o.fixed ? "" : "s"}) ---\n${o.guides}\n` : ""}
After ${STYLE_TURNS} turns each the two of you did not meet, and the decision is now yours alone. Rule as a judge would, not as the author of B: the film is made with exactly one of the two proposals as written — the one with which a viewer on a phone understands this topic best, and that code can really draw.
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
  const pool = o.fixed ? [o.fixed] : styles;
  if (!pool.length) throw new Error("Lemo-Opuscar không còn phong cách nào dùng được.");
  const guideOf = async (slug: string) =>
    SAFE_SLUG.test(slug) ? (await readFile(path.join(o.lib, "styles", slug, "STYLE.md"), "utf8").catch(() => "")).slice(0, GUIDE_CHARS) : "";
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
  let next: "claude" | "gemini" = "gemini";
  while (used[next] < STYLE_TURNS) {
    const other: "claude" | "gemini" = next === "gemini" ? "claude" : "gemini";
    const n = ++used[next];
    ctx.log(`Lượt ${n}/${STYLE_TURNS} của ${NAME[next]}: xét đề xuất của ${NAME[other]}…`);
    const guides = (await Promise.all([...new Set([standing[next].style, standing[other].style])].map(async (slug) => ({ slug, text: await guideOf(slug) })))).filter((x) => x.text).map((x) => `[${x.slug}]\n${x.text}`).join("\n\n");
    const reply = await turn(next, styleAnswerPrompt({ job, brief: o.brief, styles: pool, who: next, mine: standing[next], theirs: standing[other], guides, turnsLeft: STYLE_TURNS - n + 1, fixed: o.fixed }), standing[other]);
    if (reply.agree) {
      const final = standing[other];
      ctx.log(`${NAME[next]} đồng ý với ${NAME[other]} ở lượt ${n}: ${o.fixed ? "hướng hình đã thống nhất" : `phong cách "${nameOf(final.style)}"`}.`);
      return done(final, standing[next], true, Math.max(used.claude, used.gemini));
    }
    // Later turns name no second choices: the ones of the blind turn stand.
    standing[next] = { ...reply, alternates: reply.alternates.length ? reply.alternates : standing[next].alternates };
    next = other;
  }
  ctx.log(`⚠ Sau ${STYLE_TURNS} lượt mỗi bên, Claude và Gemini vẫn chưa cùng ý — Gemini quyết định giữa hai đề xuất cuối…`);
  const guides = (await Promise.all([...new Set([standing.claude.style, standing.gemini.style])].map(async (slug) => ({ slug, text: await guideOf(slug) })))).filter((x) => x.text).map((x) => `[${x.slug}]\n${x.text}`).join("\n\n");
  const prompt = styleRulingPrompt({ job, brief: o.brief, styles: pool, claude: standing.claude, gemini: standing.gemini, guides, fixed: o.fixed });
  let ruling: { choice: "claude" | "gemini"; why: string };
  try {
    ruling = parseRuling(await send("gemini", prompt));
  } catch (err) {
    if (ctx.signal?.aborted || (err as Error).name === "AntigravitySignedOut") throw err;
    ruling = parseRuling(await send("gemini", `${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`));
  }
  const won = ruling.choice;
  const lost = won === "claude" ? "gemini" : "claude";
  ctx.record({ stage: "style", who: "gemini", text: `QUYẾT ĐỊNH: dùng đề xuất của ${NAME[won]}${o.fixed ? "" : ` (${nameOf(standing[won].style)})`}.${ruling.why ? ` ${ruling.why}` : ""}` });
  ctx.log(`Gemini quyết định: dùng đề xuất của ${NAME[won]}${o.fixed ? "" : ` — phong cách "${nameOf(standing[won].style)}"`}. Bạn xem và đổi được ở bước duyệt kịch bản.`);
  return { ...done(standing[won], standing[lost], false, STYLE_TURNS), ruledBy: "gemini" };
}

const NAME: Record<CollabWho, string> = { claude: "Claude", gemini: "Gemini", muse: "Muse" };

const SIZE: Record<VideoFormat, string> = { short: "1080x1920 (vertical)", square: "1080x1080 (square)", long: "1920x1080 (horizontal)" };

/** The scene as the builder gets it: what is said, what is drawn, and the words the drawing has to meet. */
const filmScenes = (script: Script) => script.scenes.map((s, i) => ({ scene: i + 1, narration: s.lines.map((l) => l.text).join(" "), onScreenText: s.onScreenText || undefined, picture: s.visual, showsWhenSaid: s.triggerWord }));

type FilmBrief = { language?: Language; lib: string; style: FilmStyle; project: string; script: Script; format: VideoFormat; seconds: number; idea?: string; /** The owner's notes on earlier versions of this video. */ notes?: string[]; library?: PromptLibrary };

/** Category in the library's style.json whose films are rendered with three.js. */
const STYLE_3D_CATEGORY = "3D & Miniature";

/**
 * Notes for the 3D styles, written against the library's own three.js (r170, not the newer API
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

/** What is wrong with a finished film's measured mix, or undefined when it is within the target. */
export function mixProblem(m: { lufs: number; truePeak: number } | undefined): string | undefined {
  if (!m) return undefined;
  const bits: string[] = [];
  if (Math.abs(m.lufs - MIX_TARGET.lufs) > MIX_TARGET.tolerance) bits.push(`độ ồn tổng ${m.lufs.toFixed(1)} LUFS, mục tiêu ${MIX_TARGET.lufs} ±${MIX_TARGET.tolerance}`);
  if (m.truePeak > MIX_TARGET.maxTruePeak) bits.push(`đỉnh âm ${m.truePeak.toFixed(1)} dBTP, vượt ${MIX_TARGET.maxTruePeak}`);
  return bits.length ? bits.join("; ") : undefined;
}

/**
 * Sound goals for the builder (music, foley, mix), as numbers it can aim at and check with ffmpeg.
 * Gemini reviews the picture and cannot judge the mix, so the pipeline measures the finished film too.
 */
const SOUND_CRAFT = `- Sound craft (the voice is the foreground; everything else serves it):
  · Levels: voice peaks about −12 dB and the whole film lands near −14 LUFS integrated. Music bed sits 18–20 dB under the voice while it speaks; effects 6–12 dB under it, above the music. True peak never above −1.5 dBTP.
  · Ducking: bring the music down 6–12 dB (up to ~20 dB for a dense explanation) over the narration, easing in about 0.3 s before the first word and back out over about 0.6 s after the last. Cut 2–4 kHz on the music so the voice has room.
  · Music: instrumental only, no lyrics, no drops or crescendos that compete with the voice; an even bed that fits the mood of the style. Let it open a little before the voice and tail off at the end.
  · Effects: one short sound per visual event that matters (a whoosh, a pop, a tick as a number lands), placed 10–20 ms before the picture it belongs to, 0.4–0.5 s long at most. Not on every move: when everything makes a sound the sounds mean nothing.
  · After rendering, measure the mix with ffmpeg (the ebur128 filter or loudnorm in print mode) and fix it if it is outside −14 ±2.5 LUFS.
`;

/** Quote paths containing spaces or shell metacharacters so shell commands stay safe. */
const q = (p: string) => (/[\s"'$`\\]/.test(p) ? JSON.stringify(p) : p);

export function styledFilmPrompt(o: FilmBrief): string {
  if (!SAFE_SLUG.test(o.style.slug)) throw new Error(`Invalid style slug: "${o.style.slug}"`);
  const en = langOf(o) === "en";
  const srt = en ? "subtitles_en.srt" : "subtitles_vi.srt";
  const langLine = en
    ? `- Language: English. Every word on screen is natural English in a clean, readable font matching STYLE.md; no Vietnamese or Chinese lines even where STYLE.md shows two languages.`
    : `- Language: Vietnamese. Every word on screen is Vietnamese with full diacritics, in a font that has them (e.g. Be Vietnam Pro, Noto Sans, Noto Serif); no Chinese or English lines even where STYLE.md shows two languages.`;
  return withLanguage(o, `STYLED FILM: Make a finished short film in the "${o.style.name}" style of the Lemo-Opuscar library (${q(o.lib)}) for ${en ? "an English" : "a Vietnamese"} explainer channel. You work alone: the brief below is complete, nobody answers questions — never ask, never wait for a storyboard approval.

Read first: ${q(`${o.lib}/AGENTS.md`)}, ${q(`${o.lib}/DIRECTOR.md`)}, ${q(`${o.lib}/TECHNIQUE.md`)}, ${q(`${o.lib}/core/README.md`)} and ${q(`${o.lib}/styles/${o.style.slug}/STYLE.md`)}. Follow them (treatment, look frames, produce, self-check), except where this brief already answers their questions. Never edit anything inside ${q(o.lib)}; work only in ${q(o.project)} (LIB=${JSON.stringify(o.lib)}).

Brief:
- Story: the approved script below. Keep its scenes and the order of the narration; the picture follows what is said. Facts, numbers and names only from the script; no logos, brands or real people.
${o.idea ? `- Visual direction, settled with the art director before the script was written (the script's pictures were written to it — your treatment starts from it): ${o.idea}\n` : ""}${o.notes?.length ? `- The owner's notes on earlier versions of this video (the script already follows them; do every one that concerns the picture, the sound or the subtitles):\n${o.notes.map((n) => `  · ${n.slice(0, 600)}`).join("\n")}\n` : ""}${langLine}
- Voice: already recorded — ${q(`${o.project}/narration.wav`)} (${o.seconds.toFixed(1)} s). Do not synthesize another voice and do not transcribe it: line and word timings are in ${q(`${o.project}/narration.json`)} (seconds from the start). The film lasts the narration plus about one second.
- Timing: narration.json also lists "scenes" — when each scene's narration starts and ends, and for most a "trigger": the words that name what the scene shows ("showsWhenSaid" below) and the second they are said. Each scene's picture runs over its own stretch, and the thing those words name is on screen — drawn, or arriving — at that second: never before its scene starts, never more than half a second late.
- Motion craft (every scene; the narration is the clock, so none of this moves a trigger):
  · Easing by role: things that appear decelerate into place (ease-out); things that leave accelerate away (ease-in); things that move within the frame ease in and out. Linear only for loops and continuous drift.
  · Duration follows size and distance: a small mark moving a short way takes a fraction of a second; a full-frame move or a heavy object takes more (add about a third when distance or area doubles). Heavy things start slowly and overshoot little; light ones snap and may bounce.
  · A group never appears all at once: start its members 0.05–0.1 s apart, nearest the focus first, and finish the group within about 0.8 s. Anchor it on its trigger: the thing the words name arrives exactly at the trigger second, the rest follow or lead by a few frames, never later than half a second.
  · No element travels more than a third of the frame without an intermediate beat; with three or more elements, at most about a third is in motion at once and the rest hold.
  · Three layers: the hero move the eye follows; supporting motion that reacts to it (a shadow, a label settling 2–3 frames late); quiet ambient drift that never asks for attention.
- Subtitles: burned in, ${en ? "English" : "Vietnamese"}, timed from narration.json, styled as STYLE.md says, never covering the key action; also write ${srt}.
- Frame: ${SIZE[o.format]} — pass --size to every render tool and lay the page out from innerWidth × innerHeight. 24 fps.
- Music and sound: score and foley in the style's sound palette, the voice on top; loudness about −14 LUFS as TECHNIQUE.md says. Only samples the library fetches (record them in CREDITS).
${SOUND_CRAFT}${o.style.category === STYLE_3D_CATEGORY ? THREE_NOTES : ""}- Deliver: ${q(`${o.project}/film.mp4`)}. Before rendering the whole film, look at stills from every scene and fix what does not match STYLE.md or this brief.
${o.library ? `- Ideas: a library of ${o.library.count} prompts for videos Claude wrote as code is at ${q(o.library.file)}; Grep it for motion or explainer ideas when useful (adapt, never copy).\n` : ""}
Script (JSON): ${JSON.stringify({ title: o.script.title, scenes: filmScenes(o.script) })}

Finish with one line: FILM: ${q(`${o.project}/film.mp4`)}`);
}

const BUILD = { tools: "Read,Write,Edit,Bash,Glob,Grep", permitTools: true } as const;
const missing = (film: string) => access(film).then(() => false, () => true);
const filmSandbox = (o: FilmBrief) =>
  claudeWorkSandboxProfile({
    workDir: o.project,
    readDirs: [o.lib, ...(o.library ? [path.dirname(o.library.file)] : [])],
  });

/** Builds the film; returns its path. The project folder stays, so a retry continues from what was built. */
export async function buildStyledFilm(claude: Agent, o: FilmBrief & { model?: string }, signal?: AbortSignal): Promise<string> {
  await claude.send(styledFilmPrompt(o), { title: `${o.script.title} · ${o.style.name}` }, { cwd: o.project, ...BUILD, sandboxProfile: filmSandbox(o), maxTurns: 400, timeoutSec: 3 * 3600, model: o.model, signal });
  const film = path.join(o.project, "film.mp4");
  if (await missing(film)) throw new Error("Claude chưa dựng ra film.mp4 — xem nhật ký, chạy lại để làm tiếp từ thư mục dự án.");
  return film;
}

// ---------------- a second pair of eyes on the build ----------------

/** One frame of the built film, with what the viewer hears while it shows. */
export interface FilmFrame {
  file: string;
  scene: number; // 1-based
  at: number;
  /** The caption on screen at that second. */
  said: string;
  /** Set on the frame taken just after the scene's trigger words: what they name must be visible. */
  trigger?: string;
  picture: string;
}

export interface FilmIssue {
  scene: number;
  at: number;
  problem: string;
  fix: string;
}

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
      const hi = Math.max(sc.start, sc.end - 0.1);
      const lo = Math.max(sc.start, sc.triggerAt);
      first = Math.min(hi, Math.max(lo, sc.triggerAt + 0.6));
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

export function filmReviewPrompt(o: { language?: Language; title: string; style: FilmStyle; format: VideoFormat; idea?: string; frames: FilmFrame[]; /** Earlier rounds: what was reported and what the builder answered. */ earlier?: { issues: FilmIssue[]; answer: string }[] }): string {
  const en = langOf(o) === "en";
  return withLanguage(o, `FILM REVIEW: You are the second pair of eyes on a finished ${en ? "English" : "Vietnamese"} explainer film (${SIZE[o.format]}, title "${o.title}"). It was drawn entirely in code, in the "${o.style.name}" style (${o.style.line || o.style.category}), by one builder who has only checked its own work. Open every image file listed below (they are in your current folder) and look at each before you answer.
${o.idea ? `Agreed visual direction: ${o.idea}\n` : ""}
${o.frames
  .map((f) => `${path.basename(f.file)} — scene ${f.scene}, ${f.at.toFixed(1)} s\n  heard and subtitled now: "${f.said}"\n  the scene should show: ${f.picture}${f.trigger ? `\n  the words "${f.trigger}" have just been said: what they name must be visible in this frame` : ""}`)
  .join("\n")}

Report only what a viewer on a phone would see as a mistake:
${en ? "- English on screen that is wrong: a misspelt word, boxes or question marks in place of letters, a line in another language, a subtitle that says something else than what is heard." : "- Vietnamese on screen that is wrong: a missing or misplaced diacritic, a misspelt word, boxes or question marks in place of letters, a line in another language, a subtitle that says something else than what is heard."}
- Text cut off by the frame, running over other text or over the drawing, or too small to read on a phone.
- A subtitle that covers the thing the scene is about, or no subtitle at all while the narration runs.
- A picture that does not show what the narration says — and, on a frame marked with trigger words, the thing they name not on screen yet.
- A frame that is empty, broken or plainly unfinished, or drawn in another look than the rest.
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
}

/**
 * The same review as filmReviewPrompt, for a reviewer who watches the whole film as a video
 * (with its sound) instead of looking at single frames: same mistakes, same "the style is deliberate".
 */
export function filmWatchPrompt(o: { language?: Language; title: string; style: FilmStyle; format: VideoFormat; idea?: string; seconds: number; scenes: WatchScene[]; earlier?: { issues: FilmIssue[]; answer: string }[] }): string {
  const en = langOf(o) === "en";
  return withLanguage(o, `FILM REVIEW: You are the second pair of eyes on a finished ${en ? "English" : "Vietnamese"} explainer film (${SIZE[o.format]}, ${o.seconds.toFixed(0)} seconds, title "${o.title}"), attached as a video. It was drawn entirely in code, in the "${o.style.name}" style (${o.style.line || o.style.category}), by one builder who has only checked its own work. Watch the whole video from start to end, with its sound, before you answer.
${o.idea ? `Agreed visual direction: ${o.idea}\n` : ""}
The scenes, in seconds from the start of the video:
${o.scenes
  .map((sc) => `scene ${sc.scene} (${sc.start.toFixed(1)}–${sc.end.toFixed(1)} s)\n  heard and subtitled: "${sc.said}"\n  should show: ${sc.picture}${sc.trigger ? `\n  the words "${sc.trigger.words}" are said at ${sc.trigger.at.toFixed(1)} s: what they name must be on screen by then` : ""}`)
  .join("\n")}

Report only what a viewer on a phone would see as a mistake:
${en ? "- English on screen that is wrong: a misspelt word, boxes or question marks in place of letters, a line in another language, a subtitle that says something else than what is heard." : "- Vietnamese on screen that is wrong: a missing or misplaced diacritic, a misspelt word, boxes or question marks in place of letters, a line in another language, a subtitle that says something else than what is heard."}
- Text cut off by the frame, running over other text or over the drawing, or too small to read on a phone.
- A subtitle that covers the thing the scene is about, or no subtitle at all while the narration runs.
- A picture that does not show what the narration says — and, at a trigger second, the thing the words name not on screen yet.
- A moment that is empty, broken or plainly unfinished, or drawn in another look than the rest.
The style is deliberate: its palette, texture, simplification and sparse frames are not mistakes. When a moment is fine, leave it out.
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

export function filmFixPrompt(o: FilmBrief & { issues: FilmIssue[]; /** Your closing notes of the earlier fix rounds. */ earlier?: string[] }): string {
  const en = langOf(o) === "en";
  const srt = en ? "subtitles_en.srt" : "subtitles_vi.srt";
  return withLanguage(o, `STYLED FILM FIX: You built the film ${q(`${o.project}/film.mp4`)} in the "${o.style.name}" style of the Lemo-Opuscar library (${q(o.lib)}); its sources are in ${q(o.project)}, where you are. A second reviewer looked at frames of it and found the problems below. You work alone: never ask.

${o.issues.map((x, k) => `${k + 1}. Scene ${x.scene}, at ${x.at.toFixed(1)} s — ${x.problem}${x.fix ? ` → ${x.fix}` : ""}`).join("\n")}

For each: grab that frame of film.mp4 and look at it yourself first. The reviewer saw single frames, so a note can be wrong (a drawing caught mid-animation, a subtitle between two lines): fix what is really there, leave what is not, and where one note points at a cause that affects other scenes (a font ${en ? "with missing glyphs" : "without Vietnamese diacritics"}, a subtitle band over the action), fix it everywhere.
${o.earlier?.length ? `What you answered in the earlier round${o.earlier.length > 1 ? "s" : ""} (a fix made then stays made; a note you declined then and that is back needs a second look):\n${o.earlier.map((a, k) => `Round ${k + 1}: ${a.slice(-1200)}`).join("\n")}\n` : ""}Keep everything else as it is: the narration (${q(`${o.project}/narration.wav`)} and narration.json are not yours to change), the style, the scenes that have no note, ${SIZE[o.format]}, 24 fps, the loudness. Never edit anything inside ${q(o.lib)}.
Render the film again to ${q(`${o.project}/film.mp4`)}, look at the frames you fixed, and update ${srt} if a subtitle changed.

Finish with one line per note — "1. Đã sửa — …" or "1. Không sửa — …" (why) — then: FILM: ${q(`${o.project}/film.mp4`)}`);
}

/** Claude continues in the project folder and fixes what the reviewer found; returns its closing notes. */
export async function fixStyledFilm(claude: Agent, o: FilmBrief & { issues: FilmIssue[]; earlier?: string[]; model?: string }, signal?: AbortSignal): Promise<string> {
  const res = await claude.send(filmFixPrompt(o), { title: `${o.script.title} · sửa theo góp ý` }, { cwd: o.project, ...BUILD, sandboxProfile: filmSandbox(o), maxTurns: 150, timeoutSec: 3600, model: o.model, signal });
  if (await missing(path.join(o.project, "film.mp4"))) throw new Error("Sau khi sửa không còn film.mp4 — xem nhật ký, chạy lại để làm tiếp từ thư mục dự án.");
  return res.content.trim();
}
