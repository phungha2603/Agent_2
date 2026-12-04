/**
 * When a usage-limit error says when the quota comes back ("You've hit your
 * 5-hour limit · resets 7:50pm (Asia/Saigon)"), the moment to try again —
 * a couple of minutes after that time, in this machine's local time, rolled
 * to tomorrow if it has already passed today. Undefined for any other error,
 * which keeps the normal short retries.
 */
export function quotaResumeAt(message: string, now: Date, bufferMs = 2 * 60_000): Date | undefined {
  if (!/(usage|5-hour|weekly|session)?\s*limit|out of usage credits|quota/i.test(message)) return undefined;
  // A clock time only ("7:50pm", "9am", "23:00"): "resets 5 seconds" / "resets in 3 hours" are durations, not times of day.
  const m = message.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?![\w:])\s*(?:\(([^)]+)\))?/i);
  if (!m || (m[2] === undefined && !m[3])) return undefined;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const ampm = m[3]?.toLowerCase();
  if (hour > 23 || minute > 59) return undefined;
  if (ampm === "pm" && hour < 12) hour += 12;
  if (ampm === "am" && hour === 12) hour = 0;
  const offset = m[4] ? zoneOffsetMinutes(m[4].trim(), now) : undefined;
  if (offset === undefined) {
    const at = new Date(now);
    at.setHours(hour, minute, 0, 0);
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
    return new Date(at.getTime() + bufferMs);
  }
  // The message names a zone: read the clock time in that zone, not this machine's.
  const wallNow = now.getTime() + offset * 60_000;
  const wall = new Date(wallNow);
  wall.setUTCHours(hour, minute, 0, 0);
  if (wall.getTime() <= wallNow) wall.setUTCDate(wall.getUTCDate() + 1);
  return new Date(wall.getTime() - offset * 60_000 + bufferMs);
}

/** Minutes east of UTC for "UTC", "GMT+7", "UTC-05:30" or an IANA name; undefined when it isn't a zone we can read. */
function zoneOffsetMinutes(zone: string, at: Date): number | undefined {
  if (/^(?:utc|gmt|z)$/i.test(zone)) return 0;
  const named = zone.match(/^(?:utc|gmt)\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i);
  if (named) return (named[1] === "-" ? -1 : 1) * (Number(named[2]) * 60 + Number(named[3] ?? 0));
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value;
    if (!part) return undefined;
    if (part === "GMT") return 0;
    const m = part.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : undefined;
  } catch {
    return undefined;
  }
}

export function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
