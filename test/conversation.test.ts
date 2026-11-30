import { describe, expect, it } from "vitest";
import { conversationMarkdown, segmentsOf, threadOf } from "../src/orchestrator/conversation.js";
import type { CallRecord } from "../src/agents/limited.js";

const call = (engine: "claude" | "gemini" | "muse", at: string, output = "ok", prompt = "làm việc này"): CallRecord => ({
  taskId: "t1",
  engine,
  startedAt: `2026-11-30T10:${at}:00.000Z`,
  endedAt: `2026-11-30T10:${at}:30.000Z`,
  waitMs: 0,
  prompt,
  output,
  usage: { inputTokens: 100, outputTokens: 20 },
});

describe("AI conversation log", () => {
  const runs: any[] = [
    { stage: "architecture", startedAt: "2026-11-30T10:00:00.000Z", waitMs: 0 },
    { stage: "implementation", startedAt: "2026-11-30T10:10:00.000Z", waitMs: 0 },
    { stage: "review_claude", startedAt: "2026-11-30T10:20:00.000Z", waitMs: 0 },
    { stage: "implementation", startedAt: "2026-11-30T10:30:00.000Z", waitMs: 0 },
  ];

  it("cuts a task's calls into segments by stage, numbering a stage it comes back to", () => {
    const segs = segmentsOf([call("muse", "35"), call("claude", "01"), call("muse", "12"), call("claude", "21")], runs);
    expect(segs.map((s) => `${s.label}#${s.round}:${s.calls.length}`)).toEqual(["Thiết kế#1:1", "Viết code#1:1", "Claude review#1:1", "Viết code#2:1"]);
  });

  it("exports Markdown whose fences survive code in prompts and replies, for the whole task or one segment", () => {
    const t = threadOf("t1", "Xây trang đăng nhập", [call("claude", "01", "```ts\nconst a = 1;\n```"), call("muse", "12")], { runs, slotId: "AG-05", stage: "implementation" });
    const md = conversationMarkdown("Dự án A", [t]);
    expect(md).toContain("## Xây trang đăng nhập (AG-05)");
    expect(md).toContain("### Phân đoạn: Thiết kế");
    expect(md).toContain("````text\n```ts");
    const one = conversationMarkdown("Dự án A", [t], { stage: "implementation", round: 1 });
    expect(one).toContain("### Phân đoạn: Viết code");
    expect(one).not.toContain("Phân đoạn: Thiết kế");
  });
});
