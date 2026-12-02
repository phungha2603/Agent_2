import { briefControls } from "./brief.js";
import type { Character, Scene, SceneKind, Script, Series, VideoDuration, VideoFormat, VideoJob } from "./types.js";

export const HOOK_WORDS = 14;

/** The first seconds decide whether a viewer stays. */
export const HOOK_RULE = `- Scene 1, first line: the viewer decides within about 3 seconds, so it is short (around ${HOOK_WORDS} words or fewer) and gives a reason to stay. Choose the opening this topic calls for — a counter-intuitive question, a surprising number, a misconception the viewer holds, a moment dropped into mid-action, what the viewer stands to lose or gain, a plain bold statement — rather than the same kind every time. Never a greeting, never an announcement of the topic.`;

/** The last seconds decide whether a viewer watches again or follows. */
export const ENDING_RULE = `- Ending: the last line is the one the viewer leaves with — short and easy to remember. Most often it closes the loop (answers the opening question or turns the opening misconception around); a single image, a consequence or a question worth thinking about can do it too, when the opening has been answered before it. Tips, cautions and safety notes come before it, never as the last line. No call to like or subscribe.`;

/** Written to be heard: what makes narration sound like a person talking, not a text being read. */
export const SPOKEN_RULES = `- Write to be heard, not read: a listener cannot go back, so each sentence fits in one breath and carries one idea — usually up to about 15 words; a longer one stays when it still sounds natural aloud. Mix short and longer sentences the way a person talks. Talk to the viewer as "bạn", and say numbers the way people say them.
- A new idea lands through something the viewer already knows: most often a concrete everyday example before the definition; a term the audience already uses can simply be said.
- Every line gives the viewer something — a fact, a picture, a feeling. Lines that only announce or pad are where people leave ("Trong video này", "Như chúng ta đã biết", "Hãy cùng tìm hiểu", "vô cùng/cực kỳ quan trọng", "đóng vai trò quan trọng", "có thể nói rằng"), and so are greetings and calls to like and subscribe.
- Do not make the viewer wait: no long stretch without something new — a fact, a question to the viewer, a contrast, a picture of another kind. How often depends on the material; a moment that has to land may take its time.
${ENDING_RULE}`;

/** The voice is synthesised: it breathes only where the punctuation says, and runs a list together. */
export const BREATH_RULE = `- Punctuate for a synthetic voice: a comma or full stop wherever a person would take a breath — no stretch of more than ~12 words without one. A synthetic voice runs a list together: keep a list of three or more things to short items with a comma after each, and give an item its own sentence when it is long or is the point. Do not chop everything into fragments either — a row of three-word sentences sounds as machine-made as one long one; mix short and longer sentences the way a person talks. Where two words next to each other could be heard as one phrase ("Xe tay ga phanh động cơ yếu hơn" sounds like "ga phanh"), add a comma or reword ("Xe tay ga thì phanh động cơ yếu hơn").`;
const NO_PAUSE_WORDS = 14;
const LIST_COMMAS = 3;

/** One picture carries a whole scene, so a scene that talks about two things shows the wrong one for half of it. */
export const ONE_SUBJECT_RULE = `- One subject per scene: a scene has one picture, so all its lines are about the same concrete thing (one vehicle, one part, one place). When the narration moves to another thing — from a scooter to an automatic car, from the brake lever to the brake disc — that starts a new scene with its own "visual". The "visual" shows exactly the thing that scene's lines name, never the thing from the scene before.`;
/** Explainers only (a series has no scene kinds): the one scene that may hold two things. */
export const COMPARE_EXCEPTION = ` The exception is a scene of kind "compare" or "process": its lines may set two things against each other, because its picture is a diagram or one real frame that holds both (two scooters parked side by side).`;
export const ONE_SUBJECT_VI = `mỗi cảnh chỉ nói về một vật cụ thể (một loại xe, một bộ phận, một nơi) và "visual" vẽ đúng vật đó — lời chuyển sang vật khác (từ xe tay ga sang ô tô số tự động) thì phải tách thành cảnh mới có hình riêng`;
export const COMPARE_EXCEPTION_VI = `; riêng cảnh loại "compare" hoặc "process" được nói về hai vật, vì hình của nó là sơ đồ hoặc một khung có cả hai`;

const LONG_SENTENCE = 22;
export const CLICHES = [
  "trong video này",
  "trong video hôm nay",
  "như chúng ta đã biết",
  "như các bạn đã biết",
  "hãy cùng tìm hiểu",
  "cùng tìm hiểu nhé",
  "hãy cùng khám phá",
  "vô cùng quan trọng",
  "cực kỳ quan trọng",
  "đóng vai trò quan trọng",
  "có thể nói rằng",
  "nói một cách đơn giản",
  "không phải ai cũng biết",
  "thật thú vị phải không",
  "đừng quên like",
  "đăng ký kênh",
  "chào mừng các bạn",
];
const GREETING = /(xin chào|chào (các )?bạn|chào mừng|^hello|hôm nay (chúng ta|mình|tôi) sẽ|trong video (này|hôm nay))/i;
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

export interface ScriptIssue {
  scene: number;
  text: string;
}

/** What a script still does wrong against the hook and spoken-language rules, found by code (explainers). */
export function scriptLint(script: Script, target?: { format: VideoFormat; duration?: VideoDuration }): ScriptIssue[] {
  const issues: ScriptIssue[] = [];
  if (target) {
    const [lo, hi] = WORDS[durationOf(target)];
    const n = script.scenes.reduce((sum, sc) => sum + sc.lines.reduce((m, l) => m + words(l.text), 0), 0);
    // A little slack: the writer cannot count exactly, and a few words is a second or two.
    if (n < lo * 0.95 || n > hi * 1.05) issues.push({ scene: 0, text: `Kịch bản ${n} từ, mục tiêu ${lo}–${hi} từ (khoảng ${Math.round(n / 3.4)} giây so với ${Math.round(lo / 3.4)}–${Math.round(hi / 3.4)} giây).` });
  }
  const first = script.scenes[0]?.lines[0]?.text ?? "";
  if (words(first) > HOOK_WORDS) issues.push({ scene: 1, text: `Câu mở đầu dài ${words(first)} từ (nên ≤ ${HOOK_WORDS}, khoảng 3 giây).` });
  if (GREETING.test(script.scenes[0]?.lines.map((l) => l.text).join(" ") ?? "")) issues.push({ scene: 1, text: "Cảnh 1 chào hỏi hoặc giới thiệu chủ đề thay vì vào thẳng điểm chạm." });
  for (const [i, sc] of script.scenes.entries()) {
    const text = sc.lines.map((l) => l.text).join(" ");
    const lower = text.toLowerCase();
    for (const c of CLICHES) if (lower.includes(c)) issues.push({ scene: i + 1, text: `Cụm sáo rỗng: "${c}".` });
    for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
      if (words(sentence) > LONG_SENTENCE) issues.push({ scene: i + 1, text: `Câu dài ${words(sentence)} từ, khó nghe: "${sentence.slice(0, 60)}…"` });
      // Vietnamese words are single syllables: a dozen in one breath is natural, more reads as a rush.
      const run = sentence.split(/[,;:–—]/).find((part) => words(part) >= NO_PAUSE_WORDS);
      if (run) issues.push({ scene: i + 1, text: `${words(run)} từ liền không có dấu câu, giọng đọc sẽ dồn: "${run.trim().slice(0, 60)}…" — thêm dấu phẩy ở chỗ lấy hơi hoặc tách câu.` });
      if ((sentence.match(/,/g) ?? []).length >= LIST_COMMAS) issues.push({ scene: i + 1, text: `Câu liệt kê nhiều vế, giọng máy dễ đọc dồn: "${sentence.slice(0, 60)}…" — giữ nếu mỗi vế ngắn; vế nào dài thì cho thành câu riêng.` });
    }
  }
  return issues;
}

/** Rough timing of the narration, for the retention editor: VieNeu reads ~4.5 syllables (words) a second. */
export function sceneTiming(script: Script): { scene: number; start: number; end: number }[] {
  let t = 0;
  return script.scenes.map((sc, i) => {
    const sec = sc.lines.reduce((n, l) => n + words(l.text) / 4.5 + 0.3, 0.45);
    const out = { scene: i + 1, start: Math.round(t * 10) / 10, end: Math.round((t + sec) * 10) / 10 };
    t += sec;
    return out;
  });
}

/** Claude as a scrolling viewer: where would people leave, and the script fixed there (plus what the checker found). */
export function polishPrompt(job: VideoJob, script: Script, brief: string, issues: ScriptIssue[], reviewerNotes?: string): string {
  return `SCRIPT POLISH: You are the retention editor of a Vietnamese explainer channel. Read the script below as a viewer scrolling Shorts, Reels or YouTube: at every moment they decide whether to stay.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${briefControls(job, "script")}${job.feedback.length ? `--- Owner's requests (they must stay done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n` : ""}--- Research brief (the only source of facts) ---
${brief}
--- Script (JSON) ---
${JSON.stringify(script)}
--- Estimated timing ---
${sceneTiming(script).map((t) => `Scene ${t.scene}: ${t.start}–${t.end} s`).join("\n")}
${issues.length ? `--- What a word-counting checker flagged (it cannot hear: fix what really hurts when read aloud, leave a flagged line that already sounds natural) ---\n${issues.map((x) => `- ${x.scene ? `Scene ${x.scene}` : "Whole script"}: ${x.text}`).join("\n")}\n` : ""}${reviewerNotes ? `--- The final reviewer's notes, not yet done (every numbered required change must be done first; where a fix is given word for word, use it unless it breaks a rule below; anything under "GỢI Ý" is a suggestion to take or leave) ---\n${reviewerNotes.slice(0, 6000)}\n` : ""}
Tasks:
1. Read it through as that viewer and mark only the places where you would really leave: a slow setup, a line that only repeats, an idea explained before anything concrete, a long stretch with nothing new. The rules below are goals, not a checklist: a line that breaks a rule of thumb and still holds the viewer stays as it is.
2. Fix those places in the script itself (tighten or cut lines, bring the most surprising fact earlier, add a concrete everyday example, break a sentence that is hard to follow aloud) and leave the rest word for word. A script that already holds needs no change: answer it unchanged and say so in NOTES.
3. Keep every fact as the brief has it: no new claims, numbers or names. Keep the length within ±10 %, the scene order, the "music" line as it is, and each scene's "kind" and "visual" unless you merge or remove that scene.
Rules:
${HOOK_RULE}
${SPOKEN_RULES}
${BREATH_RULE}
${ONE_SUBJECT_RULE}${script.scenes.some((s) => s.kind) ? COMPARE_EXCEPTION : ""} (Splitting a scene for this is allowed.)

Answer in two parts:
NOTES: up to 6 Vietnamese bullet points — where viewers would leave and what you changed${reviewerNotes ? ", and one line per reviewer change saying it is done" : ""}.
Then exactly one \`\`\`json block: the full revised script in the same JSON shape.`;
}

export function parsePolish(text: string, speakers?: string[]): { notes: string; script: Script } {
  const at = text.search(/\`\`\`/);
  const notes = (at === -1 ? "" : text.slice(0, at)).replace(/^\s*NOTES:\s*/i, "").trim();
  return { notes, script: parseScript(text, speakers) };
}

export const SCENE_KINDS: Record<SceneKind, string> = {
  concept: "Minh hoạ khái niệm",
  compare: "So sánh / đối chiếu",
  process: "Sơ đồ / quy trình",
  example: "Ví dụ thực tế",
  motion: "Chuyển động thực tế",
};

/**
 * Prompts and parsing for the writing stages. Gemini researches (explainer)
 * or outlines the episode (series); Claude writes the final script as JSON.
 * Every prompt pushes toward what YouTube's and Meta's monetization rules
 * reward: one clear original angle per video, no mass-produced template text.
 */

const FRAME: Record<VideoFormat, string> = { short: "vertical 9:16", long: "horizontal 16:9", square: "square 1:1" };

/**
 * Spoken words per target length, measured on VieNeu with the slower key
 * lines and the beats after questions: ~3.4 words a second all in (224 words
 * made 65.3 s; 176 made 47.9 s before those pauses). Outside the range a
 * "60 s" video comes out short or runs past a minute.
 */
export const WORDS: Record<VideoDuration, [number, number]> = { "30s": [85, 100], "60s": [180, 200], "3-5m": [620, 1000], "6-8m": [1250, 1600] };

const SPAN: Record<VideoDuration, string> = {
  "30s": `about 30 seconds: ${WORDS["30s"].join("–")} spoken words in total, 3–6 scenes`,
  "60s": `about 60 seconds: ${WORDS["60s"].join("–")} spoken words in total, 6–12 scenes`,
  "3-5m": `3–5 minutes: ${WORDS["3-5m"].join("–")} spoken words in total, 25–45 scenes`,
  "6-8m": `6–8 minutes: ${WORDS["6-8m"].join("–")} spoken words in total, 45–70 scenes`,
};

/** Jobs from before the frame and the length were split: short meant a minute, long 6–8 minutes. */
export const durationOf = (j: { format: VideoFormat; duration?: VideoDuration }): VideoDuration => j.duration ?? (j.format === "long" ? "6-8m" : "60s");

export const lengthOf = (j: { format: VideoFormat; duration?: VideoDuration }) => `${FRAME[j.format]} video, ${SPAN[durationOf(j)]}`;

/** Scenes a script of this length usually has, before it is written. */
export const SCENES_GUESS: Record<VideoDuration, number> = { "30s": 5, "60s": 10, "3-5m": 34, "6-8m": 56 };

const SAFETY = [
  "Original work only: no copied text, no existing films' plots or characters, no real people's likeness or names as characters, no brand logos.",
  "No graphic violence, gore, sexual content, or shock tactics meant to upset viewers.",
  "No medical, financial or legal advice presented as fact for the viewer to act on.",
].join("\n- ");

export function bibleText(s: Series): string {
  return [
    `Title: ${s.title}`,
    `Genre: ${s.genre}`,
    `Premise: ${s.premise}`,
    `Visual style: ${s.style}`,
    `Characters:\n${s.characters.map((c) => `- ${c.name}: ${c.look}. Personality: ${c.personality}`).join("\n")}`,
  ].join("\n");
}

export function researchPrompt(job: VideoJob): string {
  return `RESEARCH: You are the research desk of a Vietnamese-language channel (YouTube + Facebook) that explains knowledge.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${job.notes ? `Notes from the channel owner: ${job.notes}\n` : ""}${briefControls(job, "research")}
Write a research brief in Vietnamese, plain text, no preamble:
1. The angle: the one question this video answers and why a viewer would care (a concrete everyday hook, not clickbait).
2. 6–12 key facts. For each: how certain it is and what kind of source supports it. Mark anything disputed or uncertain. Never invent numbers, dates or quotes.
3. Common misconceptions worth correcting.
4. One simple analogy or example that makes the core idea click.
5. What NOT to say: claims that would be misleading or unsafe.`;
}

export function outlinePrompt(job: VideoJob, series: Series, previous: { episode: number; summary: string }[]): string {
  return `OUTLINE: You are the writers' room of an original Vietnamese AI-animated series.
--- Series bible ---
${bibleText(series)}
--- Previous episodes ---
${previous.length ? previous.map((p) => `Episode ${p.episode}: ${p.summary}`).join("\n") : "(none — this is episode 1)"}
--- This episode ---
Episode ${job.episode}. ${job.topic ? `The owner's idea for it: ${job.topic}` : "Continue the story naturally from the previous episode."}
Format: ${lengthOf(job)}
${job.notes ? `Notes from the owner: ${job.notes}\n` : ""}
Write the outline in Vietnamese, plain text, no preamble: a one-line logline; 4–8 beats (who is in each, what changes); the emotional turn; the hook that makes viewers want the next episode.
Keep every character consistent with the bible and with what already happened.
- ${SAFETY}`;
}

export function scriptPrompt(opts: {
  job: VideoJob;
  series?: Series;
  brief: string;
  previousScript?: Script;
  /** Extra section before the rules (the collab engine's reviewers' notes). */
  extra?: string;
}): string {
  const { job, series, brief } = opts;
  const speakers = series ? `"narrator" or exactly one of: ${series.characters.map((c) => JSON.stringify(c.name)).join(", ")}` : `always "narrator"`;
  const visual = series
    ? `an English image prompt for this scene's single frame: setting, which characters (by name), their pose and expression, camera angle, lighting. Do not describe the characters' looks or the art style — those are added automatically.`
    : `an English note (20–40 words) of what this scene's single picture shows: the subject and what it is doing, where, and the hour when the narration implies one. Only the content, something one real photograph can hold, with no readable text in it — the photographic look is the art director's job later.`;
  // Explainers label each scene by what its picture does: compare/process scenes can become HyperFrames diagrams.
  const kinds = series
    ? ""
    : `\n- kind: what the scene's picture does — "concept" (illustrate an idea), "compare" (two or more things side by side), "process" (a diagram, cause → effect, or steps), "example" (a real-world case or object), "motion" (something that must be seen moving to be understood). Use compare/process wherever the narration compares or lists steps.`;
  const revision = opts.previousScript
    ? `\n--- Your previous draft (rewrite it; keep what works) ---\n${JSON.stringify(opts.previousScript)}\n--- Owner's revision requests (every one must be done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n`
    : job.feedback.length
      ? `\n--- Owner's requests (every one must be done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n`
      : "";
  return `VIDEO SCRIPT: Write the final script of one ${series ? `episode (episode ${job.episode}) of an original series` : "explainer video"} for a Vietnamese channel on YouTube and Facebook.
${series ? `--- Series bible ---\n${bibleText(series)}\n` : ""}--- ${series ? "Episode outline" : "Research brief"} ---
${brief}
${job.notes ? `--- Notes from the owner ---\n${job.notes}\n` : ""}${series ? "" : briefControls(job, "script")}${revision}${opts.extra ? `\n${opts.extra}\n` : ""}
Rules:
- Length: ${lengthOf(job)}.
- Every spoken line, title, description, tags, thumbnailText, onScreenText and summary in natural spoken Vietnamese. Only "visual" is in English.
${series ? '- The first scene opens on the concrete question or conflict within 3 seconds — no greeting, no "xin chào các bạn".' : `${HOOK_RULE}\n${SPOKEN_RULES}`}
- speaker: ${speakers}.${series ? "" : " Every claim must come from the research brief; say plainly when something is uncertain."}
${BREATH_RULE}
${ONE_SUBJECT_RULE}${series ? "" : COMPARE_EXCEPTION}
- Each scene: 1–4 lines and one picture. visual: ${visual}${kinds}
- onScreenText: a small one-line card at the top of the frame, at most 5 words (~28 characters) — a number with its unit or a short key phrase (e.g. "3 nguyên lý chính", "Chênh lệch 40%"), never a repeat of the whole line. Optional: "" on most scenes. A card on every scene looks like a template; give one only where seeing it written helps — a number, a term to remember, the main takeaway.
- title: at most 70 characters, honest — it must not promise what the video does not deliver.
- description: 2–4 sentences, then 3–5 hashtags on the last line.
- tags: 5–12 short tags. thumbnailText: at most 5 words, different from the title.
${series ? '- summary: 2–4 sentences of what happened in this episode, for continuity.\n' : `- music, in English: the mood and 2–3 instruments of an instrumental background bed, at most 20 words (e.g. "curious and light, soft piano, pizzicato strings, gentle pulse"). ${job.musicMood ? `The owner wants this music: "${job.musicMood}" — write exactly that, in English, adding only instruments if none are named.` : "Fit it to the topic and the audience."}\n`}- ${SAFETY}

Answer with exactly one \`\`\`json block and nothing else:
{"title": "...", "description": "...", "tags": ["..."], "thumbnailText": "...",${series ? ' "summary": "...",' : ' "music": "...",'} "scenes": [{"lines": [{"speaker": "narrator", "text": "..."}],${series ? "" : ' "kind": "concept",'} "visual": "...", "onScreenText": "..."}]}`;
}

export function biblePrompt(input: { premise: string; genre: string; style?: string; voices: string[] }): string {
  return `SERIES BIBLE: Create the bible of an original Vietnamese AI-animated series.
Premise from the owner: ${input.premise}
Genre: ${input.genre}
${input.style ? `Visual style wanted: ${input.style}\n` : ""}Available voices (name — gender): ${input.voices.join("; ")}

Rules:
- 2–5 main characters with Vietnamese names. "look" in English, precise and stable enough to draw the same person in every episode: age, face, hair, build, signature clothes and colours.
- personality in Vietnamese, one sentence. voice: one name from the list that fits the character's gender and age; give different characters different voices where possible.
- style in English: one art style for every frame (e.g. "2D anime, soft cel shading, warm muted palette"). Pick a style a still-image model draws consistently.
- title in Vietnamese, at most 40 characters.
- ${SAFETY}

Answer with exactly one \`\`\`json block:
{"title": "...", "style": "...", "narratorVoice": "...", "characters": [{"name": "...", "look": "...", "personality": "...", "voice": "..."}]}`;
}

/** The JSON object in a model's reply: a ```json fence if present, otherwise the outermost braces. */
export function extractJson(text: string): unknown {
  const fence = text.match(/```(?:json)?\s*\n([\s\S]*?)```/);
  const raw = fence ? fence[1] : text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  if (!raw.trim()) throw new Error("the reply has no JSON");
  return JSON.parse(raw);
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Validates and normalises a script; throws with a message the model can act on. */
export function parseScript(text: string, speakers?: string[]): Script {
  const o = extractJson(text) as any;
  const title = s(o?.title);
  if (!title) throw new Error('"title" is missing');
  if (!Array.isArray(o?.scenes) || !o.scenes.length) throw new Error('"scenes" must be a non-empty array');
  const allowed = speakers ? new Set(["narrator", ...speakers]) : undefined;
  const scenes: Scene[] = o.scenes.map((sc: any, i: number) => {
    const lines = (Array.isArray(sc?.lines) ? sc.lines : [])
      .map((l: any) => ({ speaker: s(l?.speaker) || "narrator", text: s(l?.text) }))
      .filter((l: { text: string }) => l.text);
    if (!lines.length) throw new Error(`scene ${i + 1} has no spoken lines`);
    for (const l of lines) {
      if (allowed && !allowed.has(l.speaker)) throw new Error(`scene ${i + 1}: unknown speaker "${l.speaker}" — use "narrator" or a character name from the bible`);
    }
    const visual = s(sc?.visual);
    if (!visual) throw new Error(`scene ${i + 1} has no "visual"`);
    const kind = typeof sc?.kind === "string" && sc.kind in SCENE_KINDS ? (sc.kind as SceneKind) : undefined;
    return { lines, visual, onScreenText: s(sc?.onScreenText) || undefined, kind };
  });
  return {
    title: title.slice(0, 100), // YouTube's limit
    description: s(o.description).slice(0, 4900),
    tags: (Array.isArray(o.tags) ? o.tags : []).map(s).filter(Boolean).slice(0, 15),
    thumbnailText: s(o.thumbnailText) || title.slice(0, 30),
    summary: s(o.summary) || undefined,
    music: s(o.music).slice(0, 200) || undefined,
    scenes,
  };
}

export function parseBible(text: string): Pick<Series, "title" | "style" | "narratorVoice" | "characters"> {
  const o = extractJson(text) as any;
  const characters: Character[] = (Array.isArray(o?.characters) ? o.characters : [])
    .map((c: any) => ({ name: s(c?.name), look: s(c?.look), personality: s(c?.personality), voice: s(c?.voice) || undefined }))
    .filter((c: Character) => c.name && c.look);
  if (!characters.length) throw new Error("the bible has no characters with a name and a look");
  return { title: s(o.title), style: s(o.style), narratorVoice: s(o.narratorVoice) || undefined, characters };
}

export function spokenWords(script: Script): number {
  return script.scenes.reduce((n, sc) => n + sc.lines.reduce((m, l) => m + l.text.split(/\s+/).filter(Boolean).length, 0), 0);
}

/** Deterministic stand-ins for the mock providers, so the whole flow runs without any key. */
export const mockWriter = {
  research: (job: VideoJob) => `(mock) Góc nhìn: vì sao "${job.topic}" quan trọng.\n- Dữ kiện 1\n- Dữ kiện 2`,
  outline: (job: VideoJob) => `(mock) Tập ${job.episode}: nhân vật chính gặp một bí ẩn mới.`,
  script: (job: VideoJob, series?: Series): Script => {
    const who = series?.characters[0]?.name ?? "narrator";
    return {
      title: series ? `${series.title} — Tập ${job.episode}` : `Giải thích nhanh: ${job.topic}`.slice(0, 70),
      description: `Video thử nghiệm (mock) về ${job.topic || "câu chuyện"}.\n#thunghiem`,
      tags: ["thử nghiệm", "mock"],
      thumbnailText: "Bản thử",
      summary: series ? "Nhân vật chính tìm thấy manh mối đầu tiên." : undefined,
      scenes: [
        { lines: [{ speaker: "narrator", text: `Bạn có biết điều gì đứng sau ${job.topic || "câu chuyện này"} không?` }], visual: "a curious person looking at the night sky", onScreenText: "Câu hỏi", ...(series ? {} : { kind: "concept" as const }) },
        {
          lines: [{ speaker: who, text: "Đây là cảnh thứ hai, dùng để kiểm tra giọng đọc và phụ đề." }],
          visual: "a quiet library with warm light",
          ...(series ? {} : { kind: "compare" as const, onScreenText: "Nhanh hơn 60%" }),
        },
        { lines: [{ speaker: "narrator", text: "Và đây là cảnh cuối cùng của bản thử." }], visual: "sunrise over a city", ...(series ? {} : { kind: "example" as const }) },
      ],
    };
  },
  bible: (premise: string): Pick<Series, "title" | "style" | "narratorVoice" | "characters"> => ({
    title: "Phim thử nghiệm",
    style: "2D anime, soft cel shading, warm muted palette",
    characters: [
      { name: "Minh", look: "17-year-old boy, short black hair, round glasses, navy hoodie", personality: `Tò mò, liên quan tới: ${premise.slice(0, 60)}` },
      { name: "Lan", look: "17-year-old girl, long black ponytail, white shirt, red scarf", personality: "Bình tĩnh, giỏi suy luận" },
    ],
  }),
};
