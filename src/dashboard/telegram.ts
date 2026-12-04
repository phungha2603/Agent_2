/**
 * Gathers messages for `ms` and sends them as one: several tasks reaching a checkpoint together are one phone
 * buzz, not five. A lone message keeps its own deep link; a group links to the inbox.
 */
export function batchPhone(phone: PhoneNotifier | undefined, ms = 4000): PhoneNotifier | undefined {
  if (!phone) return undefined;
  let held: { title: string; body: string; path?: string }[] = [];
  let timer: NodeJS.Timeout | null = null;
  const flushNow = () => {
    timer = null;
    const batch = held;
    held = [];
    if (batch.length === 1) phone(batch[0].title, batch[0].body, batch[0].path);
    else if (batch.length > 1) phone(`Công ty AI · ${batch.length} cập nhật`, batch.map((e) => `${e.title}: ${e.body}`).join("\n"), "/?inbox=waiting");
  };
  const out = ((title: string, body: string, path?: string) => {
    held.push({ title, body, path });
    timer ??= setTimeout(flushNow, ms);
  }) as PhoneNotifier;
  out.flush = async () => {
    if (timer) clearTimeout(timer);
    if (held.length) flushNow();
    await phone.flush();
  };
  return out;
}

/** Sends one message to the CEO's phone; never throws and never holds up the caller. */
export type PhoneNotifier = ((title: string, body: string, path?: string) => void) & {
  flush: () => Promise<void>;
};

const MAX_BODY_CHARS = 600;
const MAX_TITLE_CHARS = 200;
/** Telegram refuses a message over 4096 characters; the HTML escaping can make a short text longer, so the cut is made after it. */
const MAX_TEXT_CHARS = 4000;
/** Messages waiting while Telegram is unreachable: the oldest are dropped past this. */
const MAX_PENDING = 50;
const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 5_000;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h.endsWith(".localhost") || h === "::1" || h === "0.0.0.0" || h.startsWith("127.");
}

function validatePublicUrl(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim().replace(/\/+$/, "");
  if (!trimmed || /\s/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return trimmed;
    if (parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) return trimmed;
  } catch {
    // Invalid URL — omit button rather than triggering Telegram HTTP 400.
  }
  return undefined;
}

function buildButtonUrl(base: string | undefined, path: string | undefined): string | undefined {
  if (!base || !path || /\s/.test(path)) return undefined;
  const full = `${base}${path}`;
  try {
    new URL(full);
    return full;
  } catch {
    return undefined;
  }
}

/** Slices UTF-16 without splitting a surrogate pair at the boundary. */
function truncateUtf16(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = max;
  const last = s.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return s.slice(0, end);
}

function retryAfterMs(res: Response, bodyText: string, attempt: number): number {
  let sec: number | undefined;
  try {
    const parsed = JSON.parse(bodyText) as { parameters?: { retry_after?: unknown } };
    if (typeof parsed?.parameters?.retry_after === "number" && Number.isFinite(parsed.parameters.retry_after)) {
      sec = parsed.parameters.retry_after;
    }
  } catch {
    // Fall back to Retry-After header.
  }
  if (sec === undefined) {
    const header = res.headers.get("retry-after");
    const n = header ? Number(header) : Number.NaN;
    if (Number.isFinite(n)) sec = n;
  }
  const ms = sec !== undefined ? Math.max(0, sec * 1000) : 1_000 * attempt;
  return Math.min(MAX_RETRY_AFTER_MS, ms);
}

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
  const base = validatePublicUrl(env.DASHBOARD_PUBLIC_URL);
  const send = opts.fetch ?? fetch;
  // One at a time, so messages arrive in the order things happened.
  let last: Promise<void> = Promise.resolve();
  const pending = new Set<Promise<void>>();

  const deliver = async (title: string, body: string, url?: string): Promise<void> => {
    const titleText = esc(truncateUtf16(title, MAX_TITLE_CHARS));
    let bodyText = body ? esc(truncateUtf16(body, MAX_BODY_CHARS)) : "";
    // Cut the plain text before escaping would grow it past the limit, never in the middle of an entity such as &amp;.
    const room = MAX_TEXT_CHARS - titleText.length - 8;
    if (bodyText.length > room) {
      let cut = truncateUtf16(bodyText, Math.max(0, room));
      cut = cut.replace(/&[a-z]*$/, "");
      bodyText = cut;
    }
    const text = `<b>${titleText}</b>${bodyText ? `\n${bodyText}` : ""}`;
    let useMarkup = Boolean(url);
    let markupRetried = false;
    let retries = 0;

    while (true) {
      let res: Response;
      try {
        res = await send(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chat,
            text,
            parse_mode: "HTML",
            ...(useMarkup && url ? { reply_markup: { inline_keyboard: [[{ text: "Mở trên điện thoại", url }]] } } : {}),
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (err) {
        if (retries < MAX_RETRIES) {
          retries++;
          await sleep(Math.min(MAX_RETRY_AFTER_MS, 500 * retries));
          continue;
        }
        console.warn(`Không gửi được thông báo Telegram: ${(err as Error).message}`);
        return;
      }

      if (res.ok) return;
      const bodyText = await res.text().catch(() => "");

      if (res.status === 400 && useMarkup && !markupRetried) {
        useMarkup = false;
        markupRetried = true;
        continue;
      }
      if (res.status === 429 && retries < MAX_RETRIES) {
        retries++;
        await sleep(retryAfterMs(res, bodyText, retries));
        continue;
      }
      console.warn(`Telegram không nhận thông báo (${res.status}): ${bodyText.slice(0, 200)}`);
      return;
    }
  };

  const notify = ((title: string, body: string, path?: string) => {
    const url = buildButtonUrl(base, path);
    if (pending.size >= MAX_PENDING) {
      console.warn("Hàng đợi thông báo Telegram đầy (mất mạng?): bỏ thông báo mới.");
      return;
    }
    const task = last.then(() => deliver(title, body, url));
    last = task;
    pending.add(task);
    task.finally(() => pending.delete(task));
  }) as PhoneNotifier;

  notify.flush = async () => {
    while (pending.size > 0) {
      await Promise.allSettled([...pending]);
    }
  };

  return notify;
}
