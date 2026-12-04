import { readFile } from "node:fs/promises";
import { HttpStatusError, createKeyPool, isTransientApiError, withKeyRotation, withRetry } from "../../agents/retry.js";
import { extractJson } from "./script.js";

/**
 * Image models still misspell text and numbers, and an explainer full of
 * pseudo-letters looks broken. Every AI picture is shown to Gemini (vision)
 * before the render; a picture with any text, digits or letter-like marks
 * is flagged so the CEO can redraw just that scene.
 */

export interface TextVerdict {
  ok: boolean;
  /** What was seen, in Vietnamese; empty when clean. */
  note: string;
  /** Where: [ymin, xmin, ymax, xmax] on a 0–1000 scale, for painting it out. */
  boxes?: number[][];
  /** Not one photograph: a split screen, collage or several panels. */
  split?: boolean;
  /** The picture shows another thing than the narration names (in Vietnamese); only asked when the narration is given. */
  mismatch?: string;
}

/** `narration`: what is said over the picture; given, the check also says whether the picture shows the thing it names. */
export type TextCheck = (imagePath: string, narration?: string, signal?: AbortSignal) => Promise<TextVerdict>;

export const TEXT_CHECK_PROMPT = `Look at this picture closely, the way a viewer sees it full-screen on a phone. It must show no writing a viewer would notice: any text, letter, digit, number, label, caption, sign lettering or letter-like scribble (fake or garbled writing counts) that is sharp enough to make out, sits on or near the main subject, or is large in the frame. A watermark or generator's mark laid over the picture counts wherever it is, also small in a corner. A maker's logo on an object counts only when it is drawn wrong (garbled, half-formed) or fills much of the frame; a small, correctly drawn mark sitting naturally on a product is fine.
Do not count what nobody could read or would look at: a far, out-of-focus shop sign that is only a blur of colour, the soft smear on a paper or screen turned away in the background, texture that merely resembles marks. When in doubt whether a viewer would notice it, count it.
Answer with exactly one JSON object and nothing else:
{"text": true or false, "garbled": true or false, "what": "in Vietnamese, under 25 words: what text you see and where, or empty", "boxes": [[ymin, xmin, ymax, xmax], ...], "split": true or false}
"split": true when the picture is not one single photograph: a split screen, a collage, a grid, two or more panels or frames side by side or stacked, a picture inside a picture.
"boxes": one tight box around each piece of text, digits, watermark or wrong logo you counted, as integers 0–1000 relative to the image height (y) and width (x); [] when there is none.`;

/** Added to the text check when the scene's narration is known. */
export const matchQuestion = (narration: string) => `
Also: the narrator says this over the picture: "${narration.replace(/"/g, "'").slice(0, 600)}"
Add two more fields to the same JSON object: "match": false when the main thing the picture shows is a different thing than the narration names (it talks about a car and the picture shows a scooter; a motorbike brake and the picture shows a bicycle brake), true when it fits or the narration names no concrete thing; "mismatch": in Vietnamese, under 25 words: what the narration names versus what the picture shows, or empty.`;

export function parseVerdict(raw: string): TextVerdict {
  const o = extractJson(raw) as any;
  if (typeof o?.text !== "boolean") throw new Error('no "text" in the answer');
  const what = typeof o.what === "string" ? o.what.trim().slice(0, 200) : "";
  const mismatch = o.match === false ? (typeof o.mismatch === "string" && o.mismatch.trim() ? o.mismatch.trim().slice(0, 200) : "Hình không đúng vật lời đọc nhắc tới") : undefined;
  const split = o.split === true ? { split: true } : {};
  if (!o.text) return { ok: true, note: "", ...split, ...(mismatch ? { mismatch } : {}) };
  const boxes = (Array.isArray(o.boxes) ? o.boxes : [])
    .filter((b: unknown): b is number[] => Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === "number" && v >= 0 && v <= 1000) && b[2] > b[0] && b[3] > b[1])
    .slice(0, 12);
  return { ok: false, note: `${o.garbled ? "Chữ/số bị méo hoặc chữ giả" : "Ảnh có chữ/số"}${what ? `: ${what}` : ""}`, ...(boxes.length ? { boxes } : {}), ...split, ...(mismatch ? { mismatch } : {}) };
}

const REQUEST_TIMEOUT_MS = 45_000;

function detectMime(p: string, buf: Buffer): string {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (/\.jpe?g$/i.test(p)) return "image/jpeg";
  if (/\.webp$/i.test(p)) return "image/webp";
  if (/\.png$/i.test(p)) return "image/png";
  return "image/png";
}

export function createGeminiTextCheck(opts: { apiKeys: string[]; model: string; fetchImpl?: typeof fetch }): TextCheck {
  const pool = createKeyPool(opts.apiKeys);
  const f = opts.fetchImpl ?? fetch;
  return async (imagePath, narration, signal) => {
    if (signal?.aborted) throw new Error("đã dừng");
    const buf = await readFile(imagePath);
    const data = buf.toString("base64");
    const mimeType = detectMime(imagePath, buf);
    const callOnce = async (): Promise<TextVerdict> => {
      const body = await withRetry(
        () =>
          withKeyRotation(pool, async (apiKey) => {
            if (signal?.aborted) throw new Error("đã dừng");
            const reqSignal = signal ? AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), signal]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS);
            const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${opts.model}:generateContent`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
              signal: reqSignal,
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ inlineData: { mimeType, data } }, { text: narration ? TEXT_CHECK_PROMPT + matchQuestion(narration) : TEXT_CHECK_PROMPT }] }],
                generationConfig: { temperature: 0, responseMimeType: "application/json" },
              }),
            });
            if (!res.ok) throw new HttpStatusError(res.status, `Gemini kiểm tra ảnh lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
            return (await res.json()) as any;
          }),
        { shouldRetry: (err) => !signal?.aborted && isTransientApiError(err) },
      );
      const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? "").join("");
      return parseVerdict(text);
    };
    return withRetry(callOnce, {
      retries: 1,
      baseDelayMs: 1000,
      shouldRetry: (err) => {
        if (signal?.aborted) return false;
        const status = (err as { status?: number } | undefined)?.status;
        if (typeof status === "number" && status >= 500 && status < 600 && !isTransientApiError(err)) return true;
        if (err instanceof SyntaxError) return true;
        if (err instanceof Error && /no "text" in the answer|JSON/i.test(err.message)) return true;
        return false;
      },
    });
  };
}
