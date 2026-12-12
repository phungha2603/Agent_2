/**
 * What a styled film is held to for the viewer who watches on a phone with the sound low (viewer feedback, plan-video-film-feedback.md).
 * The values are copied into the job when the film is ordered, so changing a number later does not make a film already built
 * be built again, and a film without this field keeps the older rules.
 */
import type { SayEntry } from "./pronounce.js";

export interface ViewerRules {
  /** The words the narration of the film should have: the range the writers aim at. */
  words?: [number, number];
  /** The film is followed by its pictures and key words with the sound off: a key text on most scenes, pictures that say the thing itself. */
  sight?: 1;
  /** Real photographs come first and are shown large (see PhotoRules). */
  photos?: PhotoRules;
  /** How the voice says names and abbreviations (pronounce.ts); a copy of the table at the order. */
  say?: SayEntry[];
}

/**
 * How many photographs a film shows and how large the main one is, as shares of the safe width of the frame.
 * `minWidth` is the narrowest download that can fill `main` of the safe width when enlarged by at most FILM_PHOTOS.upscale.
 */
export interface PhotoRules {
  max: number;
  main: number;
  check: number;
  pair: number;
  minWidth: number;
}

/** Measured in the trial of 2026-12-10 (plan-video-film-feedback.md, T6). */
export const FILM_PHOTOS = { max: 12, main: 0.85, check: 0.7, pair: 0.4, upscale: 1.25 };

/** A picture that can be the main photograph of a scene: not a headline screenshot, and wide enough to fill the frame without a blur. */
export const isMainPhoto = (p: { kind: string; width?: number }, rules?: PhotoRules): boolean => !!rules && p.kind !== "headline" && (p.width ?? 0) >= rules.minWidth;

export const viewerOf = (job: object): ViewerRules | undefined => {
  const j = job as { engine?: string; styled?: { viewer?: ViewerRules } };
  return j.engine === "styled" ? j.styled?.viewer : undefined;
};
