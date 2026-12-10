import { describe, expect, it } from "vitest";
import { scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { PLAIN_RULE, PLAIN_RULE_VI, polishPrompt, scriptLint, scriptPrompt } from "../src/integrations/video/script.js";
import { advance, createTask, PLAIN_PROSE_RULE } from "../src/orchestrator/pipeline.js";
import { buildPlanPrompt } from "../src/orchestrator/planner.js";
import type { Agent, AgentResponse } from "../src/types.js";

const base = { id: "v", niche: "explainer", format: "short", duration: "60s", topic: "Man City", stage: "writing", feedback: [], publish: {} };
const styled = { ...base, engine: "styled", styled: { name: "Marker on Paper", slug: "marker-on-paper", idea: "a page" } } as any;
const collab = { ...base, engine: "collab" } as any;
const scene = (text: string) => ({ lines: [{ speaker: "narrator", text }], visual: "a badge", onScreenText: "", triggerWord: "Man City" });
const script = (...lines: string[]) => ({ title: "t", description: "d", tags: [], thumbnailText: "x", scenes: lines.map(scene) }) as any;

describe("the plain-speech rule in the four script prompts", () => {
  it("a styled film carries it in all four; the reviewers keep it a suggestion", () => {
    const s = script("Man City thua.");
    const critique = scriptCritiquePrompt(styled, "b", s);
    const review = scriptReviewPrompt(styled, "b", s);
    expect(scriptPrompt({ job: styled, brief: "b" })).toContain(PLAIN_RULE);
    expect(polishPrompt(styled, s, "b", [])).toContain(PLAIN_RULE);
    expect(critique).toContain(`${PLAIN_RULE_VI} Câu viết sai luật này chỉ ghi ở GỢI Ý`);
    expect(review).toContain(`${PLAIN_RULE.slice(2)} A line written against this goes under GỢI Ý`);
    expect(critique).toMatch(/^SCRIPT CRITIQUE:/);
    expect(review).toMatch(/^SCRIPT REVIEW:/);
  });

  it("every explainer's writer and retention editor get it", () => {
    expect(scriptPrompt({ job: collab, brief: "b" })).toContain(PLAIN_RULE);
    expect(polishPrompt(collab, script("Man City thua."), "b", [])).toContain(PLAIN_RULE);
  });
});

describe("scriptLint finds staged contrasts and the new stock phrases", () => {
  const texts = (s: any, lang = "vi") => scriptLint(s, { format: "short", duration: "60s", language: lang } as any).map((x) => `${x.scene}:${x.text}`);

  it("flags 'không chỉ… mà còn…' and 'không phải…, mà là…' after the opening", () => {
    const found = texts(script("Man City thua.", "Đây không chỉ là một trận thua mà còn là cú sốc.", "Đó không phải là may mắn, mà là chiến thuật."));
    expect(found.some((x) => x.startsWith("2:Thế đối"))).toBe(true);
    expect(found.some((x) => x.startsWith("3:Thế đối"))).toBe(true);
  });

  it("leaves the opening alone: turning a misconception around is what it may do", () => {
    const found = texts(script("Đây không phải là may mắn, mà là chiến thuật.", "Man City thua."));
    expect(found.some((x) => x.includes("Thế đối"))).toBe(false);
  });

  it("does not take a plain negative for a contrast", () => {
    const found = texts(script("Man City thua.", "Họ không chỉ đạo được trận đấu, và thua."));
    expect(found.some((x) => x.includes("Thế đối"))).toBe(false);
  });

  it("knows the new stock phrases, in Vietnamese and in English", () => {
    expect(texts(script("Man City thua.", "Suy cho cùng, bóng đá là vậy."))).toContain('2:Cụm sáo rỗng: "suy cho cùng".');
    const en = texts(script("City lost.", "It's not just a game, it's a war."), "en");
    expect(en.some((x) => x.startsWith("2:Thế đối"))).toBe(true);
  });
});

describe("plain prose in the company's briefs and plans", () => {
  it("the boss's plan prompt asks for it", () => {
    expect(buildPlanPrompt("Build an app", [], { maxEpics: 3, maxSubtasks: 8 })).toContain(PLAIN_PROSE_RULE);
  });

  it("the idea brief asks for it, after the prompt's own first words", async () => {
    let seen = "";
    const gemini: Agent = {
      role: "gemini",
      async send(prompt): Promise<AgentResponse> {
        seen = prompt;
        return { role: "gemini", content: "brief" };
      },
    };
    const task = createTask("Add dark mode toggle");
    await advance(task, { gemini, claude: gemini, muse: gemini }, { verify: { cwd: ".", commands: ["true"] }, maxImplementationAttempts: 1, maxReviewRejections: 1 });
    expect(seen).toMatch(/^You are the ideation lead/);
    expect(seen).toContain(PLAIN_PROSE_RULE);
  });
});
