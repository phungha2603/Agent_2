import { createHash } from "node:crypto";
import { readdir, rm, stat, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClipTools } from "./clipTools.js";
import type { RenderInput } from "./types.js";

export interface RenderOptions {
  /** Faster encoding for intermediate polishing passes (ultrafast / higher CRF). */
  draft?: boolean;
  /** Optional background music volume calculated from LUFS by the caller. */
  musicVolume?: number;
}

export interface Renderer {
  /** Renders `final.mp4` and `thumbnail.png` into jobDir, whose files the composition reads by name. */
  render(
    jobDir: string,
    input: RenderInput,
    onProgress: (pct: number) => void,
    signal?: AbortSignal,
    opts?: RenderOptions,
  ): Promise<{ video: string; thumbnail: string; loudness?: { before: number; after: number } }>;
  /** Renders only the thumbnail, to `name` in jobDir (new text, same picture). */
  thumbnail?(jobDir: string, input: RenderInput, name: string): Promise<string>;
  /** Cleans up any cached Remotion webpack bundle directory. */
  close?(): Promise<void>;
}

const REMOTION_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "remotion");
const ENTRY = path.join(REMOTION_DIR, "index.ts");
const ORPHAN_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * Remotion: bundles the composition once per server process, swaps `public/`
 * symlink per job, then renders H.264 + AAC and a still for the thumbnail.
 * Remotion fetches its own headless Chrome on first use (~100 MB) and ships its own ffmpeg.
 * Licence: free for individuals and companies of up to 3 people.
 */
/** Chrome tabs drawing frames at once. Remotion's own default is half the cores (5 here), which held every core at 100%. */
export const RENDER_CONCURRENCY = 3;
/** Decoded clip frames kept in memory; Remotion's default is up to half of what is free. */
export const VIDEO_CACHE_BYTES = 2 * 1024 ** 3;

async function entryFingerprint(): Promise<string> {
  const hash = createHash("sha1");
  try {
    const names = (await readdir(REMOTION_DIR)).sort();
    for (const name of names) {
      const s = await stat(path.join(REMOTION_DIR, name)).catch(() => null);
      if (s?.isFile()) hash.update(`${name}:${s.size}:${Math.floor(s.mtimeMs)}|`);
    }
  } catch {
    hash.update(ENTRY);
  }
  return hash.digest("hex").slice(0, 12);
}

/** Non-blocking cleanup of stale Remotion bundle temp dirs left behind by crashed processes. */
function sweepOrphanedBundles(): void {
  const tmp = os.tmpdir();
  const cutoff = Date.now() - ORPHAN_MAX_AGE_MS;
  void readdir(tmp)
    .then(async (entries) => {
      for (const name of entries) {
        if (!name.startsWith("remotion-webpack-bundle-")) continue;
        const full = path.join(tmp, name);
        const s = await stat(full).catch(() => null);
        if (s?.isDirectory() && s.mtimeMs < cutoff) {
          await rm(full, { recursive: true, force: true }).catch(() => {});
        }
      }
    })
    .catch(() => {});
}

/** ffmpeg brings the sound to platform loudness after Remotion renders (unset = "ffmpeg" on PATH). */
export function createRemotionRenderer(opts: { ffmpeg?: string; concurrency?: number; videoCacheBytes?: number } = {}): Renderer {
  const concurrency = opts.concurrency ?? RENDER_CONCURRENCY;
  const offthreadVideoCacheSizeInBytes = opts.videoCacheBytes ?? VIDEO_CACHE_BYTES;

  sweepOrphanedBundles();

  type CachedBundle = {
    fingerprint: string;
    serveUrl: string;
    renderer: typeof import("@remotion/renderer");
  };
  let cached: CachedBundle | null = null;
  let serial: Promise<unknown> = Promise.resolve();

  function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = serial.then(fn, fn);
    serial = next.catch(() => {});
    return next;
  }

  /** Reuses one webpack bundle per server process and repoints its `public` symlink to `jobDir`. */
  async function withBundle<T>(jobDir: string, run: (r: CachedBundle["renderer"] & { serveUrl: string }) => Promise<T>): Promise<T> {
    return runExclusive(async () => {
      const fp = await entryFingerprint();
      if (cached && cached.fingerprint !== fp) {
        const old = cached.serveUrl;
        cached = null;
        await rm(old, { recursive: true, force: true }).catch(() => {});
      }
      if (!cached) {
        // Imported lazily: these pull in webpack and esbuild, which the rest of the dashboard never needs.
        const { bundle } = await import("@remotion/bundler");
        const renderer = await import("@remotion/renderer");
        const serveUrl = await bundle({
          entryPoint: ENTRY,
          publicDir: jobDir,
          symlinkPublicDir: true,
          // The sources use NodeNext-style ".js" import paths for .ts/.tsx files.
          webpackOverride: (config) => ({
            ...config,
            resolve: { ...config.resolve, extensionAlias: { ".js": [".tsx", ".ts", ".js"] } },
          }),
        });
        cached = { fingerprint: fp, serveUrl, renderer };
      } else {
        const publicLink = path.join(cached.serveUrl, "public");
        await rm(publicLink, { recursive: true, force: true }).catch(() => {});
        await symlink(path.resolve(jobDir), publicLink);
      }
      return await run({ serveUrl: cached.serveUrl, ...cached.renderer });
    });
  }

  async function still(r: CachedBundle["renderer"] & { serveUrl: string }, inputProps: Record<string, unknown>, output: string) {
    const composition = await r.selectComposition({ serveUrl: r.serveUrl, id: "Thumbnail", inputProps });
    await r.renderStill({ composition, serveUrl: r.serveUrl, output, inputProps, imageFormat: "png", offthreadVideoCacheSizeInBytes });
  }

  return {
    render(jobDir, input, onProgress, signal, renderOpts) {
      // Stopped while waiting for its turn: the listener below would never fire.
      if (signal?.aborted) return Promise.reject(new Error("đã dừng"));
      const draft = Boolean(renderOpts?.draft);
      const effectiveInput: RenderInput =
        renderOpts?.musicVolume !== undefined && Number.isFinite(renderOpts.musicVolume) && input.music
          ? { ...input, music: { ...input.music, volume: renderOpts.musicVolume } }
          : input;
      return withBundle(jobDir, async (r) => {
        if (signal?.aborted) throw new Error("đã dừng");
        const inputProps = effectiveInput as unknown as Record<string, unknown>;
        const cancel = r.makeCancelSignal();
        const onAbort = () => cancel.cancel();
        signal?.addEventListener("abort", onAbort, { once: true });

        try {
          const composition = await r.selectComposition({ serveUrl: r.serveUrl, id: "Video", inputProps });
          if (signal?.aborted) throw new Error("đã dừng");
          const video = path.join(jobDir, "final.mp4");
          await r.renderMedia({
            composition,
            serveUrl: r.serveUrl,
            codec: "h264",
            audioCodec: "aac",
            outputLocation: video,
            inputProps,
            concurrency,
            offthreadVideoCacheSizeInBytes,
            cancelSignal: cancel.cancelSignal,
            ...(draft ? { x264Preset: "ultrafast" as const, crf: 26 } : { crf: 18 }),
            onProgress: ({ progress }) => onProgress(Math.round(progress * 100)),
          });

          if (signal?.aborted) throw new Error("đã dừng");
          const loudness = draft ? undefined : await createClipTools(opts.ffmpeg).loudnorm!(video, signal);
          if (signal?.aborted) throw new Error("đã dừng");
          const thumbnail = path.join(jobDir, "thumbnail.png");
          await still(r, inputProps, thumbnail);
          if (signal?.aborted) throw new Error("đã dừng");
          return { video, thumbnail, loudness };
        } finally {
          signal?.removeEventListener("abort", onAbort);
        }
      });
    },
    async thumbnail(jobDir, input, name) {
      const out = path.join(jobDir, name);
      await withBundle(jobDir, (r) => still(r, input as unknown as Record<string, unknown>, out));
      return out;
    },
    async close() {
      await runExclusive(async () => {
        if (!cached) return;
        const dir = cached.serveUrl;
        cached = null;
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      });
    },
  };
}
