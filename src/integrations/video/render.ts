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
/** ffmpeg brings the sound to platform loudness after Remotion renders (unset = "ffmpeg" on PATH). */
export function createRemotionRenderer(opts: { ffmpeg?: string } = {}): Renderer {
  async function serve(jobDir: string) {
    // Imported lazily: these pull in webpack and esbuild, which the rest of the dashboard never needs.
    const { bundle } = await import("@remotion/bundler");
    const renderer = await import("@remotion/renderer");
    const serveUrl = await bundle({
      entryPoint: ENTRY,
      publicDir: jobDir,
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
    await r.renderStill({ composition, serveUrl: r.serveUrl, output, inputProps, imageFormat: "png" });
  }

  return {
    async render(jobDir, input, onProgress, signal) {
      const r = await serve(jobDir);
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
        cancelSignal: cancel.cancelSignal,
        onProgress: ({ progress }) => onProgress(Math.round(progress * 100)),
      });

      const loudness = await createClipTools(opts.ffmpeg).loudnorm!(video);
      const thumbnail = path.join(jobDir, "thumbnail.png");
      await still(r, inputProps, thumbnail);
      return { video, thumbnail, loudness };
    },
    async thumbnail(jobDir, input, name) {
      const out = path.join(jobDir, name);
      await still(await serve(jobDir), input as unknown as Record<string, unknown>, out);
      return out;
    },
  };
}
