export type LessonStage = "script" | "build";
export const LESSON_STAGES: readonly LessonStage[] = ["script", "build"];
export interface LessonRef { id: string; text: string }
export type LessonBlockKind = "build" | "script" | "script-critique" | "script-review";

/** The lessons the owner approved, as one block of a prompt; "" when there are none, so a prompt without lessons stays byte for byte what it was. */
export function lessonBlock(texts: string[], kind: LessonBlockKind): string {
  if (!texts.length) return "";
  const dash = texts.map((t) => `- ${t}\n`).join("");
  const dot = texts.map((t) => `  · ${t}\n`).join("");
  switch (kind) {
    case "build":
      return `- Lessons from earlier films (approved by the owner; follow them — where one differs from this brief, a rule above, the owner's notes or a number given, those win):\n${dot}`;
    case "script":
      return `- Lessons from earlier videos (approved by the owner; the rules above, the research brief and the owner's notes win where they differ):\n${dot}`;
    case "script-critique":
      return `Bài học từ các video trước (CEO đã duyệt; luật ở trên và góp ý của CEO thắng khi khác nhau):\n${dash}Kịch bản làm trái một bài học chỉ ghi ở GỢI Ý, không là mục PHẢI SỬA.\n`;
    case "script-review":
      return `Lessons from earlier videos (approved by the owner; the rules above and the owner's notes win where they differ):\n${dash}A script that goes against one goes under GỢI Ý, never a reason to reject.\n`;
  }
}
