/** Secret-looking values. Placeholders like "changeme", "<your-key>", "example" don't count. */
export const GENERIC_SECRET = "mật khẩu/secret gán cứng";

export const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: "khoá riêng (private key)", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { name: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: "API key dạng sk-", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: GENERIC_SECRET, re: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b\s*[:=]\s*["'`]([^"'`\s]{8,})["'`]/i },
];
export const PLACEHOLDER = /change.?me|example|dummy|placeholder|your[_-]|<[^>]+>|\$\{|process\.env|os\.environ|getenv|x{4,}|\*{4,}|test|fake|sample|redacted/i;

/** `text` with every secret-looking value replaced, for anything about to be written to data/ (logs of what the agents saw and said). */
export function redactSecrets(text: string): string {
  let out = text;
  for (const { name, re } of SECRET_PATTERNS) {
    const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    out = out.replace(global, (match, ...groups) => {
      const captured = typeof groups[0] === "string" ? groups[0] : undefined;
      if (PLACEHOLDER.test(captured ?? match)) return match;
      if (name === GENERIC_SECRET && captured) return match.replace(captured, "[redacted]");
      return "[redacted]";
    });
  }
  return out;
}
