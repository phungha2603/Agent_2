import { HttpStatusError, parseGoogleRetryDelayMs } from "./retry.js";
import type { TokenUsage } from "../types.js";

/**
 * Incremental Server-Sent Events decoder: feed it raw text chunks as they
 * arrive, get back the complete `data:` payloads (an event's multiple data
 * lines joined with "\n"). Partial events stay buffered until their blank-
 * line terminator arrives.
 */
export class SseDecoder {
  private buffer = "";
  /** A "\r" ending a chunk may be half of "\r\n": held back until the next chunk shows which. */
  private pendingCR = "";

  push(chunk: string): string[] {
    let text = this.pendingCR + chunk;
    this.pendingCR = "";
    if (text.endsWith("\r")) {
      this.pendingCR = "\r";
      text = text.slice(0, -1);
    }
    this.buffer += text.replace(/\r\n?/g, "\n");
    const events: string[] = [];
    let boundary: number;
    while ((boundary = this.buffer.indexOf("\n\n")) !== -1) {
      const block = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary + 2);
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""));
      if (data.length) events.push(data.join("\n"));
    }
    return events;
  }

  /** Whatever's left when the stream ends without a final blank line. */
  flush(): string[] {
    const rest = this.buffer;
    this.buffer = "";
    this.pendingCR = "";
    return rest.trim() ? this.push(`${rest}\n\n`) : [];
  }
}

/** Splits newline-delimited text into complete lines, buffering a trailing partial line. */
export class LineDecoder {
  private buffer = "";

  push(chunk: string): string[] {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    return lines.map((l) => l.replace(/\r$/, "")).filter((l) => l.trim().length > 0);
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    return rest ? [rest] : [];
  }
}

/** Text in one streamGenerateContent SSE payload (a partial GenerateContentResponse). */
export function geminiChunkText(payload: string): string {
  const data = JSON.parse(payload);
  // Carry the error's own HTTP code, so a 503 "high demand" or a 429 inside
  // the stream is retried like one on the initial response — not treated as
  // final (which sent reviews straight to the Claude stand-in).
  if (data?.error) throw new HttpStatusError(Number(data.error.code) || 0, `Gemini stream error: ${JSON.stringify(data.error)}`, parseGoogleRetryDelayMs(payload));
  return (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("");
}

/** Text delta in one Anthropic Messages API stream event, or "" for events without text. */
export function anthropicChunkText(payload: string): string {
  const data = JSON.parse(payload);
  // Typed like an HTTP status so withRetry retries an overloaded or rate-limited stream the way it retries the initial response.
  if (data?.type === "error") {
    const kind = data.error?.type;
    const status = kind === "overloaded_error" ? 529 : kind === "rate_limit_error" ? 429 : kind === "api_error" ? 500 : 0;
    throw new HttpStatusError(status, `Claude stream error: ${JSON.stringify(data.error)}`);
  }
  if (data?.type === "content_block_delta" && data.delta?.type === "text_delta") return data.delta.text ?? "";
  return "";
}

export interface ClaudeCliEvent {
  /** Token-level text, from --include-partial-messages stream events. */
  delta?: string;
  /** Tools the model called in a completed assistant turn (Read, Bash, ...). */
  tools?: string[];
  /** Text of a completed assistant turn — a fallback when there are no partial deltas. */
  assistantText?: string;
  /** Calls the model made in a completed assistant turn, with what they asked for ("Read src/a.ts"). */
  toolCalls?: { id: string; label: string }[];
  /** What tools returned, in the user turn that follows. */
  toolResults?: { id: string; text: string }[];
  /** The final result line. */
  result?: { text: string; isError: boolean; subtype?: string; usage?: TokenUsage };
}

/** One line of `claude -p --output-format stream-json --verbose [--include-partial-messages]`. */
/** The `usage` block of a `claude -p` result (json or stream-json), or undefined when it has none. */
export function usageOf(obj: any): TokenUsage | undefined {
  const u = obj?.usage;
  if (!u || typeof u !== "object") return undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return { input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens), cacheWrite: n(u.cache_creation_input_tokens), turns: n(obj.num_turns) };
}

export function parseClaudeCliLine(line: string): ClaudeCliEvent {
  let obj: any;
  try {
    obj = JSON.parse(line);
  } catch {
    return {};
  }
  if (obj?.type === "stream_event") {
    const ev = obj.event;
    if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta") return { delta: ev.delta.text ?? "" };
    return {};
  }
  if (obj?.type === "assistant") {
    const blocks: any[] = obj.message?.content ?? [];
    const tools = blocks.filter((b) => b?.type === "tool_use").map((b) => String(b.name ?? "tool"));
    const text = blocks.filter((b) => b?.type === "text").map((b) => b.text ?? "").join("");
    const toolCalls = blocks
      .filter((b) => b?.type === "tool_use" && typeof b.id === "string")
      .map((b) => ({ id: String(b.id), label: `${b.name ?? "tool"} ${b.input?.file_path ?? b.input?.pattern ?? b.input?.path ?? ""}`.trim() }));
    return { tools: tools.length ? tools : undefined, assistantText: text || undefined, toolCalls: toolCalls.length ? toolCalls : undefined };
  }
  if (obj?.type === "user") {
    const blocks: any[] = Array.isArray(obj.message?.content) ? obj.message.content : [];
    const toolResults = blocks
      .filter((b) => b?.type === "tool_result" && typeof b.tool_use_id === "string")
      .map((b) => ({
        id: String(b.tool_use_id),
        text: typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("") : "",
      }));
    return toolResults.length ? { toolResults } : {};
  }
  if (obj?.type === "result") {
    const isError = obj.is_error === true || (typeof obj.subtype === "string" && obj.subtype !== "success");
    return { result: { text: typeof obj.result === "string" ? obj.result : "", isError, subtype: typeof obj.subtype === "string" ? obj.subtype : undefined, usage: usageOf(obj) } };
  }
  return {};
}
