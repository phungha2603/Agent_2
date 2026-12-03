import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { HttpStatusError, createKeyPool, withKeyRotation, withRetry } from "../../agents/retry.js";
import { run } from "./clipTools.js";
import { extractJson } from "./script.js";
import type { ClipFlag } from "./types.js";

/**
 * A generated clip watched as video. Every other check looks at single
 * frames, and what gives a clip away is between them: a cup that becomes a
 * bowl, a hand growing a finger, water running uphill, a scooter sliding
 * with its wheels still. Each such stretch is flagged like a stretch with
 * text in it, so no shot is cut from it and the picture is shown there.
 */

export type ClipWatch = (file: string, request?: string) => Promise<ClipFlag[]>;

/** Frames per second the model is shown: its default of 1 misses most of what happens between frames. */
const WATCH_FPS = 5;
/** A watch that does not answer is given up: the clip is used with the frame checks alone. */
const WATCH_TIMEOUT_MS = 90_000;

export const clipWatchPrompt = (sec: number, request?: string) => `This is a ${sec.toFixed(0)}-second clip an AI video model made from one photograph. An editor will cut short shots out of it for a Vietnamese explainer video, where it has to pass as real footage. Watch it as a viewer on a phone would and find the stretches that give it away.
${request ? `What the clip was asked to do (in Vietnamese): ${request.slice(0, 900)}\nDoing what was asked is never a fault.\n` : ""}Count only what a viewer would notice at normal speed:
- a thing changing shape, size, colour, number or kind, melting into another, appearing from nowhere or vanishing;
- hands, fingers, faces or limbs that warp, merge, multiply or bend the wrong way;
- motion that real matter does not make: liquid, smoke or cloth moving against gravity or through solid things, a vehicle or person gliding without wheels or legs moving, an object moving by itself, parts passing through each other;
- the whole picture wobbling, breathing or re-drawing itself; a sudden jump to another picture.
First settle what the camera does. When the camera travels, turns or tilts, everything in the frame shifts, near things faster than far ones, and things enter and leave at the edges: that is ordinary footage, not a fault. So are leaves, water, hair and cloth moving in wind, people walking through, light flickering through trees.
Do not count: a slow or still camera, little motion, soft focus, grain, or anything you are not sure a viewer would see. A fault is something you can point at: name the one thing and what it does. A clip with no such thing passes, and most clips pass.
Answer with exactly one JSON object and nothing else:
{"problems": [{"from": seconds, "to": seconds, "what": "in Vietnamese, under 20 words: what goes wrong"}]}
"problems" is [] for a clip that passes. Give each stretch tightly, in seconds from the start of the clip.`;

export function parseWatched(raw: string, sec: number): ClipFlag[] {
  const o = extractJson(raw) as any;
  if (!Array.isArray(o?.problems)) throw new Error('no "problems" in the answer');
  return (o.problems as any[])
    .map((p) => ({ from: Number(p?.from), to: Number(p?.to), note: typeof p?.what === "string" ? p.what.trim().slice(0, 160) : "" }))
    .filter((p) => Number.isFinite(p.from) && Number.isFinite(p.to) && p.to > p.from && p.from < sec && p.note)
    // A stretch is avoided with a little room around it: the model's seconds are approximate.
    .map((p) => ({ from: Math.max(0, Math.round((p.from - 0.3) * 10) / 10), to: Math.min(sec, Math.round((p.to + 0.3) * 10) / 10), note: `Chuyển động lộ AI: ${p.note}` }))
    .slice(0, 6);
}

export function createGeminiClipWatch(opts: { apiKeys: string[]; model: string; ffmpeg?: string; fetchImpl?: typeof fetch }): ClipWatch {
  const pool = createKeyPool(opts.apiKeys);
  const f = opts.fetchImpl ?? fetch;
  const ffmpeg = opts.ffmpeg ?? "ffmpeg";
  const ffprobe = ffmpeg.includes("/") ? path.join(path.dirname(ffmpeg), "ffprobe") : "ffprobe";
  return async (file, request) => {
    const dir = await mkdtemp(path.join(tmpdir(), "clipwatch-"));
    try {
      // A small copy is enough to judge motion and keeps the request far under the inline limit (a Muse clip is ~11 MB).
      const small = path.join(dir, "small.mp4");
      await run(ffmpeg, ["-v", "error", "-y", "-i", file, "-an", "-vf", "scale=-2:640,fps=12", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-movflags", "+faststart", small]);
      const sec = Number((await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", small])).trim()) || 10;
      const data = (await readFile(small)).toString("base64");
      const body = await withRetry(
        () =>
        withKeyRotation(pool, async (apiKey) => {
          const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${opts.model}:generateContent`, {
            method: "POST",
            signal: AbortSignal.timeout(WATCH_TIMEOUT_MS),
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ inlineData: { mimeType: "video/mp4", data }, videoMetadata: { fps: WATCH_FPS } }, { text: clipWatchPrompt(sec, request) }] }],
              generationConfig: { temperature: 0, responseMimeType: "application/json" },
            }),
          });
          if (!res.ok) throw new HttpStatusError(res.status, `Gemini xem clip lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
          return (await res.json()) as any;
        }),
        { retries: 2 },
      );
      const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? "").join("");
      return parseWatched(text, sec);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
