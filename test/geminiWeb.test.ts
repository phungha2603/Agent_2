import { describe, expect, it } from "vitest";
import { webModeOf } from "../src/integrations/video/geminiWeb.js";

describe("webModeOf", () => {
  it("maps an Antigravity model id to the web picker's mode and thinking level", () => {
    expect(webModeOf("gemini-4-neon-medium")).toEqual({ mode: "4 Neon", family: "Neon", level: ["Trung bình", "Medium"] });
    expect(webModeOf("gemini-4-carbon-high").level).toEqual(["Cao", "High"]);
  });

  it("refuses a model the picker does not offer", () => {
    expect(() => webModeOf("gemini-3.5-flash-lite")).toThrow(/không phải model/);
    expect(() => webModeOf("gemini-4-neon-xhigh")).toThrow();
  });
});
