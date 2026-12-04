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

  it("keeps a message under Telegram's limit even when escaping makes the text longer", async () => {
    const { calls, fetchFn } = recorder();
    const send = createTelegramNotifier({ env: { TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "1" }, fetch: fetchFn })!;
    send("<".repeat(3000), "&".repeat(600));
    await settle();
    expect(calls[0].body.text.length).toBeLessThanOrEqual(4000);
    expect(calls[0].body.text).not.toMatch(/&[a-z]*$/);
  });

  it("drops new messages once too many are waiting (Telegram unreachable)", async () => {
    const calls: number[] = [];
    const fetchFn = (() => new Promise(() => calls.push(1))) as unknown as typeof fetch; // never answers
    const send = createTelegramNotifier({ env: { TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "1" }, fetch: fetchFn })!;
    const warn = console.warn;
    console.warn = () => {};
    try {
      for (let i = 0; i < 80; i++) send(`m${i}`, "");
    } finally {
      console.warn = warn;
    }
    await settle();
    expect(calls.length).toBe(1); // one in flight, the queue behind it is capped rather than growing for ever
  });
});

describe("batchPhone", () => {
  it("sends a lone message as it is and a burst as one message linking to the inbox", async () => {
    const { batchPhone } = await import("../src/dashboard/telegram.js");
    const sent: unknown[][] = [];
    const base = Object.assign((...a: unknown[]) => void sent.push(a), { flush: async () => {} }) as any;
    const b = batchPhone(base, 20)!;
    b("Chờ bạn duyệt", "AG-03 x", "/?task=t1");
    await new Promise((r) => setTimeout(r, 40));
    expect(sent).toEqual([["Chờ bạn duyệt", "AG-03 x", "/?task=t1"]]);
    sent.length = 0;
    b("A", "1", "/?task=a");
    b("B", "2", "/?task=b");
    await new Promise((r) => setTimeout(r, 40));
    expect(sent).toHaveLength(1);
    expect(sent[0][0]).toBe("Công ty AI · 2 cập nhật");
    expect(sent[0][2]).toBe("/?inbox=waiting");
    expect(batchPhone(undefined)).toBeUndefined();
  });
});
