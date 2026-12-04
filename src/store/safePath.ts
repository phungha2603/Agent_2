import path from "node:path";
import { UserError } from "../errors.js";

const SAFE_ID = /^[a-zA-Z0-9._:-]+$/;

export function isSafeId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 200 && SAFE_ID.test(id) && !id.includes("..") && id !== ".";
}

/** `<dir>/<id><ext>` for an id that came from a URL or a request body; throws UserError if it could leave `dir`. */
export function safeJsonPath(dir: string, id: string, ext = ".json"): string {
  if (!isSafeId(id)) throw new UserError("Mã không hợp lệ.");
  const root = path.resolve(dir);
  const file = path.resolve(root, `${id}${ext}`);
  if (!file.startsWith(root + path.sep)) throw new UserError("Mã không hợp lệ.");
  return file;
}
