import { describe, expect, it } from "vitest";
import { cutFlags, parseProposal, parseReview, proposePrompt, reviewPrompt, shotFrames } from "../src/integrations/video/aiFix.js";

const shot = (scene: number, start: number) => ({ start, end: start + 2, scene, label: "ai_video", ai: 0.8, evidence: ["Warped lid"] });
const job: any = {
  format: "short",
  topic: "Đổ đèo",
  script: { title: "Đổ đèo", scenes: [{ lines: [{ speaker: "narrator", text: "Bóp phanh xuống dốc." }], visual: "x" }, { lines: [{ speaker: "narrator", text: "Sơ đồ." }], visual: "y" }] },
  collab: { scenes: [{ key: "a", request: "Bàn tay bóp phanh xe máy" }, { key: "b", graphic: true }], debate: [] },
};

describe("AI-look fix prompts and parsing", () => {
  it("asks the reviewer to open each shot's frames and says which scenes are diagrams on purpose", () => {
    const p = reviewPrompt(job, [{ n: 1, s: shot(1, 0) }, { n: 2, s: shot(2, 2) }]);
    expect(p.startsWith("AI-LOOK REVIEW:")).toBe(true);
    expect(p).toContain(shotFrames(1).join(", "));
    expect(p).toContain("picture request: Bàn tay bóp phanh xe máy");
    expect(p).toContain("HyperFrames motion graphics (drawn in code on purpose");
  });

  it("reads one verdict per shot and refuses a missing shot", () => {
    const want = [{ n: 1, s: shot(1, 0) }];
    expect(parseReview('```json\n{"shots":[{"shot":1,"verdict":"major","tells":["ngón tay méo",""],"mismatch":"xe đạp thay vì xe máy"}]}\n```', want)).toEqual([
      { shot: 1, scene: 1, verdict: "major", tells: ["ngón tay méo"], mismatch: "xe đạp thay vì xe máy", reaWrong: undefined },
    ]);
    expect(() => parseReview('{"shots":[]}', want)).toThrow(/shot 1/);
  });

  it("keeps one valid fix per scene and kind, with a cut's times", () => {
    const text = `Tóm tắt.\n\`\`\`json\n${JSON.stringify({
      summary: "Cảnh 1 lộ rõ.",
      items: [
        { scene: 1, kind: "image_edit", severity: "major", problem: "ngón tay", fix: "Sửa bàn tay" },
        { scene: 1, kind: "image_edit", fix: "trùng" },
        { scene: 2, kind: "cut", fix: "Bỏ giây nháy", from: 3.1, to: 3.9 },
        { scene: 7, kind: "clip", fix: "không có cảnh này" },
        { scene: 1, kind: "music", fix: "không phải loại sửa" },
        { scene: 1, kind: "clip", fix: "" },
      ],
    })}\n\`\`\``;
    const r = parseProposal(text, 2);
    expect(r.summary).toBe("Cảnh 1 lộ rõ.");
    expect(r.items).toEqual([
      { id: "1-image_edit", scene: 1, kind: "image_edit", severity: "major", problem: "ngón tay", fix: "Sửa bàn tay" },
      { id: "2-cut", scene: 2, kind: "cut", severity: "major", problem: "", fix: "Bỏ giây nháy", from: 3.1, to: 3.9 },
    ]);
  });

  it("gives the planner each scene's request, moves and review", () => {
    const p = proposePrompt(job, [{ shot: 1, scene: 1, verdict: "major", tells: ["ngón tay méo"] }], ["periodic sharpness"]);
    expect(p).toContain("review: shot 1 major: ngón tay méo");
    expect(p).toContain("HyperFrames diagram, drawn in code on purpose");
    expect(p).toContain("Whole-video signs from the pixel tool");
  });

  it("turns a stretch of the video into bans on the clip windows the cut showed there", () => {
    // Scene starts at 10 s: a 2 s crop of the picture, then 1.5 s of clip 0 from 4 s, then 2 s of clip 1 from 1 s at 1.5×.
    const shots = [
      { sec: 2, source: "still" as const },
      { sec: 1.5, source: "clip" as const, clip: 0, from: 4 },
      { sec: 2, source: "clip" as const, clip: 1, from: 1, rate: 1.5 },
    ];
    const flags = cutFlags(10, shots, 12.5, 14.5, "méo", 0);
    expect(flags).toEqual([
      { clip: 0, flag: { from: 4.5, to: 5.5, note: "méo" } },
      { clip: 1, flag: { from: 1, to: 2.5, note: "méo" } },
    ]);
    expect(cutFlags(10, shots, 10, 11.5, "x")).toEqual([]);
  });
});
