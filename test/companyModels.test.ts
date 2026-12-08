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

describe("companyRoleModels", () => {
  it("routes strong roles to CLAUDE_MODEL_STRONG and light roles to CLAUDE_MODEL_LIGHT for architecture only", async () => {
    vi.stubEnv("CLAUDE_PROVIDER", "cli");
    vi.stubEnv("CLAUDE_MODEL", "base");
    vi.stubEnv("CLAUDE_MODEL_ARCHITECTURE", "");
    vi.stubEnv("CLAUDE_MODEL_REVIEW", "");
    vi.stubEnv("CLAUDE_MODEL_STRONG", "big");
    vi.stubEnv("CLAUDE_MODEL_LIGHT", "small");
    const { companyRoleModels } = await import("../src/config.js");
    const rows = companyRoleModels();
    expect(rows).toHaveLength(16);
    expect(rows.find((r) => r.id === "AG-05")).toMatchObject({ architecture: "big", review: "big" });
    expect(rows.find((r) => r.id === "AG-02")).toMatchObject({ architecture: "small", review: "base" });
    expect(rows.find((r) => r.id === "AG-13")).toMatchObject({ architecture: "base", review: "base" });
  });
});
