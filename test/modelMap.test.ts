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
    expect(row(rows, "Viết kịch bản", "AI phối hợp, phim phong cách")).toMatchObject({ model: "neon-medium", via: expect.stringContaining("1 hội thoại mỗi video") });
    expect(row(rows, "Viết kịch bản", "LumReels").model).toBe("Mặc định của Claude CLI");
    expect(row(rows, "SEO: tiêu đề, mô tả, ý chính, hashtag")).toMatchObject({ who: "Gemini", model: "flash-lite" });
  });

  it("names who draws the AI-collab pictures", () => {
    expect(row(videoModelMap(base), "Vẽ ảnh")).toMatchObject({ who: "Gemini web", model: "gemini-4-neon-high", env: "GEMINI_WEB_MODEL" });
    expect(row(videoModelMap({ ...base, geminiWeb: undefined }), "Vẽ ảnh")).toMatchObject({ who: "Muse", env: "VIDEO_COLLAB_IMAGES" });
    expect(row(videoModelMap({ ...base, imageDrawer: "Gemini iPhone" }), "Vẽ ảnh")).toMatchObject({ who: "Gemini iPhone", model: "gemini-4-neon-high", via: expect.stringContaining("iPhone") });
    expect(row(videoModelMap({ ...base, imageDrawer: "Gemini Chrome" }), "Vẽ ảnh")).toMatchObject({ who: "Gemini Chrome", model: "gemini-4-neon-high", via: expect.stringContaining("Chrome đang mở") });
  });

  it("marks steps that are not connected", () => {
    const rows = videoModelMap({ ...base, collab: undefined, hyperframes: undefined, music: { ai: false, stock: true } });
    expect(row(rows, "Góp ý bản nghiên cứu").on).toBe(false);
    expect(row(rows, "Sơ đồ động (HyperFrames)").on).toBe(false);
    expect(row(rows, "Nhạc nền")).toMatchObject({ on: false, fallback: "Nhạc CC0 từ Openverse" });
  });

  it("lists the two steps of the cut with real goals only when it is on", () => {
    const on = videoModelMap({ ...base, styled: "claude-opus-5-5", claude: "", highlightCut: { locate: "gemini-4-hydrogen-medium" } });
    expect(row(on, "Tìm giây bàn thắng trong highlight chính chủ (bản có highlight)")).toMatchObject({ who: "Gemini", model: "gemini-4-hydrogen-medium", env: "VIDEO_HIGHLIGHT_LOCATE_MODEL", on: true });
    expect(row(on, "Ghép bàn thắng với cảnh của phim (bản có highlight)")).toMatchObject({ who: "Claude", on: true });
    expect(row(videoModelMap({ ...base, styled: "claude-opus-5-5", claude: "" }), "Tìm giây bàn thắng trong highlight chính chủ (bản có highlight)").on).toBe(false);
  });

  it("says how the styled film is watched: frames through agy, or the whole video on Gemini web", () => {
    const styled = { ...base, styled: "claude-opus-5-5", styledReview: "gemini-4-hydrogen-medium" };
    expect(row(videoModelMap(styled), "Xem khung hình của phim: chữ tiếng Việt, phụ đề, hình khớp lời")).toMatchObject({ via: expect.stringContaining("Antigravity"), on: true });
    const watched = videoModelMap({ ...styled, styledReview: "gemini-4-hydrogen-high", styledReviewWeb: "mcp" });
    expect(row(watched, "Xem cả phim (video có tiếng): chữ tiếng Việt, phụ đề, hình khớp lời")).toMatchObject({ model: "gemini-4-hydrogen-high", via: expect.stringContaining("chrome-devtools-mcp"), fallback: expect.stringContaining("Playwright"), env: "VIDEO_FILM_WATCH_MODEL", on: true });
    expect(row(videoModelMap({ ...styled, styledReviewWeb: "web" }), "Xem cả phim (video có tiếng): chữ tiếng Việt, phụ đề, hình khớp lời").via).toContain("Playwright");
  });
});
