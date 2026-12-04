import type { Callout, ClipFlag, Mark, SceneAsset, Shot, VideoFormat } from "./types.js";

/**
 * Cutting a scene into shots. An AI clip held for 10 s floats and warps;
 * a still pushed in slowly for a whole scene reads as a slideshow. Short
 * shots — 2.5–4.5 s on vertical/square, 3–6 s on horizontal — alternating a
 * window of a clip at natural speed with wide, medium and close crops of
 * the picture read as edited footage. Cuts land where the voice pauses
 * (a new phrase), so picture and speech change together.
 */

export const SHOT_SEC: Record<VideoFormat, [number, number]> = { short: [2.5, 4.5], square: [2.5, 4.5], long: [3, 6] };
/** How far a cut may move to land on a pause in the voice. */
const SNAP_SEC = 0.6;
const MIN_SHOT = 1.8;
const RATE: [number, number] = [0.9, 1.15];
/** A shot marked "hold": a clip window with one continuous action, kept whole and allowed a gentle slow-down. */
export const HOLD_SEC = 7;
const HOLD_RATE = 0.7;
/** How many held shots a video may have: more and the rhythm stalls. */
export const MAX_HOLDS = 2;
const ZOOM: [number, number] = [1, 1.6];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

type ClipInfo = { sec: number; bad?: ClipFlag[] };

const MARK_KINDS = ["ring", "arrow", "loupe"] as const;
/** How long a mark must be on screen to be read, and how much of the frame the marked thing may fill. */
const MARK_SEC = 1.4;
const MARK_FILL = 55;
const LOUPE_ZOOM = 1.15;

/** A mark as the plan wrote it or as it was stored: only what can be drawn is kept. */
export function markOf(m: any): Mark | undefined {
  if (!m || typeof m !== "object" || typeof m.what !== "string" || !m.what.trim()) return undefined;
  const label = typeof m.label === "string" ? m.label.trim().split(/\s+/).slice(0, 4).join(" ").slice(0, 26) : "";
  const say = typeof m.say === "string" ? m.say.trim().slice(0, 80) : "";
  const b = m.box;
  const box =
    b && [b.x, b.y, b.w, b.h].every((v) => typeof v === "number" && Number.isFinite(v)) && b.w > 0 && b.h > 0
      ? { x: round(clamp(b.x, 0, 100)), y: round(clamp(b.y, 0, 100)), w: round(clamp(b.w, 1, 100)), h: round(clamp(b.h, 1, 100)) }
      : undefined;
  return {
    what: m.what.trim().slice(0, 80),
    kind: MARK_KINDS.includes(m.kind) ? m.kind : "ring",
    ...(label ? { label } : {}),
    ...(say ? { say } : {}),
    ...(typeof m.at === "number" && m.at >= 0 ? { at: round(m.at) } : {}),
    ...(box ? { box } : {}),
  };
}

/**
 * A marked shot is framed on the thing it marks: the crop scales around the
 * thing's centre, so the thing stays where the picture has it at any zoom,
 * and the zoom stops where the thing would crowd the frame (a magnifier is
 * shown over a wide frame, so the viewer sees where the detail sits).
 */
function frameMark(s: Shot): void {
  const box = s.mark?.box;
  if (!box) return;
  s.focus = { x: Math.round(clamp(box.x + box.w / 2, 0, 100)), y: Math.round(clamp(box.y + box.h / 2, 0, 100)) };
  const most = s.mark!.kind === "loupe" ? LOUPE_ZOOM : clamp(MARK_FILL / Math.max(box.w, box.h), ZOOM[0], ZOOM[1]);
  s.zoom = round(Math.min(s.zoom ?? 1, most));
  // A punch starts from a wider frame and would carry the mark with it.
  if (s.cut === "punch") s.cut = "cut";
}

const plain = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}%]/gu, "");
const splitNorm = (s: string) => s.replace(/[-–—'’]/g, " ").split(/\s+/).map(plain).filter(Boolean);

/** When a phrase of the narration is said, in seconds from the scene start; undefined when the captions do not have it. */
export function saidAt(captions: SceneAsset["captions"], phrase: string | undefined): number | undefined {
  const want = splitNorm(phrase ?? "");
  if (!want.length) return undefined;
  const words = captions.flatMap((c) => c.words ?? []).flatMap((w) => {
    const parts = splitNorm(w.text);
    return parts.length ? parts.map((text) => ({ at: w.start, text })) : [];
  });
  const hit = words.findIndex((_, k) => want.every((w, j) => words[k + j]?.text === w));
  if (hit >= 0) return words[hit].at;
  // Compact fallback matches compounds written joined vs separated ("selfdriving" vs "self-driving").
  const wantCompact = want.join("");
  for (let k = 0; k < words.length; k++) {
    let acc = "";
    for (let j = k; j < words.length && acc.length < wantCompact.length; j++) {
      acc += words[j].text;
      if (acc === wantCompact) return words[k].at;
    }
  }
  return undefined;
}

/**
 * The script's callout, put on the cut when the editor left it out: on the
 * shot that is up when the trigger word is said (a clip window there becomes
 * the picture — a pointer cannot follow a moving thing), else on the longest
 * shot. A scene whose plan already marks something keeps the editor's choice.
 */
export function addCallout(shots: Shot[], callout: Callout, say: string | undefined, at: number | undefined): Shot[] {
  if (!shots.length || shots.some((s) => s.mark)) return shots;
  let start = 0;
  const spans = shots.map((s) => ({ from: start, to: (start += s.sec) }));
  const long = (k: number) => shots[k].sec >= MARK_SEC + 0.6;
  let k = at === undefined ? -1 : spans.findIndex((sp, j) => at >= sp.from && at < sp.to - MARK_SEC && long(j));
  if (k < 0) k = shots.reduce((best, s, j) => (long(j) && (best < 0 || s.sec > shots[best].sec) ? j : best), -1);
  if (k < 0) return shots;
  const mark: Mark = { what: callout.what, kind: callout.kind, ...(callout.label ? { label: callout.label } : {}), ...(say ? { say } : {}) };
  return shots.map((s, j) => (j === k ? { sec: s.sec, source: "still" as const, zoom: s.zoom, focus: s.focus, cut: s.cut, mark } : s));
}

/**
 * When each mark appears: with the words of the narration it was planned on,
 * when those fall inside its shot, else just after the shot starts — and
 * always early enough to be read. A mark never shares the screen with the
 * takeaway card (`card`, seconds of the scene): it waits for the card to go,
 * and is dropped only when its shot ends before it could be read.
 */
export function timeMarks(shots: Shot[], captions: SceneAsset["captions"], card?: { from: number; to: number }): Shot[] {
  let start = 0;
  return shots.map((s) => {
    const from = start;
    start += s.sec;
    if (!s.mark) return s;
    if (!s.mark.box || s.sec < MARK_SEC + 0.3) return { ...s, mark: undefined };
    const said = (saidAt(captions, s.mark.say) ?? -1) - from;
    let at = clamp(said >= 0 && said < s.sec ? said : 0.3, 0.15, s.sec - MARK_SEC);
    // The mark stays up to the end of its shot: where that would overlap the card, it waits for the card to go.
    if (card && from + at < card.to && from + s.sec > card.from) {
      at = card.to - from + 0.1;
      if (at > s.sec - MARK_SEC) return { ...s, mark: undefined };
    }
    return { ...s, mark: { ...s.mark, at: round(at) } };
  });
}

/** Whether a window of a clip touches a stretch the text check flagged. */
export const hitsFlag = (c: ClipInfo, from: number, to: number) => (c.bad ?? []).some((b) => from < b.to && to > b.from);

export function clipsOf(a: Pick<SceneAsset, "clip" | "clipSec" | "clips">): { file: string; sec: number; bad?: ClipFlag[] }[] {
  return a.clips?.length ? a.clips : a.clip ? [{ file: a.clip, sec: a.clipSec ?? 10 }] : [];
}

/** Framings that read as different camera set-ups of one picture: wide, medium, close, medium the other side. */
function framing(k: number, focus = { x: 50, y: 45 }): Pick<Shot, "zoom" | "focus"> {
  const f = [
    { zoom: 1, focus },
    { zoom: 1.3, focus: { x: clamp(focus.x - 10, 0, 100), y: focus.y } },
    { zoom: 1.5, focus },
    { zoom: 1.2, focus: { x: clamp(focus.x + 12, 0, 100), y: clamp(focus.y + 5, 0, 100) } },
  ][k % 4];
  return { zoom: f.zoom, focus: { x: Math.round(f.focus.x), y: Math.round(f.focus.y) } };
}

/** The shots of a scene nobody planned (a plan without usable shots). */
/**
 * Moments in a scene where the voice starts a new phrase: each caption chunk
 * after the first, and the end of a word that carries punctuation.
 */
export function speechBreaks(captions: SceneAsset["captions"]): number[] {
  const out: number[] = [];
  captions.forEach((c, i) => {
    if (i > 0) out.push(c.start);
    for (const w of c.words ?? []) if (/[.,!?;:…]$/.test(w.text)) out.push(w.end);
  });
  return [...new Set(out.map((t) => round(t, 2)))].sort((x, y) => x - y);
}

export function autoShots(a: SceneAsset, format: VideoFormat): Shot[] {
  const total = a.durationSec;
  // A whole-frame motion-graphics clip (HyperFrames) is one continuous piece.
  if (a.clipFit === "contain") return [{ sec: total, source: "clip", clip: 0, from: a.clipStart ?? 0, rate: 1, zoom: 1 }];
  const [lo, hi] = SHOT_SEC[format];
  const n = Math.max(1, Math.round(total / ((lo + hi) / 2)));
  const each = total / n;
  const clips = clipsOf(a);
  const used = clips.map(() => 0);
  const shots: Shot[] = [];
  for (let k = 0; k < n; k++) {
    // Clips first (they move), stills in between; a clip window is never reused.
    const c = clips.length ? (k % 2 === 0 || clips.length > 1 ? k % clips.length : -1) : -1;
    // The first window from where this clip was left that is clear of flagged text.
    let from = c >= 0 ? used[c] : 0;
    while (c >= 0 && from + each <= clips[c].sec - 0.2 && hitsFlag(clips[c], from, from + each)) from += 0.5;
    if (c >= 0 && from + each <= clips[c].sec - 0.2) {
      shots.push({ sec: each, source: "clip", clip: c, from: round(from), rate: 1, zoom: 1, cut: k ? "cut" : undefined });
      used[c] = from + each + 0.5;
    } else {
      const fr = framing(shots.filter((s) => s.source === "still").length, a.focus);
      const prev = shots[shots.length - 1];
      shots.push({ sec: each, source: "still", ...fr, cut: k ? ((fr.zoom ?? 1) > (prev?.zoom ?? 1) ? "punch" : "cut") : undefined });
    }
  }
  return normalizeShots(shots, total, clips, { format, breaks: speechBreaks(a.captions), captions: a.captions });
}

/**
 * Makes a plan's shots playable: lengths add up to the scene, none too
 * short, clip windows inside their clip at natural speed, crops in range.
 * Unusable input falls back to the automatic cut.
 */
export function normalizeShots(raw: unknown, total: number, clips: ClipInfo[], opts: { format?: VideoFormat; breaks?: number[]; captions?: SceneAsset["captions"] } = {}): Shot[] {
  const [, usual] = SHOT_SEC[opts.format ?? "short"];
  const cap = (s: Shot) => (s.hold ? Math.max(HOLD_SEC, usual) : usual);
  const coord = (v: unknown) => {
    if (v === null || v === undefined || v === "") return 50;
    const n = Number(v);
    return Number.isFinite(n) ? n : 50;
  };
  const list = (Array.isArray(raw) ? raw : []).filter((s): s is Record<string, any> => Boolean(s) && typeof s === "object");
  const shots: Shot[] = [];
  for (const s of list) {
    const sec = Number(s.sec);
    if (!(sec > 0)) continue;
    const focus = s.focus && typeof s.focus === "object" ? { x: Math.round(clamp(coord(s.focus.x), 0, 100)), y: Math.round(clamp(coord(s.focus.y), 0, 100)) } : undefined;
    const zoom = round(clamp(Number(s.zoom) || 1, ZOOM[0], ZOOM[1]));
    const clip = Math.round(Number(s.clip ?? 0));
    const cut = s.cut === "punch" ? "punch" : s.cut === "cut" ? "cut" : undefined;
    if (s.source === "clip" && clips[clip]) {
      const hold = s.hold === true || undefined;
      shots.push({ sec, source: "clip", clip, from: Math.max(0, Number(s.from) || 0), rate: round(clamp(Number(s.rate) || 1, hold ? HOLD_RATE : RATE[0], RATE[1])), zoom, focus, cut, ...(hold ? { hold } : {}) });
    } else {
      const mark = markOf(s.mark);
      shots.push({ sec, source: "still", zoom, focus, cut, ...(mark ? { mark } : {}) });
    }
  }
  if (!shots.length) return [{ sec: total, source: "still", zoom: 1 }];
  // Too-short shots flash: fold them into the adjacent shot, preserving mark/hold when compatible.
  for (let i = shots.length - 1; i > 0; i--) {
    if (shots[i].sec < MIN_SHOT) {
      shots[i - 1].sec += shots[i].sec;
      if (!shots[i - 1].mark && shots[i].mark && shots[i - 1].source === "still") shots[i - 1].mark = shots[i].mark;
      if (!shots[i - 1].hold && shots[i].hold && shots[i - 1].source === "clip") shots[i - 1].hold = true;
      shots.splice(i, 1);
    }
  }
  if (shots.length > 1 && shots[0].sec < MIN_SHOT) {
    shots[1].sec += shots[0].sec;
    if (!shots[1].mark && shots[0].mark && shots[1].source === "still") shots[1].mark = shots[0].mark;
    if (!shots[1].hold && shots[0].hold && shots[1].source === "clip") shots[1].hold = true;
    shots.splice(0, 1);
  }
  const sum = shots.reduce((n, s) => n + s.sec, 0);
  for (const s of shots) s.sec = round((s.sec * total) / sum, 3);
  // A shot held too long stalls the rhythm: split it — a clip goes on from where it was, a still cuts in closer.
  const splitLong = (slack: number) => {
    let shotStart = 0;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      const maxSec = cap(s);
      if (s.sec <= maxSec + slack) {
        shotStart += s.sec;
        continue;
      }
      const n = Math.ceil(s.sec / maxSec);
      const part = round(s.sec / n, 3);
      let markPiece = 0;
      if (s.source === "still" && s.mark) {
        const said = s.mark.say && opts.captions ? saidAt(opts.captions, s.mark.say) : undefined;
        if (said !== undefined && said >= shotStart && said < shotStart + s.sec) {
          markPiece = Math.min(n - 1, Math.floor((said - shotStart) / part));
        } else if (typeof s.mark.at === "number" && s.mark.at >= 0 && s.mark.at < s.sec) {
          markPiece = Math.min(n - 1, Math.floor(s.mark.at / part));
        }
      }
      const { hold: _hold, ...clipBase } = s;
      const pieces: Shot[] = Array.from({ length: n }, (_, k) => {
        if (s.source === "clip") {
          return { ...clipBase, sec: part, from: round((s.from ?? 0) + k * part * (s.rate ?? 1)), cut: k ? "cut" : s.cut };
        }
        const pieceMark =
          k === markPiece && s.mark
            ? typeof s.mark.at === "number" && markPiece > 0
              ? { ...s.mark, at: round(Math.max(0, s.mark.at - markPiece * part)) }
              : s.mark
            : undefined;
        return { ...s, sec: part, zoom: k % 2 ? round(Math.min(ZOOM[1], (s.zoom ?? 1) + 0.25)) : s.zoom, cut: k ? (k % 2 ? "punch" : "cut") : s.cut, mark: pieceMark };
      });
      shots.splice(i, 1, ...pieces);
      shotStart += part * n;
      i += n - 1;
    }
  };
  splitLong(0.05);
  // Each cut moves to the nearest pause in the voice, if one is close and both shots stay a sensible length.
  const breaks = opts.breaks ?? [];
  let at = 0;
  for (let i = 0; i < shots.length - 1; i++) {
    at += shots[i].sec;
    const near = breaks.filter((b) => Math.abs(b - at) <= SNAP_SEC).sort((x, y) => Math.abs(x - at) - Math.abs(y - at));
    for (const b of near) {
      const a = shots[i].sec + (b - at);
      const c = shots[i + 1].sec - (b - at);
      if (a < MIN_SHOT || c < MIN_SHOT || a > cap(shots[i]) + 0.6 || c > cap(shots[i + 1]) + 0.6) continue;
      shots[i].sec = round(a, 3);
      shots[i + 1].sec = round(c, 3);
      at = b;
      break;
    }
  }
  // The last shot absorbs rounding, so the scene lasts exactly as long as its voice.
  shots[shots.length - 1].sec = round(total - shots.slice(0, -1).reduce((n, s) => n + s.sec, 0), 3);
  for (const s of shots) {
    if (s.source !== "clip") continue;
    const len = clips[s.clip!].sec;
    const need = s.sec * (s.rate ?? 1);
    if (need > len) {
      // The window cannot cover the shot even from 0: show the still there instead.
      Object.assign(s, { source: "still", clip: undefined, from: undefined, rate: undefined, hold: undefined });
      continue;
    }
    s.from = Math.floor(Math.min(s.from ?? 0, len - need) * 100) / 100; // down, so the window never runs past the clip
    // Text or a logo in that stretch (an AI clip invents them): a crop of the picture instead, whatever the plan said.
    if (hitsFlag(clips[s.clip!], s.from, s.from + need)) Object.assign(s, { source: "still", clip: undefined, from: undefined, rate: undefined, hold: undefined, zoom: s.zoom && s.zoom > 1 ? s.zoom : 1.2 });
  }
  // A held clip shot that became a still above is a long still now: cut it like any other (the slack is what a cut moved to a voice pause may add).
  splitLong(SNAP_SEC + 0.05);
  shots[0].cut = undefined;
  for (const s of shots) {
    if (!s.mark) delete s.mark;
    else frameMark(s);
  }
  return shots;
}

