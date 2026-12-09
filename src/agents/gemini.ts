import type { Agent, AgentResponse, SendOptions, TaskContext } from "../types.js";
import type { StrongGemini } from "./antigravity.js";
import { formatContext } from "./context.js";
import { readImageParts } from "./imageParts.js";
import { HttpStatusError, createKeyPool, parseGoogleRetryDelayMs, withKeyRotation, withRetry } from "./retry.js";
import { SseDecoder, geminiChunkText } from "./streamParsers.js";
import { verdictFor } from "./verdict.js";

const DEFAULT_MODEL = "gemini-2.5-pro";
/** A whole request, streaming included: a connection that goes quiet must end, not hold an engine slot forever. */
const HTTP_TIMEOUT_MS = Number(process.env.GEMINI_HTTP_TIMEOUT_MS) || 10 * 60_000;

/** The caller's Stop signal plus the request timeout. */
function withTimeout(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(HTTP_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export { parseGoogleRetryDelayMs };

/** Why a non-streaming reply has no text: blocked by a safety filter, or simply empty. */
function emptyReply(data: any): Error {
  const reason = data?.candidates?.[0]?.finishReason ?? data?.promptFeedback?.blockReason;
  return new Error(reason ? `Gemini returned no text (${reason}).` : "Gemini returned an empty reply.");
}

/**
 * Calls the Gemini API directly over REST. With an onChunk callback it uses
 * streamGenerateContent (SSE) so the dashboard can show the reply as it's
 * written; without one it uses plain generateContent.
 *
 * `strong`: the strong model, reached through Antigravity (it is not on the
 * free API keys). A call with `tier: "strong"`, or asking for that model by
 * name, goes there; if it fails (agy missing, quota, wrong model) the call is
 * answered by the light model here. Text only: images a REVIEW: call carries
 * reach the light model alone.
 */
export function createGeminiAgent(opts: { apiKeys: string[]; model?: string; strong?: StrongGemini; /** A lost Antigravity sign-in fails the call instead of answering with the light model (the video stops and tells the CEO). */ stopWhenSignedOut?: boolean }): Agent {
  const model = opts.model ?? DEFAULT_MODEL;
  const keyPool = createKeyPool(opts.apiKeys);
  const strong = opts.strong;
  return {
    role: "gemini",
    async send(prompt: string, context: TaskContext, sendOpts?: SendOptions): Promise<AgentResponse> {
      const onChunk = sendOpts?.onChunk;
      const rendered = `${prompt}\n\n${formatContext(context)}`;
      // Built only when the light model is actually called: the strong route is text only, so its calls never read the images from disk.
      let body: string | undefined;
      const buildBody = async (): Promise<string> => {
        if (body) return body;
        const parts: unknown[] = [{ text: rendered }];
        if (prompt.startsWith("REVIEW:")) {
          parts.push(...(await readImageParts("Reference style image (target look):", context.referenceImagePath)));
          parts.push(...(await readImageParts("Actual screenshot of the running implementation:", context.implementationScreenshotPath)));
        }
        return (body = JSON.stringify({ contents: [{ role: "user", parts }] }));
      };

      const requestWith = (callModel: string, requestBody: string) => async (apiKey: string): Promise<{ text: string }> => {
        const headers = { "Content-Type": "application/json", "x-goog-api-key": apiKey };
        const base = `https://generativelanguage.googleapis.com/v1beta/models/${callModel}`;
        const url = onChunk ? `${base}:streamGenerateContent?alt=sse` : `${base}:generateContent`;
        const res = await fetch(url, { method: "POST", headers, body: requestBody, signal: withTimeout(sendOpts?.signal) });
        if (!res.ok) {
          const errText = await res.text();
          throw new HttpStatusError(res.status, `Gemini API error ${res.status}: ${errText}`, parseGoogleRetryDelayMs(errText));
        }
        if (!onChunk) {
          const data = (await res.json()) as any;
          const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
          if (!text.trim()) throw emptyReply(data);
          return { text };
        }
        const decoder = new SseDecoder();
        const utf8 = new TextDecoder();
        let full = "";
        const consume = (payload: string) => {
          const piece = geminiChunkText(payload);
          if (piece) {
            full += piece;
            onChunk(piece);
          }
        };
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          decoder.push(utf8.decode(chunk, { stream: true })).forEach(consume);
        }
        decoder.flush().forEach(consume);
        if (!full.trim()) throw new Error("Gemini returned an empty reply.");
        return { text: full };
      };

      if (strong && (sendOpts?.tier === "strong" || sendOpts?.model === strong.model)) {
        try {
          const { text } = await strong.ask(rendered, sendOpts?.signal, sendOpts?.session, sendOpts?.strongModel ? { model: sendOpts.strongModel } : undefined);
          onChunk?.(text);
          return { role: "gemini", content: text, verdict: verdictFor(prompt, text) };
        } catch (err) {
          // Google's block on the account stops the call everywhere: the CEO must verify it, not get light-model answers meanwhile.
          if (sendOpts?.signal?.aborted || (err as Error).name === "AntigravityBlocked" || (opts.stopWhenSignedOut && (err as Error).name === "AntigravitySignedOut")) throw err;
          if (sendOpts?.strongQuota === "throw" && (err as Error).name === "AntigravityQuotaExhausted") throw err;
          console.warn(`Gemini ${strong.model} unavailable (${(err as Error).message}); answering with ${model}.`);
          onChunk?.(`\n…(${strong.model} unavailable, switching to ${model})…\n`);
        }
      }
      // The free keys do not cover the strong model, so a call that fell back from it uses the light model.
      const lightModel = sendOpts?.model && sendOpts.model !== strong?.model ? sendOpts.model : model;
      // Round-robin dispatch: each call starts on the next key in the pool,
      // not whichever one the last call happened to end on — so concurrent
      // calls spread across accounts instead of piling onto a single key
      // until it 429s. withKeyRotation still fails over through the rest of
      // the pool from there if this call's starting key is rate-limited.
      keyPool.rotate();

      const requestBody = await buildBody();
      let attempt = 0;
      const { text } = await withRetry(async () => {
        if (attempt++ > 0) onChunk?.("\n…(retrying)…\n");
        return withKeyRotation(keyPool, requestWith(lightModel, requestBody));
      }, { signal: sendOpts?.signal });

      const verdict = verdictFor(prompt, text);
      return { role: "gemini", content: text, verdict };
    },
  };
}
