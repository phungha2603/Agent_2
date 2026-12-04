import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("companyModelMap", () => {
  it("names the model of each step from the environment, and says mock when agents are fake", async () => {
    vi.stubEnv("CLAUDE_PROVIDER", "mock");
    vi.stubEnv("GEMINI_PROVIDER", "mock");
    vi.stubEnv("MUSE_PROVIDER", "mock");
    const { companyModelMap } = await import("../src/config.js");
    const rows = companyModelMap();
    expect(rows.map((r) => r.step)).toContain("Viết code (Muse)");
    expect(rows.every((r) => r.model && r.via)).toBe(true);
    expect(rows[0].model).toBe("agent giả");
  });

  it("shows CLAUDE_MODEL_PLAN for planning when Claude is real", async () => {
    vi.stubEnv("CLAUDE_PROVIDER", "cli");
    vi.stubEnv("CLAUDE_MODEL_PLAN", "claude-opus-5-5");
    vi.stubEnv("GEMINI_PROVIDER", "mock");
    vi.stubEnv("MUSE_PROVIDER", "mock");
    const { companyModelMap } = await import("../src/config.js");
    expect(companyModelMap()[0]).toMatchObject({ step: "Lập kế hoạch (Sếp)", model: "claude-opus-5-5" });
  });
});
