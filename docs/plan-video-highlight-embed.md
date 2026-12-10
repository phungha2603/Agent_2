# Kế hoạch: tự gắn highlight chính chủ vào trang chia sẻ (bóng đá châu Âu)

> Fable 5.2 viết ngày 2026-12-09, Sonnet triển khai. CEO chốt cùng ngày. Làm đúng thứ tự các bước; mỗi bước xong khi lệnh ở "Xong khi" qua.
> Mục tiêu: video Auto Video nói về một trận bóng (ví dụ "Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona") khi được chia sẻ bằng link của việc 15 thì trang xem có thêm khung phát highlight của kênh YouTube chính chủ, dưới video của mình. Code tự tìm; CEO bỏ hoặc dán link khác được.
> Đọc trước: `AGENTS.md`, `src/integrations/video/share.ts` (việc 15, đã xong), mục 5 của [plan-video-highlight-embed-trial.md](plan-video-highlight-embed-trial.md) (số đo). `service.ts`, `server.ts`, `video.js` dài: Grep rồi Read có `offset`/`limit`.

## 0. Quyết định đã chốt (đừng hỏi lại)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Highlight chỉ hiện trên **trang chia sẻ**. Không chèn vào file phim, không đưa vào bài đăng YouTube/Facebook | Nhúng khung phát của kênh chính chủ là hợp lệ; cắt cảnh trận đấu thì vướng bản quyền. **CEO lật lại ngày 2026-12-09**: xem [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md) (việc 21) |
| D2 | Tìm video chỉ bằng **YouTube Data API**, ba lời gọi 1 đơn vị: `playlistItems.list`, `videos.list`, `channels.list`. Không dùng `search.list` (100 đơn vị), ScoreBat, Highlightly | CEO chốt. Đo thật: mỗi lượt tìm 2–4 đơn vị |
| D3 | Nhận ra trận bằng **API-Football** `GET /fixtures?date=YYYY-MM-DD` (4 ngày = 4 lần gọi mỗi video) | Cho giờ bóng lăn và tỉ số, nhờ đó loại được video đăng trước trận (UEFA đăng "Barcelona vs Manchester City \| Classic Highlights" một ngày trước trận 08/12) |
| D4 | **Đổi 2026-12-09**: bỏ Ligue 1 và Cúp C1 (K7 ở mục 6 của [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md)). Phạm vi: Ngoại hạng Anh (39), LaLiga (140), Serie A (135), Bundesliga (78), Ligue 1 (61), Cúp C1 (2); số trong ngoặc là mã giải của API-Football. Không làm đội tuyển, cúp quốc gia, Europa League, bóng đá châu Á | CEO chốt |
| D5 | **Đổi 2026-12-09**: thêm FPT Bóng Đá cho Ngoại hạng Anh, sau kênh câu lạc bộ (K6 ở mục 6 của [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md)); kênh nhà đài nước ngoài đều chặn Việt Nam. Kênh chính chủ nằm trong một file JSON trong repo: 96 đội của 5 giải (91 đội có kênh đã kiểm) và kênh giải của LaLiga, Serie A, Bundesliga. Không dùng kênh Premier League, Ligue 1, UEFA, kênh Việt Nam | Ba kênh giải đăng highlight từng trận, xem được ở VN. Kênh Premier League, Ligue 1, UEFA không đăng bản từng trận; kênh VN không có (mục 5.2, 5.6 của file thử) |
| D6 | Thứ tự tìm: kênh giải, kênh đội nhà, kênh đội khách. Chỉ nhận video công khai, dài 60–1200 giây, không bị chặn ở Việt Nam (B1) | `videos.list` đoán đúng 10/10 video ở lần thử |
| D7 | Video nhúng được: hiện khung phát. Video tắt nhúng: hiện nút "Xem highlight trên YouTube". Video bị chặn ở VN: bỏ (B3) | Everton, Fulham tắt nhúng; Leipzig chặn VN |
| D8 | Chưa có khung phát thì tự tìm lại mỗi 60 phút, tới 72 giờ sau giờ bóng lăn, chỉ cho video đang có link còn hạn; tìm bù khi mở dashboard; có nút "Tìm lại" (B2) | Bản ngắn của câu lạc bộ về sau 0,4–6 giờ; trận C1 đêm 08/12 sau gần 10 giờ vẫn chưa có |
| D9 | **Đổi 2026-12-09**: không bắt buộc chữ highlight; video không có chữ đó phải được Gemini xác nhận có bàn thắng; thêm `recap`, `extended` và các từ loại họp báo/phỏng vấn/vlog — xem mục 6 của [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md). Luật lọc tiêu đề ở bước 2 (`titleOk`): tên cả hai đội, chữ highlight bằng 5 thứ tiếng, không phải bản trực tiếp hay tuyển tập, tỉ số trong tiêu đề phải khớp (B4) | Lần thử bắt nhầm tuyển tập "ARSENAL'S GABRIEL SCORES HUGE GOALS! \| Spurs, Man City, Liverpool & More!" |
| D10 | **Tự hiện**: tìm thấy là trang chia sẻ có ngay, kèm một tin Telegram. Trong khối "Chia sẻ đường dẫn" CEO thấy video đang gắn, bấm "Bỏ" hoặc dán link YouTube khác. Tối đa 2 highlight mỗi video. Link dán tay của kênh ngoài danh sách phải bấm xác nhận | CEO chốt cách A: highlight thường về sau khi link đã gửi |
| D11 | Trang chia sẻ **không có JavaScript**. Khung phát là `<iframe src="https://www.youtube-nocookie.com/embed/<id>" referrerpolicy="strict-origin-when-cross-origin">`; CSP chỉ thêm `frame-src https://www.youtube-nocookie.com` khi trang có khung phát | Đã thử với đúng header của cổng chia sẻ: có `referrerpolicy` thì phát được, thiếu thì YouTube báo lỗi 153 |
| D12 | Cổng chia sẻ thụ động: request từ ngoài không bao giờ gây ra lời gọi API hay ghi file | Người lạ không tiêu được quota |
| D13 | Trạng thái highlight lưu ở `data/video/highlights.json`, không thêm trường vào `VideoJob` | Snapshot gửi qua SSE không phình; tính năng tự chứa |
| D14 | Hạn mức tự đặt mỗi ngày (đếm trong bộ nhớ, về 0 khi khởi động lại): 1.500 đơn vị YouTube, 40 lần API-Football. Key gửi bằng header (`X-Goog-Api-Key`, `x-apisports-key`), không nằm trong URL | Hai key dùng chung với Trend Radar và FbPredict; một lỗi lặp không được ăn hết quota |
| D15 | Bật khi `.env` có cả `YOUTUBE_API_KEY` và `API_FOOTBALL_KEY` (đều đã có); tắt bằng `VIDEO_HIGHLIGHTS=0` | Mặc định chạy, có công tắc |
| D16 | Không có bản tiếng Việt: chỉ ghi tên kênh nguồn (B6). Cúp C1 có thể không có highlight: chấp nhận, trang không hiện gì (B7) | CEO chốt |

## 1. Việc không được làm

- Không thêm `<script>` hay YouTube IFrame API vào trang chia sẻ. Không nới CSP ngoài `frame-src` ở D11.
- Không thêm route nào vào cổng chia sẻ; không gọi API từ trong handler của cổng chia sẻ.
- Không dùng `search.list`. Không tải video, ảnh thu nhỏ hay bất cứ thứ gì từ YouTube về máy.
- Không in key ra log, lỗi, test. Thông báo lỗi không kèm URL. Không ghi mã link chia sẻ vào log hay Telegram.
- Không tự đoán kênh cho 5 đội chưa có kênh (Hull City, Udinese, Rennes, Auxerre, Le Mans) và không thêm kênh chưa qua lệnh kiểm ở bước 8.
- Không đụng file phim, `publish.ts`, `seo.ts`. Không thêm trường vào `VideoJob`.
- Không gọi API thật trong test (dùng `fetchImpl` giả). Lời gọi thật chỉ ở bước 8 và 9, tổng không quá 100 đơn vị YouTube và 10 lần API-Football.
- Không chạy `tailscale`, không sửa `.env` của CEO. Không commit/push khi CEO chưa bảo.

## 2. Dữ kiện đã kiểm (2026-12-09)

API-Football: `GET https://v3.football.api-sports.io/fixtures?date=2026-12-08`, header `x-apisports-key`. Trả mọi trận trong ngày theo giờ UTC (216 trận, 205 KB; 9 trận thuộc 6 giải). Mỗi phần tử của `response` có các trường cần dùng:

```json
{"fixture":{"id":1635626,"date":"2026-12-08T20:00:00+00:00","status":{"short":"FT"}},
 "league":{"id":2},"teams":{"home":{"id":529,"name":"Barcelona"},"away":{"id":50,"name":"Manchester City"}},
 "goals":{"home":2,"away":1}}
```

YouTube Data API, gốc `https://www.googleapis.com/youtube/v3/`, header `X-Goog-Api-Key`:

- `playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=<UU…>[&pageToken=…]`: playlist "uploads" của một kênh là mã kênh đổi hai ký tự đầu `UC` thành `UU`. Dùng `items[].contentDetails.videoId`, `items[].snippet.title`, `items[].contentDetails.videoPublishedAt` (thiếu thì `snippet.publishedAt`), `nextPageToken`. Mới nhất đứng trước.
- `videos?part=status,contentDetails,snippet&id=<id1,id2,…>` (tối đa 50 mã): dùng `status.embeddable`, `status.privacyStatus`, `snippet.liveBroadcastContent`, `snippet.channelId`, `snippet.channelTitle`, `snippet.title`, `contentDetails.duration` (ISO 8601, ví dụ `PT2M51S`), `contentDetails.regionRestriction` (`{allowed:[…]}` hoặc `{blocked:[…]}`, có thể vắng).
- `channels?part=snippet,statistics&id=<…>` (tối đa 50): `snippet.title`, `statistics.subscriberCount`, `statistics.videoCount`.

Bản mẫu ở bước 2 chạy trên dữ liệu thật cho kết quả:

| Trận | Kết quả | Quota |
|---|---|---|
| Tottenham–Arsenal | khung phát, kênh Arsenal (bản 2 phút; tuyển tập bị loại) | 3 |
| Newcastle–Sunderland | khung phát, kênh Sunderland | 3 |
| Everton–Fulham | chỉ nút mở YouTube (hai kênh đều tắt nhúng) | 3 |
| Sevilla–Málaga, Atlético–Betis | khung phát, kênh LALIGA EA SPORTS | 4 |
| Barcelona–Man City, Aston Villa–PSG | chưa có | 2 |
| Man United–Leipzig | không có (bản của Leipzig bị chặn VN) | 3 |

## 3. Các bước

### Bước 1. Danh sách kênh

1. `mv docs/plan-video-highlight-embed-clubs.json src/integrations/video/highlightClubs.json` (file chưa được git theo dõi nên dùng `mv`). File đã dựng sẵn và đã kiểm qua YouTube API: `{ season, leagues: [{ id, name, channelId?, channelTitle? }], clubs: [{ id, name, league, aliases, channelId?, channelTitle? }] }`; `id` của đội và giải là mã API-Football.
2. Tạo `src/integrations/video/highlights.ts` với các kiểu sau và hàm nạp file:

```ts
export interface HighlightClub { id: number; name: string; league: number; aliases: string[]; channelId?: string; channelTitle?: string }
export interface HighlightLeague { id: number; name: string; channelId?: string; channelTitle?: string }
export interface HighlightClubs { season: number; leagues: HighlightLeague[]; clubs: HighlightClub[] }
/** Reads highlightClubs.json next to this file (same way render.ts finds its folder: fileURLToPath(import.meta.url)). */
export function loadHighlightClubs(): HighlightClubs;
```

3. Test (`test/videoHighlights.test.ts`, file mới): file nạp được; 96 đội, mã không trùng; mọi `channelId` khớp `/^UC[\w-]{22}$/`; `league` của đội thuộc 5 giải; sau khi chuẩn hoá (`tokens` ở bước 2) không có tên hay tên gọi tắt nào thuộc hai đội khác nhau.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoHighlights.test.ts` qua.

### Bước 2. Luật khớp (phần thuần của `highlights.ts`)

Chuyển bản mẫu dưới đây sang TypeScript (ES2022), export đủ các hàm. Bản mẫu đã chạy trên dữ liệu thật (mục 2): giữ nguyên logic và các hằng số, chỉ thêm kiểu.

```ts
export interface Fixture { id: number; league: number; kickoff: string; home: { id: number; name: string }; away: { id: number; name: string }; score?: [number, number] }
/** What the matcher reads of a job; from VideoService.highlightSource. */
export interface HighlightJob { topic: string; title: string; sources: string; createdAt: string }
export interface HighlightItem { videoId: string; title: string; channelId: string; channelTitle: string; publishedAt: string; durationSec: number; mode: "embed" | "link"; source: "auto" | "manual"; addedAt: string }
```

```js
const DAY = 86_400_000;
const normWord = (w) => w.replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Words of a text. `joined`: only spaces, apostrophes or dots lie between this word and the one before ("Man City", "M'gladbach", "1. FC"), so the two may belong to one name; a hyphen or any other sign separates names ("INTER-MILAN"). */
export const tokens = (text) => {
  const out = [];
  let end = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    out.push({ raw: m[0], norm: normWord(m[0]), joined: /^[\s'’.]*$/.test(text.slice(end, m.index)) });
    end = m.index + m[0].length;
  }
  return out;
};
const STOP = new Set(["fc", "cf", "afc", "ac", "as", "sc", "sv", "ss", "ssc", "us", "kv", "cp", "sk", "fk", "bk", "if", "club", "de", "the"]);

/** Names a team may be written as: the file's name and aliases, or names derived from the API name for a team outside the file. */
export function teamNames(team, clubs /* Map<id, HighlightClub> */) {
  const club = clubs.get(team.id);
  if (club) return [team.name, club.name, ...club.aliases];
  const t = tokens(team.name);
  const kept = t.filter((x) => !STOP.has(x.norm));
  const out = [team.name];
  if (kept.length && kept.length < t.length) out.push(kept.map((x) => x.raw).join(" "));
  const longest = kept.filter((x) => x.norm.length >= 5).sort((a, b) => b.norm.length - a.norm.length)[0];
  if (longest) out.push(longest.raw);
  for (const x of kept) if (/^\p{Lu}{2,4}$/u.test(x.raw)) out.push(x.raw);
  return out;
}

/** Every club of the file plus the fixtures' teams that are not in it. */
export function buildPool(clubs, fixtures) {
  const pool = new Map();
  for (const c of clubs.values()) pool.set(c.id, [c.name, ...c.aliases]);
  for (const f of fixtures) for (const t of [f.home, f.away]) pool.set(t.id, [...new Set([...(pool.get(t.id) ?? []), ...teamNames(t, clubs)])]);
  return [...pool].map(([id, names]) => ({ id, names }));
}

/** Team ids named in a text. Longer names claim their words first ("Real Betis" is not "Real"); a name of 3 letters or fewer counts only in capitals ("MU", not "mù"). */
export function mentions(text, pool) {
  const toks = tokens(text);
  const used = new Array(toks.length).fill(false);
  const entries = [];
  for (const p of pool) for (const n of new Set(p.names)) {
    const a = tokens(n).map((t) => t.norm);
    if (a.length) entries.push({ id: p.id, a, short: a.length === 1 && a[0].length <= 3 });
  }
  entries.sort((x, y) => y.a.length - x.a.length || y.a.join(" ").length - x.a.join(" ").length);
  const found = new Set();
  for (const e of entries) {
    for (let i = 0; i + e.a.length <= toks.length; i++) {
      if (e.a.some((w, k) => used[i + k] || toks[i + k].norm !== w || (k > 0 && !toks[i + k].joined))) continue;
      if (e.short && !/^[\p{Lu}\p{N}]+$/u.test(toks[i].raw)) continue;
      for (let k = 0; k < e.a.length; k++) used[i + k] = true;
      found.add(e.id);
    }
  }
  return found;
}

/** The one fixture whose two teams the video names: its topic and title first, then its sources too. */
export function pickFixture(job, fixtures, clubs) {
  const created = Date.parse(job.createdAt);
  const cands = fixtures.filter((f) => Date.parse(f.kickoff) <= created && Date.parse(f.kickoff) >= created - 4 * DAY);
  const pool = buildPool(clubs, cands);
  for (const text of [`${job.topic}\n${job.title}`, `${job.topic}\n${job.title}\n${job.sources}`]) {
    const m = mentions(text, pool);
    const hit = cands.filter((f) => m.has(f.home.id) && m.has(f.away.id));
    if (hit.length === 1) return { fixture: hit[0] };
    if (hit.length > 1) return { ambiguous: true };
  }
  return {};
}

const KEYWORD = /\b(highlights?|resumen|resume|zusammenfassung|sintesi|all goals|tom tat)\b/;
const REJECT = /\b(live|preview|classic|press conference|reaction|training|shorts|more)\b/;
/** A match highlight of this fixture, judged by its title alone. */
export function titleOk(title, fixture, pool) {
  const flat = tokens(title).map((t) => t.norm).join(" ");
  if (!KEYWORD.test(flat) || REJECT.test(flat)) return false;
  const m = mentions(title, pool);
  if (!m.has(fixture.home.id) || !m.has(fixture.away.id)) return false;
  if (fixture.score) {
    const [h, w] = fixture.score;
    const pairs = [...title.matchAll(/(?<![\d\-–:])(\d)\s*[-–:]\s*(\d)(?![\d\-–:])/g)].map((x) => [Number(x[1]), Number(x[2])]);
    if (pairs.length && !pairs.some(([a, b]) => (a === h && b === w) || (a === w && b === h))) return false;
  }
  return true;
}

export const isoSeconds = (iso) => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso) ?? []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
export const blockedIn = (rr, region) => (!rr ? false : rr.blocked ? rr.blocked.includes(region) : rr.allowed ? !rr.allowed.includes(region) : false);

/** Candidates for a fixture, best first: playable in a frame before link-only, then league channel, home club, away club, then the earliest. */
export async function findHighlights(fixture, file, dismissed, api) {
  const clubs = new Map(file.clubs.map((c) => [c.id, c]));
  const pool = buildPool(clubs, [fixture]);
  const kick = Date.parse(fixture.kickoff);
  const from = kick + 105 * 60_000, to = kick + 96 * 3_600_000;
  const order = [...new Set([file.leagues.find((l) => l.id === fixture.league)?.channelId, clubs.get(fixture.home.id)?.channelId, clubs.get(fixture.away.id)?.channelId].filter(Boolean))];
  const cands = [];
  for (const [rank, channelId] of order.entries()) {
    for (const u of await api.uploads(channelId, from)) {
      const at = Date.parse(u.publishedAt);
      if (at >= from && at <= to && !dismissed.includes(u.videoId) && titleOk(u.title, fixture, pool)) cands.push({ ...u, rank });
    }
  }
  if (!cands.length) return [];
  const info = new Map((await api.videos(cands.slice(0, 50).map((c) => c.videoId))).map((v) => [v.id, v]));
  const out = [];
  for (const c of cands) {
    const v = info.get(c.videoId);
    if (!v || v.status.privacyStatus !== "public" || v.snippet.liveBroadcastContent !== "none") continue;
    const durationSec = isoSeconds(v.contentDetails.duration);
    if (durationSec < 60 || durationSec > 1200 || blockedIn(v.contentDetails.regionRestriction, "VN")) continue;
    out.push({ videoId: c.videoId, title: c.title, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle, publishedAt: c.publishedAt, durationSec, mode: v.status.embeddable ? "embed" : "link", rank: c.rank });
  }
  return out.sort((a, b) => (a.mode === b.mode ? a.rank - b.rank || Date.parse(a.publishedAt) - Date.parse(b.publishedAt) : a.mode === "embed" ? -1 : 1));
}
```

Ghi chú cho bản TypeScript: `findHighlights` trả phần tử không có `rank` (chỉ dùng để xếp), kiểu `Omit<HighlightItem, "source" | "addedAt">`. Vùng `"VN"` là một hằng `REGION`.

Test (thêm vào `test/videoHighlights.test.ts`), dùng danh sách đội thật từ `loadHighlightClubs()` và các trận giả sau (mã đội thật: Barcelona 529, Man City 50, Man United 33, Leipzig 173, Real Madrid 541, Real Betis 543, Atlético 530, Tottenham 47, Arsenal 42, Inter 505, AC Milan 489, AS Roma 497, Sevilla 536, Málaga 535, Aston Villa 66, PSG 85; thêm đội ngoài file `{ id: 228, name: "Sporting CP" }`):

- `mentions` (pool dựng từ mọi đội + trận Roma–Sporting):

| Câu | Đội nhận ra |
|---|---|
| `Real Betis thắng Atletico 6-5` | 543, 530 (không có 541) |
| `Trận đấu trong sương mù ở Leipzig` | 173 (không có 33) |
| `MU hòa Leipzig 1-1` | 33, 173 |
| `Barça hạ Man City` | 529, 50 |
| `Inter Milan gặp Milan` | 505, 489 |
| `PSG cầm hòa Aston Villa` | 85, 66 |
| `Real thắng Barca` | 541, 529 |
| `Roma hòa Sporting` | 497, 228 |
| `INTER-MILAN` | 505, 489 (gạch nối tách hai tên) |
| `Paris Saint-Germain thắng Paris FC` | 85, 114 |
| `1. FC Köln gặp M'gladbach` | 192, 163 |
| `Man City-Barcelona` | 50, 529 |

- `pickFixture`, video tạo `2026-12-09T02:43:08Z`, các trận 08/12 20:00 UTC gồm Barcelona–Man City và Man United–Leipzig:
  - chủ đề `Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona` → trận Barcelona–Man City;
  - chủ đề `Toàn cảnh khủng hoảng nội bộ tại Manchester United` → `{}`;
  - chủ đề không có tên đội nhưng `sources` có `Man City thua Barcelona` → vẫn ra trận đó (lượt 2);
  - thêm trận Man City–Barcelona thứ hai trong 4 ngày → `{ ambiguous: true }`;
  - trận có giờ bóng lăn sau lúc tạo video, hoặc trước đó quá 4 ngày → không được chọn.
- `titleOk` (tỉ số chung cuộc lấy theo trận):

| Tiêu đề | Trận, tỉ số | Kết quả |
|---|---|---|
| `SEVILLA FC 6 - 1 MÁLAGA CF \| RESUMEN LALIGA EA SPORTS` | Sevilla–Málaga 6-1 | nhận |
| `GABRIEL SCORES EQUALISER IN NORTH LONDON DERBY \| HIGHLIGHTS \| Tottenham vs Arsenal (1-1) \| Premier League` | Tottenham–Arsenal 1-1 | nhận |
| `Atlético de Madrid 5-6 Betis \| ⚽ Pubill, Giuliano, Baena, J. David & Grimaldo \| HIGHLIGHTS` | Atlético–Betis 5-6 | nhận |
| `HIGHLIGHTS \| Barcelona 2-1 Man City \| Haaland scores in defeat` | Barcelona–Man City 2-1 | nhận |
| `Jashari Infiamma San Siro! \| INTER-MILAN \| HIGHLIGHTS \| Serie A 2026/27` | Inter–AC Milan 1-2 | nhận |
| `Ulreich Man Of The Match! \| FC BAYERN - SC PADERBORN \| Highlights \| Matchday 12 – Bundesliga` | Bayern (157)–Paderborn (185) 3-0 | nhận |
| `REAL SOCIEDAD 1 - 2 FC BARCELONA \| RESUMEN LALIGA EA SPORTS` | Real Madrid–Barcelona 1-2 | loại ("Real Sociedad" không phải "Real") |
| `ARSENAL’S GABRIEL SCORES HUGE GOALS! \| Spurs, Man City, Liverpool & More!` | Tottenham–Arsenal 1-1 | loại |
| `MATCHDAY LIVE! HAALAND ON TARGET IN CITY DEFEAT \| Barcelona 2-1 Man City \| UEFA Champions League` | Barcelona–Man City 2-1 | loại |
| `Barcelona vs Manchester City ⚔️ \| Classic Highlights` | Barcelona–Man City 2-1 | loại |
| `Barcelona 1-0 Man City \| Highlights` | Barcelona–Man City 2-1 | loại (tỉ số lệch) |

  (Trong mã test viết `|` thường; dấu `\|` ở bảng chỉ để bảng không vỡ.)
- `isoSeconds("PT2M51S") === 171`, `isoSeconds("PT1H2M") === 3720`; `blockedIn({ allowed: ["DE"] }, "VN") === true`, `blockedIn({ blocked: ["VN"] }, "VN") === true`, `blockedIn(undefined, "VN") === false`.
- `findHighlights` với `api` giả (trận Sevilla–Málaga, bóng lăn `2026-12-07T20:00:00Z`): kênh giải có một bản bị chặn VN và một bản nhúng được, kênh Sevilla có một bản tắt nhúng → kết quả: bản nhúng được của kênh giải đứng đầu, bản tắt nhúng đứng sau với `mode: "link"`, bản bị chặn không có mặt. Thêm: bản đăng trước `bóng lăn + 105 phút` bị loại; bản dài 28 phút bị loại; mã nằm trong `dismissed` bị loại.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoHighlights.test.ts` qua.

### Bước 3. Lớp gọi API và hạn mức (cũng trong `highlights.ts`)

```ts
export interface HighlightApi {
  /** Fixtures of the six leagues on one UTC day. */
  fixtures(date: string): Promise<Fixture[]>;
  /** A channel's uploads, newest first, back to `fromMs`. */
  uploads(channelId: string, fromMs: number): Promise<{ videoId: string; title: string; publishedAt: string }[]>;
  videos(ids: string[]): Promise<YoutubeVideo[]>; // the fields listed in section 2
  channels(ids: string[]): Promise<{ id: string; title: string; subscribers: number; videos: number }[]>;
}
export const HIGHLIGHT_LEAGUES = [39, 140, 135, 78, 61, 2];
export function createHighlightApi(o: { youtubeKey: string; footballKey: string; fetchImpl?: typeof fetch; now?: () => number }): HighlightApi;
```

- `fixtures(date)`: URL và header ở mục 2. Giữ trận có `league.id` thuộc `HIGHLIGHT_LEAGUES`. `kickoff = fixture.date`. `score = [goals.home, goals.away]` chỉ khi `fixture.status.short` là `FT`, `AET` hoặc `PEN` và hai số khác `null`. Nhớ kết quả theo ngày trong bộ nhớ 6 giờ (ngày đã nhớ thì không gọi lại, không tính hạn mức).
- `uploads(channelId, fromMs)`: tối đa 3 trang; dừng khi hết `nextPageToken` hoặc phần tử cuối trang cũ hơn `fromMs`.
- `videos(ids)`, `channels(ids)`: tối đa 50 mã mỗi lần gọi; nhiều hơn thì chia lô.
- Mỗi lần gọi mạng: `signal: AbortSignal.timeout(15_000)`. HTTP khác 200 hoặc thân có `error`/`errors` không rỗng: ném `Error("YouTube API lỗi <status>")` hoặc `Error("API-Football lỗi <status>")`, **không** kèm URL hay key.
- Hạn mức (D14): bộ đếm theo ngày (`new Date(now()).toISOString().slice(0, 10)`); mỗi lần gọi YouTube tính 1, mỗi lần gọi API-Football tính 1. Trước khi gọi mà đã chạm 1.500 (YouTube) hoặc 40 (API-Football) thì ném `UserError("Hôm nay đã dùng hết hạn mức tự đặt cho việc tìm highlight. Thử lại ngày mai.")` (`UserError` import như `share.ts`).

Test với `fetchImpl` giả (trả `new Response(JSON.stringify(...))` theo URL): `fixtures` lọc đúng 6 giải, bỏ `score` khi trận chưa xong, gọi lại cùng ngày không gọi mạng lần hai; `uploads` dừng phân trang đúng lúc; header có key và URL không có key; lần gọi thứ 41 tới API-Football ném `UserError`; sang ngày mới (đổi `now`) thì gọi lại được.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoHighlights.test.ts` qua.

### Bước 4. Kho trạng thái và vòng tự tìm (lớp `Highlights`, cũng trong `highlights.ts`)

```ts
export type HighlightStatus = "no_match" | "ambiguous" | "searching" | "found" | "ended";
export interface HighlightState { status: HighlightStatus; fixture?: Fixture; items: HighlightItem[]; dismissed: string[]; checkedAt?: string; error?: string }

export class Highlights {
  constructor(deps: {
    file: string;                                   // data/video/highlights.json
    clubs: HighlightClubs;
    api?: HighlightApi;                             // undefined = feature off
    job: (id: string) => HighlightJob | undefined;  // VideoService.highlightSource
    activeJobs: () => string[];                     // ShareLinks.activeJobIds
    now?: () => number;
    notify?: (jobId: string, item: HighlightItem) => void;
  });
  get on(): boolean;
  init(): Promise<void>;   // reads the file; drops states of jobs that no longer exist; when on, first tick after 60 s, then every 15 min (timer.unref())
  close(): void;           // clears the timers
  state(jobId: string): HighlightState | undefined;
  shown(jobId: string): HighlightItem[];            // what the share page shows: state.items, at most 2; never calls the API
  refresh(jobId: string, force?: boolean): Promise<HighlightState>;
  attach(jobId: string, url: string, confirmed?: boolean): Promise<HighlightState | { needsConfirm: true; channelTitle: string }>;
  remove(jobId: string, videoId: string): Promise<HighlightState>;
  tick(): Promise<void>;
}
```

File lưu `{ jobs: { [jobId]: HighlightState } }` qua `writeFileAtomic`. Hằng số: `SEARCH_HOURS = 72`, `RECHECK_MIN = 60`, `MAX_ITEMS = 2`.

`refresh(jobId, force = false)`:
1. Tắt (`!on`): `UserError("Tìm highlight đang tắt: cần YOUTUBE_API_KEY và API_FOOTBALL_KEY trong .env.")`. Không có video: `UserError("Không tìm thấy video.")`.
2. Mỗi lúc chỉ một lượt chạy (nối promise như `ShareLinks.save`); gọi lại cho cùng video khi lượt trước chưa xong thì trả promise của lượt đó.
3. `state` = trạng thái đang có, hoặc `{ status: "searching", items: [], dismissed: [] }`.
4. Tìm trận khi `!state.fixture` và (`force` hoặc chưa có `checkedAt` hoặc đang có `error`): lấy 4 ngày UTC từ `createdAt − 3 ngày` tới ngày của `createdAt`, gọi `api.fixtures` cho từng ngày, rồi `pickFixture`. Không có trận: `status = "no_match"`; mơ hồ: `status = "ambiguous"`; có: ghi `state.fixture`.
5. Có `fixture` và chưa có phần tử `mode: "embed"` nào: `best = (await findHighlights(fixture, clubs, state.dismissed, api))[0]`.
   - `best.mode === "embed"`: bỏ các phần tử `source: "auto"` có `mode: "link"`; nếu còn chỗ (`items.length < MAX_ITEMS`) thì thêm `best` với `source: "auto"`, `addedAt`; gọi `notify`.
   - `best.mode === "link"`, chưa có phần tử `source: "auto"` nào và còn chỗ: thêm, gọi `notify`.
   - Không có `best`: không đổi.
6. Có `fixture` thì đặt `status`: có phần tử `embed` → `"found"`; không thì quá `giờ bóng lăn + 72 giờ` → `"ended"`; còn lại `"searching"`.
7. Ghi `checkedAt = now`, xoá `error`, lưu, trả `state`.
8. Lỗi (mạng, hạn mức): ghi `state.error = message`, `checkedAt = now`, lưu, rồi ném lại.

`tick()` (không ném lỗi): tắt thì thôi. Với mỗi `jobId` của `activeJobs()`:
- chưa có trạng thái → `refresh(jobId)`;
- `status === "searching"`: có `fixture` và đã quá 72 giờ sau giờ bóng lăn → đặt `"ended"`, lưu; còn lại, nếu `now − checkedAt ≥ 60 phút` → `refresh(jobId)`;
- `no_match`, `ambiguous`, `found`, `ended`: không làm gì.
Lỗi của từng video bị nuốt (đã ghi vào `state.error`); `console.warn` một lần cho mỗi video, không kèm URL.

`attach(jobId, url, confirmed)`:
- Lấy mã video từ `youtu.be/<id>`, `youtube.com/watch?v=<id>`, `/shorts/<id>`, `/embed/<id>`, `/live/<id>` hoặc chuỗi 11 ký tự `[\w-]`; sai dạng: `UserError("Link YouTube không hợp lệ.")`.
- Đã đủ 2: `UserError("Trang chia sẻ hiện tối đa 2 highlight: bỏ bớt một cái trước.")`. Đã có mã đó: `UserError("Video này đã được gắn.")`.
- `api.videos([id])`: không có hoặc không công khai → `UserError("Không tìm thấy video YouTube này.")`; bị chặn ở VN → `UserError("Video này bị chặn ở Việt Nam.")`.
- Kênh không thuộc danh sách (mọi `channelId` của `clubs.leagues` và `clubs.clubs`) và `confirmed !== true`: trả `{ needsConfirm: true, channelTitle }`, không lưu gì.
- Thêm với `source: "manual"`, `mode` theo `status.embeddable`; gỡ mã đó khỏi `dismissed`; nếu là `embed` thì `status = "found"`; lưu. Không gọi `notify`.

`remove(jobId, videoId)`: không có: `UserError("Không tìm thấy highlight này.")`. Bỏ phần tử; nếu nó là `auto` thì thêm mã vào `dismissed`. Sau đó, nếu có `fixture`, đặt lại `status` theo luật ở bước 6 của `refresh` (không gọi API; lượt `tick` sau sẽ tìm bản khác). Lưu.

Test (tệp tạm, `api` giả đếm số lần gọi, `now` giả):
1. `refresh` lần đầu cho video Haaland giả, kênh có một bản nhúng được: `status "found"`, một phần tử `auto`/`embed`, `notify` được gọi đúng một lần. `refresh` lần hai không gọi API.
2. Chưa có video nào: `status "searching"`; `tick` sau 30 phút không gọi API, sau 61 phút gọi lại; khi `now` vượt 72 giờ sau bóng lăn thì thành `"ended"` và không gọi nữa.
3. Chỉ có bản tắt nhúng: một phần tử `link`, `status "searching"`; lượt sau có bản nhúng được thì phần tử `link` tự động bị thay, `status "found"`.
4. `remove` phần tử `auto`: mã vào `dismissed`, `status` về `"searching"`, lượt tìm sau không gắn lại mã đó.
5. `attach`: đủ các dạng link; kênh ngoài danh sách trả `needsConfirm` rồi gắn được khi `confirmed`; video bị chặn VN và video thứ ba ném `UserError`.
6. `tick` chỉ đụng video trong `activeJobs()`; video `no_match` không bị tìm lại; `refresh(id, true)` thì tìm lại trận.
7. Lưu bền: `Highlights` mới trên cùng tệp thấy lại trạng thái; trạng thái của video không còn bị bỏ khi `init`.
8. `api` ném lỗi: `state.error` có chữ, `tick` không ném; lượt sau (quá 60 phút) thử lại và xoá `error`.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoHighlights.test.ts` qua.

### Bước 5. Trang chia sẻ và hai hàm nối (`share.ts`, `service.ts`)

1. `ShareLinks.activeJobIds(): string[]` (`share.ts`): các `jobId` khác nhau có ít nhất một link `active` **và** video còn chia sẻ được (cùng điều kiện với `resolve`: có video, chặng `approved`/`published`, có `output`).
2. `VideoService.highlightSource(id): HighlightJob | undefined` (`service.ts`, ngay sau `shareTarget`): `{ topic: job.topic, title: job.seo?.title || job.script?.title || "", sources: job.sources ?? "", createdAt: job.createdAt }`.
3. `sharePage(o)` nhận thêm `highlights?: HighlightItem[]`; `createShareApp(o)` nhận thêm `highlights?: (jobId: string) => HighlightItem[]` và truyền `o.highlights?.(link.jobId) ?? []` vào `sharePage`. Hàm này chỉ đọc bộ nhớ (D12).
4. Trong `sharePage`, sau dòng hạn link, khi có ít nhất một phần tử có `videoId` khớp `/^[\w-]{11}$/` (phần tử khác bỏ qua):

```html
<section class="hl">
<h2>Xem pha bóng</h2>
<!-- mode "embed" -->
<iframe src="https://www.youtube-nocookie.com/embed/ID" title="TIÊU ĐỀ" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
<p>TIÊU ĐỀ · Kênh TÊN KÊNH</p>
<!-- mode "link" -->
<p><a href="https://www.youtube.com/watch?v=ID" target="_blank" rel="noopener noreferrer">Xem highlight trên YouTube</a> · Kênh TÊN KÊNH</p>
</section>
```

   Mọi chữ lấy từ YouTube phải qua `esc`. CSS thêm vào khối `<style>` sẵn có: `.hl{width:100%;max-width:560px;margin-top:24px}` `.hl h2{font-size:15px;margin:0 0 8px}` `.hl iframe{display:block;width:100%;aspect-ratio:16/9;border:0;background:#000}` `.hl p{margin:6px 0 16px}` `.hl a{color:#eee}`. Không emoji, không gradient, chữ ≥ 12px.
5. CSP: hàm `html(res, status, body)` trong `createShareApp` nhận thêm tham số CSP. Trang có ít nhất một phần tử `embed`: `PAGE_CSP` thêm `; frame-src https://www.youtube-nocookie.com`. Mọi trang khác giữ nguyên `PAGE_CSP`. Header `Referrer-Policy: no-referrer` của cổng chia sẻ giữ nguyên (thuộc tính `referrerpolicy` của iframe ghi đè riêng cho khung phát).

Test (thêm vào `test/videoShare.test.ts`):
- `activeJobIds`: có link còn hạn → có mặt; link hết hạn, đã thu hồi, hoặc video rời chặng `approved` → vắng.
- `sharePage` với một `embed` và một `link`: có `youtube-nocookie.com/embed/<id>`, có `referrerpolicy="strict-origin-when-cross-origin"`, có `watch?v=<id>` kèm `rel="noopener noreferrer"`; tiêu đề `<script>` bị escape; `videoId` sai dạng không xuất hiện; không có `highlights` thì không có `class="hl"`.
- Test mở cổng: trang có phần tử `embed` trả header CSP chứa `frame-src https://www.youtube-nocookie.com`; trang không có highlight thì CSP không chứa `frame-src`; `GET /v/<mã>/highlights` → 404.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoShare.test.ts test/videoHighlights.test.ts` qua (test mở cổng chạy ngoài sandbox).

### Bước 6. Nối vào dashboard (`src/dashboard/server.ts`)

1. Sau các dòng `SHARE_*`:
   ```ts
   const ytKey = process.env.YOUTUBE_API_KEY?.trim();
   const afKey = process.env.API_FOOTBALL_KEY?.trim();
   const highlights = new Highlights({
     file: path.join(video.dataDir, "highlights.json"),
     clubs: loadHighlightClubs(),
     api: process.env.VIDEO_HIGHLIGHTS !== "0" && ytKey && afKey ? createHighlightApi({ youtubeKey: ytKey, footballKey: afKey }) : undefined,
     job: (id) => video.highlightSource(id),
     activeJobs: () => shareLinks.activeJobIds(),
     notify: (jobId, item) => phone?.("Auto Video · Đã gắn highlight", `${video.shareTarget(jobId)?.title ?? ""}\n${item.title} (kênh ${item.channelTitle})${item.mode === "link" ? "\nKênh tắt nhúng: trang chia sẻ chỉ hiện nút mở YouTube." : ""}`, `/video?job=${encodeURIComponent(jobId)}`),
   });
   ```
   (`phone` được khai báo phía trên, dòng `const phone = createTelegramNotifier();`.)
2. `await highlights.init();` ngay sau `await shareLinks.init();`. `highlights.close();` trong `shutdown`, cạnh `shareServer?.close();`.
3. `createShareApp({ …, highlights: (jobId) => highlights.shown(jobId) })`.
4. Route (cùng chỗ với các route `shares`, sau `basicAuth` và `csrfGuard`):
   - `GET /api/video/jobs/:id/shares`: thêm trường `highlights: { on: highlights.on, state: highlights.state(req.params.id) ?? null }`.
   - `POST /api/video/jobs/:id/shares`: sau khi tạo link, `if (highlights.on) void highlights.refresh(req.params.id).catch(() => undefined);` (không chờ).
   - `POST /api/video/jobs/:id/highlights/refresh` → `{ state: await highlights.refresh(id, true) }`.
   - `POST /api/video/jobs/:id/highlights/attach`, body `{ url, confirmed }` → kết quả của `attach` (`{ needsConfirm, channelTitle }` hoặc `{ state }`).
   - `POST /api/video/jobs/:id/highlights/remove`, body `{ videoId }` → `{ state }`.

**Xong khi:** `npx tsc -p . --noEmit` sạch.

### Bước 7. Giao diện (`src/dashboard/public/video.js`, CSS ở `style.css` cạnh `.vid-share-row`)

Trong `fillShare` (tìm `async function fillShare`), khi `data.configured` là `true`, vẽ thêm phần "Highlight" dưới danh sách link, từ `data.highlights`:

- `on === false`: một dòng `Tìm highlight đang tắt: cần YOUTUBE_API_KEY và API_FOOTBALL_KEY trong .env.`; không vẽ gì thêm.
- Dòng trận khi có `state.fixture`: `Trận: Barcelona 2-1 Manchester City · 03:00 09/12` (giờ Việt Nam; chưa có tỉ số thì bỏ tỉ số).
- Mỗi phần tử của `state.items`: tiêu đề là link mở `https://www.youtube.com/watch?v=<id>` (`target="_blank" rel="noopener"`), tên kênh, thời lượng `m:ss`, chữ `khung phát` hoặc `chỉ có nút mở YouTube`, chữ `tự tìm` hoặc `dán tay`, nút "Bỏ" (`data-action="vid-hl-remove"`, `data-video`).
- Dòng trạng thái:

| `state` | Chữ |
|---|---|
| `null` | Chưa tìm highlight cho video này. |
| `no_match` | Không nhận ra trận nào: cần tên cả hai đội trong chủ đề, trận thuộc 5 giải lớn hoặc Cúp C1 và đá trong 3 ngày trước khi tạo video. |
| `ambiguous` | Chủ đề khớp nhiều hơn một trận: dán link tay. |
| `searching` | Chưa có khung phát xem được ở Việt Nam. Tự tìm lại mỗi giờ tới HH:mm dd/MM, khi video còn link chưa hết hạn. (mốc = giờ bóng lăn + 72 giờ) |
| `found` | (không thêm chữ) |
| `ended` | Đã hết 72 giờ tự tìm. |

  Có `state.error` thì thêm một dòng `Lỗi lần tìm gần nhất: <error>`.
- Một hàng: nút "Tìm lại" (`data-action="vid-hl-refresh"`), ô `input` (`data-k="hl-url"`, placeholder `Dán link YouTube`), nút "Gắn" (`data-action="vid-hl-attach"`).

Xử lý ba action mới trong `videoAction`, cạnh nhánh `vid-share-create` (lấy `det` cùng cách, gọi bằng `post(jobUrl("highlights/…"), body)` rồi `fillShare(det)`):
- `vid-hl-attach`: kết quả có `needsConfirm` thì `confirm("Kênh \"<channelTitle>\" không nằm trong danh sách kênh chính chủ. Vẫn gắn?")`; đồng ý thì gửi lại với `confirmed: true`.
- `vid-hl-remove`: hỏi `confirm("Bỏ highlight này khỏi trang chia sẻ?")` trước.
- Sau `vid-share-create` thành công, khi `highlights.on` và trạng thái là `null` hoặc `searching`: `setTimeout(() => fillShare(det), 6000)` một lần, để thấy kết quả lượt tìm chạy nền.

Mọi chữ từ YouTube qua `esc`. Không emoji, chữ ≥ 12px, không gradient/glow.

**Xong khi:** `node --check src/dashboard/public/video.js` qua.

### Bước 8. Lệnh kiểm danh sách kênh và lệnh tìm thử (`src/scripts/highlights.ts`, `package.json`: `"video:highlights": "tsx src/scripts/highlights.ts"`)

Nạp `.env` bằng `import "dotenv/config";` như `src/scripts/trendReport.ts`. Thiếu key thì in cách đặt rồi thoát mã 1. Không in key.

- `npm run video:highlights -- clubs`: (a) gọi `channels` cho mọi `channelId` của file (2 lần gọi) và in các kênh không còn tồn tại, dưới 5.000 người đăng ký hoặc dưới 100 video; (b) lấy `GET https://v3.football.api-sports.io/teams?league=<id>&season=<season của file>` cho 5 giải (5 lần gọi; `response[].team.{id,name}`; lời gọi này viết ngay trong script với header `x-apisports-key`, không thêm vào `HighlightApi`), in đội có ở giải mà thiếu trong file và đội trong file không còn ở giải nào; (c) in các đội chưa có `channelId`. Chỉ in, không sửa file.
- `npm run video:highlights -- find <YYYY-MM-DD> <fixtureId>`: lấy trận từ `fixtures(date)`, chạy `findHighlights` với `dismissed = []`, in giờ đo, trận, và từng ứng viên (`mode`, kênh, mã video, thời lượng, tiêu đề); không có thì in `chưa có`. Không ghi file nào.

Chạy `npm run video:highlights -- clubs` một lần và ghi kết quả vào mục 5. Kỳ vọng: không kênh nào bị báo (kênh nhỏ nhất của file hiện là SV Elversberg, khoảng 7.000 người đăng ký); 5 đội chưa có kênh như ở mục 1.

**Xong khi:** `npx tsc -p . --noEmit` sạch; lệnh `clubs` chạy xong không lỗi.

### Bước 9. Đo lại Cúp C1 (B7)

Chạy `npm run video:highlights -- find 2026-12-08 <mã>` cho ba trận đêm 08/12: `1635626` (Barcelona–Man City), `1635696` (Man United–Leipzig), `1635618` (Aston Villa–PSG). Ghi vào mục 5: giờ đo, số giờ kể từ giờ bóng lăn (20:00 UTC 08/12), kết quả từng trận. Nếu lúc đo chưa quá 48 giờ sau trận, ghi rõ để CEO biết còn phải chờ (vòng tự tìm của video Haaland sẽ tiếp tục tới 03:00 ngày 12/12 giờ Việt Nam).

**Xong khi:** mục 5 có ba dòng kết quả.

### Bước 10. Cấu hình và tài liệu

- `.env.example`, ngay dưới khối `VIDEO_SHARE_*`:
  ```
  # Official match highlights under a shared video (docs/operations.md): on when YOUTUBE_API_KEY
  # and API_FOOTBALL_KEY are both set; 0 turns it off.
  # VIDEO_HIGHLIGHTS=0
  ```
- `docs/auto-video.md`, mục "## Xuất bản và đo lường", sau đoạn về link chia sẻ: một đoạn ngắn về highlight (nhận trận từ chủ đề, thứ tự kênh, khung phát hay nút mở YouTube, tự tìm lại 60 phút tới 72 giờ, CEO bỏ hoặc dán tay, trang không có JavaScript, file `highlights.ts` và `highlightClubs.json`).
- `docs/operations.md`: một gạch đầu dòng "Highlight trên trang chia sẻ": hai key dùng chung và hạn mức tự đặt (1.500 đơn vị YouTube, 40 lần API-Football mỗi ngày, đếm trong bộ nhớ); đầu mỗi mùa (tháng 8) sửa `season` trong `highlightClubs.json`, chạy `npm run video:highlights -- clubs` rồi thêm đội mới lên hạng bằng tay (mã kênh lấy từ trang chính thức của câu lạc bộ hoặc thuộc tính P2397 trên Wikidata, kiểm lại bằng chính lệnh đó); `npm run video:highlights -- find` để xem vì sao một trận không ra highlight.
- `AGENTS.md`, bảng "Muốn sửa X thì xem Y", ngay dưới dòng "Auto Video: đường dẫn chia sẻ…", thêm dòng:
  ```
  | Auto Video: highlight chính chủ trên trang chia sẻ | `integrations/video/highlights.ts` (`pickFixture`, `titleOk`, `findHighlights`, lớp `Highlights`), `highlightClubs.json` (kênh chính chủ), khối "Xem pha bóng" trong `sharePage` (`share.ts`), route `highlights/*` ở `dashboard/server.ts`, phần "Highlight" của `fillShare` ở `video.js`, `npm run video:highlights` — [docs/operations.md](docs/operations.md) |
  ```
- `PLAN.md`: việc 16 chuyển sang `Chờ chốt` với nội dung "mã xong, chờ mày thử theo mục 4 của file chi tiết"; sửa ngày cập nhật.

### Bước 11. Chạy cả bộ và báo CEO

`npx tsc -p . --noEmit`, `for f in src/dashboard/public/company/*.js; do node --check $f; done`, `node --check src/dashboard/public/video.js`, `npx vitest run` (ngoài sandbox). Báo CEO: số test qua, kết quả bước 8 và 9, số đơn vị quota đã dùng, và các việc ở mục 4. Không commit/push khi CEO chưa bảo.

## 4. Phần CEO làm (sau khi Sonnet xong)

1. Làm nốt mục 3 của [plan-video-share-link.md](plan-video-share-link.md) nếu chưa: thêm `VIDEO_SHARE_PORT`, `VIDEO_SHARE_PUBLIC_URL` vào `.env`, chạy `tailscale funnel --bg --https=8443 4100` (lúc viết kế hoạch này: Tailscale đã online, hai biến chưa có, Funnel 8443 chưa bật).
2. Khởi động lại dashboard khi không có video đang chạy.
3. Mở video Haaland → "Chia sẻ đường dẫn". Phần "Highlight" phải ghi `Trận: Barcelona 2-1 Manchester City`. Bấm "Tạo đường dẫn": nếu kênh Man City hoặc Barcelona đã đăng highlight thì khung phát hiện ngay và có tin Telegram; chưa thì dòng trạng thái ghi tự tìm lại tới 03:00 ngày 12/12.
4. Thử khung phát mà không phải chờ: dán `https://youtu.be/GS6lpBFoaK0` (highlight Tottenham–Arsenal của kênh Arsenal) vào ô "Dán link YouTube", bấm "Gắn", mở link chia sẻ trên điện thoại bằng 4G: phải thấy khung phát YouTube dưới video và bấm phát được. Xong bấm "Bỏ".
5. Thấy gắn nhầm video: bấm "Bỏ" (mã đó không bị gắn lại) và báo AI tiêu đề bị nhầm để siết `titleOk`.
6. Muốn đổi 72 giờ, 60 phút hay hạn mức ngày: báo AI (hằng số ở đầu `highlights.ts`).

## 5. Kết quả (Sonnet điền)

### 5.1. Lệnh `clubs` (bước 8)

`npm run video:highlights -- clubs` (2026-12-09): 94 kênh trong file (91 đội + 3 kênh giải), 0 kênh có vấn đề (không còn, dưới 5.000 người đăng ký hoặc dưới 100 video); không có đội nào thiếu trong file hay không còn ở 5 giải mùa 2026; chưa có kênh: Hull City, Udinese, Rennes, Auxerre, Le Mans.

### 5.2. Đo lại Cúp C1 (bước 9)

| Trận | Giờ đo | Số giờ sau bóng lăn | Kết quả |
|---|---|---|---|
| Barcelona 2-1 Man City (1635626) | 2026-12-09 06:22 UTC | 10,4 | chưa có |
| Man United 1-1 Leipzig (1635696) | 2026-12-09 06:22 UTC | 10,4 | chưa có |
| Aston Villa 1-1 PSG (1635618) | 2026-12-09 06:22 UTC | 10,4 | chưa có |

Mới 10,4 giờ sau giờ bóng lăn (chưa tới 48 giờ), chưa kết luận được: video Haaland, khi mày tạo link chia sẻ, sẽ tự tìm lại mỗi giờ tới 20:00 UTC ngày 11/12 (03:00 ngày 12/12 giờ Việt Nam). Chạy lại `npm run video:highlights -- find 2026-12-08 1635626` ở mốc 24 và 48 giờ để so.

### 5.3. Quota đã dùng khi làm

Khoảng 20 đơn vị YouTube và 9 lần API-Football (chạy `clubs` một lần và `find` ba lần; test dùng API giả).
