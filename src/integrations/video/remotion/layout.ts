/** What the picture layers and the layers drawn over them share. */

export const FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';

export const ACCENT = "#f5c451";

/** Caption and label sizes per frame shape, in percent of the width. */
/**
 * Text stays inside the platforms' safe zone: on vertical video Shorts,
 * Reels and TikTok cover roughly the bottom quarter (channel name,
 * description), a column on the right (like, comment, share) and the top
 * tabs. edge = caption height above the bottom, right = margin kept clear
 * on the right, both in percent of the width.
 */
export const LAYOUT = {
  tall: { edge: 60, label: 18, labelSize: 6, caption: 5.6, right: 16 },
  square: { edge: 8, label: 6, labelSize: 4.6, caption: 4.2, right: 6 },
  wide: { edge: 5, label: 4, labelSize: 3, caption: 2.6, right: 6 },
};

export const layoutOf = (width: number, height: number) => LAYOUT[height > width ? "tall" : height === width ? "square" : "wide"];
