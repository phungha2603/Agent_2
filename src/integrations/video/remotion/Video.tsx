import React from "react";
import { AbsoluteFill, Composition, Easing, Html5Audio, Img, OffthreadVideo, Sequence, Still, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { RenderInput, Shot } from "../types.js";

/**
 * The two compositions the renderer uses: the video itself and its
 * thumbnail. Every file (audio, images) lives in the job folder, which the
 * bundler serves as the public dir, so `staticFile(name)` reaches it.
 *
 * The look follows the playbook's design rules: quiet chrome, one bright
 * thing (the picture), captions on a neutral backing, no glow or gradient
 * text, motion only where it carries meaning (a slow push-in on each frame).
 */

const FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';
/** Muse's clips are 10 s, fixed; past that the still picture behind the clip shows. */
const CLIP_SEC = 10;

// Remotion types composition props as a plain record.
type Props = RenderInput & Record<string, unknown>;

const DEFAULT_PROPS: Props = { format: "long", fps: 30, title: "", thumbnailText: "", scenes: [] };

const size = (format: RenderInput["format"]) => (format === "short" ? { width: 1080, height: 1920 } : format === "square" ? { width: 1080, height: 1080 } : { width: 1920, height: 1080 });
const thumbSize = (format: RenderInput["format"]) => (format === "short" ? { width: 1080, height: 1920 } : format === "square" ? { width: 1080, height: 1080 } : { width: 1280, height: 720 });

/** Caption and label sizes per frame shape, in percent of the width. */
/**
 * Text stays inside the platforms' safe zone: on vertical video Shorts,
 * Reels and TikTok cover roughly the bottom quarter (channel name,
 * description), a column on the right (like, comment, share) and the top
 * tabs. edge = caption height above the bottom, right = margin kept clear
 * on the right, both in percent of the width.
 */
const LAYOUT = {
  tall: { edge: 60, label: 18, labelSize: 6, caption: 5.6, right: 16 },
  square: { edge: 8, label: 6, labelSize: 4.6, caption: 4.2, right: 6 },
  wide: { edge: 5, label: 4, labelSize: 3, caption: 2.6, right: 6 },
};

const ACCENT = "#f5c451";
const fadeIn = (t: number, at: number) => interpolate(t, [at, at + 0.35], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

/**
 * A compare/process diagram drawn by code (no image model, so no misspelt
 * text): a title, then the items one after another — two sides for a
 * comparison of two, numbered steps for a process.
 */
function GraphicCard({ g, t, unit, tall }: { g: NonNullable<RenderInput["scenes"][number]["graphic"]>; t: number; unit: number; tall: boolean }) {
  const item = (text: string, k: number, extra: React.CSSProperties = {}) => (
    <div
      key={k}
      style={{
        opacity: fadeIn(t, 0.4 + k * 0.45),
        transform: `translateY(${(1 - fadeIn(t, 0.4 + k * 0.45)) * unit}px)`,
        background: "rgba(255,255,255,0.08)",
        border: "1px solid rgba(255,255,255,0.16)",
        borderRadius: unit * 1.2,
        padding: `${unit * (tall ? 2.2 : 1.2)}px ${unit * (tall ? 3 : 1.8)}px`,
        fontSize: unit * (tall ? 4.6 : 2.4),
        lineHeight: 1.25,
        ...extra,
      }}
    >
      {text}
    </div>
  );
  const sides = g.kind === "compare" && g.items.length === 2;
  return (
    <div style={{ position: "absolute", left: unit * 6, right: unit * (tall ? 16 : 6), top: unit * (tall ? 24 : 5), bottom: unit * (tall ? 82 : 10), color: "#ffffff", fontFamily: FONT, display: "flex", flexDirection: "column", justifyContent: "center", gap: unit * (tall ? 2.4 : 1.2) }}>
      {g.title ? <div style={{ fontWeight: 700, fontSize: unit * (tall ? 6 : 3.4), opacity: fadeIn(t, 0.1), borderLeft: `${unit * 0.8}px solid ${ACCENT}`, paddingLeft: unit * 2 }}>{g.title}</div> : null}
      {sides ? (
        <div style={{ display: "flex", flexDirection: tall ? "column" : "row", alignItems: "stretch", gap: unit * 2 }}>
          {item(g.items[0], 0, { flex: 1 })}
          <div style={{ alignSelf: "center", color: ACCENT, fontWeight: 700, fontSize: unit * (tall ? 5 : 2.6), opacity: fadeIn(t, 0.7) }}>vs</div>
          {item(g.items[1], 1, { flex: 1 })}
        </div>
      ) : (
        g.items.map((x, k) => item(g.kind === "process" ? `${k + 1}. ${x}` : `• ${x}`, k))
      )}
    </div>
  );
}

/** Caption text with the planned words in the accent colour (matched case-insensitively). */
function highlight(text: string, words: string[] = []): React.ReactNode {
  const list = words.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!list.length) return text;
  const esc = list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${esc.join("|")})`, "gi"));
  return parts.map((p, i) => (list.some((w) => w.toLowerCase() === p.toLowerCase()) ? <span key={i} style={{ color: ACCENT, fontWeight: 700 }}>{p}</span> : p));
}

const ENTER_SEC = 0.45;

/**
 * Word-by-word captions: the word being said sits on an accent block, the
 * words already said stay white, the ones to come are dimmed; emphasised
 * words keep the accent colour.
 */
function WordCaption({ caption, t, emphasis }: { caption: SceneProps["captions"][number]; t: number; emphasis?: string[] }) {
  if (!caption.words?.length) return <>{highlight(caption.text, emphasis)}</>;
  const marked = (w: string) => (emphasis ?? []).some((e) => e.toLowerCase().split(/\s+/).includes(w.toLowerCase().replace(/[^\p{L}\p{N}%]/gu, "")));
  return (
    <>
      {caption.words.map((w, k) => {
        const now = t >= w.start && t < w.end;
        const past = t >= w.end;
        // A quick pop when the word starts: present, not bouncy.
        const pop = now ? interpolate(t, [w.start, w.start + 0.08], [1.12, 1.06], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;
        return (
          <React.Fragment key={k}>
            {k ? " " : ""}
            <span
              style={{
                display: "inline-block",
                padding: "0 0.12em",
                borderRadius: "0.18em",
                transform: `scale(${pop})`,
                background: now ? ACCENT : "transparent",
                color: now ? "#111214" : marked(w.text) ? ACCENT : "#ffffff",
                opacity: now || past ? 1 : 0.55,
                fontWeight: now || marked(w.text) ? 700 : 500,
              }}
            >
              {w.text}
            </span>
          </React.Fragment>
        );
      })}
    </>
  );
}

/** How a scene comes in: opacity and transform over its first moments. */
/** Frames a non-cut transition overlaps the scene before: the new scene fades in over the old one, not out of black. */
export const XFADE_FRAMES = 6;

/** How a scene comes in, t from the start of its overlap: blended over the previous scene, never from black. */
function entrance(kind: RenderInput["scenes"][number]["transition"], t: number, width: number, blendSec: number): { opacity: number; transform: string } {
  if (kind === "cut" || blendSec <= 0) return { opacity: 1, transform: "none" };
  const opacity = interpolate(t, [0, blendSec], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.sin) });
  const ease = Easing.out(Easing.cubic)(Math.min(1, Math.max(0, t / ENTER_SEC)));
  if (kind === "slide") return { opacity, transform: `translateX(${(1 - ease) * width * 0.06}px)` };
  if (kind === "zoom") return { opacity, transform: `scale(${1.08 - 0.08 * ease})` };
  return { opacity, transform: "none" };
}

/** The transition into a scene: scene 1 always cuts in (its first frame is a picture); unset = cut on vertical/square, fade on horizontal. */
const transitionOf = (scene: SceneProps, index: number, wide: boolean) => (index === 0 ? "cut" : (scene.transition ?? (wide ? "fade" : "cut")));

/** How long the takeaway card stays up (the captions are hidden meanwhile). */
const TAKEAWAY_SEC = 2.5;
/** The video's main takeaway stays longer, so it is the line people remember. */
const KEY_SEC = 3.5;

/** What a phone in a hand does: a drift of a few pixels, never still, never smooth. */
function handheld(t: number, unit: number, seed: number, amount: number): string {
  const x = Math.sin(t * 1.3 + seed) * 0.6 + Math.sin(t * 2.9 + seed * 2) * 0.3;
  const y = Math.cos(t * 1.1 + seed * 3) * 0.5 + Math.sin(t * 2.3 + seed) * 0.25;
  return `translate(${(x * unit * 0.25 * amount).toFixed(2)}px, ${(y * unit * 0.25 * amount).toFixed(2)}px)`;
}

type SceneProps = RenderInput["scenes"][number];

function clipsOf(scene: SceneProps): { file: string; sec: number }[] {
  return scene.clips?.length ? scene.clips : scene.clip ? [{ file: scene.clip, sec: scene.clipSec ?? CLIP_SEC }] : [];
}

/** One shot: a crop of the picture, or a window of one of the scene's clips over it. */
function ShotView({ shot, scene, seed }: { shot: Shot; scene: SceneProps; seed: number }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const t = frame / fps;
  const unit = width / 100;
  const contain = scene.clipFit === "contain";
  const card = contain || Boolean(scene.graphic);
  const focus = `${shot.focus?.x ?? 50}% ${shot.focus?.y ?? 50}%`;
  // A punch snaps in from a wider frame; any other shot only settles a hair, so nothing floats.
  const settle =
    shot.cut === "punch"
      ? interpolate(t, [0, 0.22], [0.86, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) })
      : 1 + 0.015 * Easing.inOut(Easing.sin)(Math.min(1, t / Math.max(0.5, shot.sec)));
  const scale = card ? 1 : Math.max(1, (shot.zoom ?? 1) * settle);
  const clip = shot.source === "clip" ? clipsOf(scene)[shot.clip ?? 0] : undefined;
  const motion = card ? "" : handheld(t, unit, seed, clip ? 0.5 : 1);
  return (
    <AbsoluteFill style={{ transform: `${motion} scale(${scale.toFixed(4)})`, transformOrigin: focus }}>
      <Img src={staticFile(scene.image)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: focus, ...(card ? { filter: `blur(${unit * 2}px) brightness(0.45)` } : {}) }} />
      {clip ? (
        <OffthreadVideo
          src={staticFile(clip.file)}
          muted
          trimBefore={Math.round((shot.from ?? 0) * fps)}
          playbackRate={shot.rate ?? 1}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: contain ? "contain" : "cover", objectPosition: contain ? "50% 50%" : focus }}
        />
      ) : null}
    </AbsoluteFill>
  );
}

function SceneView({ scene, index, lead }: { scene: RenderInput["scenes"][number]; index: number; lead: number }) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  // The scene's own clock (voice, captions, text) starts after the overlap with the scene before.
  const t = Math.max(0, (frame - lead) / fps);
  const enter = entrance(transitionOf(scene, index, width > height), frame / fps, width, lead / fps);
  const caption = scene.captions.find((c) => t >= c.start && t < c.end);
  const L = LAYOUT[height > width ? "tall" : height === width ? "square" : "wide"];
  const unit = width / 100;
  const captionTop = scene.captionPosition === "top";
  const contain = scene.clipFit === "contain";
  const sceneSec = (durationInFrames - lead) / fps;
  const shots: Shot[] = scene.shots?.length ? scene.shots : [{ sec: sceneSec, source: scene.clip ? "clip" : "still", clip: 0, from: scene.clipStart ?? 0, rate: scene.rate ?? 1 }];
  let at = 0;
  // The key takeaway stays long enough to read, and leaves before the scene ends.
  // One text layer at a time: while the takeaway card is up the captions step aside, so the card stays short.
  const takeawayStart = index === 0 ? 0 : Math.max(0, scene.textAt ?? 0.2);
  const key = Boolean(scene.key);
  const takeawayEnd = Math.min(sceneSec - 0.3, takeawayStart + (key ? KEY_SEC : TAKEAWAY_SEC));
  const showTakeaway = Boolean(scene.onScreenText) && !scene.graphic && !contain && takeawayEnd - takeawayStart >= 1.2 && t >= takeawayStart && t < takeawayEnd;
  return (
    <AbsoluteFill style={{ backgroundColor: "#111214", opacity: enter.opacity, transform: enter.transform }}>
      {shots.map((shot, k) => {
        // The first shot also covers the overlap, so the blend shows the new picture, not an empty frame.
        const frames = k === shots.length - 1 ? Math.max(1, durationInFrames - at) : Math.max(1, Math.round(shot.sec * fps) + (k === 0 ? lead : 0));
        const el = (
          <Sequence key={k} from={at} durationInFrames={frames}>
            <ShotView shot={shot} scene={scene} seed={index * 7 + k} />
          </Sequence>
        );
        at += frames;
        return el;
      })}
      {scene.graphic ? <GraphicCard g={scene.graphic} t={t} unit={unit} tall={height > width} /> : null}
      <Sequence from={lead} layout="none">
        <Html5Audio src={staticFile(scene.audio)} />
      </Sequence>
      {showTakeaway && key ? (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: `0 ${unit * 7}px` }}>
          <div
            style={{
              padding: `${unit * 2.2}px ${unit * 3}px`,
              borderRadius: unit * 1.4,
              background: ACCENT,
              color: "#111214",
              fontFamily: FONT,
              fontWeight: 800,
              fontSize: unit * L.labelSize * 1.45,
              lineHeight: 1.2,
              textAlign: "center",
              boxShadow: `0 ${unit * 0.8}px ${unit * 3}px rgba(0,0,0,0.45)`,
              opacity: interpolate(t, [takeawayStart, takeawayStart + 0.25, takeawayEnd - 0.4, takeawayEnd], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
              transform: `scale(${0.85 + 0.15 * fadeIn(t, takeawayStart)})`,
            }}
          >
            {scene.onScreenText}
          </div>
        </div>
      ) : showTakeaway ? (
        <div
          style={{
            position: "absolute",
            ...(captionTop ? { bottom: unit * L.edge } : { top: unit * L.label }),
            left: unit * 5,
            padding: `${unit * 1.2}px ${unit * 2}px`,
            borderRadius: unit * 1,
            borderLeft: `${unit * 0.8}px solid ${ACCENT}`,
            background: "rgba(17,18,20,0.82)",
            color: "#ffffff",
            fontFamily: FONT,
            fontWeight: 700,
            fontSize: unit * L.labelSize,
            opacity: interpolate(t, [takeawayStart, takeawayStart + 0.3, takeawayEnd - 0.4, takeawayEnd], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            transform: `translateX(${(1 - fadeIn(t, takeawayStart)) * -unit * 2}px)`,
          }}
        >
          {scene.onScreenText}
        </div>
      ) : null}
      {caption && !showTakeaway ? (
        <div style={{ position: "absolute", left: unit * 6, right: unit * L.right, ...(captionTop ? { top: unit * L.label } : { bottom: unit * L.edge }), display: "flex", justifyContent: "center" }}>
          <span
            style={{
              background: "rgba(17,18,20,0.72)",
              color: "#ffffff",
              fontFamily: FONT,
              fontWeight: 500,
              fontSize: unit * L.caption,
              lineHeight: 1.3,
              padding: `${unit * 0.6}px ${unit * 1.4}px`,
              borderRadius: unit * 0.6,
              textAlign: "center",
            }}
          >
            <WordCaption caption={caption} t={t} emphasis={scene.emphasis} />
          </span>
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

/** Frames where a whoosh plays: scene changes, and punch cuts not right after another whoosh. */
function whooshAt(scenes: SceneProps[], fps: number): { frame: number; volume: number }[] {
  const out: { frame: number; volume: number }[] = [];
  let from = 0;
  for (const [i, scene] of scenes.entries()) {
    const frames = Math.max(1, Math.round(scene.durationSec * fps));
    if (i > 0) out.push({ frame: from, volume: 0.22 });
    let at = from;
    for (const [k, shot] of (scene.shots ?? []).entries()) {
      if (k > 0 && shot.cut === "punch" && at - (out[out.length - 1]?.frame ?? -1e9) > 1.5 * fps) out.push({ frame: at, volume: 0.12 });
      at += Math.round(shot.sec * fps);
    }
    from += frames;
  }
  return out;
}

export function VideoComp(props: Props) {
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const wide = width > height;
  let from = 0;
  const lead = Math.round(0.12 * fps);
  return (
    <AbsoluteFill style={{ backgroundColor: "#111214" }}>
      {props.music ? (
        <Html5Audio
          src={staticFile(props.music.file)}
          loop
          volume={(f) => props.music!.volume * interpolate(f, [0, fps, Math.max(fps + 1, durationInFrames - 1.5 * fps), Math.max(fps + 2, durationInFrames)], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
        />
      ) : null}
      {props.sfx
        ? whooshAt(props.scenes, fps).map((w, k) => (
            <Sequence key={`sfx${k}`} from={Math.max(0, w.frame - lead)} durationInFrames={Math.round(0.45 * fps)}>
              <Html5Audio src={staticFile(props.sfx!)} volume={w.volume} />
            </Sequence>
          ))
        : null}
      {props.scenes.map((scene, i) => {
        const frames = Math.max(1, Math.round(scene.durationSec * fps));
        const lead = transitionOf(scene, i, wide) === "cut" ? 0 : Math.min(XFADE_FRAMES, from);
        const seq = (
          <Sequence key={i} from={from - lead} durationInFrames={frames + lead}>
            <SceneView scene={scene} index={i} lead={lead} />
          </Sequence>
        );
        from += frames;
        return seq;
      })}
    </AbsoluteFill>
  );
}

export function ThumbnailComp(props: Props) {
  const { width } = useVideoConfig();
  const unit = width / 100;
  const first = props.scenes[props.thumbnailScene ?? 0] ?? props.scenes[0];
  return (
    <AbsoluteFill style={{ backgroundColor: "#111214" }}>
      {first ? <Img src={staticFile(first.image)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : null}
      <AbsoluteFill style={{ background: "linear-gradient(to top, rgba(17,18,20,0.85) 0%, rgba(17,18,20,0) 55%)" }} />
      <div
        style={{
          position: "absolute",
          left: unit * 5,
          right: unit * 5,
          bottom: unit * (props.format === "short" ? 12 : props.format === "square" ? 7 : 5),
          color: "#ffffff",
          fontFamily: FONT,
          fontWeight: 600,
          fontSize: unit * (props.format === "short" ? 11 : props.format === "square" ? 9 : 7.5),
          lineHeight: 1.05,
        }}
      >
        {props.thumbnailText}
      </div>
    </AbsoluteFill>
  );
}

export function Root() {
  return (
    <>
      <Composition
        id="Video"
        component={VideoComp}
        defaultProps={DEFAULT_PROPS}
        fps={30}
        width={1920}
        height={1080}
        durationInFrames={30}
        calculateMetadata={({ props }) => ({
          ...size(props.format),
          fps: props.fps,
          durationInFrames: Math.max(1, props.scenes.reduce((n, s) => n + Math.max(1, Math.round(s.durationSec * props.fps)), 0)),
        })}
      />
      <Still id="Thumbnail" component={ThumbnailComp} defaultProps={DEFAULT_PROPS} width={1280} height={720} calculateMetadata={({ props }) => thumbSize(props.format)} />
    </>
  );
}
