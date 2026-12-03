import { describe, expect, it } from "vitest";
import { createTelegramNotifier } from "../src/dashboard/telegram.js";

function recorder(status = 200) {
  const calls: { url: string; body: any }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(status === 200 ? "{}" : "nope", { status });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}
const settle = () => new Promise((r) => setTimeout(r, 10));

describe("Telegram phone notifications", () => {
  it("is off without a bot token and a chat", () => {
    expect(createTelegramNotifier({ env: {} })).toBeUndefined();
    expect(createTelegramNotifier({ env: { TELEGRAM_BOT_TOKEN: "t" } })).toBeUndefined();
  });

  it("sends the message to the chat with a button that opens the video", async () => {
    const { calls, fetchFn } = recorder();
    const send = createTelegramNotifier({ env: { TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_CHAT_ID: "42", DASHBOARD_PUBLIC_URL: "https://mac.tail.ts.net/" }, fetch: fetchFn })!;
    send("Auto Video · Kịch bản chờ duyệt", "Vì sao <trời> xanh & cao", "/video?job=vid-1");
    await settle();
    expect(calls[0].url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
    expect(calls[0].body.chat_id).toBe("42");
    expect(calls[0].body.text).toBe("<b>Auto Video · Kịch bản chờ duyệt</b>\nVì sao &lt;trời&gt; xanh &amp; cao");
    expect(calls[0].body.reply_markup.inline_keyboard[0][0].url).toBe("https://mac.tail.ts.net/video?job=vid-1");
  });

  it("sends without a button when the phone address is not set, and survives Telegram failing", async () => {
    const { calls, fetchFn } = recorder(500);
    const send = createTelegramNotifier({ env: { TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "42" }, fetch: fetchFn })!;
    send("Lỗi", "a", "/video?job=x");
    send("Lỗi", "b");
    await settle();
    expect(calls.map((c) => c.body.text)).toEqual(["<b>Lỗi</b>\na", "<b>Lỗi</b>\nb"]);
    expect(calls[0].body.reply_markup).toBeUndefined();
  });
});
