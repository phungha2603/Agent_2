import { describe, expect, it } from "vitest";
import { videoModelMap, type ModelInputs } from "../src/integrations/video/modelMap.js";

const base: ModelInputs = {
  geminiLight: "flash-lite",
  geminiStrong: "neon-medium",
  geminiWeb: "gemini-4-neon-high",
  collab: { claude: "claude-opus-5-5", gemini: "neon-medium" },
  claude: "",
  claudeVia: "cli",
  muse: true,
  textCheck: "flash-lite",
  tts: "vieneu",
  music: { ai: true, stock: true },
  imageFix: true,
};
const row = (rows: ReturnType<typeof videoModelMap>, step: string, styles?: string) => rows.find((r) => r.step === step && (!styles || r.styles === styles))!;

describe("videoModelMap", () => {
  it("shows the strong model through Antigravity, falling back to the light one", () => {
    const rows = videoModelMap(base);
    expect(row(rows, "Nghiên cứu chủ đề")).toMatchObject({ model: "neon-medium", via: expect.stringContaining("Antigravity"), fallback: expect.stringContaining("flash-lite"), on: true });
    expect(row(rows, "Viết kịch bản", "AI phối hợp, phim dài tập")).toMatchObject({ model: "neon-medium", via: expect.stringContaining("1 hội thoại mỗi video") });
    expect(row(rows, "Viết kịch bản", "LumReels, phim phong cách").model).toBe("Mặc định của Claude CLI");
    expect(row(rows, "SEO: tiêu đề, mô tả, ý chính, hashtag")).toMatchObject({ who: "Gemini", model: "flash-lite" });
  });

  it("names who draws the AI-collab pictures", () => {
    expect(row(videoModelMap(base), "Vẽ ảnh")).toMatchObject({ who: "Gemini web", model: "gemini-4-neon-high", env: "GEMINI_WEB_MODEL" });
    expect(row(videoModelMap({ ...base, geminiWeb: undefined }), "Ảnh tham chiếu nhân vật")).toMatchObject({ who: "Muse", env: "VIDEO_COLLAB_IMAGES" });
    expect(row(videoModelMap({ ...base, imageDrawer: "Gemini iPhone" }), "Vẽ ảnh")).toMatchObject({ who: "Gemini iPhone", model: "gemini-4-neon-high", via: expect.stringContaining("iPhone") });
  });

  it("marks steps that are not connected", () => {
    const rows = videoModelMap({ ...base, collab: undefined, hyperframes: undefined, music: { ai: false, stock: true } });
    expect(row(rows, "Góp ý bản nghiên cứu").on).toBe(false);
    expect(row(rows, "Sơ đồ động (HyperFrames)").on).toBe(false);
    expect(row(rows, "Nhạc nền")).toMatchObject({ on: false, fallback: "Nhạc CC0 từ Openverse" });
  });
});
