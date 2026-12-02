import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClipTools } from "./clipTools.js";
import type { RenderInput } from "./types.js";

export interface Renderer {
  /** Renders `final.mp4` and `thumbnail.png` into jobDir, whose files the composition reads by name. */
  render(jobDir: string, input: RenderInput, onProgress: (pct: number) => void, signal?: AbortSignal): Promise<{ video: string; thumbnail: string; loudness?: { before: number; after: number } }>;
  /** Renders only the thumbnail, to `name` in jobDir (new text, same picture). */
  thumbnail?(jobDir: string, input: RenderInput, name: string): Promise<string>;
}

const ENTRY = path.join(path.dirname(fileURLToPath(import.meta.url)), "remotion", "index.ts");

/**
 * Remotion: bundles the composition with the job folder as its public dir,
 * then renders H.264 + AAC and a still for the thumbnail. Remotion fetches
 * its own headless Chrome on first use (~100 MB) and ships its own ffmpeg.
 * Licence: free for individuals and companies of up to 3 people.
 */
/** Chrome tabs drawing frames at once. Remotion's own default is half the cores (5 here), which held every core at 100%. */
export const RENDER_CONCURRENCY = 3;
/** Decoded clip frames kept in memory; Remotion's default is up to half of what is free. */
export const VIDEO_CACHE_BYTES = 2 * 1024 ** 3;

/** ffmpeg brings the sound to platform loudness after Remotion renders (unset = "ffmpeg" on PATH). */
export function createRemotionRenderer(opts: { ffmpeg?: string; concurrency?: number; videoCacheBytes?: number } = {}): Renderer {
  const concurrency = opts.concurrency ?? RENDER_CONCURRENCY;
  const offthreadVideoCacheSizeInBytes = opts.videoCacheBytes ?? VIDEO_CACHE_BYTES;

  /** Bundles for one render and removes the bundle afterwards: each one left in the temp folder was 400–560 MB. */
  async function withBundle<T>(jobDir: string, run: (r: Awaited<ReturnType<typeof serve>>) => Promise<T>): Promise<T> {
    const r = await serve(jobDir);
    try {
      return await run(r);
    } finally {
      // The job folder is only linked into the bundle: rm removes the link, not what it points to.
      await rm(r.serveUrl, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function serve(jobDir: string) {
    // Imported lazily: these pull in webpack and esbuild, which the rest of the dashboard never needs.
    const { bundle } = await import("@remotion/bundler");
    const renderer = await import("@remotion/renderer");
    const serveUrl = await bundle({
      entryPoint: ENTRY,
      publicDir: jobDir,
      // Linked, not copied: the job's clips and pictures were written to disk again for every render and thumbnail.
      symlinkPublicDir: true,
      // The sources use NodeNext-style ".js" import paths for .ts/.tsx files.
      webpackOverride: (config) => ({
        ...config,
        resolve: { ...config.resolve, extensionAlias: { ".js": [".tsx", ".ts", ".js"] } },
      }),
    });
    return { serveUrl, ...renderer };
  }

  async function still(r: Awaited<ReturnType<typeof serve>>, inputProps: Record<string, unknown>, output: string) {
    const composition = await r.selectComposition({ serveUrl: r.serveUrl, id: "Thumbnail", inputProps });
    await r.renderStill({ composition, serveUrl: r.serveUrl, output, inputProps, imageFormat: "png", offthreadVideoCacheSizeInBytes });
  }

  return {
    render(jobDir, input, onProgress, signal) {
      // Stopped while waiting for its turn: the listener below would never fire.
      if (signal?.aborted) return Promise.reject(new Error("đã dừng"));
      return withBundle(jobDir, async (r) => {
        const inputProps = input as unknown as Record<string, unknown>;
        const cancel = r.makeCancelSignal();
        signal?.addEventListener("abort", () => cancel.cancel(), { once: true });

        const composition = await r.selectComposition({ serveUrl: r.serveUrl, id: "Video", inputProps });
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
          onProgress: ({ progress }) => onProgress(Math.round(progress * 100)),
        });

        const loudness = await createClipTools(opts.ffmpeg).loudnorm!(video);
        const thumbnail = path.join(jobDir, "thumbnail.png");
        await still(r, inputProps, thumbnail);
        return { video, thumbnail, loudness };
      });
    },
    async thumbnail(jobDir, input, name) {
      const out = path.join(jobDir, name);
      await withBundle(jobDir, (r) => still(r, input as unknown as Record<string, unknown>, out));
      return out;
    },
  };
}
