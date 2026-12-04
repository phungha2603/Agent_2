import { readFile } from "node:fs/promises";
import { HttpStatusError, createKeyPool, isTransientApiError, withKeyRotation, withRetry } from "../../agents/retry.js";
import { extractJson } from "./script.js";

/**
 * Where a named thing is in a picture. The editor plans its pointers without
 * seeing the picture (it names the thing; opening every picture would cost a
 * turn each), so a vision model finds each thing and the pointer is drawn on
 * what was found. A thing that is not clearly there gets no pointer: an
 * arrow at the wrong part is worse than none.
 */

export type Box = { x: number; y: number; w: number; h: number };
/** One answer per name, in order; undefined = not clearly in the picture. Boxes are in percent of the picture. */
export type Locate = (imagePath: string, things: string[], signal?: AbortSignal) => Promise<(Box | undefined)[]>;

export const locatePrompt = (things: string[]) => `Find these things in the picture. Each is named in Vietnamese, the way a narrator pointing at the picture would name it:
${things.map((t, i) => `${i + 1}. ${t}`).join("\n")}
For each, give one tight box around that thing alone — the part itself, not the whole object it belongs to — as integers 0–1000 relative to the image height (y) and width (x). Give null when the thing is not in the picture, is hidden, is too small or blurred to point at, or you cannot tell which of several it is.
Answer with exactly one JSON object and nothing else:
{"found": [{"n": 1, "box": [ymin, xmin, ymax, xmax]}, {"n": 2, "box": null}]}`;

/** Too small to see on a phone, or so large that pointing at it says nothing. */
const MIN_SIDE = 2;
const MAX_SIDE = 85;

export function parseLocated(raw: string, count: number): (Box | undefined)[] {
  const o = extractJson(raw) as any;
  const found: any[] = Array.isArray(o?.found) ? o.found : [];
  return Array.from({ length: count }, (_, i) => {
    const b = found.find((f) => Number(f?.n) === i + 1)?.box;
    if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => typeof v === "number" && v >= 0 && v <= 1000) || b[2] <= b[0] || b[3] <= b[1]) return undefined;
    const box = { x: b[1] / 10, y: b[0] / 10, w: (b[3] - b[1]) / 10, h: (b[2] - b[0]) / 10 };
    return box.w < MIN_SIDE || box.h < MIN_SIDE || (box.w > MAX_SIDE && box.h > MAX_SIDE) ? undefined : box;
  });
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

export function createGeminiLocate(opts: { apiKeys: string[]; model: string; fetchImpl?: typeof fetch }): Locate {
  const pool = createKeyPool(opts.apiKeys);
  const f = opts.fetchImpl ?? fetch;
  return async (imagePath, things, signal) => {
    if (!things.length) return [];
    if (signal?.aborted) throw new Error("đã dừng");
    const buf = await readFile(imagePath);
    const data = buf.toString("base64");
    const mimeType = detectMime(imagePath, buf);
    const callOnce = async (): Promise<(Box | undefined)[]> => {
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
                contents: [{ role: "user", parts: [{ inlineData: { mimeType, data } }, { text: locatePrompt(things) }] }],
                generationConfig: { temperature: 0, responseMimeType: "application/json" },
              }),
            });
            if (!res.ok) throw new HttpStatusError(res.status, `Gemini định vị trong ảnh lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
            return (await res.json()) as any;
          }),
        { shouldRetry: (err) => !signal?.aborted && isTransientApiError(err) },
      );
      const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? "").join("");
      return parseLocated(text, things.length);
    };
    return withRetry(callOnce, {
      retries: 1,
      baseDelayMs: 1000,
      shouldRetry: (err) => {
        if (signal?.aborted) return false;
        const status = (err as { status?: number } | undefined)?.status;
        if (typeof status === "number" && status >= 500 && status < 600 && !isTransientApiError(err)) return true;
        if (err instanceof SyntaxError) return true;
        if (err instanceof Error && /JSON/i.test(err.message)) return true;
        return false;
      },
    });
  };
}
