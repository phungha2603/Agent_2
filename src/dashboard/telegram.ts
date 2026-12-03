/** Sends one message to the CEO's phone; never throws and never holds up the caller. */
export type PhoneNotifier = (title: string, body: string, path?: string) => void;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Telegram messages from a bot the CEO made (TELEGRAM_BOT_TOKEN) to their own
 * chat (TELEGRAM_CHAT_ID). With DASHBOARD_PUBLIC_URL — the address the phone
 * reaches the dashboard at, e.g. the Tailscale one — a message carries a button
 * that opens the page it is about. Undefined when the bot is not configured.
 */
export function createTelegramNotifier(opts: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {}): PhoneNotifier | undefined {
  const env = opts.env ?? process.env;
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat) return undefined;
  const base = env.DASHBOARD_PUBLIC_URL?.trim().replace(/\/+$/, "");
  const send = opts.fetch ?? fetch;
  // One at a time, so messages arrive in the order things happened.
  let last: Promise<void> = Promise.resolve();
  return (title, body, path) => {
    const url = base && path ? `${base}${path}` : undefined;
    last = last.then(async () => {
      try {
        const res = await send(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chat,
            text: `<b>${esc(title)}</b>${body ? `\n${esc(body.slice(0, 600))}` : ""}`,
            parse_mode: "HTML",
            ...(url ? { reply_markup: { inline_keyboard: [[{ text: "Mở trên điện thoại", url }]] } } : {}),
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) console.warn(`Telegram không nhận thông báo (${res.status}): ${(await res.text()).slice(0, 200)}`);
      } catch (err) {
        console.warn(`Không gửi được thông báo Telegram: ${(err as Error).message}`);
      }
    });
  };
}
