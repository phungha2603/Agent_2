/**
 * Where the tokens of one Claude CLI session went, read from the session's
 * own transcript (the .jsonl Claude Code keeps under ~/.claude/projects).
 *
 * A tool result is paid for once when it enters the context and again on
 * every later turn that re-reads it, so its cost is its size times the
 * turns it stays: `carried`. A compaction empties the context, so a result
 * is carried only up to the next one.
 */

export interface SessionSink {
  /** "Read", "Bash: cat", "Bash: node" … */
  kind: string;
  calls: number;
  chars: number;
  images: number;
  /** chars × turns the result stayed in the context. */
  carried: number;
}

export interface SessionResult {
  tool: string;
  /** The command or the file, cut short. */
  what: string;
  chars: number;
  images: number;
  /** Turns the result stayed in the context. */
  turns: number;
  carried: number;
}

export interface SessionSinks {
  turns: number;
  output: number;
  /** Part of `output` that was thinking. */
  thinking: number;
  /** Characters Claude wrote as visible text (not tool calls, not thinking). */
  textChars: number;
  /** Characters Claude wrote as tool input (the files and commands it produced). */
  toolInputChars: number;
  cacheRead: number;
  cacheWrite: number;
  firstContext: number;
  peakContext: number;
  compactions: number;
  resultChars: number;
  images: number;
  carried: number;
  sinks: SessionSink[];
  top: SessionResult[];
  /** Files read whole more than once: path and times. */
  repeats: { what: string; times: number }[];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : undefined);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A context that shrinks by more than this between two turns was compacted. */
const COMPACTION_DROP = 20000;

function bashKind(command: string): string {
  const bare = command.trim().replace(/^(?:cd\s+\S+\s*(?:&&|;)\s*)+/, "").replace(/^(?:[A-Z_]+=\S+\s+)+/, "");
  const word = bare.split(/[\s;|&]+/)[0] ?? "";
  return `Bash: ${word.split("/").pop()?.slice(0, 24) || "?"}`;
}

export function sessionSinks(lines: string[], topN = 10): SessionSinks {
  const seen = new Set<string>();
  const context: number[] = [];
  const uses = new Map<string, { tool: string; what: string; kind: string; turn: number }>();
  const results: { id: string; chars: number; images: number }[] = [];
  const out: SessionSinks = { turns: 0, output: 0, thinking: 0, textChars: 0, toolInputChars: 0, cacheRead: 0, cacheWrite: 0, firstContext: 0, peakContext: 0, compactions: 0, resultChars: 0, images: 0, carried: 0, sinks: [], top: [], repeats: [] };

  for (const line of lines) {
    let row: Json | undefined;
    try {
      row = obj(JSON.parse(line));
    } catch {
      continue;
    }
    const message = obj(row?.message);
    if (!row || !message) continue;
    const content = Array.isArray(message.content) ? (message.content as unknown[]).map(obj).filter((c): c is Json => !!c) : [];
    if (row.type === "assistant") {
      const id = str(message.id);
      // One reply is stored as several rows (thinking, text, each tool call) that repeat the same usage.
      if (id && !seen.has(id)) {
        seen.add(id);
        const u = obj(message.usage) ?? {};
        out.output += num(u.output_tokens);
        out.thinking += num(obj(u.output_tokens_details)?.thinking_tokens);
        out.cacheRead += num(u.cache_read_input_tokens);
        out.cacheWrite += num(u.cache_creation_input_tokens);
        context.push(num(u.input_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens));
      }
      for (const c of content) {
        if (c.type === "text") out.textChars += str(c.text).length;
        if (c.type !== "tool_use") continue;
        const input = obj(c.input) ?? {};
        const tool = str(c.name);
        const what = str(input.command) || str(input.file_path) || str(input.pattern) || JSON.stringify(input);
        out.toolInputChars += JSON.stringify(input).length;
        uses.set(str(c.id), { tool, what: what.replace(/\s+/g, " ").slice(0, 120), kind: tool === "Bash" ? bashKind(str(input.command)) : tool, turn: context.length });
      }
    } else if (row.type === "user") {
      for (const c of content) {
        if (c.type !== "tool_result") continue;
        let chars = 0;
        let images = 0;
        if (typeof c.content === "string") chars = c.content.length;
        else if (Array.isArray(c.content)) {
          for (const part of (c.content as unknown[]).map(obj)) {
            if (part?.type === "text") chars += str(part.text).length;
            else if (part?.type === "image") images += 1;
          }
        }
        results.push({ id: str(c.tool_use_id), chars, images });
      }
    }
  }

  out.turns = context.length;
  out.firstContext = context[0] ?? 0;
  out.peakContext = Math.max(0, ...context);
  const compactedAt: number[] = [];
  for (let i = 1; i < context.length; i++) if (context[i] < context[i - 1] - COMPACTION_DROP) compactedAt.push(i + 1);
  out.compactions = compactedAt.length;

  const byKind = new Map<string, SessionSink>();
  const wholeReads = new Map<string, number>();
  const all: SessionResult[] = [];
  for (const r of results) {
    const use = uses.get(r.id);
    if (!use) continue;
    // The result is first read on the turn after the call, and stays until the context is next emptied.
    const until = compactedAt.find((t) => t > use.turn) ?? out.turns + 1;
    const turns = Math.max(0, until - 1 - use.turn);
    const carried = r.chars * turns;
    const sink = byKind.get(use.kind) ?? { kind: use.kind, calls: 0, chars: 0, images: 0, carried: 0 };
    sink.calls += 1;
    sink.chars += r.chars;
    sink.images += r.images;
    sink.carried += carried;
    byKind.set(use.kind, sink);
    out.resultChars += r.chars;
    out.images += r.images;
    out.carried += carried;
    all.push({ tool: use.tool, what: use.what, chars: r.chars, images: r.images, turns, carried });
    if (use.tool === "Read" && !r.images) wholeReads.set(use.what, (wholeReads.get(use.what) ?? 0) + 1);
  }
  out.sinks = [...byKind.values()].sort((a, b) => b.carried - a.carried);
  out.top = all.sort((a, b) => b.carried - a.carried).slice(0, topN);
  out.repeats = [...wholeReads].filter(([, n]) => n > 1).map(([what, times]) => ({ what, times })).sort((a, b) => b.times - a.times);
  return out;
}

const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2).replace(".", ",")}M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(".", ",")}K` : String(n));
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

export function formatSessionSinks(name: string, s: SessionSinks, sinksShown = 8): string {
  const lines = [
    name,
    `  Lượt: ${s.turns}; ngữ cảnh lúc đầu ${big(s.firstContext)}, đỉnh ${big(s.peakContext)}, nén ngữ cảnh ${s.compactions} lần`,
    `  Token ra: ${big(s.output)}, trong đó suy nghĩ ${big(s.thinking)} (${pct(s.thinking, s.output)}); chữ hiển thị ${big(s.textChars)} ký tự; nội dung lệnh và file viết ra ${big(s.toolInputChars)} ký tự`,
    `  Token vào: cache đọc ${big(s.cacheRead)}, cache ghi ${big(s.cacheWrite)}`,
    `  Kết quả công cụ: ${big(s.resultChars)} ký tự, ${s.images} ảnh; gánh qua các lượt ${big(s.carried)} ký tự·lượt`,
    "  Loại kết quả tốn nhất (phần của tổng gánh):",
    ...s.sinks.slice(0, sinksShown).map((k) => `    ${pct(k.carried, s.carried).padStart(4)}  ${k.kind} — ${k.calls} lần, ${big(k.chars)} ký tự${k.images ? `, ${k.images} ảnh` : ""}`),
    "  Kết quả đơn lẻ tốn nhất:",
    ...s.top.map((r) => `    ${pct(r.carried, s.carried).padStart(4)}  ${big(r.chars)} ký tự × ${r.turns} lượt — ${r.tool}: ${r.what}`),
  ];
  if (s.repeats.length) lines.push("  File đọc lại nhiều lần:", ...s.repeats.slice(0, 6).map((r) => `    ${r.times} lần — ${r.what}`));
  return lines.join("\n");
}
