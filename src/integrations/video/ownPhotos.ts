import { UserError } from "../../orchestrator/scheduler.js";
import type { OwnPhoto, SourcePhoto } from "./types.js";

export const OWN_MAX = 8;
export const OWN_BYTES = 8 * 1024 * 1024;
export const OWN_EXT: Record<string, string> = { jpg: ".jpg", jpeg: ".jpg", png: ".png", webp: ".webp" };

const squash = (s: unknown): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

/** Validates the photographs the owner sent (uploaded ids plus captions); throws a Vietnamese UserError naming the photo that is wrong. */
export function cleanOwnInput(raw: unknown, opts: { use?: boolean }): { id: string; caption: string; credit?: string; use?: string }[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new UserError("Danh sách ảnh không hợp lệ.");
  if (raw.length > OWN_MAX) throw new UserError(`Mỗi video nhận tối đa ${OWN_MAX} ảnh đính kèm.`);
  return raw.map((r, i) => {
    const n = i + 1;
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : "";
    if (!/^[0-9a-f]{16}\.(jpg|png|webp)$/.test(id)) throw new UserError(`Ảnh ${n}: mã ảnh không hợp lệ, tải lại.`);
    const caption = squash(o.caption);
    if (caption.length < 10) throw new UserError(`Ảnh ${n}: chú thích cần ít nhất 10 ký tự (ghi rõ ảnh chụp gì, ở đâu, khi nào).`);
    if (caption.length > 300) throw new UserError(`Ảnh ${n}: chú thích dài quá 300 ký tự.`);
    const out: { id: string; caption: string; credit?: string; use?: string } = { id, caption };
    const credit = squash(o.credit);
    if (credit.length > 80) throw new UserError(`Ảnh ${n}: nguồn ảnh dài quá 80 ký tự.`);
    if (credit) out.credit = credit;
    if (opts.use) {
      const use = squash(o.use);
      if (use.length > 200) throw new UserError(`Ảnh ${n}: ô "Dùng cho" dài quá 200 ký tự.`);
      if (use) out.use = use;
    }
    return out;
  });
}

/** The next free own-<n> name: one above the highest number ever given, so a number is never reused. */
export function nextOwnFile(existing: OwnPhoto[], ext: string): string {
  const top = existing.reduce((m, p) => Math.max(m, Number(/^own-(\d+)\./.exec(p.file)?.[1] ?? 0)), 0);
  return `own-${top + 1}${ext}`;
}

export function ownAsSource(p: OwnPhoto): SourcePhoto {
  const s: SourcePhoto = { file: p.file, url: "", page: "", site: p.credit ?? "", caption: p.caption, kind: "own" };
  if (p.credit) s.credit = p.credit;
  if (p.use) s.use = p.use;
  if (p.width) s.width = p.width;
  if (p.height) s.height = p.height;
  return s;
}

/** Own photographs first (the prompts cut the list at 24), then every item that is not own. */
export function mergeOwn(items: SourcePhoto[], own: OwnPhoto[]): SourcePhoto[] {
  return [...own.map(ownAsSource), ...items.filter((p) => p.kind !== "own")];
}

/** The note that goes into job.feedback when photographs are added after the order. */
export function ownNote(added: OwnPhoto[], note?: string): string {
  const list = added.map((p) => `${p.file} (${p.caption}${p.use ? `; dùng cho: ${p.use}` : ""})`).join("; ");
  const head = `Chủ kênh thêm ${added.length} ảnh đính kèm để thay một số cảnh: ${list}. Viết lại các cảnh liên quan để dùng các ảnh này theo luật ảnh chủ kênh đính kèm.`;
  const extra = squash(note);
  return (extra ? `${head} ${extra}` : head).slice(0, 2000);
}

/** The attached photographs that have a `photo: sources/own-N…` line in the film's CREDITS, i.e. were used. Shown to the owner only; nothing depends on it. */
export function ownUsed(credits: string | undefined, own: OwnPhoto[]): string[] {
  const lines = (credits ?? "").split("\n").map((l) => l.trim().toLowerCase()).filter((l) => /^photo:\s*sources\/own-/.test(l));
  return own.map((p) => p.file).filter((f) => lines.some((l) => l.startsWith(`photo: sources/${f.toLowerCase()}`) || l.replace(/^photo:\s*/, "").startsWith(`sources/${f.toLowerCase()}`)));
}
