import { existsSync } from "node:fs";
import { chmod, mkdir, open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../../store/atomicWrite.js";
import type { Niche, PlatformPost, Script } from "./types.js";

/**
 * Uploads through the platforms' official APIs only. YouTube: OAuth refresh
 * token from `npm run video:youtube-auth`, resumable chunked upload,
 * synthetic-media disclosure set. Facebook: a Page access token, Graph API
 * video upload (3-phase resumable for large files).
 */

export interface PublishMeta {
  script: Script;
  niche: Niche;
  privacy: "public" | "unlisted" | "private";
  /** The language the video speaks (default Vietnamese). */
  language?: "vi" | "en";
  /** Go public at this time (ISO) instead of now: uploaded private (YouTube) or unpublished (Facebook) until then. */
  publishAt?: string;
}

export interface Publisher {
  readonly youtubeReady: boolean;
  readonly facebookReady: boolean;
  youtube(video: string, thumbnail: string | undefined, meta: PublishMeta, signal?: AbortSignal): Promise<PlatformPost>;
  facebook(video: string, meta: PublishMeta, signal?: AbortSignal): Promise<PlatformPost>;
  youtubeViews(id: string, signal?: AbortSignal): Promise<number | undefined>;
  youtubeViewsBatch?(ids: string[], signal?: AbortSignal): Promise<Record<string, number | undefined>>;
  facebookViews(id: string, signal?: AbortSignal): Promise<number | undefined>;
}

export interface YoutubeAuth {
  clientId: string;
  clientSecret: string;
  tokenFile: string;
  /** When true, `youtubeReady` checks dynamically that `tokenFile` exists on disk. */
  requireTokenFile?: boolean;
}

export interface YoutubeTokenData {
  refresh_token: string;
  savedAt: string;
  channelId?: string;
  channelTitle?: string;
}

export const YOUTUBE_SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];

const YT_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB (multiple of 256 KB required by YouTube)
const FB_RESUMABLE_THRESHOLD = 16 * 1024 * 1024; // 16 MB
const API_TIMEOUT_MS = 30_000;
const CHUNK_TIMEOUT_MS = 180_000;

const combineSignal = (signal: AbortSignal | undefined, timeoutMs: number): AbortSignal => {
  const t = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, t]) : t;
};

export async function saveYoutubeToken(
  tokenFile: string,
  refreshToken: string,
  channel?: { id?: string; title?: string },
): Promise<void> {
  await mkdir(path.dirname(tokenFile), { recursive: true });
  const prev = await readYoutubeTokenData(tokenFile);
  const payload: YoutubeTokenData = {
    refresh_token: refreshToken,
    savedAt: new Date().toISOString(),
    ...(channel?.id || prev?.channelId ? { channelId: channel?.id ?? prev?.channelId } : {}),
    ...(channel?.title || prev?.channelTitle ? { channelTitle: channel?.title ?? prev?.channelTitle } : {}),
  };
  await writeFileAtomic(tokenFile, JSON.stringify(payload, null, 2));
  await chmod(tokenFile, 0o600).catch(() => undefined);
}

export async function readYoutubeTokenData(tokenFile: string): Promise<YoutubeTokenData | undefined> {
  try {
    const raw = JSON.parse(await readFile(tokenFile, "utf8")) as Partial<YoutubeTokenData>;
    return typeof raw.refresh_token === "string" ? (raw as YoutubeTokenData) : undefined;
  } catch {
    return undefined;
  }
}

async function readRefreshToken(tokenFile: string): Promise<string | undefined> {
  return (await readYoutubeTokenData(tokenFile))?.refresh_token;
}

/** YouTube categories: 27 = Education, 1 = Film & Animation. */
const CATEGORY: Record<Niche, string> = { explainer: "27", series: "1" };

/** YouTube rejects `<` and `>` in title/description and caps tags at 500 quoted chars. */
export function sanitizeYoutubeTags(tags: string[]): string[] {
  const out: string[] = [];
  let room = 500;
  for (const raw of tags) {
    const clean = raw.replace(/[<>,]/g, "").trim().slice(0, 60);
    if (!clean || out.includes(clean)) continue;
    const cost = (clean.includes(" ") ? clean.length + 2 : clean.length) + (out.length ? 1 : 0);
    if (cost > room) continue;
    out.push(clean);
    room -= cost;
  }
  return out;
}

export function youtubeMetadata(meta: PublishMeta) {
  const title = meta.script.title.replace(/[<>]/g, "").trim().slice(0, 100);
  const description = meta.script.description.replace(/[<>]/g, "").trim().slice(0, 5000);
  return {
    snippet: {
      title,
      description,
      tags: sanitizeYoutubeTags(meta.script.tags),
      categoryId: CATEGORY[meta.niche],
      defaultLanguage: meta.language ?? "vi",
      defaultAudioLanguage: meta.language ?? "vi",
    },
    status: {
      // A scheduled video must be uploaded private; YouTube makes it public at publishAt.
      privacyStatus: meta.publishAt ? "private" : meta.privacy,
      ...(meta.publishAt ? { publishAt: meta.publishAt } : {}),
      selfDeclaredMadeForKids: false,
      // AI voice and AI images: YouTube asks creators to disclose realistic synthetic media.
      containsSyntheticMedia: true,
    },
  };
}

async function readChunk(file: string, offset: number, length: number): Promise<Buffer> {
  const fh = await open(file, "r");
  try {
    const buf = Buffer.allocUnsafe(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

export function createPublisher(opts: {
  youtube?: YoutubeAuth;
  facebook?: { pageId: string; pageToken: string; graphVersion?: string };
  fetchImpl?: typeof fetch;
}): Publisher {
  const f = opts.fetchImpl ?? fetch;
  const graph = opts.facebook?.graphVersion ?? "v23.0";
  let access: { token: string; until: number } | undefined;
  let refreshing: Promise<string> | undefined;

  async function youtubeToken(signal?: AbortSignal, forceRefresh = false): Promise<string> {
    const yt = opts.youtube;
    if (!yt) throw new Error("YouTube chưa cấu hình (YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET).");
    if (!forceRefresh && access && access.until > Date.now() + 60_000) return access.token;
    if (forceRefresh) access = undefined;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const refresh = await readRefreshToken(yt.tokenFile);
      if (!refresh) throw new Error("Chưa đăng nhập YouTube: chạy `npm run video:youtube-auth` một lần.");
      const res = await f("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: yt.clientId, client_secret: yt.clientSecret, refresh_token: refresh, grant_type: "refresh_token" }),
        signal: combineSignal(signal, API_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Làm mới token YouTube thất bại (${res.status}): ${(await res.text()).slice(0, 300)} — chạy lại \`npm run video:youtube-auth\`.`);
      const body = (await res.json()) as { access_token: string; expires_in: number; refresh_token?: string };
      if (body.refresh_token && body.refresh_token !== refresh) {
        await saveYoutubeToken(yt.tokenFile, body.refresh_token).catch(() => undefined);
      }
      access = { token: body.access_token, until: Date.now() + body.expires_in * 1000 };
      return access.token;
    })();
    try {
      return await refreshing;
    } finally {
      refreshing = undefined;
    }
  }

  async function ytFetch(url: string, init: RequestInit, signal?: AbortSignal, timeoutMs = API_TIMEOUT_MS): Promise<Response> {
    let token = await youtubeToken(signal);
    const makeInit = (tok: string): RequestInit => ({
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${tok}` },
      signal: combineSignal(signal, timeoutMs),
    });
    let res = await f(url, makeInit(token));
    if (res.status === 401) {
      token = await youtubeToken(signal, true);
      res = await f(url, makeInit(token));
    }
    return res;
  }

  return {
    get youtubeReady() {
      if (!opts.youtube) return false;
      return opts.youtube.requireTokenFile ? existsSync(opts.youtube.tokenFile) : true;
    },
    get facebookReady() {
      return Boolean(opts.facebook);
    },

    async youtube(video, thumbnail, meta, signal) {
      const size = (await stat(video)).size;
      const init = await ytFetch(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": "video/mp4",
            "X-Upload-Content-Length": String(size),
          },
          body: JSON.stringify(youtubeMetadata(meta)),
        },
        signal,
      );
      const location = init.headers.get("location");
      if (!init.ok || !location) throw new Error(`YouTube từ chối tải lên (${init.status}): ${(await init.text()).slice(0, 400)}`);

      let id: string | undefined;
      if (size <= YT_CHUNK_BYTES) {
        const put = await f(location, {
          method: "PUT",
          headers: { "Content-Type": "video/mp4", "Content-Length": String(size) },
          body: await readFile(video),
          signal: combineSignal(signal, CHUNK_TIMEOUT_MS),
        });
        if (!put.ok) throw new Error(`Tải video lên YouTube lỗi (${put.status}): ${(await put.text()).slice(0, 400)}`);
        ({ id } = (await put.json()) as { id: string });
      } else {
        // Stream 8 MB chunks so large renders stay flat in RAM and recover on transient errors.
        let offset = 0;
        let retries = 0;
        while (offset < size) {
          if (signal?.aborted) throw new Error("Đã huỷ tải lên YouTube.");
          const len = Math.min(YT_CHUNK_BYTES, size - offset);
          const chunk = await readChunk(video, offset, len);
          const end = offset + chunk.length - 1;
          const put = await f(location, {
            method: "PUT",
            headers: {
              "Content-Type": "video/mp4",
              "Content-Length": String(chunk.length),
              "Content-Range": `bytes ${offset}-${end}/${size}`,
            },
            body: new Uint8Array(chunk),
            signal: combineSignal(signal, CHUNK_TIMEOUT_MS),
          });
          if (put.status === 308) {
            const range = put.headers.get("range");
            const m = range?.match(/bytes=0-(\d+)/);
            offset = m ? Number(m[1]) + 1 : offset + chunk.length;
            retries = 0;
            continue;
          }
          if (put.ok) {
            ({ id } = (await put.json()) as { id: string });
            break;
          }
          if (put.status >= 500 && retries < 3) {
            retries++;
            await new Promise((r) => setTimeout(r, retries * 2000));
            continue;
          }
          throw new Error(`Tải video lên YouTube lỗi (${put.status}): ${(await put.text()).slice(0, 400)}`);
        }
      }
      if (!id) throw new Error("YouTube không trả về mã video sau khi tải lên.");
      const post: PlatformPost = { id, url: `https://www.youtube.com/watch?v=${id}` };
      if (thumbnail) {
        // Custom thumbnails need a verified channel; the video is up either way.
        const th = await ytFetch(
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(id)}`,
          { method: "POST", headers: { "Content-Type": "image/png" }, body: await readFile(thumbnail) },
          signal,
        );
        if (!th.ok) post.error = `Video đã lên, nhưng chưa đặt được thumbnail (${th.status}) — kênh cần xác minh số điện thoại.`;
      }
      return post;
    },

    async facebook(video, meta, signal) {
      const fb = opts.facebook;
      if (!fb) throw new Error("Facebook chưa cấu hình (FACEBOOK_PAGE_ID / FACEBOOK_PAGE_TOKEN).");
      const size = (await stat(video)).size;
      const endpoint = `https://graph-video.facebook.com/${graph}/${encodeURIComponent(fb.pageId)}/videos`;
      const authHeader = { Authorization: `Bearer ${fb.pageToken}` };
      const applyPrivacy = (form: FormData) => {
        if (meta.publishAt) {
          form.set("published", "false");
          form.set("scheduled_publish_time", String(Math.floor(new Date(meta.publishAt).getTime() / 1000)));
        } else if (meta.privacy === "unlisted") {
          form.set("published", "false");
          form.set("unpublished_content_type", "UNLISTED");
        } else if (meta.privacy !== "public") {
          form.set("published", "false");
        }
      };

      if (size <= FB_RESUMABLE_THRESHOLD) {
        const form = new FormData();
        form.set("title", meta.script.title);
        form.set("description", meta.script.description);
        applyPrivacy(form);
        form.set("source", new Blob([await readFile(video)], { type: "video/mp4" }), path.basename(video));
        const res = await f(endpoint, { method: "POST", headers: authHeader, body: form, signal: combineSignal(signal, CHUNK_TIMEOUT_MS) });
        const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
        if (!res.ok || !body.id) throw new Error(`Facebook từ chối video (${res.status}): ${body.error?.message ?? "không rõ lý do"}`);
        return { id: body.id, url: `https://www.facebook.com/${fb.pageId}/videos/${body.id}` };
      }

      // 3-phase resumable upload keeps RAM flat for long 1080p renders.
      const startForm = new FormData();
      startForm.set("upload_phase", "start");
      startForm.set("file_size", String(size));
      const startRes = await f(endpoint, { method: "POST", headers: authHeader, body: startForm, signal: combineSignal(signal, API_TIMEOUT_MS) });
      const startBody = (await startRes.json().catch(() => ({}))) as {
        upload_session_id?: string;
        video_id?: string;
        start_offset?: string;
        end_offset?: string;
        error?: { message?: string };
      };
      if (!startRes.ok || !startBody.upload_session_id || !startBody.video_id) {
        throw new Error(`Facebook không khởi tạo được phiên tải lên (${startRes.status}): ${startBody.error?.message ?? "không rõ lý do"}`);
      }
      let startOffset = Number(startBody.start_offset ?? 0);
      let endOffset = Number(startBody.end_offset ?? Math.min(YT_CHUNK_BYTES, size));
      while (startOffset < size) {
        if (signal?.aborted) throw new Error("Đã huỷ tải lên Facebook.");
        const len = Math.max(1, Math.min(endOffset - startOffset, size - startOffset));
        const chunk = await readChunk(video, startOffset, len);
        const tf = new FormData();
        tf.set("upload_phase", "transfer");
        tf.set("upload_session_id", startBody.upload_session_id);
        tf.set("start_offset", String(startOffset));
        tf.set("video_file_chunk", new Blob([new Uint8Array(chunk)], { type: "application/octet-stream" }), path.basename(video));
        const tr = await f(endpoint, { method: "POST", headers: authHeader, body: tf, signal: combineSignal(signal, CHUNK_TIMEOUT_MS) });
        const tb = (await tr.json().catch(() => ({}))) as { start_offset?: string; end_offset?: string; error?: { message?: string } };
        if (!tr.ok || tb.start_offset === undefined) {
          throw new Error(`Facebook tải mảnh video lỗi (${tr.status}): ${tb.error?.message ?? "không rõ lý do"}`);
        }
        startOffset = Number(tb.start_offset);
        endOffset = Number(tb.end_offset ?? size);
        if (startOffset === endOffset) break;
      }
      const fin = new FormData();
      fin.set("upload_phase", "finish");
      fin.set("upload_session_id", startBody.upload_session_id);
      fin.set("title", meta.script.title);
      fin.set("description", meta.script.description);
      applyPrivacy(fin);
      const finRes = await f(endpoint, { method: "POST", headers: authHeader, body: fin, signal: combineSignal(signal, API_TIMEOUT_MS) });
      const finBody = (await finRes.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string } };
      if (!finRes.ok || !finBody.success) {
        throw new Error(`Facebook hoàn tất tải lên lỗi (${finRes.status}): ${finBody.error?.message ?? "không rõ lý do"}`);
      }
      return { id: startBody.video_id, url: `https://www.facebook.com/${fb.pageId}/videos/${startBody.video_id}` };
    },

    async youtubeViews(id, signal) {
      const res = await ytFetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(id)}`, {}, signal);
      if (!res.ok) throw new Error(`YouTube thống kê lỗi (${res.status})`);
      const body = (await res.json()) as { items?: { statistics?: { viewCount?: string } }[] };
      const v = body.items?.[0]?.statistics?.viewCount;
      return v === undefined ? undefined : Number(v);
    },

    async youtubeViewsBatch(ids, signal) {
      const out: Record<string, number | undefined> = {};
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        const res = await ytFetch(
          `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${chunk.map(encodeURIComponent).join(",")}`,
          {},
          signal,
        );
        if (!res.ok) throw new Error(`YouTube thống kê lỗi (${res.status})`);
        const body = (await res.json()) as { items?: { id?: string; statistics?: { viewCount?: string } }[] };
        for (const item of body.items ?? []) {
          if (item.id && item.statistics?.viewCount !== undefined) out[item.id] = Number(item.statistics.viewCount);
        }
      }
      return out;
    },

    async facebookViews(id, signal) {
      const fb = opts.facebook;
      if (!fb) throw new Error("Facebook chưa cấu hình.");
      const res = await f(
        `https://graph.facebook.com/${graph}/${encodeURIComponent(id)}/video_insights/total_video_views/lifetime`,
        { headers: { Authorization: `Bearer ${fb.pageToken}` }, signal: combineSignal(signal, API_TIMEOUT_MS) },
      );
      if (!res.ok) throw new Error(`Facebook thống kê lỗi (${res.status})`);
      const body = (await res.json()) as { data?: { values?: { value?: number }[] }[] };
      return body.data?.[0]?.values?.[0]?.value;
    },
  };
}
