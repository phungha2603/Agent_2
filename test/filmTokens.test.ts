import { describe, expect, it } from "vitest";
import { formatSessionSinks, sessionSinks } from "../src/integrations/video/filmTokens.js";
import { READ_RULE, styledFilmPrompt } from "../src/integrations/video/styledFilm.js";

const usage = (context: number, output: number, thinking = 0) => ({ input_tokens: 0, cache_read_input_tokens: context, cache_creation_input_tokens: 0, output_tokens: output, output_tokens_details: { thinking_tokens: thinking } });
const say = (id: string, context: number, content: object[], output = 10, thinking = 0) => JSON.stringify({ type: "assistant", message: { id, usage: usage(context, output, thinking), content } });
const use = (id: string, name: string, input: object) => ({ type: "tool_use", id, name, input });
const result = (id: string, content: unknown) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });

describe("film session tokens", () => {
  const lines = [
    "not json",
    say("m1", 1000, [{ type: "thinking", thinking: "…" }], 100, 60),
    // the same reply, stored again for its tool call: its usage must count once
    say("m1", 1000, [use("t1", "Read", { file_path: "/lib/engine.js" })], 100, 60),
    result("t1", "x".repeat(4000)),
    say("m2", 5000, [{ type: "text", text: "ok" }, use("t2", "Bash", { command: "cd /p && cat mixkit.py" })]),
    result("t2", [{ type: "text", text: "y".repeat(1000) }, { type: "image", source: {} }]),
    say("m3", 6000, [use("t3", "Read", { file_path: "/lib/engine.js" })]),
    result("t3", "x".repeat(4000)),
    // the context fell from 60000 to 2000: compacted, so nothing before it is carried further
    say("m4", 60000, []),
    say("m5", 2000, [use("t4", "Bash", { command: "FOO=1 node film-check.mjs /p" })]),
    result("t4", "z".repeat(500)),
    say("m6", 3000, []),
    say("m7", 3100, []),
  ];
  const s = sessionSinks(lines);

  it("counts each reply once and separates thinking, visible text and tool input", () => {
    expect(s.turns).toBe(7);
    expect(s.output).toBe(100 + 6 * 10);
    expect(s.thinking).toBe(60);
    expect(s.textChars).toBe(2);
    expect(s.firstContext).toBe(1000);
    expect(s.peakContext).toBe(60000);
    expect(s.compactions).toBe(1);
  });

  it("weighs a result by the turns it stayed, up to the next compaction", () => {
    // t1 was called on turn 1 and the context was emptied before turn 5: read on turns 2, 3, 4.
    const first = s.top.find((r) => r.what === "/lib/engine.js" && r.turns === 3);
    expect(first?.carried).toBe(4000 * 3);
    // t4 was called on turn 5 of 7: read on turns 6 and 7.
    expect(s.top.find((r) => r.tool === "Bash" && r.what.includes("film-check"))?.turns).toBe(2);
    expect(s.sinks.map((k) => k.kind)).toEqual(["Read", "Bash: cat", "Bash: node"]);
    expect(s.sinks[1].images).toBe(1);
    expect(s.repeats).toEqual([{ what: "/lib/engine.js", times: 2 }]);
    expect(s.carried).toBe(4000 * 3 + 1000 * 2 + 4000 * 1 + 500 * 2);
  });

  it("prints a report and copes with an empty transcript", () => {
    expect(formatSessionSinks("ooae", s)).toContain("nén ngữ cảnh 1 lần");
    expect(formatSessionSinks("ooae", s)).toContain("File đọc lại nhiều lần");
    expect(sessionSinks([]).turns).toBe(0);
    expect(formatSessionSinks("x", sessionSinks([]))).toContain("Lượt: 0");
  });

  it("the build brief carries the reading rule right after the guides to read", () => {
    const p = styledFilmPrompt({ lib: "/lib", style: { name: "Sketchnote", slug: "sketchnote", category: "2d" }, project: "/p", script: { title: "t", scenes: [] }, format: "short", seconds: 60 } as any);
    expect(p.startsWith("STYLED FILM:")).toBe(true);
    expect(p.indexOf(READ_RULE)).toBeGreaterThan(p.indexOf("Read first:"));
    expect(p.indexOf(READ_RULE)).toBeLessThan(p.indexOf("Where this brief overrules the guides:"));
  });
});
