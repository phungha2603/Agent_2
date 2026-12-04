import React from "react";
import { AbsoluteFill, Composition, Easing, Html5Audio, Img, OffthreadVideo, Sequence, Still, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { RenderInput, Shot } from "../types.js";
import { ACCENT, FONT, layoutOf } from "./layout.js";
import { MarkView } from "./Marks.js";

/**
 * The two compositions the renderer uses: the video itself and its
 * thumbnail. Every file (audio, images) lives in the job folder, which the
 * bundler serves as the public dir, so `staticFile(name)` reaches it.
 *
 * The look follows the playbook's design rules: quiet chrome, one bright
 * thing (the picture), captions on a neutral backing, no glow or gradient
 * text, motion only where it carries meaning (a slow push-in on each frame).
 */

/** Muse's clips are 10 s, fixed; past that the still picture behind the clip shows. */
const CLIP_SEC = 10;

// Remotion types composition props as a plain record.
type Props = RenderInput & Record<string, unknown>;

const DEFAULT_PROPS: Props = { format: "long", fps: 30, title: "", thumbnailText: "", scenes: [] };

const size = (format: RenderInput["format"]) => (format === "short" ? { width: 1080, height: 1920 } : format === "square" ? { width: 1080, height: 1080 } : { width: 1920, height: 1080 });
const thumbSize = (format: RenderInput["format"]) => (format === "short" ? { width: 1080, height: 1920 } : format === "square" ? { width: 1080, height: 1080 } : { width: 1280, height: 720 });

/** Captions are plain words: a soft shadow keeps them readable where the backing is thin. */
const TEXT_SHADOW = "0 1px 3px rgba(0,0,0,0.6)";

/** Caption text with the planned words in the accent colour (matched case-insensitively). */
function highlight(text: string, words: string[] = []): React.ReactNode {
  const list = words.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!list.length) return text;
  const esc = list.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${esc.join("|")})`, "gi"));
  return parts.map((p, i) => (list.some((w) => w.toLowerCase() === p.toLowerCase()) ? <span key={i} style={{ color: ACCENT, fontWeight: 700 }}>{p}</span> : p));
}

const normWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}%]/gu, "");

/**
 * Word-by-word captions without a moving box: the words to come are dimmed
 * and each one lights up as it is said. Emphasised words are in the accent
 * colour and dim the same way, so the eye is not pulled ahead of the voice.
 */
function WordCaption({ caption, t, emphasis }: { caption: SceneProps["captions"][number]; t: number; emphasis?: string[] }) {
  if (!caption.words?.length) return <>{highlight(caption.text, emphasis)}</>;
  const normWords = caption.words.map((w) => normWord(w.text));
  const hit = new Uint8Array(normWords.length);
  for (const phrase of emphasis ?? []) {
    const parts = phrase.split(/\s+/).map(normWord).filter(Boolean);
    if (!parts.length) continue;
    for (let i = 0; i <= normWords.length - parts.length; i++) {
      if (parts.every((p, j) => normWords[i + j] === p)) {
        for (let j = 0; j < parts.length; j++) hit[i + j] = 1;
      }
    }
  }
  return (
    <>
      {caption.words.map((w, k) => (
        <React.Fragment key={k}>
          {k ? " " : ""}
          <span style={{ color: hit[k] ? ACCENT : "#ffffff", opacity: t >= w.start ? 1 : 0.7, fontWeight: hit[k] ? 700 : 500 }}>{w.text}</span>
        </React.Fragment>
      ))}
    </>
  );
}

/** How long a "zoom" entrance takes to settle. */
const ENTER_SEC = 0.5;

/**
 * Every scene change is a straight cut: two pictures blended over each other
 * (a crossfade, a slide over the old frame) ghost, the classic mark of an
 * auto-edited video. "zoom" is the one entrance left — the new scene's own
 * picture settles from 108 % to 100 %, fast then easing to a stop, never
 * showing an edge. Plans made before this rule may still say "fade"/"slide".
 */
const transitionOf = (scene: SceneProps, index: number) => (index > 0 && scene.transition === "zoom" ? "zoom" : "cut");
const entranceScale = (kind: "cut" | "zoom", t: number) => (kind === "zoom" ? 1.08 - 0.08 * Easing.out(Easing.cubic)(Math.min(1, Math.max(0, t / ENTER_SEC))) : 1);

/** The takeaway card is one line: a long text shrinks down to this share of the size, then is cut with an ellipsis. */
const CARD_MIN = 0.6;

/** How long the takeaway card stays up (the captions are hidden meanwhile). */
const TAKEAWAY_SEC = 3;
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
  const card = contain;
  const focus = `${shot.focus?.x ?? 50}% ${shot.focus?.y ?? 50}%`;
  // A punch snaps in from a wider frame; any other shot only settles a hair, so nothing floats.
  const settle =
    shot.cut === "punch"
      ? interpolate(t, [0, 0.22], [0.86, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) })
      : 1 + 0.015 * Easing.inOut(Easing.sin)(Math.min(1, t / Math.max(0.5, shot.sec)));
  const scale = card ? 1 : Math.max(1, (shot.zoom ?? 1) * settle);
  const clip = shot.source === "clip" ? clipsOf(scene)[shot.clip ?? 0] : undefined;
  const motion = card ? "" : handheld(t, unit, seed, clip ? 0.5 : 1);
  const picture = (
    <AbsoluteFill style={{ transform: `${motion} scale(${scale.toFixed(4)})`, transformOrigin: focus }}>
      <Img src={staticFile(scene.image)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: focus, ...(card ? { filter: `blur(${unit * 2}px) brightness(0.45)` } : {}) }} />
      {clip ? (
        <OffthreadVideo
          src={staticFile(clip.file)}
          muted
          trimBefore={Math.max(0, Math.floor((shot.from ?? 0) * fps))}
          playbackRate={shot.rate ?? 1}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: contain ? "contain" : "cover", objectPosition: contain ? "50% 50%" : focus }}
        />
      ) : null}
    </AbsoluteFill>
  );
  if (!shot.mark || clip || card) return picture;
  return (
    <>
      {picture}
      {/* The mark follows the hand-held drift of the picture, not its zoom: lines and words keep their size. */}
      <AbsoluteFill style={{ transform: motion }}>
        <MarkView mark={shot.mark} t={t} scale={scale} focus={{ x: shot.focus?.x ?? 50, y: shot.focus?.y ?? 50 }} image={scene.image} captionTop={scene.captionPosition === "top"} />
      </AbsoluteFill>
    </>
  );
}

function SceneView({ scene, index }: { scene: RenderInput["scenes"][number]; index: number }) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const t = frame / fps;
  const enterScale = entranceScale(transitionOf(scene, index), t);
  const caption = scene.captions.find((c) => t >= c.start && t < c.end);
  const L = layoutOf(width, height);
  const unit = width / 100;
  const captionTop = scene.captionPosition === "top";
  const contain = scene.clipFit === "contain";
  const sceneSec = durationInFrames / fps;
  const shots: Shot[] = scene.shots?.length ? scene.shots : [{ sec: sceneSec, source: scene.clip ? "clip" : "still", clip: 0, from: scene.clipStart ?? 0, rate: scene.rate ?? 1 }];
  let at = 0;
  // The key takeaway stays long enough to read, and leaves before the scene ends.
  // One text layer at a time: while the takeaway card is up the captions step aside, so the card stays short.
  const takeawayStart = index === 0 ? 0 : Math.max(0, scene.textAt ?? 0.2);
  const key = Boolean(scene.key);
  const takeawayEnd = Math.min(sceneSec - 0.3, takeawayStart + (key ? KEY_SEC : TAKEAWAY_SEC));
  // Room for the card between the left margin and the platform's column on the right; ~0.58 em per character in this weight.
  const cardWidth = 100 - 5 - L.right;
  const cardSize = Math.max(L.labelSize * CARD_MIN, Math.min(L.labelSize, (cardWidth - 4) / (Math.max(1, (scene.onScreenText ?? "").length) * 0.58)));
  const showTakeaway = Boolean(scene.onScreenText) && !contain && takeawayEnd - takeawayStart >= 1.2 && t >= takeawayStart && t < takeawayEnd;
  return (
    <AbsoluteFill style={{ backgroundColor: "#111214" }}>
      {/* Only the picture zooms in; the text over it stays put. */}
      <AbsoluteFill style={{ transform: `scale(${enterScale.toFixed(4)})` }}>
      {shots.map((shot, k) => {
        const frames = k === shots.length - 1 ? Math.max(1, durationInFrames - at) : Math.max(1, Math.round(shot.sec * fps));
        const el = (
          <Sequence key={k} from={at} durationInFrames={frames}>
            <ShotView shot={shot} scene={scene} seed={index * 7 + k} />
          </Sequence>
        );
        at += frames;
        return el;
      })}
      </AbsoluteFill>
      <Html5Audio src={staticFile(scene.audio)} />
      {scene.bed ? (
        // The place's sound runs the length of the scene, eased in and out so a change of place is not a click.
        <Html5Audio
          src={staticFile(scene.bed.file)}
          loop
          volume={(f) => scene.bed!.volume * interpolate(f, [0, 0.25 * fps, Math.max(0.25 * fps + 1, durationInFrames - 0.25 * fps), Math.max(0.25 * fps + 2, durationInFrames)], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}
        />
      ) : null}
      {(scene.spots ?? []).map((s, k) => (
        <Sequence key={`spot${k}`} from={Math.round(s.at * fps)} layout="none">
          <Html5Audio src={staticFile(s.file)} volume={s.volume} />
        </Sequence>
      ))}
      {showTakeaway ? (
        // Always in the top band (the bottom of a vertical video belongs to the captions and the platform's buttons), one line, never over the subject.
        <div
          style={{
            position: "absolute",
            top: unit * L.label,
            left: unit * 5,
            maxWidth: unit * cardWidth,
            padding: `${unit * 1.2}px ${unit * 2}px`,
            borderRadius: unit * 1,
            background: "rgba(17,18,20,0.82)",
            color: "#ffffff",
            fontFamily: FONT,
            fontWeight: 700,
            fontSize: unit * cardSize,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            opacity: interpolate(t, [takeawayStart, takeawayStart + 0.3, takeawayEnd - 0.4, takeawayEnd], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}
        >
          {scene.onScreenText}
        </div>
      ) : null}
      {caption && !showTakeaway ? (
        <div style={{ position: "absolute", left: unit * 6, right: unit * L.right, ...(captionTop ? { top: unit * L.label } : { bottom: unit * L.edge }), display: "flex", justifyContent: "center" }}>
          <span
            style={{
              background: "rgba(17,18,20,0.5)",
              textShadow: TEXT_SHADOW,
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
  const { fps, durationInFrames } = useVideoConfig();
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
        const seq = (
          <Sequence key={i} from={from} durationInFrames={frames}>
            <SceneView scene={scene} index={i} />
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
