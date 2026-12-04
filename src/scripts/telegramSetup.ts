import "dotenv/config";
import { createTelegramNotifier } from "../dashboard/telegram.js";

/**
 * Phone notifications, step by step: without TELEGRAM_CHAT_ID it lists the
 * chats that wrote to the bot (send it /start first); with it, it sends a
 * test message carrying the dashboard link.
 */
async function main(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("Chưa có TELEGRAM_BOT_TOKEN trong .env — tạo bot với @BotFather trên Telegram (/newbot) rồi dán token vào.");
  if (!process.env.TELEGRAM_CHAT_ID?.trim()) {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    const body = (await res.json()) as { ok: boolean; description?: string; result?: { message?: { chat: { id: number; first_name?: string; username?: string } } }[] };
    if (!body.ok) throw new Error(`Telegram từ chối token (${res.status}): ${body.description ?? ""}`);
    const chats = new Map<number, string>();
    for (const u of body.result ?? []) if (u.message) chats.set(u.message.chat.id, u.message.chat.username ?? u.message.chat.first_name ?? "");
    if (!chats.size) return console.log("Chưa ai nhắn cho bot. Mở bot trong Telegram, bấm Start (hoặc gửi /start), rồi chạy lại lệnh này.");
    for (const [id, name] of chats) console.log(`TELEGRAM_CHAT_ID=${id}   (${name})`);
    return console.log("Dán dòng của bạn vào .env rồi chạy lại lệnh này để gửi thử.");
  }
  const send = createTelegramNotifier()!;
  send("Auto Video · gửi thử", process.env.DASHBOARD_PUBLIC_URL?.trim() ? "Bấm nút bên dưới để mở trang Auto Video." : "Chưa đặt DASHBOARD_PUBLIC_URL nên tin không kèm nút mở trang.", "/video");
  console.log("Đã gửi — xem Telegram trên điện thoại. Không thấy tin thì dòng cảnh báo ngay dưới đây cho biết lý do.");
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
