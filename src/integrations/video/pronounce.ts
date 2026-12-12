/**
 * How the voice says names and abbreviations a Vietnamese text-to-speech reads badly. Chosen by ear in the trial of
 * 2026-12-10 (plan-video-film-feedback.md, T2): most foreign names are better left as written; the few below are not.
 * Only the text sent to the voice changes; subtitles keep the written form.
 */
export interface SayEntry {
  term: string;
  say: string;
}

export const SAY: SayEntry[] = [
  { term: "Barca", say: "Barsa" },
  { term: "check-in", say: "chếch-in" },
  { term: "Znews", say: "Dét niu" },
  { term: "OTP", say: "ô tê pê" },
  { term: "QR", say: "kiu a" },
  { term: "CNBC", say: "xi en bi xi" },
  { term: "SJC", say: "ét di xi" },
];

/** The names of the letters as a Vietnamese speaker spells an abbreviation. */
const LETTERS: Record<string, string> = {
  A: "a", B: "bi", C: "xi", D: "đi", E: "i", F: "ép", G: "gi", H: "hát", I: "ai", J: "di", K: "ca", L: "eo", M: "em",
  N: "en", O: "ô", P: "pê", Q: "kiu", R: "a", S: "ét", T: "tê", U: "diu", V: "vi", W: "đắp liu", X: "ích", Y: "quai", Z: "dét",
};

/** Abbreviations said as one word, or well enough as written: spelling them out would be wrong. */
const AS_WORDS = new Set(["AI", "FIFA", "UEFA", "NATO", "NASA", "ASEAN", "OPEC", "UNESCO", "COVID", "VAR", "WIFI"]);

/** The spelled-out form of an all-capitals abbreviation of 2–5 letters; undefined for anything else or a word said as written. */
export function acronymSay(word: string): string | undefined {
  if (!/^[A-Z]{2,5}$/.test(word) || AS_WORDS.has(word)) return undefined;
  return [...word].map((c) => LETTERS[c]).join(" ");
}

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BOUND = (core: string) => `(?<![\\p{L}\\p{N}])${core}(?![\\p{L}\\p{N}])`;

/**
 * The text as the voice should read it: the entries, longest term first, then the abbreviations not in them.
 * A term is matched as a whole word (so "Barca" leaves "Barcelona" alone); an all-capitals term keeps its case,
 * so "Ai" at the start of a Vietnamese sentence is not an abbreviation.
 */
export function applySay(text: string, entries: SayEntry[]): string {
  let out = text.normalize("NFC");
  for (const e of [...entries].sort((a, b) => b.term.length - a.term.length)) {
    const caps = e.term === e.term.toUpperCase() && /[A-Z]/.test(e.term);
    out = out.replace(new RegExp(BOUND(escape(e.term.normalize("NFC"))), caps ? "gu" : "giu"), e.say);
  }
  return out.replace(new RegExp(BOUND("[A-Z]{2,5}"), "gu"), (w) => acronymSay(w) ?? w);
}
