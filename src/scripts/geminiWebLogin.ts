import "dotenv/config";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * One-off: sign in to gemini.google.com in the Chrome profile the dashboard
 * draws images with. Plain Chrome, not Playwright: Google refuses sign-in in
 * a browser under automation. Sign in, check the model picker, close the window.
 */
const chrome = process.env.GEMINI_WEB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = path.resolve(process.env.GEMINI_WEB_PROFILE_DIR || "data/gemini-web/profile");
mkdirSync(profile, { recursive: true });
console.log(`Chrome profile: ${profile}\nĐăng nhập tài khoản gói Neon trên gemini.google.com, kiểm tra menu chọn model, rồi đóng cửa sổ Chrome.`);
const child = spawn(chrome, [`--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "https://gemini.google.com/app"], { stdio: "ignore" });
child.on("close", () => {
  // Chrome writes the session cookies on exit; SID is set only once Google sign-in completed.
  const check = spawnSync("sqlite3", [path.join(profile, "Default/Cookies"), "select count(*) from cookies where host_key like '%google.com' and name in ('SID','__Secure-1PSID')"], { encoding: "utf8" });
  const signedIn = Number(check.stdout.trim()) > 0;
  console.log(signedIn ? "Đã đóng Chrome — đã đăng nhập Google, profile đã lưu." : "Đã đóng Chrome — CHƯA có phiên đăng nhập Google trong profile. Chạy lại và đăng nhập xong (thấy ảnh đại diện) rồi mới thoát.");
  process.exit(signedIn ? 0 : 1);
});
