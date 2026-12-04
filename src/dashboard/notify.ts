import { execFile } from "node:child_process";

/** Tells the CEO something needs them (or finished) while they're not looking at the dashboard. */
/** `path` is the page the message is about (a deep link for the phone); the desktop notifier ignores it. */
export type Notifier = (title: string, body: string, path?: string) => void;

const BATCH_MS = 4000;

/** Control characters (NUL included) make execFile throw; the text goes through argv, never into script source. */
function clean(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
}

/**
 * macOS notifications (Notification Center, with a sound), batched: events
 * within a few seconds of each other — a plan's tasks reaching their
 * checkpoints together — become one notification instead of a burst.
 * Undefined off macOS or with NOTIFY=0.
 */
export function createMacNotifier(opts: { platform?: string; env?: NodeJS.ProcessEnv; show?: (title: string, body: string) => void } = {}): Notifier | undefined {
  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  if (platform !== "darwin" || env.NOTIFY === "0") return undefined;
  const show =
    opts.show ??
    ((title: string, body: string) => {
      try {
        execFile(
          "osascript",
          ["-e", "on run argv", "-e", 'display notification (item 1 of argv) with title (item 2 of argv) sound name "Glass"', "-e", "end run", "--", clean(body), clean(title)],
          () => {
            /* a failed notification must never affect the run */
          },
        );
      } catch {
        /* same: never let a notification crash the server */
      }
    });
  let pending: { title: string; body: string }[] = [];
  let timer: NodeJS.Timeout | null = null;
  const flush = () => {
    timer = null;
    const batch = pending;
    pending = [];
    try {
      if (batch.length === 1) show(`Công ty AI · ${batch[0].title}`, batch[0].body);
      else if (batch.length > 1) show(`Công ty AI · ${batch.length} cập nhật`, batch.map((e) => `${e.title}: ${e.body}`).join(" · "));
    } catch {
      /* a timer callback must never throw */
    }
  };
  return (title, body) => {
    pending.push({ title, body });
    if (!timer) {
      timer = setTimeout(flush, BATCH_MS);
      timer.unref?.();
    }
  };
}
