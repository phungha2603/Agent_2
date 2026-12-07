/**
 * Builds a sanitized environment for child processes spawned by Auto Video,
 * stripping unrelated dashboard/social/API secrets so third-party tools and
 * agent-executed shell commands never inherit credentials they do not need.
 */

const SECRET_EXACT = new Set([
  "DASHBOARD_USER",
  "DASHBOARD_PASSWORD",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
  "FACEBOOK_PAGE_ID",
  "FACEBOOK_PAGE_TOKEN",
  "FACEBOOK_PAGE_ID_EN",
  "FACEBOOK_PAGE_TOKEN_EN",
  "GEMINI_API_KEY",
  "GEMINI_API_KEYS",
  "ANTHROPIC_API_KEY",
  "MUSE_PROXY_USER",
  "MUSE_PROXY_PASS",
  "API_FOOTBALL_KEY",
]);

const SECRET_PATTERNS = [
  /_TOKEN$/i,
  /_SECRET$/i,
  /_PASSWORD$/i,
  /_API_KEY$/i,
  /_API_KEYS$/i,
];

export function childEnv(
  extra: Record<string, string | undefined> = {},
  opts?: { keep?: string[] },
): NodeJS.ProcessEnv {
  const keep = new Set(opts?.keep ?? []);
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (!keep.has(k) && (SECRET_EXACT.has(k) || SECRET_PATTERNS.some((re) => re.test(k)))) continue;
    out[k] = v;
  }
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** Strict voice name validator shared across addVoice, removeVoice, voiceClip, providers and englishTts. */
export const VOICE_NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}_ .-]{0,63}$/u;

export function safeVoiceName(name: string): string | undefined {
  const clean = name.trim().normalize("NFC");
  if (!clean || clean.includes("/") || clean.includes("\\") || clean.includes("..") || clean.includes("\0")) return undefined;
  return VOICE_NAME_RE.test(clean) ? clean : undefined;
}
