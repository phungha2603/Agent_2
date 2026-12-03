import { readFile } from "node:fs/promises";
import { HttpStatusError, createKeyPool, withKeyRotation, withRetry } from "../../agents/retry.js";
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
export type Locate = (imagePath: string, things: string[]) => Promise<(Box | undefined)[]>;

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

const mime = (p: string) => (/\.jpe?g$/i.test(p) ? "image/jpeg" : /\.webp$/i.test(p) ? "image/webp" : "image/png");

export function createGeminiLocate(opts: { apiKeys: string[]; model: string; fetchImpl?: typeof fetch }): Locate {
  const pool = createKeyPool(opts.apiKeys);
  const f = opts.fetchImpl ?? fetch;
  return async (imagePath, things) => {
    if (!things.length) return [];
    const data = (await readFile(imagePath)).toString("base64");
    const body = await withRetry(() =>
      withKeyRotation(pool, async (apiKey) => {
        const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${opts.model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ inlineData: { mimeType: mime(imagePath), data } }, { text: locatePrompt(things) }] }],
            generationConfig: { temperature: 0, responseMimeType: "application/json" },
          }),
        });
        if (!res.ok) throw new HttpStatusError(res.status, `Gemini định vị trong ảnh lỗi ${res.status}: ${(await res.text()).slice(0, 300)}`);
        return (await res.json()) as any;
      }),
    );
    const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? "").join("");
    return parseLocated(text, things.length);
  };
}
