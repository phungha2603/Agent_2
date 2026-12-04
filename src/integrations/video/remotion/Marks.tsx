import React from "react";
import { Easing, Img, staticFile, useVideoConfig } from "remotion";
import type { Mark } from "../types.js";
import { ACCENT, FONT, layoutOf } from "./layout.js";

/**
 * A pointer over a still shot: the thing the narration names gets an outline,
 * an arrow or a magnifier, and at most three words. It is drawn by code over
 * a picture that stays whole, so the label is sharp and nothing in the
 * picture warps — the clarity an AI clip cannot give.
 *
 * Positions come from the picture (percent), carried through the shot's crop:
 * the crop scales around `focus`, so a point p lands at focus + (p − focus) ×
 * scale. The pictures are drawn in the frame's own shape, so the picture's
 * percent is the frame's percent.
 */

const INK = "rgba(17,18,20,0.82)";
const UNDER = "rgba(17,18,20,0.6)";
const DRAW_SEC = 0.35;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
const ease = (v: number) => Easing.out(Easing.cubic)(Math.min(1, Math.max(0, v)));

interface Props {
  mark: Mark;
  /** Seconds into the shot. */
  t: number;
  /** The shot's crop as it is on this frame. */
  scale: number;
  focus: { x: number; y: number };
  image: string;
  captionTop: boolean;
}

export function MarkView({ mark, t, scale, focus, image, captionTop }: Props) {
  const { width: W, height: H } = useVideoConfig();
  const box = mark.box;
  const since = t - (mark.at ?? 0.3);
  if (!box || since < 0) return null;
  const unit = Math.min(W, H) / 100;
  const wUnit = W / 100;
  const L = layoutOf(W, H);
  const px = (x: number) => (W * (focus.x + (x - focus.x) * scale)) / 100;
  const py = (y: number) => (H * (focus.y + (y - focus.y) * scale)) / 100;
  // Where captions and the platforms' buttons are not.
  const captionBlock = wUnit * L.caption * 3.4;
  const safe = { left: wUnit * 5, right: W - wUnit * L.right, top: wUnit * L.label + (captionTop ? captionBlock : 0), bottom: H - wUnit * L.edge - (captionTop ? 0 : captionBlock) };
  const pad = Math.max(unit * 1.2, 0.08 * Math.min(px(box.x + box.w) - px(box.x), py(box.y + box.h) - py(box.y)));
  // A thing that runs to the edge of the frame is outlined just inside it, so the outline closes.
  const inset = unit * 1.5;
  const x0 = Math.max(inset, px(box.x) - pad);
  const y0 = Math.max(inset, py(box.y) - pad);
  const bw = Math.min(W - inset, px(box.x + box.w) + pad) - x0;
  const bh = Math.min(H - inset, py(box.y + box.h) + pad) - y0;
  if (bw <= 0 || bh <= 0) return null;
  const cx = x0 + bw / 2;
  const cy = y0 + bh / 2;
  const drawn = ease(since / DRAW_SEC);
  const shown = ease((since - 0.2) / 0.2);

  const font = wUnit * L.caption * 0.85;
  const maxChipW = Math.max(unit * 20, (safe.right - safe.left) * 0.72);
  const chipW = mark.label ? Math.min(mark.label.length * font * 0.58 + unit * 2.8, maxChipW) : 0;
  const chipH = mark.label ? font * 1.3 + unit * 1.4 : 0;
  const chip = (x: number, y: number) =>
    mark.label ? (
      <div
        style={{
          position: "absolute",
          left: x - chipW / 2,
          top: y - chipH / 2,
          width: chipW,
          maxWidth: maxChipW,
          height: chipH,
          padding: `0 ${unit * 1.2}px`,
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: INK,
          borderRadius: unit * 0.8,
          color: "#ffffff",
          fontFamily: FONT,
          fontWeight: 600,
          fontSize: font,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          opacity: shown,
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>{mark.label}</span>
      </div>
    ) : null;
  const stroke = unit * 0.55;
  // A line is drawn twice: a dark one underneath keeps the amber visible on a bright picture.
  const line = (x1: number, y1: number, x2: number, y2: number, part = 1) => {
    const ex = x1 + (x2 - x1) * part;
    const ey = y1 + (y2 - y1) * part;
    return (
      <>
        <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={UNDER} strokeWidth={stroke * 1.9} strokeLinecap="round" />
        <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={ACCENT} strokeWidth={stroke} strokeLinecap="round" />
      </>
    );
  };
  const svg = (children: React.ReactNode) => (
    <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      {children}
    </svg>
  );
  const outline = (width: number) => {
    const rx = bw / bh < 1.5 && bh / bw < 1.5 ? Math.min(bw, bh) / 2 : Math.min(bw, bh) * 0.3;
    const common = { x: x0, y: y0, width: bw, height: bh, rx, fill: "none", pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - drawn, strokeLinecap: "round" as const };
    return (
      <>
        <rect {...common} stroke={UNDER} strokeWidth={width * 1.9} />
        <rect {...common} stroke={ACCENT} strokeWidth={width} />
      </>
    );
  };
  // Above the thing when there is room, else below it.
  const above = (room: number) => y0 - room >= safe.top;

  if (mark.kind === "arrow") {
    const side = cx < W / 2 ? 1 : -1;
    const up = cy - unit * 22 >= safe.top ? -1 : 1;
    const tx = clamp(cx + side * unit * 17, safe.left + chipW / 2, safe.right - chipW / 2);
    const ty = clamp(cy + up * unit * 15, safe.top + chipH / 2, safe.bottom - chipH / 2);
    const len = Math.hypot(cx - tx, cy - ty) || 1;
    const ux = (cx - tx) / len;
    const uy = (cy - ty) / len;
    // Exit distance from the label chip along (ux, uy), clamped so the arrow never inverts on tight targets.
    const exit = mark.label
      ? Math.min(Math.abs(ux) > 1e-4 ? chipW / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-4 ? chipH / 2 / Math.abs(uy) : Infinity)
      : 0;
    const startDist = exit + (mark.label ? unit * 0.8 : 0);
    const stop = Math.max(0, len - Math.min(bw, bh) * 0.3);
    const head = unit * 2.2;
    const hasArrow = stop > startDist + head * 0.4;
    const sx = tx + ux * startDist;
    const sy = ty + uy * startDist;
    const shaftEnd = Math.max(startDist, stop - head * 0.6);
    const ex = tx + ux * stop;
    const ey = ty + uy * stop;
    const tip = `${ex},${ey} ${ex - ux * head - uy * head * 0.55},${ey - uy * head + ux * head * 0.55} ${ex - ux * head + uy * head * 0.55},${ey - uy * head - ux * head * 0.55}`;
    return (
      <>
        {hasArrow
          ? svg(
              <>
                {line(sx, sy, tx + ux * shaftEnd, ty + uy * shaftEnd, drawn)}
                {drawn > 0.85 ? <polygon points={tip} fill={ACCENT} stroke={UNDER} strokeWidth={stroke * 0.5} /> : null}
              </>,
            )
          : null}
        {chip(tx, ty)}
      </>
    );
  }

  if (mark.kind === "loupe") {
    const D = unit * 34;
    const gap = unit * 3;
    const over = above(D + gap);
    const lx = clamp(cx, safe.left + D / 2, safe.right - D / 2);
    const ly = clamp(over ? y0 - gap - D / 2 : y0 + bh + gap + D / 2, safe.top + D / 2, safe.bottom - D / 2);
    // Twice as large at least, and as much as fills the glass with the thing.
    const m = clamp((D * 0.8) / Math.max(bw, bh), 1.8, 3.5);
    const S = scale * m;
    const mx = box.x + box.w / 2;
    const my = box.y + box.h / 2;
    const grow = 0.6 + 0.4 * drawn;
    return (
      <>
        {svg(
          <>
            {outline(stroke * 0.7)}
            {line(cx, over ? y0 : y0 + bh, lx, ly + (over ? D / 2 : -D / 2), drawn)}
          </>,
        )}
        <div
          style={{
            position: "absolute",
            left: lx - D / 2,
            top: ly - D / 2,
            width: D,
            height: D,
            borderRadius: "50%",
            overflow: "hidden",
            border: `${stroke}px solid ${ACCENT}`,
            outline: `${stroke * 0.45}px solid ${UNDER}`,
            boxSizing: "border-box",
            opacity: drawn,
            transform: `scale(${grow.toFixed(3)})`,
          }}
        >
          <Img src={staticFile(image)} style={{ position: "absolute", width: W * S, height: H * S, maxWidth: "none", left: D / 2 - stroke - (W * S * mx) / 100, top: D / 2 - stroke - (H * S * my) / 100, objectFit: "cover", objectPosition: `${focus.x}% ${focus.y}%` }} />
        </div>
        {chip(lx, clamp(over ? ly - D / 2 : ly + D / 2, safe.top + chipH / 2, safe.bottom - chipH / 2))}
      </>
    );
  }

  const gap = unit * 2.4;
  const over = above(chipH + gap);
  const tx = clamp(cx, safe.left + chipW / 2, safe.right - chipW / 2);
  const ty = clamp(over ? y0 - gap - chipH / 2 : y0 + bh + gap + chipH / 2, safe.top + chipH / 2, safe.bottom - chipH / 2);
  return (
    <>
      {svg(
        <>
          {outline(stroke)}
          {mark.label && shown > 0 ? line(cx, over ? y0 : y0 + bh, tx, ty + (over ? chipH / 2 : -chipH / 2), shown) : null}
        </>,
      )}
      {chip(tx, ty)}
    </>
  );
}
