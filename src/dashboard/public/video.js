/* Auto Video page: its own data and live updates; nothing from the AI company is loaded here. */
const state = { video: null, videoVoices: null, lumreelsTemplates: null, filter: "all", q: "", hideStopped: true, review: null, detail: null, detailTab: "overview", logIssues: false, rvTab: "check", rvFollow: false, settingsTab: "config", formRestored: false };

// ---------- Auto Video tab ----------
const VID_STAGE = {
  researching: ["q-running", "Đang nghiên cứu"],
  writing: ["q-running", "Đang viết kịch bản"],
  script_review: ["q-waiting_you", "Chờ duyệt kịch bản"],
  producing: ["q-running", "Đang làm giọng + ảnh"],
  image_review: ["q-waiting_you", "Chờ duyệt ảnh"],
  animating: ["q-running", "Muse đang dựng clip"],
  editing: ["q-running", "Claude đang dựng"],
  rendering: ["q-running", "Đang dựng"],
  polishing: ["q-running", "Claude xem lại bản dựng"],
  seo: ["q-running", "AI viết tiêu đề + ảnh bìa"],
  final_review: ["q-waiting_you", "Chờ xem video"],
  publishing: ["q-running", "Đang đăng"],
  published: ["q-done", "Đã đăng"],
  approved: ["q-done", "Đã duyệt"],
  failed: ["q-error", "Lỗi"],
  paused: ["q-waiting_you", "Tạm dừng"],
  stopped: ["", "Đã dừng"],
};
/** Short names for the step bar. */
const VID_STEP = {
  researching: "Nghiên cứu",
  writing: "Kịch bản",
  script_review: "Duyệt kịch bản",
  producing: "Giọng + ảnh",
  image_review: "Duyệt ảnh",
  animating: "Clip",
  editing: "Kế hoạch dựng",
  rendering: "Dựng",
  polishing: "Claude xem lại",
  seo: "SEO + ảnh bìa",
  final_review: "Xem lại",
  publishing: "Đăng",
  published: "Đã đăng",
};
const VID_GATE = { script_review: "chờ bạn duyệt kịch bản", image_review: "chờ bạn duyệt ảnh", final_review: "chờ bạn xem video", published: "đăng xong" };
const VID_SHOT = { video_ai: "Clip AI", still: "Ảnh tĩnh", diagram: "Sơ đồ" };
const VID_CALLOUT = { ring: "khoanh", arrow: "mũi tên", loupe: "kính lúp" };
// How a scene is made and what ties its picture to the voice (scripts written with shotType).
const sceneCue = (s) =>
  [
    s.shotType ? `Cách làm: <b>${esc(VID_SHOT[s.shotType] ?? s.shotType)}</b>` : "",
    s.triggerWord ? `khớp hình lúc đọc “${esc(s.triggerWord)}”` : "",
    s.callout ? `chú thích ${esc(VID_CALLOUT[s.callout.kind] ?? s.callout.kind)} vào “${esc(s.callout.what)}”${s.callout.label ? ` (nhãn “${esc(s.callout.label)}”)` : ""}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
const sceneAnchor = (s) => (s.realityAnchor ? `<div class="muted small">Vật thật: ${esc(s.realityAnchor.truth)}${s.realityAnchor.setting ? ` — ${esc(s.realityAnchor.setting)}` : ""}</div>` : "");
const VID_KIND = { concept: "Minh hoạ khái niệm", compare: "So sánh / đối chiếu", process: "Sơ đồ / quy trình", example: "Ví dụ thực tế", motion: "Chuyển động thực tế" };
const VID_AUDIENCE = { general: "Phổ thông, dễ hiểu", student: "Học sinh / sinh viên", expert: "Chuyên ngành kỹ thuật / khoa học" };
const VID_HOOK = { auto: "Để AI chọn", question: "Đặt câu hỏi / nghịch lý gây tò mò", myth: "Phá bỏ hiểu lầm phổ biến", result: "Nói kết quả trước, giải thích sau" };
const VID_FMT = { short: "9:16 dọc", long: "16:9 ngang", square: "1:1 vuông" };
const VID_DUR = { "30s": "30 giây", "60s": "60 giây", "1-2m": "1–2 phút", "2-3m": "2–3 phút", "3-5m": "3–5 phút", "6-8m": "6–8 phút" };
const VID_DUR_CHOICES = ["30s", "60s", "1-2m", "2-3m", "3-5m"];
const vidDuration = (j) => j.duration ?? (j.format === "long" ? "6-8m" : "60s");
/** A styled film spends its "producing" stage building the film (voice, Claude builds, measure, Gemini looks, Claude fixes), not drawing pictures. */
const vidStageLabel = (stage, engine) => (engine === "styled" && stage === "producing" ? "Đang dựng phim" : (VID_STAGE[stage] ?? ["", stage])[1]);
const vidStepLabel = (stage, engine) => (engine === "styled" && stage === "producing" ? "Dựng phim" : (VID_STEP[stage] ?? stage));
const vidBadge = (s, engine) => `<span class="qstate ${(VID_STAGE[s] ?? ["", s])[0]}">${esc(vidStageLabel(s, engine))}</span>`;
/** "Gemini xem · vòng 2/4 · 3 phút": the sub-step of a long stage and how long it has been going. */
const vidPhase = (job) => (job.phase ? `${job.phase.text} · ${Math.max(0, Math.round((Date.now() - new Date(job.phase.at)) / 60000))} phút` : "");
const vidFile = (kind, id, name) => `/api/video/file/${kind}/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;
const VID_RUNNING = ["researching", "writing", "producing", "animating", "editing", "rendering", "polishing", "seo", "publishing"];
const VID_WHO = { claude: "Claude", gemini: "Gemini", muse: "Muse" };
const VID_DEBATE_STAGE = { research: "Nghiên cứu", style: "Phong cách phim", script: "Kịch bản", images: "Yêu cầu vẽ ảnh", motion: "Yêu cầu chuyển động", edit: "Kế hoạch dựng", review: "Xem bản dựng" };
const VID_PRIVACY = { private: "Riêng tư", unlisted: "Không công khai", public: "Công khai" };
const vidAspectSelect = (id, value) => `<select id="${id}">${Object.entries(VID_FMT).map(([v, l]) => `<option value="${v}" ${v === value ? "selected" : ""}>${{ short: "9:16 Dọc", long: "16:9 Ngang", square: "1:1 Vuông" }[v]}</option>`).join("")}</select>`;
const vidDurationSelect = (id, value) => `<select id="${id}">${VID_DUR_CHOICES.map((v) => `<option value="${v}" ${v === value ? "selected" : ""}>${VID_DUR[v]}</option>`).join("")}</select>`;

/** "14:05" today, "14:05 thứ Ba" another day; with "còn ~25 phút" when it is soon. */
function vidWhen(iso) {
  const t = new Date(iso);
  const min = Math.max(1, Math.round((t - Date.now()) / 60000));
  const day = t.toDateString() === new Date().toDateString() ? "" : ` ${t.toLocaleDateString("vi-VN", { weekday: "long" })}`;
  const left = min < 90 ? `còn ~${min} phút` : `còn ~${Math.round(min / 6) / 10} giờ`;
  return `${fmtTime(iso)}${day} (${left})`;
}

function readJsonStore(store, key) {
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
function writeJsonStore(store, key, val) {
  try {
    store.setItem(key, JSON.stringify(val));
  } catch {}
}

let loadVideoInFlight = null;
async function loadVideo() {
  if (loadVideoInFlight) return loadVideoInFlight;
  loadVideoInFlight = (async () => {
    try {
      const [snap, voices] = await Promise.all([
        fetch("/api/video").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        state.videoVoices ? null : fetch("/api/video/voices").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (snap) state.video = snap;
      if (Array.isArray(voices)) state.videoVoices = voices;
      if (state.video) {
        renderVideo();
        openLinkedJob();
      }
    } finally {
      loadVideoInFlight = null;
    }
  })();
  return loadVideoInFlight;
}

/** A link from a phone notification (/video?job=<id>) opens that video: its review screen when it waits for one, its detail drawer otherwise. Once per page load. */
function openLinkedJob() {
  const id = new URLSearchParams(location.search).get("job");
  if (!id) return;
  history.replaceState(null, "", location.pathname);
  const job = state.video?.jobs.find((j) => j.id === id);
  if (!job) return toast("Video trong đường dẫn không còn.");
  if (VID_REVIEWABLE.includes(job.stage)) return openReview(id);
  openDetail(id);
}

/** Forms are drawn once; series and job cards redraw only when their own data changed, keeping what you typed. */
function renderVideo() {
  const el = $("#view-video");
  const d = state.video;
  if (!el || !d) return;
  queueMicrotask(syncLessonCount);
  if (!el.querySelector("#vid-explainer-form")) {
    el.innerHTML = `
      <div class="vid-grid">
        <div class="vid-wide vid-toolbar">
          <button class="btn btn-primary" data-action="vid-create" data-what="explainer">${ico("plus")}Video giải thích</button>
          <button class="btn" data-action="vid-create" data-what="series">${ico("plus")}Phim AI dài tập</button>
          <span class="vid-toolbar-right">
            <button class="vid-health" id="vid-health" data-action="vid-settings" data-tab="config"></button>
            <button class="btn btn-ghost" id="vid-models-btn" data-action="vid-settings" data-tab="models">Model</button>
            <button class="btn btn-ghost" data-action="vid-settings" data-tab="config">${ico("settings")}Cài đặt</button>
          </span>
        </div>
        <div class="panel vid-wide vid-todo" id="vid-todo"></div>
        <div class="panel vid-wide" id="vid-queue-panel">
          <h2 class="panel-title">Hàng đợi xử lý</h2>
          <div id="vid-queue"></div>
        </div>
        <div class="panel vid-wide">
          <h2 class="panel-title">Video</h2>
          <div class="vid-filter" id="vid-filter"></div>
          <div id="vid-jobs" class="vid-cards"></div>
        </div>
        <div class="panel vid-wide" id="vid-perf"></div>
        <div class="panel vid-wide" id="vid-series-panel">
          <h2 class="panel-title">Các bộ phim</h2>
          <div id="vid-series" class="vid-cards"></div>
        </div>
      </div>
      <div id="vid-create-backdrop" class="backdrop" data-action="vid-create-close" hidden></div>
      <section id="vid-create" class="vid-create-modal" role="dialog" aria-modal="true" aria-labelledby="vid-create-title" hidden>
        <header class="vid-create-head">
          <h2 id="vid-create-title" tabindex="-1">Tạo video</h2>
          <div class="vid-create-tabs" role="tablist">
            <button class="tab" role="tab" data-action="vid-create" data-what="explainer" aria-selected="true">Video giải thích</button>
            <button class="tab" role="tab" data-action="vid-create" data-what="series" aria-selected="false">Phim AI dài tập</button>
          </div>
          <button class="btn btn-ghost btn-square" data-action="vid-create-close" aria-label="Đóng (Esc)">${ico("x")}</button>
        </header>
        <div class="vid-create-body">
        <div class="vid-card" data-create="explainer">
          <form id="vid-explainer-form" onsubmit="return false">
            <div class="vid-group-title">Chủ đề và kiểu dựng</div>
            <label class="panel-sub" for="vid-topic">Chủ đề: mỗi dòng một video, xếp hàng chạy lần lượt</label>
            <textarea class="feedback-input" id="vid-topic" rows="2" placeholder="vd: Vì sao máy bay bay được&#10;Vì sao nước biển mặn"></textarea>
            <div class="panel-sub" id="vid-engine-label">Kiểu dựng</div>
            <select id="vid-engine" hidden aria-labelledby="vid-engine-label"><option value="styled">Phim phong cách vẽ bằng code (Lemo-Opuscar)</option><option value="collab">AI phối hợp: Claude · Gemini · Muse</option><option value="lumreels">Motion graphics LumReels (chỉ 9:16)</option></select>
            <div class="vid-engine-pick" id="vid-engine-pick" role="group" aria-labelledby="vid-engine-label">
              <button type="button" class="vid-engine-card" data-action="vid-engine-pick" data-engine="styled"><b>Phim phong cách</b><span class="small muted">Claude dựng cả phim bằng code theo một phong cách; thường 30–90 phút</span></button>
              <button type="button" class="vid-engine-card" data-action="vid-engine-pick" data-engine="collab"><b>AI phối hợp</b><span class="small muted">Gemini vẽ ảnh, Muse làm clip; có bước duyệt ảnh</span></button>
              <button type="button" class="vid-engine-card" data-action="vid-engine-pick" data-engine="lumreels"><b>LumReels</b><span class="small muted">Motion graphics từ mẫu; 5–10 phút; chỉ 9:16</span></button>
            </div>
            <div id="vid-collab" class="muted small" hidden>Claude, Gemini và Muse bàn và viết; bạn duyệt kịch bản, ảnh và video.
              <details class="vid-hint-more"><summary>Xem luồng chạy</summary>Claude và Gemini bàn nghiên cứu, Gemini và Muse viết kịch bản, Claude duyệt → bạn duyệt kịch bản → Gemini vẽ ảnh (không vẽ được thì video dừng và báo bạn) → <b>bạn duyệt ảnh</b> → Muse dựng clip → Claude dựng hoàn chỉnh → bạn xem rồi đăng.</details></div>
            <div id="vid-styled" class="vid-styled" hidden>
              <label class="panel-sub">Phong cách <select id="vid-style"><option value="">Đang tải phong cách…</option></select></label>
              <div id="vid-style-blurb" class="muted small"></div>
              <label class="panel-sub vid-check"><input type="checkbox" id="vid-auto-approve" /> <span><b>Tự duyệt kịch bản</b><span class="muted small">Chạy thẳng tới bước xem video. Dừng báo lỗi nếu Claude chưa duyệt hoặc hai AI chưa cùng ý phong cách.</span></span></label>
              <label class="panel-sub vid-check"><input type="checkbox" id="vid-source-photos" checked /> <span><b>Dùng ảnh thật</b><span class="muted small">Ảnh từ link nguồn, ảnh chụp tiêu đề báo, ảnh Wikimedia Commons. Ảnh báo có bản quyền: YouTube vẫn có thể báo vi phạm.</span></span></label>
              <div class="panel-sub" id="vid-own-label">Ảnh đính kèm (tuỳ chọn)</div>
              <div id="vid-own-slot" aria-labelledby="vid-own-label"></div>
              <details class="vid-hint-more"><summary>Lưu ý về phim phong cách</summary><div class="muted small">Hình, nhạc, phụ đề đều do code vẽ, trên kịch bản bạn duyệt và giọng VieNeu; tốn nhiều hạn mức Claude. Không dùng ảnh hay video do AI tạo. Xem mẫu: <a href="https://lemomo-ai.github.io/lemo-opuscar/" target="_blank" rel="noopener">thư viện Lemo-Opuscar</a>.</div></details>
            </div>
            <div id="vid-lr" class="vid-lr" hidden>
              <div class="vid-lr-pick">
                <img id="vid-lr-thumb" alt="" />
                <div class="vid-lr-side">
                  <label class="panel-sub">Mẫu <select id="vid-lr-template"><option value="">Đang tải mẫu…</option></select></label>
                  <div id="vid-lr-blurb" class="muted small"></div>
                  <label class="panel-sub">Claude viết cảnh <select id="vid-lr-model">
                    <option value="auto">Tự chọn (Opus cho 3D/shader, Sonnet cho 2D)</option>
                    <option value="sonnet">Sonnet</option><option value="opus">Opus (đẹp hơn, tốn hạn mức hơn)</option><option value="haiku">Haiku (nhanh, tiết kiệm)</option>
                  </select></label>
                </div>
              </div>
              <div class="muted small">Lời đọc giữ nguyên văn kịch bản bạn đã duyệt; chỉ dùng giọng VieNeu có sẵn.</div>
            </div>
            <label class="panel-sub" id="vid-graphics-wrap">Cảnh so sánh / quy trình <select id="vid-graphics"><option value="hyperframes">HyperFrames: Claude dựng biểu đồ, sơ đồ động (vài phút mỗi cảnh, tốn hạn mức Claude)</option><option value="none">Ảnh như các cảnh khác</option></select></label>
            <label class="panel-sub" id="vid-clips-wrap">Clip chuyển động <select id="vid-clips"><option value="motion">Chỉ cảnh mở đầu và cảnh cần thấy chuyển động; cảnh vật tĩnh giữ ảnh nét có chú thích</option><option value="all">Mọi cảnh đều có clip Muse</option></select></label>
            <div class="vid-group-title">Khung hình và giọng</div>
            <div class="vid-row">
              <label class="panel-sub">Tỷ lệ khung hình ${vidAspectSelect("vid-aspect", "short")}</label>
              <label class="panel-sub">Thời lượng mục tiêu ${vidDurationSelect("vid-duration", "60s")}</label>
            </div>
            <div class="vid-row">
              <label class="panel-sub">Đối tượng / mức chuyên sâu <select id="vid-audience">${Object.entries(VID_AUDIENCE).map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
              <label class="panel-sub">Kiểu mở đầu (hook) <select id="vid-hook">${Object.entries(VID_HOOK).map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
            </div>
            <div class="vid-row">
              <label class="panel-sub" id="vid-lang-wrap" hidden>Ngôn ngữ video <select id="vid-lang"><option value="vi">Tiếng Việt</option><option value="en">Tiếng Anh</option></select></label>
              <label class="panel-sub">Giọng đọc <span class="vid-inline-row"><select id="vid-voice"></select>${voicePlayButton()}</span></label>
              <label class="panel-sub" id="vid-music-wrap">Nhạc nền <span class="vid-inline-row"><select id="vid-music"><option value="auto">Tự chọn từ thư mục nhạc</option><option value="none">Không nhạc</option></select><button class="btn btn-small-inline" data-action="vid-music-reload" title="Đọc lại thư mục nhạc" aria-label="Đọc lại thư mục nhạc">${ico("refresh")}</button></span></label>
            </div>
            <details class="vid-more"><summary>Tuỳ chọn thêm: nhạc nền, tài liệu, ghi chú</summary>
            <div id="vid-music-mood-wrap">
              <label class="panel-sub" for="vid-music-mood">Không khí nhạc nền (tuỳ chọn): để trống thì AI tự chọn theo chủ đề</label>
              <input class="feedback-input" id="vid-music-mood" maxlength="200" placeholder="vd: trầm, chỉ piano và tiếng mưa nhẹ · hoặc: tươi vui, guitar mộc, nhịp nhẹ" />
            </div>
            <label class="panel-sub" for="vid-sources">Tài liệu tham khảo (tuỳ chọn): dán đoạn văn, ghi chú hoặc tối đa 5 link bài viết để AI bám theo</label>
            <textarea class="feedback-input" id="vid-sources" rows="3" placeholder="vd: https://vi.wikipedia.org/wiki/Tán_xạ_Rayleigh&#10;hoặc dán số liệu, trích đoạn sách…"></textarea>
            <label class="panel-sub" for="vid-ref-file">Video mẫu (tuỳ chọn): rea-video mổ xẻ nhịp mở đầu, độ dài cảnh, cách cắt, phụ đề; video mới theo nhịp đó, không chép nội dung</label>
            <input type="file" id="vid-ref-file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v,.mkv" />
            <label class="panel-sub" for="vid-notes">Ghi chú cho người viết (tuỳ chọn, dùng cho mọi chủ đề ở trên)</label>
            <textarea class="feedback-input" id="vid-notes" rows="2" placeholder="vd: dành cho học sinh cấp 2, giọng gần gũi"></textarea>
            </details>
          </form>
        </div>
        <div class="vid-card" data-create="series" hidden>
          <form id="vid-series-form" onsubmit="return false">
            <label class="panel-sub" for="vid-premise">Ý tưởng phim</label>
            <textarea class="feedback-input" id="vid-premise" rows="3" placeholder="vd: Hai học sinh ở Hội An phát hiện chiếc đèn lồng có thể đưa người về quá khứ…"></textarea>
            <div class="vid-row">
              <label class="panel-sub">Thể loại <input class="feedback-input" id="vid-genre" placeholder="phiêu lưu, bí ẩn" /></label>
              <label class="panel-sub" id="vid-series-lang-wrap" hidden>Ngôn ngữ phim <select id="vid-series-lang"><option value="vi">Tiếng Việt</option><option value="en">Tiếng Anh</option></select></label>
              <label class="panel-sub">Tỷ lệ khung hình ${vidAspectSelect("vid-series-format", "short")}</label>
              <label class="panel-sub">Thời lượng mỗi tập ${vidDurationSelect("vid-series-duration", "60s")}</label>
            </div>
            <label class="panel-sub" for="vid-series-style">Phong cách hình (tuỳ chọn, tiếng Anh)</label>
            <input class="feedback-input" id="vid-series-style" placeholder="vd: 2D anime, soft cel shading, warm muted palette" />
            <div class="muted small">Mỗi tập chạy bằng AI phối hợp: Gemini viết dàn ý và kịch bản, Muse góp ý, Claude duyệt → bạn duyệt kịch bản → Gemini (Neon) vẽ theo phong cách phim và ảnh nhân vật → bạn duyệt ảnh → Muse dựng clip, Claude dựng phim.</div>
          </form>
        </div>
        </div>
        <footer class="vid-create-foot">
          <span class="small" id="vid-create-count"></span>
          <span class="muted small" id="vid-create-sum"></span>
          <span class="vid-rv-spacer"></span>
          <button class="btn" data-action="vid-create-close">Đóng</button>
          <button class="btn btn-primary" id="vid-explainer-go" data-action="vid-explainer">Xếp vào hàng đợi</button>
          <button class="btn btn-primary" id="vid-series-go" data-action="vid-series-create" hidden>Tạo phim (Claude dựng nhân vật)</button>
        </footer>
      </section>
      <div id="vid-settings-backdrop" class="backdrop" data-action="vid-settings-close" hidden></div>
      <aside id="vid-settings" class="drawer vid-settings" hidden aria-label="Cài đặt Auto Video">
        <div class="drawer-head"><div class="drawer-title">Cài đặt Auto Video</div><button class="btn btn-ghost btn-square" data-action="vid-settings-close" aria-label="Đóng">${ico("x")}</button></div>
        <div class="drawer-tabs" role="tablist">
          <button class="tab" role="tab" data-action="vid-settings-tab" data-tab="config" aria-selected="true">Kết nối</button>
          <button class="tab" role="tab" data-action="vid-settings-tab" data-tab="models" aria-selected="false">Model đang dùng</button>
          <button class="tab" role="tab" data-action="vid-settings-tab" data-tab="voices" aria-selected="false">Giọng đọc</button>
          <button class="tab" role="tab" data-action="vid-settings-tab" data-tab="lessons" aria-selected="false">Bài học <span class="muted" id="vid-lessons-n"></span></button>
          <button class="tab" role="tab" data-action="vid-settings-tab" data-tab="storage" aria-selected="false">Dung lượng</button>
        </div>
        <div class="drawer-body">
        <section data-set-panel="config">
          <div id="vid-config" class="vid-config"></div>
        </section>
        <section data-set-panel="models" hidden>
          <div id="vid-models" class="vid-models"></div>
        </section>
        <section data-set-panel="storage" hidden>
          <div class="panel-title">Dung lượng</div>
          <div class="muted small">Xoá thư mục không còn video nào dùng, và file trung gian (âm thanh tách lớp, bản dựng nháp, ảnh xem thử) của video đã xong hoặc đã dừng quá 3 ngày. Giữ lại bản video cuối, ảnh bìa, giọng đọc, phụ đề và mã của phim.</div>
          <div class="vid-voice-row"><button class="btn btn-small" data-action="vid-cleanup-plan">Xem có thể dọn</button></div>
          <div id="vid-cleanup"></div>
        </section>
        <section data-set-panel="lessons" hidden>
          <div id="vid-lessons"></div>
        </section>
        <section data-set-panel="voices" hidden>
          <div class="panel-title">Giọng đọc</div>
          <div class="vid-voices">
            <div class="vid-voice-row">
              <label class="panel-sub">Giọng <select id="vid-vm-voice"></select></label>
              <button class="btn btn-small" data-action="vid-vm-preview">${ico("play")}Nghe thử</button>
              <button class="btn btn-small" data-action="vid-vm-clip" id="vid-vm-clip">Nghe mẫu gốc</button>
              <button class="btn btn-small btn-danger-ghost" data-action="vid-vm-remove" id="vid-vm-remove">Xoá giọng</button>
              <audio id="vid-vm-audio" controls hidden></audio>
            </div>
            <div class="vid-voice-row">
              <label class="panel-sub vid-range">Tốc độ đọc <span><input type="range" id="vid-vm-speed" min="0.7" max="1.5" step="0.05" value="1" /> <output id="vid-vm-speed-v">1.00×</output></span></label>
              <label class="panel-sub vid-range">Cao độ <span><input type="range" id="vid-vm-pitch" min="-4" max="4" step="0.5" value="0" /> <output id="vid-vm-pitch-v">0</output></span></label>
              <label class="panel-sub vid-range" title="Độ biến thiên khi VieNeu đọc (temperature). 0.8 là mặc định; cao hơn = có cảm xúc hơn nhưng dễ đọc lệch: nghe thử trước khi dùng">Biểu cảm <span><input type="range" id="vid-vm-expr" min="0.5" max="1.2" step="0.05" value="0.8" /> <output id="vid-vm-expr-v">0.80</output></span></label>
              <button class="btn btn-small" data-action="vid-vm-save">Lưu thiết lập giọng</button>
              <span class="muted small">Áp dụng cho câu đọc mới của giọng này (kể cả nhân vật phim). Câu có con số hoặc ý chính tự đọc chậm hơn một chút, có nhịp ngừng trước. LumReels tự đọc nên không dùng thiết lập này.</span>
            </div>
            <form id="vid-clone" class="vid-clone" onsubmit="return false" hidden>
              <span class="panel-sub">Nhái giọng của bạn</span>
              <input class="feedback-input vid-inline" id="vid-clone-name" placeholder="Tên giọng, vd: Giọng của tôi" />
              <select id="vid-clone-lang" aria-label="Giọng nhái đọc ngôn ngữ nào" hidden><option value="vi">Đọc tiếng Việt (VieNeu)</option><option value="en">Đọc tiếng Anh (Chatterbox)</option></select>
              <input type="file" id="vid-clone-file" accept=".wav,.mp3,.m4a,.flac,.ogg,audio/*" />
              <button class="btn btn-small" data-action="vid-clone-play" id="vid-clone-play" disabled>${ico("play")}Nghe file vừa chọn</button>
              <button class="btn btn-small" data-action="vid-clone">Thêm giọng</button>
              <span class="muted small">File 3–8 giây (giọng đọc tiếng Anh: 7–15 giây, nên là một đoạn nói tiếng Anh), nói rõ, ít tiếng ồn. Chỉ dùng giọng của bạn hoặc người đã đồng ý.</span>
            </form>
          </div>
        </section>
        </div>
      </aside>
      <div id="vid-detail-backdrop" class="backdrop" data-action="vid-detail-close" hidden></div>
      <aside id="vid-detail" class="drawer vid-detail" hidden role="dialog" aria-modal="true" aria-labelledby="vid-detail-title"></aside>
      <div id="vid-review-backdrop" class="backdrop" data-action="vid-review-close" hidden></div>
      <section id="vid-review" class="vid-review" hidden aria-label="Màn duyệt video"></section>`;
    // Overlays live on <body>: inside the page view (which fades in) they could not cover the sticky header.
    document.body.append($("#vid-create-backdrop"), $("#vid-create"), $("#vid-settings-backdrop"), $("#vid-settings"), $("#vid-detail-backdrop"), $("#vid-detail"), $("#vid-review-backdrop"), $("#vid-review"));
    restoreDrafts();
    syncMoreBadge();
  }
  const c = d.config;
  // Each service: working or not, and how to set it up; YouTube/Facebook are connected later, so they are not counted as problems.
  const item = (ok, label, hint, later = false) => ({ ok, label, hint, later });
  renderTodo(d);
  renderFilter(d);
  renderPerf(d);
  renderModels(d);
  $("#vid-series-panel").hidden = !d.series.length;
  const services = [
    item(c.writer === "real", c.writer === "real" ? "Gemini + Claude viết" : "Người viết: giả lập", "VIDEO_WRITER=real (cần GEMINI_PROVIDER=real và CLAUDE_PROVIDER=cli/api)"),
    item(c.tts === "vieneu", c.tts === "vieneu" ? "Giọng VieNeu (chạy trên máy)" : "Giọng: giả lập (im lặng)", "VIENEU_DIR=đường dẫn tới VieNeu-TTS"),
    item(c.english, c.english ? "Giọng tiếng Anh: Kokoro + Chatterbox (chạy trên máy)" : "Chưa bật giọng tiếng Anh", "VIDEO_TTS_EN=mlx (cần uv, máy Apple Silicon)", true),
    item(c.lumreels, c.lumreels ? "LumReels (motion graphics)" : "Chưa nối LumReels", "LUMREELS_DIR=đường dẫn tới lumreels"),
    item(c.collab, c.collab ? `AI phối hợp (${c.collabModels?.claude} · ${c.collabModels?.gemini} · Muse)` : "Chưa dùng được AI phối hợp", "Cần VIDEO_WRITER=real và MUSE_PROVIDER=real; model: VIDEO_COLLAB_CLAUDE_MODEL, VIDEO_COLLAB_GEMINI_MODEL; số vòng bàn luận: VIDEO_COLLAB_ROUNDS"),
    item(Boolean(c.musicSources?.ai), c.musicSources?.ai ? "Nhạc AI ACE-Step (trên máy)" : "Chưa nối ACE-Step", "ACESTEP_DIR=đường dẫn tới ACE-Step-1.5 (tự bật server cổng 8001)"),
    item((c.music ?? []).length > 0, (c.music ?? []).length ? `Thư mục nhạc: ${c.music.length} bài` : "Thư mục nhạc trống", `Bỏ file nhạc có giấy phép (mp3, m4a, wav) vào ${c.musicDir ?? "data/video/music"}; thêm <tên bài>.license.txt ghi nguồn/giấy phép`),
    item(c.reaVideo, c.reaVideo ? "rea-video: dò mùi AI + học video mẫu" : "Chưa có rea-video", "Cài: uv tool install --python 3.12 \"<thư mục rea-video>[ocr]\" (lệnh ở ~/.local/bin/rea-video). VIDEO_REA_VLM=on để Gemini xem cùng (tải đoạn video lên Google)."),
    item(c.imageFix, c.imageFix ? "LaMa xoá chữ + Real-ESRGAN làm nét" : "Tắt xoá chữ / làm nét ảnh", "Chạy bằng uv (tự cài PyTorch lần đầu); luôn bật, vì ảnh Gemini nào cũng có logo ở góc."),
    item(c.hyperframes, c.hyperframes ? "HyperFrames: sơ đồ động" : "Chưa dùng được HyperFrames", "Cần thư mục HyperFrames (HYPERFRAMES_DIR, mặc định ~/hyperframes), lệnh hyperframes (của LumReels) và Claude CLI."),
    item(c.styled, c.styled ? "Lemo-Opuscar: phim phong cách" : "Chưa dùng được phim phong cách", "Cần LEMO_OPUSCAR_DIR (mặc định ~/lemo-opuscar) đã chạy setup.sh deps, Claude CLI, Gemini và Muse thật (bàn nghiên cứu, phong cách, kịch bản). Model: VIDEO_STYLED_MODEL."),
    item(c.promptLibrary > 0, c.promptLibrary ? `Kho ${c.promptLibrary} prompt video bằng code` : "Chưa có kho prompt", "AWESOME_OPUS_DIR (mặc định ~/awesome-opus5-5-videos): Claude tra khi viết sơ đồ HyperFrames hoặc phim phong cách."),
    item(c.youtube, c.youtube ? "YouTube" : "Chưa nối YouTube (để sau)", "Đặt YOUTUBE_CLIENT_ID và YOUTUBE_CLIENT_SECRET trong .env, rồi chạy npm run video:youtube-auth một lần.", true),
    item(c.facebook, c.facebook ? "Facebook" : "Chưa nối Facebook (để sau)", "Đặt FACEBOOK_PAGE_ID và FACEBOOK_PAGE_TOKEN trong .env.", true),
    ...(c.english
      ? [
          item(c.publishEn?.youtube, c.publishEn?.youtube ? "YouTube: kênh tiếng Anh" : "Chưa nối kênh YouTube tiếng Anh (để sau)", "Chạy npm run video:youtube-auth -- en và chọn kênh tiếng Anh ở trang Google.", true),
          item(c.publishEn?.facebook, c.publishEn?.facebook ? "Facebook: trang tiếng Anh" : "Chưa nối trang Facebook tiếng Anh (để sau)", "Đặt FACEBOOK_PAGE_ID_EN và FACEBOOK_PAGE_TOKEN_EN trong .env.", true),
        ]
      : []),
  ];
  const cfgRow = (x) => `<div class="vid-cfg-row ${x.ok ? "ok" : x.later ? "later" : "off"}"><span class="vid-cfg"><i class="vid-dot"></i>${esc(x.label)}</span>${x.ok ? "" : `<span class="muted small">${hintHtml(x.hint)}</span>`}</div>`;
  const cfgGroup = (title, list) => (list.length ? `<div class="panel-sub vid-cfg-group">${title} (${list.length})</div>${list.map(cfgRow).join("")}` : "");
  $("#vid-config").innerHTML =
    cfgGroup("Đang chạy được", services.filter((x) => x.ok)) +
    cfgGroup("Chưa nối", services.filter((x) => !x.ok && !x.later)) +
    cfgGroup("Để sau", services.filter((x) => !x.ok && x.later)) +
    `<div class="muted small">${hintHtml("Sửa .env xong thì tắt và chạy lại npm run dashboard.")}${c.youtube || c.facebook ? " Đã nối nơi đăng: sau khi dựng, AI tự viết tiêu đề, mô tả, hashtag và ảnh bìa." : ""}</div>`;
  const ready = services.filter((x) => x.ok).length;
  const missing = services.filter((x) => !x.ok && !x.later).length;
  $("#vid-health").innerHTML = `<i class="vid-dot ${missing ? "off" : "ok"}"></i>${ready}/${services.length} dịch vụ${missing ? ` · ${missing} chưa nối` : ""}`;
  const vKey = `${(state.videoVoices ?? []).map((v) => v.name).join("|")}|${c.defaultVoice}|${c.defaultVoiceEn}`;
  $("#vid-lang-wrap").hidden = $("#vid-series-lang-wrap").hidden = $("#vid-clone-lang").hidden = !c.english;
  syncFormVoices(vKey);
  const msel = $("#vid-music");
  const mKey = JSON.stringify([c.music ?? [], c.musicSources]);
  if (msel.dataset.key !== mKey) {
    const keep = msel.value;
    const src = c.musicSources ?? {};
    msel.innerHTML = `<option value="auto">Tự động: AI sáng tác → Openverse → thư mục</option>
      <option value="ai" ${src.ai ? "" : "disabled"}>AI sáng tác riêng (ACE-Step)${src.ai ? "" : ": chưa cấu hình"}</option>
      <option value="openverse" ${src.stock ? "" : "disabled"}>Nhạc CC0 từ Openverse</option>
      <option value="none">Không nhạc</option>
      ${(c.music ?? []).length ? `<optgroup label="Thư mục nhạc của bạn">${c.music.map((m) => `<option value="${esc(m.name)}">${esc(m.name)}${m.license ? "" : " · chưa có giấy phép"}</option>`).join("")}</optgroup>` : ""}`;
    msel.value = [...msel.options].some((o) => o.value === keep) ? keep : "auto";
    msel.dataset.key = mKey;
  }
  const vm = $("#vid-vm-voice");
  if (vm.dataset.key !== vKey) {
    const keep = vm.value;
    vm.outerHTML = voiceSelect("vm", keep).replace("<select", `<select id="vid-vm-voice" data-key="${esc(vKey)}"`);
    syncVoiceManager();
  }
  // LumReels reads with VieNeu on its own: Vietnamese only.
  $("#vid-engine").querySelector('[value="lumreels"]').disabled = !c.lumreels || formLang() === "en";
  $("#vid-engine").querySelector('[value="collab"]').disabled = !c.collab;
  $("#vid-engine").querySelector('[value="styled"]').disabled = !c.styled;
  // An engine that is not connected falls back to the first one that is.
  const engineSel = $("#vid-engine");
  if (engineSel.selectedOptions[0]?.disabled) engineSel.value = [...engineSel.options].find((o) => !o.disabled)?.value ?? "collab";
  syncVideoEngine();
  $("#vid-clone").hidden = c.tts !== "vieneu" && !c.english;

  renderVideoQueue(d);
  restoreFormChoices();
  applyTrendHandoff();
  renderReview();
  renderDetail();

  const seriesBox = $("#vid-series");
  const sKey = JSON.stringify([d.series, d.busySeries, state.videoVoices?.length, d.jobs.filter((j) => j.seriesId).map((j) => [j.id, j.stage, j.thumbnail])]);
  if (seriesBox.dataset.key !== sKey) {
    const open = new Set([...seriesBox.querySelectorAll(".vid-series details[open]")].map((x) => x.closest("[data-series]").dataset.series));
    seriesBox.dataset.key = sKey;
    seriesBox.innerHTML = d.series.length ? d.series.map((s) => renderSeriesCard(s, d, open.has(s.id))).join("") : `<div class="muted">Chưa có phim nào. Nhập ý tưởng ở trên để Claude dựng nhân vật.</div>`;
  }

  const jobsBox = $("#vid-jobs");
  if (!d.jobs.length) {
    jobsBox.innerHTML = `<div class="muted">Chưa có video nào: bấm Video giải thích để bắt đầu</div>`;
    if ($("#vid-filter-note")) $("#vid-filter-note").hidden = true;
    return;
  }
  if (jobsBox.querySelector(".muted:only-child")) jobsBox.innerHTML = "";
  const seen = new Set();
  let prev = null;
  for (const job of d.jobs) {
    seen.add(job.id);
    let card = jobsBox.querySelector(`[data-vjob="${CSS.escape(job.id)}"]`);
    // What changes with every log line (the log, scenes done, the sub-step, the estimate) is patched in place; the rest redraws the card.
    const { progress, phase, work, updatedAt, stageTimes, ...rest } = job;
    const struct = JSON.stringify([rest, d.running === job.id, JSON.stringify(c)]);
    const live = JSON.stringify([progress.length, progress.at(-1)?.text, phase, work, d.queued.indexOf(job.id), d.eta?.[job.id] ?? null, stageTimes]);
    if (!card) {
      card = document.createElement("div");
      card.className = "vid-job";
      card.dataset.vjob = job.id;
    }
    if (card.dataset.struct !== struct) {
      card.innerHTML = renderJobCard(job, d);
      card.dataset.struct = struct;
      card.dataset.live = live;
    } else if (card.dataset.live !== live) {
      card.dataset.live = live;
      const status = card.querySelector('[data-live="status"]');
      if (status) status.textContent = jobStatusText(job, d);
    }
    card.hidden = !vidVisible(job, d);
    if (prev ? prev.nextSibling !== card : jobsBox.firstChild !== card) prev ? prev.after(card) : jobsBox.prepend(card);
    prev = card;
  }
  for (const card of [...jobsBox.querySelectorAll("[data-vjob]")]) if (!seen.has(card.dataset.vjob)) card.remove();
  const none = jobsBox.querySelector(".vid-none");
  const shownN = d.jobs.filter((j) => vidVisible(j, d)).length;
  const shown = shownN > 0;
  const note = $("#vid-filter-note");
  if (note) {
    note.innerHTML = shownN < d.jobs.length ? `Đang hiện ${shownN}/${d.jobs.length} video. <button class="btn btn-small-inline" data-action="vid-filter-reset">Hiện tất cả</button>` : "";
    note.hidden = shownN >= d.jobs.length;
  }
  if (!shown && !none) jobsBox.append(Object.assign(document.createElement("div"), { className: "muted vid-none", textContent: "Không có video nào khớp bộ lọc." }));
  if (shown && none) none.remove();
}

/** Running first, then the queue in order, then paused videos; each with its estimate. */
function renderVideoQueue(d) {
  const box = $("#vid-queue");
  const byId = (id) => d.jobs.find((j) => j.id === id);
  const rows = [...(d.running ? [d.running] : []), ...d.queued].map(byId).filter(Boolean);
  const paused = d.jobs.filter((j) => j.stage === "paused");
  $("#vid-queue-panel").hidden = !rows.length && !paused.length;
  const key = JSON.stringify([rows.map((j) => [j.id, j.stage, j.work, j.phase?.text, j.progress.at(-1)?.text]), paused.map((j) => j.id), d.eta]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (!rows.length && !paused.length) {
    box.innerHTML = `<div class="muted small">Không có video nào đang chạy. Video đang chờ bạn duyệt nằm trong danh sách Video bên dưới.</div>`;
    return;
  }
  const title = (j) => esc(j.script?.title ?? (j.seriesId ? `${d.series.find((s) => s.id === j.seriesId)?.title ?? "Phim"} · Tập ${j.episode}` : j.topic));
  const row = (j, i) => {
    const eta = d.eta?.[j.id];
    const running = d.running === j.id;
    const work = running && j.work ? ` · ${j.work.done}/${j.work.total} cảnh` : "";
    const when = eta ? `${eta.startsAt && !running ? `bắt đầu ~${fmtTime(eta.startsAt)} · ` : ""}${VID_GATE[eta.gate] ?? "xong"} lúc ${vidWhen(eta.at)}` : "";
    const steps = j.flow ?? [];
    const idx = steps.indexOf(j.stage);
    const pct = j.work?.total ? Math.round((j.work.done / j.work.total) * 100) : steps.length && idx >= 0 ? Math.round((idx / steps.length) * 100) : 0;
    const last = running ? (j.progress.at(-1)?.text ?? "").replace(/^⚠\s*/, "") : "";
    return `<div class="vid-q-row${running ? " is-running" : ""}">
      <span class="vid-q-pos">${j.stage === "paused" ? ico("pause") : running ? ico("play") : i}</span>
      <div class="vid-q-main"><b>${title(j)}</b>
        <div class="muted small">${vidBadge(j.stage, j.engine)} ${j.stage === "paused" ? `dừng ở bước ${esc(vidStepLabel(j.pausedStage, j.engine) ?? "")}` : work.replace(/^ · /, "")}${running && j.phase ? `${work ? " · " : ""}${esc(vidPhase(j))}` : ""}${when ? `${j.stage !== "paused" && !work ? "" : " · "}${esc(when)}` : ""}</div>
      </div>
      <span class="vid-tools">${vidRunTools(j)}</span>
      ${running ? `<div class="vid-q-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Tiến độ"><span style="width:${pct}%"></span></div>${last ? `<div class="muted small vid-q-last">${esc(last)}</div>` : ""}` : ""}
    </div>`;
  };
  box.innerHTML = rows.map((j, i) => row(j, i)).join("") + paused.map((j) => row(j, 0)).join("") + `<div class="muted small">Mỗi lúc chạy một video; video sau bắt đầu khi video trước tới bước cần bạn duyệt. Thời gian ước tính theo các lần chạy trước trên máy này.</div>`;
}

/** Pause/resume/cancel/retry, shared by the queue and the cards. */
function vidRunTools(job) {
  const id = esc(job.id);
  return [
    VID_RUNNING.includes(job.stage) ? `<button class="btn btn-small-inline" data-action="vid-pause" data-job="${id}">Tạm dừng</button>` : "",
    job.stage === "paused" ? `<button class="btn btn-small-inline" data-action="vid-resume" data-job="${id}">Tiếp tục</button>` : "",
    job.stage === "failed" ? `<button class="btn btn-small-inline" data-action="vid-retry" data-job="${id}">${job.sceneErrors?.length ? "Chạy lại cảnh lỗi" : "Chạy lại"}</button>` : "",
    VID_RUNNING.includes(job.stage) || job.stage.endsWith("_review") || job.stage === "paused" ? `<button class="btn btn-small-inline btn-danger-ghost" data-action="vid-stop" data-job="${id}">Huỷ</button>` : "",
    ["failed", "stopped", "paused"].includes(job.stage) ? `<button class="btn btn-small-inline btn-danger-ghost" data-action="vid-remove" data-job="${id}">Xoá</button>` : "",
  ].join("");
}

/** The step bar: done steps, the current one (running, waiting for you, failed or paused), the rest. */
function renderSteps(job) {
  const flow = job.flow ?? [];
  if (job.stage === "stopped" || !flow.length) return "";
  const at = job.stage === "failed" ? job.failedStage : job.stage === "paused" ? job.pausedStage : job.stage;
  const cur = flow.indexOf(at);
  const shown = flow.filter((s) => s !== "published");
  return `<ol class="vid-steps">${shown
    .map((s, i) => {
      const state =
        job.stage === "published" || job.stage === "approved" || i < cur ? "done" : i === cur ? (job.stage === "failed" ? "error" : job.stage === "paused" ? "paused" : s.endsWith("_review") ? "wait" : "now") : "";
      return `<li class="${state}" title="${esc(vidStepLabel(s, job.engine))}"><span>${esc(vidStepLabel(s, job.engine))}</span></li>`;
    })
    .join("")}</ol>${
    // The current step in words, since a compact card has no room for a label under every segment.
    job.stage === "published" || job.stage === "approved" ? "" : cur >= 0 ? `<div class="vid-step-now${job.stage === "failed" ? " err" : ""}">Bước ${Math.min(cur + 1, shown.length)}/${shown.length} · ${esc(vidStepLabel(at, job.engine))}${job.stage === "failed" ? " (lỗi)" : job.stage === "paused" ? " (tạm dừng)" : ""}</div>` : ""
  }`;
}

/** The explainer form for the chosen engine: LumReels is vertical only and draws its own pictures. */
function syncVideoEngine() {
  const lr = $("#vid-engine")?.value === "lumreels";
  const collab = $("#vid-engine")?.value === "collab";
  const styled = $("#vid-engine")?.value === "styled";
  $("#vid-styled").hidden = !styled;
  if (styled && !state.filmStyles) loadFilmStyles();
  // HyperFrames diagrams: for the collab engine, whose scenes have kinds.
  const cfg = state.video?.config ?? {};
  $("#vid-graphics-wrap").hidden = !cfg.hyperframes || !collab;
  $("#vid-clips-wrap").hidden = !collab;
  // A styled film's music is composed in its own code from the mood line; the source of the music file is for the other engines.
  if ($("#vid-music-mood-wrap")) $("#vid-music-mood-wrap").hidden = !collab && !styled;
  if ($("#vid-music-wrap")) $("#vid-music-wrap").hidden = styled;
  const engineValue = $("#vid-engine")?.value;
  for (const b of document.querySelectorAll("#vid-engine-pick [data-engine]")) {
    const opt = $("#vid-engine")?.querySelector(`[value="${b.dataset.engine}"]`);
    b.disabled = Boolean(opt?.disabled);
    b.setAttribute("aria-pressed", String(b.dataset.engine === engineValue));
    b.classList.toggle("on", b.dataset.engine === engineValue);
    const note = b.querySelector("span");
    if (note) note.dataset.off = b.disabled ? "1" : "";
  }
  $("#vid-lr").hidden = !lr;
  $("#vid-collab").hidden = !collab;
  const fmt = $("#vid-aspect");
  if (lr) fmt.value = "short";
  fmt.disabled = lr;
  if (lr && !state.lumreelsTemplates) loadLumreelsTemplates();
  syncCreateFoot();
}

/** Where a video can be posted: English videos have their own channel and page. */
const pubOf = (job, d) => (job?.language === "en" ? (d.config.publishEn ?? {}) : { youtube: d.config.youtube, facebook: d.config.facebook });
const formLang = () => ($("#vid-lang-wrap")?.hidden ? "vi" : $("#vid-lang")?.value || "vi");

/** The explainer form offers the voices of the chosen language only. */
function syncFormVoices(vKey) {
  const vsel = $("#vid-voice");
  const key = `${vKey ?? vsel.dataset.key?.split("\n")[0] ?? ""}\n${formLang()}`;
  if (vsel.dataset.key === key) return;
  const keep = vsel.value;
  vsel.outerHTML = voiceSelect("voice", keep, formLang()).replace("<select", `<select id="vid-voice" data-key="${esc(key)}"`);
}

/** Speed/pitch sliders and the clone-only buttons follow the chosen voice. */
function syncVoiceManager() {
  const d = state.video;
  const sel = $("#vid-vm-voice");
  if (!d || !sel) return;
  const name = sel.value || d.config.defaultVoice;
  const fx = d.voiceFx?.[name] ?? { speed: 1, pitch: 0 };
  $("#vid-vm-speed").value = fx.speed;
  $("#vid-vm-pitch").value = fx.pitch;
  $("#vid-vm-expr").value = fx.expr ?? 0.8;
  syncVoiceLabels();
  const cloned = (state.videoVoices ?? []).some((v) => v.name === sel.value && v.label === "Giọng nhái");
  $("#vid-vm-clip").hidden = !cloned;
  $("#vid-vm-remove").hidden = !cloned;
}

function syncVoiceLabels() {
  $("#vid-vm-speed-v").textContent = `${Number($("#vid-vm-speed").value).toFixed(2)}×`;
  const p = Number($("#vid-vm-pitch").value);
  $("#vid-vm-pitch-v").textContent = p > 0 ? `+${p}` : String(p);
  $("#vid-vm-expr-v").textContent = Number($("#vid-vm-expr").value).toFixed(2);
}

let vmBlobUrl = null;
let vmPreviewToken = 0;
function revokeVmUrl() {
  if (vmBlobUrl) {
    URL.revokeObjectURL(vmBlobUrl);
    vmBlobUrl = null;
  }
}
function vidPlay(url, isBlob = false) {
  revokeVmUrl();
  if (isBlob) vmBlobUrl = url;
  const a = $("#vid-vm-audio");
  a.hidden = false;
  a.src = url;
  a.play().catch(() => {});
}

// Own player: the settings drawer's <audio> is not on screen next to these selects.
const voiceSample = { audio: null, btn: null, url: null, token: 0 };
function stopVoiceSample() {
  voiceSample.token++;
  voiceSample.audio?.pause();
  voiceSample.audio = null;
  if (voiceSample.url) {
    URL.revokeObjectURL(voiceSample.url);
    voiceSample.url = null;
  }
  const btn = voiceSample.btn;
  voiceSample.btn = null;
  if (!btn) return;
  btn.disabled = false;
  btn.innerHTML = ico("volume");
  btn.title = "Nghe thử giọng đang chọn";
  btn.setAttribute("aria-label", btn.title);
}
/** The sample of the voice a <select> shows, read in that voice's language. */
function voicePreviewUrl(sel) {
  const lang = sel?.selectedOptions[0]?.dataset.lang || sel?.dataset.lang || "vi";
  return `/api/video/voices/preview?name=${encodeURIComponent(sel?.value ?? "")}&lang=${lang}`;
}

async function playVoiceSample(btn) {
  // A re-render may have replaced the button that started the sample: any press while it plays stops it.
  const again = voiceSample.btn === btn || (voiceSample.audio && !voiceSample.btn?.isConnected);
  stopVoiceSample();
  if (again) return;
  const token = voiceSample.token;
  voiceSample.btn = btn;
  btn.disabled = true;
  toast("Đang đọc thử…");
  const res = await fetch(voicePreviewUrl(btn.closest(".vid-inline-row")?.querySelector("select"))).catch(() => null);
  if (token !== voiceSample.token) return;
  if (!res?.ok) {
    stopVoiceSample();
    return toast((res && (await res.json().catch(() => ({}))).error) || "Không đọc thử được giọng này.");
  }
  const blob = await res.blob().catch(() => null);
  if (token !== voiceSample.token || !blob) return;
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  if (token !== voiceSample.token) {
    URL.revokeObjectURL(url);
    return;
  }
  voiceSample.url = url;
  voiceSample.audio = audio;
  audio.onended = audio.onerror = stopVoiceSample;
  btn.disabled = false;
  btn.innerHTML = ico("pause");
  btn.title = "Dừng nghe thử";
  btn.setAttribute("aria-label", btn.title);
  audio.play().catch(stopVoiceSample);
}

let filmStylesLoading = false;
async function loadFilmStyles() {
  if (filmStylesLoading) return;
  filmStylesLoading = true;
  try {
    const res = await fetch("/api/video/styles").catch(() => null);
    if (!res?.ok) return;
    const list = await res.json().catch(() => null);
    if (!Array.isArray(list)) return;
    state.filmStyles = list;
    const cats = [...new Set(list.map((s) => s.category))];
    $("#vid-style").innerHTML = `<option value="auto">Để AI chọn (Claude và Gemini thống nhất)</option>` + cats.map((c) => `<optgroup label="${esc(filmCatLabel(c))}">${list.filter((s) => s.category === c).map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join("")}</optgroup>`).join("");
    const saved = readJsonStore(localStorage, "vid-form")["vid-style"];
    if (saved && list.some((s) => s.slug === saved)) $("#vid-style").value = saved;
    showFilmStyle();
    // A script review that was waiting for the list of styles.
    if (state.video) {
      renderVideo();
      if ($("#vid-review")) $("#vid-review").dataset.key = "";
      renderReview();
    }
  } finally {
    filmStylesLoading = false;
  }
}
/** Styles cut from real footage or photographs: the AIs never pick one by themselves, the owner can. */
const FILM_FOOTAGE_CAT = "Edit & Documentary";
const FILM_ENGINE = { "3d": "Dựng 3D (three.js), lâu và tốn hạn mức hơn.", webgl: "Dựng bằng WebGL.", "2d": "Dựng 2D." };
const filmCatLabel = (c) => (c === FILM_FOOTAGE_CAT ? `${c} — cần tư liệu thật, AI không tự chọn` : c);
function showFilmStyle() {
  const st = (state.filmStyles ?? []).find((x) => x.slug === $("#vid-style").value);
  $("#vid-style-blurb").textContent = st
    ? `${st.line}${st.uses.length ? ` Hợp với: ${st.uses.join(", ")}.` : ""}${st.engine ? ` ${FILM_ENGINE[st.engine]}` : ""}${st.category === FILM_FOOTAGE_CAT ? " Phong cách này dựng từ ảnh hoặc video tư liệu thật: ghi ở ô ghi chú bạn có tư liệu gì." : ""}`
    : "Sau bước nghiên cứu, Claude và Gemini mỗi bên tự chọn rồi bàn tối đa 5 lượt tới khi cùng một phong cách và hướng hình (cùng chọn một phong cách ngay từ đầu thì chỉ còn 2 lượt để gộp hướng hình); hết lượt mà chưa cùng ý thì Gemini quyết định. AI không tự chọn nhóm Edit & Documentary vì nhóm này cần tư liệu thật. Bạn xem và đổi được ở bước duyệt kịch bản.";
}

let lrTemplatesLoading = false;
async function loadLumreelsTemplates() {
  if (lrTemplatesLoading) return;
  lrTemplatesLoading = true;
  try {
    const res = await fetch("/api/video/lumreels/templates").catch(() => null);
    if (!res?.ok) {
      const err = res ? (await res.json().catch(() => ({}))).error : null;
      return toast(err || "Không tải được mẫu LumReels.");
    }
    const list = await res.json().catch(() => null);
    if (!Array.isArray(list)) return;
    state.lumreelsTemplates = list;
    const groups = [["faceless", "Faceless · giải thích, kể chuyện"], ["ads", "Quảng cáo"], ["multi-style", "Đa phong cách"]];
    const known = new Set(groups.map((g) => g[0]));
    const opt = (t) => `<option value="${esc(t.id)}">${esc(t.id)} · ${esc(t.name)}: ${esc(t.genre)}${t.narration ? "" : " (mẫu không lời)"}</option>`;
    $("#vid-lr-template").innerHTML =
      groups.map(([k, label]) => `<optgroup label="${esc(label)}">${list.filter((t) => t.category === k).map(opt).join("")}</optgroup>`).join("") +
      (list.some((t) => !known.has(t.category)) ? `<optgroup label="Khác">${list.filter((t) => !known.has(t.category)).map(opt).join("")}</optgroup>` : "");
    const saved = readJsonStore(localStorage, "vid-form")["vid-lr-template"];
    if (saved && list.some((t) => t.id === saved)) $("#vid-lr-template").value = saved;
    showLumreelsTemplate();
  } finally {
    lrTemplatesLoading = false;
  }
}

function showLumreelsTemplate() {
  const id = $("#vid-lr-template").value;
  const t = (state.lumreelsTemplates ?? []).find((x) => x.id === id);
  $("#vid-lr-thumb").src = id ? `/api/video/lumreels/thumb/${encodeURIComponent(id)}` : "";
  $("#vid-lr-blurb").textContent = t ? `${t.blurb} Kỹ thuật: ${t.technique.join(", ")}.` : "";
}

document.addEventListener("change", (e) => {
  if (e.target.id === "vid-engine") syncVideoEngine();
  if (e.target.id === "vid-lang") {
    stopVoiceSample();
    syncFormVoices();
    renderVideo();
  }
  if (e.target.id === "vid-lr-template") showLumreelsTemplate();
  if (e.target.id === "vid-style") showFilmStyle();
  if (e.target.id === "vid-vm-voice") syncVoiceManager();
  if (e.target.closest?.(".vid-inline-row")?.querySelector('[data-action="vid-voice-play"]')) stopVoiceSample();
  if (e.target.id === "vid-clone-file") $("#vid-clone-play").disabled = !e.target.files[0];
  if (e.target.dataset?.k?.startsWith("redo-")) syncRedoCount();
  if (["vid-engine", "vid-aspect", "vid-duration", "vid-series-format", "vid-series-duration"].includes(e.target.id)) syncCreateFoot();
  if (e.target.id === "vid-ref-file") syncMoreBadge();
});
document.addEventListener("input", (e) => {
  if (["vid-vm-speed", "vid-vm-pitch", "vid-vm-expr"].includes(e.target.id)) syncVoiceLabels();
});

/** Goes next to a voice <select> inside a .vid-inline-row: plays a sample of the voice chosen there. */
function voicePlayButton() {
  return `<button class="btn btn-small-inline" data-action="vid-voice-play" title="Nghe thử giọng đang chọn" aria-label="Nghe thử giọng đang chọn">${ico("volume")}</button>`;
}

/** `lang` = only that language's voices; without it (the voice manager) every voice, grouped by language. */
function voiceSelect(k, value, lang) {
  const all = state.videoVoices ?? [];
  const c = state.video?.config ?? {};
  const langOfVoice = (v) => v.lang ?? "vi";
  const voices = lang ? all.filter((v) => langOfVoice(v) === lang) : all;
  const def = lang === "en" ? c.defaultVoiceEn : c.defaultVoice;
  const one = (v) => `<option data-lang="${langOfVoice(v)}"  value="${esc(v.name)}" ${v.name === value ? "selected" : ""}>${esc(v.name)} · ${esc(v.label ?? (v.gender === "FEMALE" ? "nữ" : v.gender === "MALE" ? "nam" : (v.gender || "").toLowerCase()))}</option>`;
  const en = voices.filter((v) => langOfVoice(v) === "en");
  const body = !lang && en.length ? `<optgroup label="Tiếng Việt">${voices.filter((v) => langOfVoice(v) === "vi").map(one).join("")}</optgroup><optgroup label="Tiếng Anh">${en.map(one).join("")}</optgroup>` : voices.map(one).join("");
  return `<select data-k="${esc(k)}" data-lang="${lang ?? "vi"}"><option value="">Mặc định (${esc(def)})</option>${body}</select>`;
}

/** A picture for a card: the thumbnail, else the first scene's picture, else a character portrait. */
function vidCover(job) {
  if (job.thumbnail) return vidFile("job", job.id, job.thumbnail);
  const first = job.scenes?.[0]?.image ?? job.collab?.scenes?.find((s) => s.image)?.image;
  return first ? vidFile("job", job.id, first) : "";
}

function renderSeriesCard(s, d, open) {
  const eps = d.jobs.filter((j) => j.seriesId === s.id).sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));
  const busy = d.busySeries.includes(s.id);
  const portraitsMissing = s.characters.some((c) => !c.refImage);
  const latest = [...eps].reverse().find((j) => vidCover(j));
  const face = s.characters.find((c) => c.refImage);
  const cover = latest ? vidCover(latest) : face ? vidFile("series", s.id, face.refImage) : "";
  const published = eps.filter((j) => j.stage === "published").length;
  return `<div class="vid-series vid-tile" data-series="${esc(s.id)}">
    <div class="vid-cover ${esc(s.format)}">${cover ? `<img src="${cover}" alt="" loading="lazy" />` : `<span class="muted small">Chưa có ảnh</span>`}
      <span class="vid-cover-badge">${eps.length} tập · ${published} đã đăng</span></div>
    <div class="vid-tile-info">
      <b>${esc(s.title)}</b>${s.language === "en" ? ' <span class="muted small">· Tiếng Anh</span>' : ""}
      <div class="muted small">${esc(s.genre)} · ${esc(VID_FMT[s.format] ?? s.format)} · ${esc(VID_DUR[s.duration ?? (s.format === "long" ? "3-5m" : "60s")])}/tập</div>
      <div class="muted small vid-clamp">${esc(s.premise)}</div>
      ${eps.length ? `<div class="vid-eps">${eps.map((j) => `<span class="vid-ep" title="${esc(VID_STAGE[j.stage]?.[1] ?? j.stage)}">Tập ${j.episode} ${vidBadge(j.stage)}</span>`).join("")}</div>` : ""}
      <div class="decision-row">
        <input class="feedback-input" data-k="ep-topic" placeholder="Ý tưởng tập mới (trống = tự nối tiếp)" />
        <button class="btn btn-primary btn-small" data-action="vid-episode" data-series="${esc(s.id)}">Tập mới</button>
      </div>
    </div>
    <details ${open ? "open" : ""}><summary class="small">Nhân vật, giọng và phong cách</summary>
      <div class="small">Phong cách: <input class="feedback-input vid-inline" data-k="style" value="${esc(s.style)}" /></div>
      <div class="vid-row small">
        <label>Tỷ lệ khung hình <select data-k="s-format">${Object.keys(VID_FMT).map((v) => `<option value="${v}" ${v === s.format ? "selected" : ""}>${VID_FMT[v]}</option>`).join("")}</select></label>
        <label>Thời lượng mỗi tập <select data-k="s-duration">${VID_DUR_CHOICES.map((v) => `<option value="${v}" ${v === (s.duration ?? "") ? "selected" : ""}>${VID_DUR[v]}</option>`).join("")}</select></label>
        <label>Giọng dẫn truyện <span class="vid-inline-row">${voiceSelect("narrator", s.narratorVoice, s.language ?? "vi")}${voicePlayButton()}</span></label>
      </div>
      <div class="vid-chars">${s.characters
        .map(
          (ch, i) => `<div class="vid-char" data-char="${i}">
            ${ch.refImage ? `<img src="${vidFile("series", s.id, ch.refImage)}" alt="${esc(ch.name)}" loading="lazy" />` : `<div class="vid-char-ph">Chưa có ảnh</div>`}
            <input class="feedback-input" data-k="name-${i}" value="${esc(ch.name)}" aria-label="Tên" />
            <textarea class="feedback-input" rows="3" data-k="look-${i}" aria-label="Ngoại hình (tiếng Anh)">${esc(ch.look)}</textarea>
            <input class="feedback-input" data-k="pers-${i}" value="${esc(ch.personality)}" aria-label="Tính cách" />
            <span class="vid-inline-row">${voiceSelect(`voice-${i}`, ch.voice, s.language ?? "vi")}${voicePlayButton()}</span>
          </div>`,
        )
        .join("")}</div>
      <div class="decision-row">
        <button class="btn btn-small" data-action="vid-series-save" data-series="${esc(s.id)}">Lưu</button>
        <button class="btn btn-small" data-action="vid-portraits" data-series="${esc(s.id)}" ${busy || !d.config.collab ? "disabled" : ""}>${busy ? "Đang tạo ảnh…" : portraitsMissing ? "Tạo ảnh nhân vật" : "Tạo lại ảnh thiếu"}</button>
      </div>
    </details>
  </div>`;
}

function renderScript(sc) {
  return `<div class="vid-script">
    <div><b>${esc(sc.title)}</b></div>
    <div class="muted small vid-pre">${esc(sc.description)}</div>
    <div class="small">Thẻ: ${sc.tags.map((t) => `<code>${esc(t)}</code>`).join(" ")} · Chữ thumbnail: <b>${esc(sc.thumbnailText)}</b></div>
    ${sc.summary ? `<div class="small">Tóm tắt tập: ${esc(sc.summary)}</div>` : ""}
    ${sc.music ? `<div class="small">Nhạc nền: ${esc(sc.music)}</div>` : ""}
    <ol class="vid-scenes">${sc.scenes
      .map(
        (s) => `<li>${s.lines.map((l) => `<div>${l.speaker !== "narrator" ? `<b>${esc(l.speaker)}:</b> ` : ""}${esc(l.text)}</div>`).join("")}
          <div class="small vid-scene-meta">${s.kind ? `<span class="vid-kind k-${esc(s.kind)}">${esc(VID_KIND[s.kind] ?? s.kind)}</span>` : ""}${s.onScreenText ? `<span class="vid-takeaway">${esc(s.onScreenText)}</span>` : ""}${s.beat ? `<span class="vid-kind" title="Giọng đọc ngừng gần một giây trước cảnh này">${s.beat === "peak" ? "Ngừng trước lời giải" : "Ngừng trước cú ngoặt"}</span>` : ""}</div>
          ${sceneCue(s) ? `<div class="small">${sceneCue(s)}</div>` : ""}
          <div class="muted small">Hình: ${esc(s.visual)}</div>${sceneAnchor(s)}</li>`,
      )
      .join("")}</ol>
  </div>`;
}

/** Where the AIs ended up: agreed or not, and Claude's notes when it never approved. */
function collabStatus(c) {
  const tag = (ok, yes, no) => `<span class="qstate ${ok ? "q-done" : "q-error"}">${esc(ok ? yes : no)}</span>`;
  return `<div class="decision-row small">
      ${tag(c.researchAgreed, `Claude + Gemini thống nhất nghiên cứu (${c.researchRounds} vòng)`, "Nghiên cứu chưa thống nhất hẳn")}
      ${tag(c.scriptAgreed, "Muse đồng ý kịch bản", "Muse chưa đồng ý hẳn")}
      ${tag(c.claudeApproved, "Claude đã duyệt kịch bản", "Claude CHƯA duyệt")}
    </div>${c.claudeNotes ? `<details class="small" open><summary>Ghi chú cuối của Claude</summary><div class="vid-md">${mdLite(c.claudeNotes)}</div></details>` : ""}`;
}

/** A styled film at its script review: the style, who settled it, the agreed look, and the owner's way to change it. */
function filmStyleBlock(job) {
  const st = job.styled;
  if (!st?.name) return "";
  if (!state.filmStyles) loadFilmStyles();
  const list = state.filmStyles ?? [];
  const cats = [...new Set(list.map((s) => s.category))];
  const options = cats.map((c) => `<optgroup label="${esc(filmCatLabel(c))}">${list.filter((s) => s.category === c && s.slug !== st.slug).map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join("")}</optgroup>`).join("");
  return `<div class="vid-ailook small">
    <div><b>Phong cách phim: ${esc(st.name)}</b> · ${st.by === "ceo" ? "bạn chọn" : "AI chọn"} <span class="qstate ${st.agreed ? "q-done" : "q-error"}">${st.agreed ? `Claude + Gemini cùng ý (${st.rounds} lượt)` : `Claude và Gemini chưa cùng ý sau ${st.rounds ?? 5} lượt — Gemini quyết định`}</span></div>
    ${st.idea ? `<div><span class="muted">Hướng hình:</span> ${esc(st.idea)}</div>` : ""}
    ${st.runnerUp ? `<div class="muted">Lựa chọn thứ hai: ${esc(st.runnerUp.name)}${st.runnerUp.why ? ` — ${esc(st.runnerUp.why)}` : ""}</div>` : ""}
    ${list.length ? `<label class="panel-sub">Đổi phong cách (AI bàn lại hướng hình và viết lại phần hình của kịch bản)<span class="vid-inline-row"><select data-k="film-style"><option value="">— chọn phong cách —</option>${options}</select><button class="btn btn-small" data-action="vid-film-style" data-job="${esc(job.id)}">Đổi phong cách</button></span></label>` : ""}
  </div>`;
}

const VID_USAGE_STEP = { researching: "Nghiên cứu", writing: "Phong cách + kịch bản", producing: "Giọng + dựng (khác)", film: "Dựng phim", fix: "Sửa theo Gemini và máy đo", ceofix: "Sửa bản dựng theo bạn", seo: "SEO" };

/** What Claude spent on a styled film, by step. Claude only: Gemini and Muse are not counted. */
function usageBlock(job) {
  const u = job.styled?.usage;
  if (!u || !(u.calls || u.unmeasured)) return "";
  const t = u.total;
  const row = (name, x) => `<tr><td>${esc(name)}</td><td>${x.calls}</td><td>${fmtTok(x.input)}</td><td>${fmtTok(x.output)}</td><td>${fmtTok(x.cacheRead)}</td><td>${fmtTok(x.cacheWrite)}</td></tr>`;
  return `<details class="vid-ailook small"><summary><b>Token Claude dùng cho phim này</b> · vào ${fmtTok(t.input + t.cacheRead + t.cacheWrite)} (mới ${fmtTok(t.input)}, cache đọc ${fmtTok(t.cacheRead)}, cache ghi ${fmtTok(t.cacheWrite)}) · ra ${fmtTok(t.output)} · ${u.calls} lượt gọi${u.unmeasured ? ` · ${u.unmeasured} lượt không đo được` : ""}</summary>
    <table class="vid-usage"><thead><tr><th>Bước</th><th>Lượt</th><th>Vào mới</th><th>Ra</th><th>Cache đọc</th><th>Cache ghi</th></tr></thead><tbody>${Object.entries(u.byStep).map(([k, x]) => row(VID_USAGE_STEP[k] ?? k, x)).join("")}</tbody></table>
    <div class="muted">Chỉ tính Claude, không tính Gemini và Muse. "Vào" gồm cả phần cache. Lượt bị huỷ hoặc lỗi giữa chừng không có số liệu.</div></details>`;
}

/** The notes the builder declined in a round, by number: its answer has a line "N. Không sửa — reason". */
function declinedReasons(answer) {
  const out = new Map();
  for (const l of String(answer ?? "").split("\n")) {
    const m = /^\s*(\d+)\.\s*Không sửa\s*[—-]?\s*(.*)$/.exec(l);
    if (m) out.set(Number(m[1]), m[2].trim().slice(0, 200));
  }
  return out;
}

/** Gemini's rounds of looking at a built styled film, each followed by Claude's fix. */
function filmReviewBlock(job) {
  const r = job.styled?.review;
  if (!r || (!r.rounds.length && !r.clean)) return "";
  const n = r.rounds.length;
  const state = !n ? "không thấy lỗi nào" : r.clean ? `${n} vòng sửa, lần xem cuối không còn lỗi` : r.done ? `${n} vòng sửa — lần sửa cuối chưa được xem lại, bạn kiểm tra các giây dưới đây` : `đang ở vòng ${n + 1}`;
  const mix = job.styled.mix;
  return `<div class="vid-ailook small">
    <div><b>Gemini xem phim, máy đo chữ và âm thanh, Claude sửa</b> · ${state}${mix ? ` · âm thanh ${Number(mix.lufs).toFixed(1)} LUFS, đỉnh ${Number(mix.truePeak).toFixed(1)} dBTP` : ""}</div>
    ${r.rounds
      .map(
        (round, k) => {
        const no = declinedReasons(round.answer);
        return `<div class="vid-ailook-list"><div class="muted">${no.size ? `Vòng ${k + 1}: ${round.issues.length} lỗi, Claude sửa ${round.issues.length - no.size}, bác ${no.size}` : `Vòng ${k + 1}: ${round.issues.length} lỗi, Claude đã sửa rồi dựng lại`}</div>${round.issues
          .map((x, i) => `<div><button class="btn btn-small-inline" data-action="vid-seek" data-t="${Number(x.at).toFixed(2)}">${mmss(x.at)}</button> Cảnh ${x.scene}: ${x.source === "check" ? `<span class="muted">Máy đo ·</span> ` : ""}${esc(x.problem)}${x.fix ? ` <span class="muted">→ ${esc(x.fix)}</span>` : ""}${no.has(i + 1) ? `<div class="muted">Claude bác: ${esc(no.get(i + 1))}</div>` : ""}</div>`)
          .join("")}</div>`;
      },
      )
      .join("")}
  </div>`;
}

function debateBody(list) {
  return `<div class="vid-debate">${list
    .map((e) => `<div class="vid-turn who-${esc(e.who)}"><div class="muted small"><b>${esc(VID_WHO[e.who] ?? e.who)}</b> · ${esc(VID_DEBATE_STAGE[e.stage] ?? e.stage)} · ${esc(fmtTime(e.at))}</div><div class="vid-pre">${esc(e.text)}</div></div>`)
    .join("")}</div>`;
}

// The research and what the AIs said are not in the list the server sends: they come when the owner opens the block, and stay in this cache.
const lazyCache = new Map();
const lazyOpen = new Set();
const lazyPending = new Set();
const lazyKey = (job, kind) => `${job.id}|${kind}|${job.collab?.debateCount ?? 0}|${job.stage}`;
/** A closed block that loads its text on opening; one the owner left open stays open (and filled) when the card is drawn again. */
function lazyBlock(job, kind, summary, cls = "") {
  const key = lazyKey(job, kind);
  const open = lazyOpen.has(`${job.id}|${kind}`);
  const hit = lazyCache.get(key);
  return `<details class="small" data-lazy="${kind}" data-job="${esc(job.id)}" data-key="${esc(key)}" ${open ? "open" : ""}><summary>${summary}</summary><div class="${cls}" data-lazy-body>${hit ? lazyHtml(kind, hit) : open ? "Đang tải…" : ""}</div></details>`;
}
const lazyHtml = (kind, data) =>
  kind === "debate" ? debateBody(data.debate) : kind === "own" ? esc(data.ownUsed ? `Đã dùng ${data.ownUsed.length}: ${data.ownUsed.join(", ") || "chưa ảnh nào"}` : "Phim chưa dựng xong.") : esc(data.research ?? "");
function fillLazy(det) {
  const { job, key, lazy } = det.dataset;
  const body = det.querySelector("[data-lazy-body]");
  if (!det.open || !body) return;
  const hit = lazyCache.get(key);
  if (hit) {
    body.innerHTML = lazyHtml(lazy, hit);
    return;
  }
  body.textContent = "Đang tải…";
  if (lazyPending.has(key)) return;
  lazyPending.add(key);
  fetch(`/api/video/jobs/${encodeURIComponent(job)}/detail`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
    .then((data) => {
      lazyCache.set(key, data);
      for (const el of document.querySelectorAll("details[data-lazy][open]")) if (el.dataset.key === key) fillLazy(el);
    })
    .catch(() => (body.textContent = "Không tải được. Đóng rồi mở lại để thử lần nữa."))
    .finally(() => lazyPending.delete(key));
}
document.addEventListener(
  "toggle",
  (e) => {
    const det = e.target;
    if (!det.matches?.("details[data-lazy]")) return;
    const mark = `${det.dataset.job}|${det.dataset.lazy}`;
    det.open ? lazyOpen.add(mark) : lazyOpen.delete(mark);
    fillLazy(det);
  },
  true,
);
/** After a card or the review screen is drawn again, the blocks that were open load their text again. */
const fillOpenLazy = (root) => root.querySelectorAll("details[data-lazy][open]").forEach(fillLazy);

// Share links of an approved video (served by the separate share port; see docs/operations.md).
const shareOpen = new Set();
const shareText = (l) => (l.state === "revoked" ? "Đã thu hồi" : l.state === "expired" ? "Đã hết hạn" : l.expiresAt ? `hết hạn ${new Date(l.expiresAt).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "Không hạn");
function shareBlock(job) {
  if ((job.stage !== "approved" && job.stage !== "published") || !job.output) return "";
  return `<details class="small vid-share" data-share data-job="${esc(job.id)}" ${shareOpen.has(job.id) ? "open" : ""}><summary>Chia sẻ đường dẫn</summary><div data-share-body>${shareOpen.has(job.id) ? "Đang tải…" : ""}</div></details>`;
}
const hlTime = (iso) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
const hlDur = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
function highlightHtml(job, hl) {
  if (!hl) return "";
  if (!hl.on) return `<div class="muted small">Tìm highlight đang tắt: cần YOUTUBE_API_KEY và API_FOOTBALL_KEY trong .env.</div>`;
  const st = hl.state;
  const fx = st?.fixture;
  const status = !st
    ? "Chưa tìm highlight cho video này."
    : st.status === "no_match"
      ? "Không nhận ra trận nào: cần tên cả hai đội trong chủ đề, trận thuộc Ngoại hạng Anh, LaLiga, Serie A hoặc Bundesliga và đá trong 3 ngày trước khi tạo video."
      : st.status === "ambiguous"
        ? "Chủ đề khớp nhiều hơn một trận: dán link tay."
        : st.status === "searching"
          ? `Chưa có khung phát xem được ở Việt Nam. Tự tìm lại mỗi giờ${fx ? ` tới ${hlTime(new Date(Date.parse(fx.kickoff) + 72 * 3600e3).toISOString())}` : ""}, khi video còn link chưa hết hạn.`
          : st.status === "ended"
            ? "Đã hết 72 giờ tự tìm."
            : "";
  const items = (st?.items ?? [])
    .map((i) => `<div class="vid-share-row"><a href="https://www.youtube.com/watch?v=${esc(i.videoId)}" target="_blank" rel="noopener">${esc(i.title)}</a><span class="muted">${esc(i.channelTitle)} · ${hlDur(i.durationSec)} · ${i.mode === "embed" ? "khung phát" : "chỉ có nút mở YouTube"} · ${i.source === "auto" ? "tự tìm" : "dán tay"}${i.kind === "plain" ? " · Gemini đã xác nhận có bàn thắng" : ""}</span><button class="btn btn-ghost btn-small" data-action="vid-hl-remove" data-job="${esc(job)}" data-video="${esc(i.videoId)}">Bỏ</button></div>`)
    .join("");
  const waiting = st?.pending?.length ? `<div class="muted small">Đang nhờ Gemini xem ${st.pending.length} video không ghi chữ highlight: ${esc(st.pending[0].title)}${st.pending.length > 1 ? "…" : ""}</div>` : "";
  const rejected = (st?.checked ?? []).filter((c) => !c.ok).slice(-3).map((c) => `<div class="muted small">Đã loại: ${esc(c.title)} (${esc(c.reason || "không có bàn thắng")})</div>`).join("");
  return `<div class="vid-hl"><div><b>Highlight</b></div>
    ${fx ? `<div class="muted small">Trận: ${esc(fx.home.name)} ${fx.score ? `${fx.score[0]}-${fx.score[1]}` : "-"} ${esc(fx.away.name)} · ${hlTime(fx.kickoff)}</div>` : ""}
    ${items}${waiting}${rejected}${status ? `<div class="muted small">${esc(status)}</div>` : ""}${st?.error ? `<div class="muted small">Lỗi lần tìm gần nhất: ${esc(st.error)}</div>` : ""}
    <div class="vid-share-row"><button class="btn btn-small" data-action="vid-hl-refresh" data-job="${esc(job)}">Tìm lại</button><input class="feedback-input" data-k="hl-url" placeholder="Dán link YouTube" /><button class="btn btn-small" data-action="vid-hl-attach" data-job="${esc(job)}">Gắn</button></div></div>`;
}
const cutSec = (n) => Number(n).toFixed(1).replace(".", ",");
const cutUse = { share: "trang chia sẻ", all: "trang chia sẻ và YouTube/Facebook" };
/** "Bản có highlight": the film with the real goals cut in (highlightCut.ts) and what the CEO chooses to do with it. */
function cutHtml(job, cut, info) {
  const id = esc(job);
  const btn = (action, label, extra = "", cls = "btn btn-small") => `<button class="${cls}" data-action="${action}" data-job="${id}" ${extra}>${label}</button>`;
  const head = `<div><b>Bản có highlight</b></div>`;
  if (!info?.on && !cut) return `<div class="vid-hlcut">${head}<div class="muted small">Đang tắt: cần yt-dlp, Lemo-Opuscar, Claude CLI, agy và khoá YouTube/API-Football (docs/operations.md).</div></div>`;
  if (!cut) return `<div class="vid-hlcut">${head}<div class="muted small">Chưa có. Tự làm khi tìm thấy highlight của một trận có bàn thắng; có highlight rồi thì bấm Làm lại.</div><div class="vid-share-row">${btn("vid-hlcut-redo", "Làm lại")}</div></div>`;
  if (cut.status === "making") return `<div class="vid-hlcut">${head}<div class="muted small">Đang làm: ${esc(cut.step || "…")}</div></div>`;
  if (cut.status === "failed") return `<div class="vid-hlcut">${head}<div class="small vid-warn">Không làm được: ${esc(cut.error || "lỗi không rõ")}</div><div class="vid-share-row">${btn("vid-hlcut-redo", "Làm lại")}</div></div>`;
  if (cut.status === "dismissed") return `<div class="vid-hlcut">${head}<div class="muted small">Đã bỏ bản có highlight.</div><div class="vid-share-row">${btn("vid-hlcut-redo", "Làm lại")}</div></div>`;
  const goals = (cut.goals ?? []).map((g) => `<div class="small">${esc(g.minute)}${g.extra ? `+${esc(g.extra)}` : ""}' ${esc(g.player)} (${esc(g.team)}) · cảnh ${esc(g.scene)} · ${cutSec(g.from)}–${cutSec(g.to)} giây</div>`).join("");
  const skipped = (cut.skipped ?? []).map((t) => `<div class="small vid-warn">Không chèn: ${esc(t)}</div>`).join("");
  if (info?.stale) return `<div class="vid-hlcut">${head}<div class="small vid-warn">Phim đã dựng lại sau khi làm bản có highlight, nên bản này không dùng nữa.</div><div class="vid-share-row">${btn("vid-hlcut-redo", "Làm lại")}${btn("vid-hlcut-dismiss", "Bỏ", "", "btn btn-ghost btn-small")}</div></div>`;
  const using = cut.useFor ? `<div class="small">Đang dùng cho: <b>${cutUse[cut.useFor]}</b></div>` : `<div class="muted small">Chưa dùng ở đâu: trang chia sẻ và bài đăng vẫn là phim gốc.</div>`;
  return `<div class="vid-hlcut">${head}
    <video controls preload="none" src="/api/video/file/job/${id}/${esc(cut.file)}"></video>
    <div class="muted small">Highlight của kênh ${esc(cut.channelTitle)} · ${(cut.goals ?? []).length} bàn đã chèn</div>${goals}${skipped}${using}
    <div class="vid-share-row">${btn("vid-hlcut-use", "Chỉ trang chia sẻ", 'data-use="share"')}${info?.published ? "" : btn("vid-hlcut-use", "Cả YouTube/Facebook", 'data-use="all"')}${cut.useFor ? btn("vid-hlcut-unuse", "Dùng phim gốc", "", "btn btn-ghost btn-small") : ""}${btn("vid-hlcut-dismiss", "Bỏ", "", "btn btn-ghost btn-small")}${btn("vid-hlcut-redo", "Làm lại", "", "btn btn-ghost btn-small")}</div></div>`;
}
async function fillShare(det) {
  const body = det.querySelector("[data-share-body]");
  if (!det.open || !body) return;
  const job = det.dataset.job;
  const res = await fetch(`/api/video/jobs/${encodeURIComponent(job)}/shares`).catch(() => null);
  if (!res?.ok) return void (body.textContent = "Không tải được. Đóng rồi mở lại để thử lần nữa.");
  const data = await res.json();
  if (!data.configured) return void (body.textContent = "Chưa bật chia sẻ: đặt VIDEO_SHARE_PORT và VIDEO_SHARE_PUBLIC_URL trong .env, khởi động lại dashboard, rồi bật Tailscale Funnel (docs/operations.md).");
  body.innerHTML = `<div class="vid-share-row"><select data-k="share-days"><option value="1">1 ngày</option><option value="7" selected>7 ngày</option><option value="30">30 ngày</option><option value="0">Không hạn</option></select>
      <button class="btn btn-small" data-action="vid-share-create" data-job="${esc(job)}">Tạo đường dẫn</button></div>
    ${data.links.map((l) => `<div class="vid-share-row"><input class="feedback-input" readonly value="${esc(l.url ?? "")}" data-k="share-url-${esc(l.token)}" /><button class="btn btn-small" data-action="vid-share-copy" data-job="${esc(job)}" data-token="${esc(l.token)}">Chép</button><span class="muted">${esc(shareText(l))}</span>${l.state === "active" ? `<button class="btn btn-ghost btn-small" data-action="vid-share-revoke" data-job="${esc(job)}" data-token="${esc(l.token)}">Thu hồi</button>` : ""}</div>`).join("")}
    ${highlightHtml(job, data.highlights)}
    ${cutHtml(job, data.highlights?.state?.cut, data.cut)}`;
  clearTimeout(det._cutTimer);
  if (data.highlights?.state?.cut?.status === "making") det._cutTimer = setTimeout(() => fillShare(det), 8000);
  det.dataset.hlPending = data.highlights?.on && (!data.highlights.state || data.highlights.state.status === "searching") ? "1" : "";
}
const fillOpenShare = (root) => root.querySelectorAll("details[data-share][open]").forEach(fillShare);
document.addEventListener(
  "toggle",
  (e) => {
    const det = e.target;
    if (!det.matches?.("details[data-share]")) return;
    det.open ? shareOpen.add(det.dataset.job) : shareOpen.delete(det.dataset.job);
    fillShare(det);
  },
  true,
);
async function copyShare(input) {
  try {
    await navigator.clipboard.writeText(input.value);
    toast("Đã chép đường dẫn.");
  } catch {
    input.select();
  }
}

/** The publishing pack: editable; the keys carry its time so a fresh AI version replaces what was typed. */
function renderVidSeo(job, d) {
  const seo = job.seo;
  const id = esc(job.id);
  const canMake = job.stage === "final_review" || job.stage === "approved" || job.stage === "published";
  if (!seo) {
    return canMake
      ? `<div class="decision-row"><button class="btn btn-small" data-action="vid-seo-regen" data-part="all" data-job="${id}">Sinh gói xuất bản: tiêu đề, mô tả, 3 ý chính, hashtag, gợi ý tập tiếp</button></div>`
      : "";
  }
  const k = (name) => `seo-${name}-${seo.at}`;
  const regen = (part, label) => (canMake ? `<button class="btn btn-small-inline btn-ghost" data-action="vid-seo-regen" data-part="${part}" data-job="${id}">${label}</button>` : "");
  const checks = seo.checks?.length
    ? `<div class="vid-checks"><div class="panel-sub">Kiểm tra bản quyền</div>${seo.checks.map((c) => `<div class="small ${c.ok ? "" : "vid-warn"}">${ico(c.ok ? "check" : "alert")} ${esc(c.text)}</div>`).join("")}</div>`
    : "";
  const options = (seo.titleOptions ?? []).length > 1
    ? `<div class="vid-titles">${seo.titleOptions
        .map(
          (o) => `<div class="vid-title-opt ${o.title === seo.title ? "on" : ""}">
            <span>${esc(o.title)}</span>
            ${o.issues.length ? `<span class="small vid-warn">${ico("alert")} ${esc(o.issues.join(" · "))}</span>` : ""}
            ${o.title === seo.title ? `<span class="small muted">đang dùng</span>` : canMake ? `<button class="btn btn-small-inline" data-action="vid-seo-title" data-title="${esc(o.title)}" data-job="${id}">Dùng</button>` : ""}
          </div>`,
        )
        .join("")}</div>`
    : "";
  const issues = (seo.titleOptions ?? []).find((o) => o.title === seo.title)?.issues ?? [];
  const follow = seo.followUps?.length
    ? `<div class="vid-follow"><div class="panel-sub">Gợi ý tập tiếp theo ${regen("followups", "Gợi ý khác")}</div>${seo.followUps
        .map((t, i) => `<div class="vid-follow-row"><span>${esc(t)}</span><button class="btn btn-small-inline" data-action="vid-followup" data-index="${i}" data-job="${id}">Tạo video này</button></div>`)
        .join("")}</div>`
    : canMake
      ? `<div class="decision-row">${regen("followups", "Gợi ý tập tiếp theo")}</div>`
      : "";
  return `<div class="vid-seo">
      <div class="panel-sub">Gói xuất bản (${esc(seo.by)} viết · sửa được trước khi đăng) ${regen("all", "Viết lại tất cả")}</div>
      <div class="panel-sub">Tiêu đề ${regen("titles", "3 phương án khác")}</div>
      ${options}
      <input class="feedback-input" data-k="${k("title")}" value="${esc(seo.title)}" maxlength="100" aria-label="Tiêu đề" />
      ${issues.length ? `<div class="small vid-warn">${ico("alert")} Tiêu đề đang dùng: ${esc(issues.join(" · "))}</div>` : ""}
      <div class="panel-sub">Mô tả</div>
      <textarea class="feedback-input" rows="4" data-k="${k("description")}" aria-label="Mô tả">${esc(seo.description)}</textarea>
      <div class="panel-sub">3 ý chính (mỗi dòng một ý: tự thêm vào cuối mô tả khi đăng) ${regen("points", "Viết lại")}</div>
      <textarea class="feedback-input" rows="3" data-k="${k("points")}" aria-label="3 ý chính">${esc((seo.keyPoints ?? []).join("\n"))}</textarea>
      ${seo.chapters?.length ? `<div class="panel-sub">Chương YouTube (theo mốc từng cảnh, tự thêm vào mô tả khi đăng)</div><div class="small">${seo.chapters.map((c) => `${esc(vidClock(c.at))} ${esc(c.title)}`).join("<br>")}</div>` : ""}
      <div class="vid-row">
        <label class="panel-sub">Hashtag <input class="feedback-input" data-k="${k("hashtags")}" value="${esc(seo.hashtags.join(", "))}" /></label>
        <label class="panel-sub">Từ khoá YouTube <input class="feedback-input" data-k="${k("tags")}" value="${esc(seo.tags.join(", "))}" /></label>
        <label class="panel-sub">Chữ trên ảnh bìa <input class="feedback-input" data-k="${k("thumb")}" value="${esc(seo.thumbnailText)}" maxlength="60" ${job.stage === "published" ? "disabled" : ""} /></label>
      </div>
      <div class="decision-row">
        ${canMake ? `<button class="btn btn-small" data-action="vid-seo-save" data-job="${id}" data-at="${esc(seo.at)}">Lưu${job.stage === "final_review" ? " (đổi chữ ảnh bìa thì vẽ lại ảnh bìa)" : ""}</button>` : ""}
        <button class="btn btn-small" data-action="vid-copy-post" data-job="${id}" data-at="${esc(seo.at)}">Sao chép bài đăng kèm</button>
      </div>
      ${follow}
    </div>${checks}`;
}

/** 75 s -> "1:15", the way YouTube chapters are written. */
function vidClock(sec) {
  const t = Math.max(0, Math.floor(sec));
  const h = Math.floor(t / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}` : `${Math.floor(t / 60)}:${pad(t % 60)}`;
}

/** A stopped video that reached the final review (its cut exists): the owner may still mark it approved. The list sends no stageLog, so the stage times tell. */
const vidWasReviewed = (job) => (job.stageTimes ?? []).some((x) => x.stage === "final_review");

/** Downloads and the quick publish buttons shown on the card itself. */
function vidQuickActions(job, d) {
  const id = encodeURIComponent(job.id);
  const canPublish = job.stage === "final_review" || job.stage === "approved" || job.stage === "published" || job.failedStage === "publishing";
  return [
    job.output ? `<a class="btn btn-small-inline" href="${vidFile("job", job.id, job.output)}" download>${ico("download")}MP4</a>` : "",
    job.script ? `<a class="btn btn-small-inline" href="/api/video/jobs/${id}/script.txt" download>${ico("download")}Kịch bản</a>` : "",
    job.scenes?.length && job.engine !== "lumreels" ? `<a class="btn btn-small-inline" href="/api/video/jobs/${id}/narration.wav" download>${ico("download")}Giọng đọc</a>` : "",
    job.thumbnail && job.output ? `<a class="btn btn-small-inline" href="${vidFile("job", job.id, job.thumbnail)}" download>${ico("download")}Ảnh bìa</a>` : "",
    job.engine === "styled" && job.output ? `<a class="btn btn-small-inline" href="/api/video/jobs/${id}/subtitles.srt" download>${ico("download")}Phụ đề</a>` : "",
    job.seo && job.script ? `<a class="btn btn-small-inline" href="/api/video/jobs/${id}/post.txt" download>${ico("download")}Nội dung đăng</a>` : "",
    job.stage === "stopped" && job.output && vidWasReviewed(job) ? `<button class="btn btn-small-inline" data-action="vid-final" data-act="approve" data-job="${esc(job.id)}">Đánh dấu đã duyệt</button>` : "",
    canPublish && pubOf(job, d).youtube && !job.publish.youtube?.id ? `<button class="btn btn-small-inline" data-action="vid-quick-publish" data-to="youtube" data-job="${esc(job.id)}">Đăng YouTube</button>` : "",
    canPublish && pubOf(job, d).facebook && !job.publish.facebook?.id ? `<button class="btn btn-small-inline" data-action="vid-quick-publish" data-to="facebook" data-job="${esc(job.id)}">Đăng Facebook</button>` : "",
    job.publish.youtube?.url ? `<a class="btn btn-small-inline" href="${esc(job.publish.youtube.url)}" target="_blank" rel="noopener">Xem trên YouTube</a>` : "",
    job.publish.facebook?.url ? `<a class="btn btn-small-inline" href="${esc(job.publish.facebook.url)}" target="_blank" rel="noopener">Xem trên Facebook</a>` : "",
  ].join("");
}

/** Claude writes its notes in Markdown: bold and bullet lists are shown as such, everything else as plain escaped text. */
function mdLite(text) {
  const lines = esc(text ?? "").split("\n");
  const out = [];
  let list = null;
  for (const raw of lines) {
    const m = raw.match(/^(\s*)[-*]\s+(.*)$/);
    const html = (m ? m[2] : raw).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
    if (m) {
      const nested = m[1].length >= 2;
      if (!list) out.push((list = []));
      list.push(nested ? `<li class="nested">${html}</li>` : `<li>${html}</li>`);
    } else {
      list = null;
      if (html.trim()) out.push(`<p>${html}</p>`);
    }
  }
  return out.map((x) => (Array.isArray(x) ? `<ul>${x.join("")}</ul>` : x)).join("");
}

/** Where to post, privacy and an optional time to go public; only for platforms the video is not on yet. */
function publishBlock(job, d) {
  const id = esc(job.id);
  const yt = job.publish.youtube;
  const fb = job.publish.facebook;
  const canPublish = job.stage === "final_review" || job.stage === "approved" || job.stage === "published" || job.failedStage === "publishing";
  return canPublish && (!yt || !fb)
          ? `<div class="vid-publish">
          ${!yt ? `<label class="check"><input type="checkbox" data-k="yt" ${pubOf(job, d).youtube ? "checked" : "disabled"} /> YouTube</label>` : ""}
          ${!fb ? `<label class="check"><input type="checkbox" data-k="fb-on" ${pubOf(job, d).facebook ? "checked" : "disabled"} /> Facebook</label>` : ""}
          <select data-k="privacy">${Object.keys(VID_PRIVACY).map((p) => `<option value="${p}" ${p === d.config.defaultPrivacy ? "selected" : ""}>${VID_PRIVACY[p]}</option>`).join("")}</select>
          <label class="panel-sub vid-inline-row" title="Để trống = đăng ngay. Có giờ hẹn: YouTube tải lên ở chế độ riêng tư rồi tự công khai đúng giờ; Facebook tự đăng đúng giờ (tối đa 30 ngày).">Hẹn giờ công khai <input type="datetime-local" data-k="publish-at" /></label>
          <button class="btn btn-primary" data-action="vid-publish" data-job="${id}" ${pubOf(job, d).youtube || pubOf(job, d).facebook ? "" : "disabled title=\"Chưa nối YouTube/Facebook: nối trong Cài đặt\""}>Đăng</button>
          ${pubOf(job, d).youtube || pubOf(job, d).facebook ? "" : `<span class="muted small">Chưa nối YouTube/Facebook: tải MP4 về đăng tay, hoặc nối sau trong Cài đặt</span>`}
        </div>`
          : "";
}

/** The picture review (drawn inside the review screen): every scene's image with its flags and a redo box. */
function imageReviewView(job, d) {
  const id = esc(job.id);
  let body = "";
  const collab = job.collab;
  if (job.stage === "image_review" && job.scenes) {
    const check = (i) => (job.imageChecks ?? []).find((c) => c.scene === i + 1);
    const flagged = (job.imageChecks ?? []).filter((c) => !c.ok).length;
    const off = (job.imageChecks ?? []).filter((c) => c.mismatch).length;
    const redoNote = (c) => [c && !c.ok ? "Bỏ hết chữ và số trong ảnh" : "", c?.mismatch ? `Sửa: ${c.mismatch}` : ""].filter(Boolean).join(". ");
    body = `<div class="vid-img-bar"><span>${job.scenes.length} ảnh · ${flagged + off} cảnh báo · <b id="vid-img-redo-n">0</b> cảnh đánh dấu vẽ lại</span>
        <button class="filter" data-action="vid-img-only" aria-pressed="false">Chỉ xem ảnh cần sửa</button>
        <button class="btn btn-small-inline" data-action="vid-img-clear">Bỏ đánh dấu tất cả</button></div>
      <div class="small">Ảnh vẽ theo yêu cầu của Gemini. Đánh dấu cảnh cần vẽ lại và ghi rõ cần sửa gì, hoặc duyệt để Muse dựng clip.</div>
      ${flagged ? `<div class="small vid-warn">${ico("alert")} ${flagged} ảnh có chữ/số: đã đánh dấu sẵn để vẽ lại.</div>` : ""}
      ${off ? `<div class="small vid-warn">${ico("alert")} ${off} ảnh lệch lời đọc hoặc bị chia khung: đã đánh dấu sẵn để vẽ lại.</div>` : ""}
      <div class="vid-imgs ${job.format}">${job.scenes
        .map((a, i) => {
          const sc = job.script?.scenes[i];
          const c = check(i);
          return `<div class="vid-img ${c && (!c.ok || c.mismatch) ? "flag" : ""}">
            <a href="${vidFile("job", job.id, a.image)}" target="_blank" rel="noopener"><img src="${vidFile("job", job.id, a.image)}" alt="Ảnh cảnh ${i + 1}" loading="lazy" onerror="this.closest('a').outerHTML='<div class=&quot;vid-img-missing&quot;>Không tải được ảnh cảnh ${i + 1}. Đánh dấu Vẽ lại để vẽ lại.</div>'" /></a>
            <div class="small"><b>Cảnh ${i + 1}</b>${sc?.kind ? ` · ${esc(VID_KIND[sc.kind] ?? sc.kind)}` : ""} · ${esc(sc ? sc.lines.map((l) => l.text).join(" ") : "")}</div>
            ${c ? `<div class="small ${c.ok ? "muted" : "vid-warn"}">${c.ok ? `${ico("check")} Không có chữ/số` : `${ico("alert")} ${esc(c.note)}`}</div>` : a.clipFit === "contain" ? `<div class="small muted">Sơ đồ dựng bằng code: chữ luôn đúng.</div>` : ""}
            ${c?.mismatch ? `<div class="small vid-warn">${ico("alert")} ${esc(c.mismatch)}</div>` : ""}
            ${collab?.scenes[i]?.fixNote ? `<div class="small vid-fix-note"><b>Sửa lộ AI:</b> ${esc(collab.scenes[i].fixNote)}${job.aiFix?.before?.[i + 1]?.image && job.aiFix.before[i + 1].image !== a.image ? ` · <a href="${vidFile("job", job.id, job.aiFix.before[i + 1].image)}" target="_blank" rel="noopener">ảnh trước khi sửa</a>` : ""}</div>` : ""}
            ${collab ? `<details class="small"><summary>Yêu cầu Gemini gửi Muse</summary><div class="vid-pre">${esc(collab.scenes[i]?.request ?? "")}</div></details>` : ""}
            <label class="check small"><input type="checkbox" data-k="redo-${i}" aria-label="Vẽ lại cảnh ${i + 1}" ${c && (!c.ok || c.mismatch) ? "checked" : ""} /> Vẽ lại cảnh ${i + 1}</label>
            <input class="feedback-input" data-k="note-${i}" placeholder="Cần sửa gì ở ảnh này?" value="${esc(redoNote(c))}" />
          </div>`;
        })
        .join("")}</div>
      <div class="decision-row vid-img-decision">
        <button class="btn btn-primary" data-action="vid-images" data-act="approve" data-job="${id}">${collab ? "Duyệt ảnh, dựng clip" : "Vẫn dùng, dựng video"}</button>
        <button class="btn btn-small" data-action="vid-images" data-act="redo" data-job="${id}">Vẽ lại các cảnh đã đánh dấu</button>
        <button class="btn btn-ghost" data-action="vid-images" data-act="reject" data-job="${id}">Bỏ</button>
      </div>`;
  }
  return body;
}

/** The line under the steps: where it is in the queue, scenes done, what a long stage is doing now, when it should be done. Redrawn alone while a video runs. */
function jobStatusText(job, d) {
  const running = d.running === job.id;
  const qpos = d.queued.indexOf(job.id);
  const eta = d.eta?.[job.id];
  const where = running ? "đang chạy" : qpos >= 0 ? `thứ ${qpos + 1} trong hàng đợi` : "";
  const etaText = eta ? `${VID_GATE[eta.gate] ?? "xong"} lúc ${vidWhen(eta.at)}` : "";
  const work = running && job.work ? ` · ${job.work.done}/${job.work.total} cảnh` : "";
  const phase = running && job.phase ? vidPhase(job) : "";
  return [where + work, phase, etaText].filter(Boolean).join(" · ");
}

/** How a video is made, in one short phrase; shared by cards, the to-do list and the detail drawer. */
function vidHow(job) {
  if (job.styled) return `Phim phong cách · ${job.styled.name || "AI đang chọn"}`;
  if (job.engine === "collab") return job.seriesId ? "Phim dài tập" : "AI phối hợp";
  if (job.lumreels) return `LumReels · ${job.lumreels.templateId}`;
  return "Giải thích";
}
const vidDay = (job) => new Date(job.createdAt).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });

/** Everything else about how the video was ordered, kept out of the card's top. */
function jobSettings(job, open = false) {
  const rows = [
    ["Kiểu dựng", job.engine === "styled" ? "Phim phong cách" : job.engine === "collab" ? "AI phối hợp" : "LumReels"],
    job.styled ? ["Tự duyệt", job.styled.autoApprove ? "bật" : "tắt"] : null,
    job.styled ? ["Ảnh thật", job.sourcePhotos?.on ? "bật" : "tắt"] : null,
    job.sceneGraphics === "hyperframes" ? ["Cảnh so sánh / quy trình", "sơ đồ HyperFrames"] : null,
    job.reference ? ["Video mẫu", "có"] : null,
    job.audience ? ["Đối tượng", VID_AUDIENCE[job.audience]] : null,
    job.sources ? ["Tài liệu tham khảo", "có"] : null,
    job.words ? ["Số từ lời đọc", String(job.words)] : null,
    ["Tạo lúc", new Date(job.createdAt).toLocaleString("vi-VN")],
  ].filter(Boolean);
  return `<details class="small" ${open ? "open" : ""}><summary>Thiết lập</summary><dl class="vid-settings-list">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>`;
}

function renderJobCard(job, d) {
  const series = job.seriesId ? d.series.find((s) => s.id === job.seriesId) : null;
  const head = series ? `${esc(series.title)} · Tập ${job.episode}` : esc(job.topic);
  const id = esc(job.id);
  const title = job.script ? esc(job.seo?.title ?? job.script.title) : head;
  const cover = vidCover(job);
  const unfinished = !["approved", "published", "stopped"].includes(job.stage);
  const sceneErr = job.sceneErrors?.length && job.stage === "failed" ? job.sceneErrors.length : 0;
  const flags = [
    job.language === "en" ? "Tiếng Anh" : "",
    sceneErr ? `<span class="vid-flag-err">${sceneErr} cảnh lỗi</span>` : "",
    job.seo ? "Có gói SEO" : "",
    job.publish.youtube?.id ? "Đã lên YouTube" : "",
    job.publish.facebook?.id ? "Đã lên Facebook" : "",
  ].filter(Boolean);
  return `<div class="vid-cover ${esc(job.format)}" data-action="vid-detail" data-job="${id}" role="button" tabindex="0" aria-label="Mở chi tiết: ${title}">
      ${cover ? `<img src="${cover}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'), { className: 'muted small', textContent: 'Chưa có ảnh bìa' }))" />` : `<span class="vid-cover-ph">${ico("clapper")}<span>${esc(vidStepLabel(job.stage, job.engine))}</span></span>`}
    </div>
    <div class="vid-tile-info">
      <div class="vid-tile-top">${vidBadge(job.stage, job.engine)}${flags.length ? `<span class="vid-flags">${flags.join(" · ")}</span>` : ""}<time class="vid-date" datetime="${esc(job.createdAt)}">${vidDay(job)}</time></div>
      <b class="vid-title" data-action="vid-detail" data-job="${id}" role="button" tabindex="0" title="${title}">${title}</b>
      <div class="vid-meta" title="${esc(`${vidHow(job)} · ${VID_FMT[job.format] ?? job.format} · ${VID_DUR[vidDuration(job)] ?? ""}`)}">${esc(vidHow(job))} · ${esc(VID_FMT[job.format] ?? job.format)} · ${esc(VID_DUR[vidDuration(job)] ?? "")}</div>
      ${unfinished ? renderSteps(job) : ""}
      <div class="small vid-status" data-live="status">${esc(jobStatusText(job, d))}</div>
      <div class="vid-actions">
        ${VID_REVIEWABLE.includes(job.stage) ? `<button class="btn btn-small-inline btn-cta" data-action="vid-review" data-job="${id}">${esc(VID_NEED[job.stage])}</button>` : ""}
        ${job.stage === "failed" ? `<button class="btn btn-small-inline btn-cta is-err" data-action="vid-detail" data-tab="overview" data-job="${id}">Xử lý lỗi</button>` : ""}
        <button class="btn btn-small-inline" data-action="vid-detail" data-job="${id}">Chi tiết</button>
        ${(job.stage === "approved" || job.stage === "published") && job.output ? `<button class="btn btn-small-inline" data-action="vid-detail" data-tab="publish" data-job="${id}">Chia sẻ</button>` : ""}
        ${(() => {
          const files = vidQuickActions(job, d);
          const tools = vidRunTools(job);
          return files || tools ? `<details class="vid-menu"><summary class="btn btn-small-inline" aria-label="Tải về và thao tác khác">Thao tác${ico("chev-down")}</summary><div class="vid-menu-list">${files}${files && tools ? "<hr />" : ""}${tools}</div></details>` : "";
        })()}
      </div>
    </div>`;
}

// ---------- detail drawer: everything about one video that is not a decision ----------
let detailOpener = null;
/** Several full-height surfaces share one "page does not scroll" flag; it stays while any of them is open. */
function syncNoScroll() {
  const open = ["#vid-review", "#vid-settings", "#vid-detail", "#vid-create"].some((s) => $(s) && !$(s).hidden);
  document.body.classList.toggle("vid-noscroll", open);
}
function openDetail(id, tab) {
  const box = $("#vid-detail");
  if (!box) return;
  if (!state.detail) detailOpener = document.activeElement;
  if (state.detail !== id) state.logIssues = false;
  state.detail = id;
  state.detailTab = tab || "overview";
  box.dataset.job = "";
  renderDetail();
  if (!state.detail) return;
  box.hidden = $("#vid-detail-backdrop").hidden = false;
  syncNoScroll();
  $("#vid-detail-title")?.focus();
}
function closeDetail() {
  const box = $("#vid-detail");
  if (!box) return;
  for (const v of box.querySelectorAll("video, audio")) v.pause();
  state.detail = null;
  box.hidden = $("#vid-detail-backdrop").hidden = true;
  box.innerHTML = "";
  box.dataset.job = box.dataset.struct = box.dataset.live = "";
  syncNoScroll();
  if (detailOpener?.isConnected) detailOpener.focus();
  detailOpener = null;
}
/** Keeps Tab inside one overlay. */
function trapTab(e, root) {
  const f = [...root.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), video, summary, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) (last.focus(), e.preventDefault());
  else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) (first.focus(), e.preventDefault());
}

const detailTabs = (job) => {
  const waiting = VID_REVIEWABLE.includes(job.stage);
  const tabs = [["overview", "Tổng quan"]];
  if (!waiting && (job.stage === "approved" || job.stage === "published" || ((job.stage === "failed" || job.stage === "stopped") && job.output))) tabs.push(["publish", "Xuất bản & chia sẻ"]);
  if (job.script || job.collab?.debateCount || job.styled?.review?.rounds?.length) tabs.push(["script", "Kịch bản & AI"]);
  tabs.push(["log", "Nhật ký"]);
  return tabs;
};

function detailOverview(job, d) {
  const id = esc(job.id);
  const yt = job.publish.youtube;
  const fb = job.publish.facebook;
  const post = (name, p) => (p ? `<div class="small">${name}: <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a>${p.scheduledAt ? ` · hẹn công khai ${esc(new Date(p.scheduledAt).toLocaleString("vi-VN"))}` : ""}${p.views != null ? ` · <b>${Number(p.views).toLocaleString("vi-VN")}</b> lượt xem` : ""}${p.error ? ` <span class="muted">(${esc(p.error)})</span>` : ""}</div>` : "");
  const media = job.output
    ? `<div class="vid-media ${esc(job.format)}">
        <video controls preload="metadata" src="${vidFile("job", job.id, job.output)}" poster="${job.thumbnail ? vidFile("job", job.id, job.thumbnail) : ""}"></video>
        <div class="vid-media-side">
          ${job.thumbnail ? `<img class="vid-thumb" src="${vidFile("job", job.id, job.thumbnail)}" alt="Ảnh bìa" onerror="this.replaceWith(Object.assign(document.createElement('div'), { className: 'vid-img-missing', textContent: 'Không tải được ảnh bìa' }))" />` : ""}
          ${post("YouTube", yt)}${post("Facebook", fb)}
          ${yt || fb ? `<button class="btn btn-small" data-action="vid-stats" data-job="${id}">Cập nhật lượt xem</button>` : ""}
        </div>
      </div>`
    : "";
  const sceneErrors = job.stage === "failed" && job.sceneErrors?.length
    ? `<div class="vid-scene-errors">${job.sceneErrors.map((e) => `<div class="vid-scene-error"><b>Cảnh ${e.scene}</b> <span class="small">${esc(e.error)}</span> <button class="btn btn-small-inline" data-action="vid-retry-scene" data-scene="${e.scene}" data-job="${id}">Chạy lại cảnh ${e.scene}</button></div>`).join("")}</div>`
    : "";
  const retryFrom = job.stage === "failed" && job.retryFrom?.length
    ? `<div class="vid-retry-from"><div class="panel-sub">Xử lý: chạy lại từ bước</div>${job.retryFrom.map((r) => `<button class="btn btn-small" data-action="vid-retry-from" data-from="${esc(r.stage)}" data-job="${id}">${esc(r.label)}</button>`).join("")}</div>`
    : "";
  const hint = VID_REVIEWABLE.includes(job.stage) ? `<div class="vid-card-hint">${esc(VID_NEED[job.stage])} trong màn duyệt: kịch bản, ảnh hoặc video hiện lớn, góp ý theo từng cảnh.</div>` : "";
  return `${hint}${media}${job.error ? `<div class="feedback-box is-error">${esc(job.error)}</div>` : ""}${sceneErrors}${retryFrom}
    <div class="vid-dt-steps">${renderSteps(job)}</div>
    ${jobSettings(job, true)}${lessonsBlock(job)}${usageBlock(job)}`;
}
/** The lessons a styled film was made with, and the button that draws new ones from its problems. */
function lessonsBlock(job) {
  if (job.engine !== "styled" || !job.styled) return "";
  const used = job.styled.lessons;
  const can = job.styled.review?.rounds?.length || job.feedback?.length || job.styled.ceoFix || job.styled.filmNotes?.length;
  return `${used ? `<div class="muted small">Bài học đã dùng: kịch bản ${used.script?.length ?? 0} · dựng ${used.build?.length ?? 0}</div>` : ""}${can ? `<div class="vid-voice-row"><button class="btn btn-small" data-action="vid-lessons-extract" data-job="${esc(job.id)}">Rút bài học</button></div>` : ""}`;
}
function detailPublish(job, d) {
  return `${shareBlock(job)}${renderVidSeo(job, d)}${publishBlock(job, d)}`;
}
function detailScript(job, d) {
  const series = job.seriesId ? d.series.find((s) => s.id === job.seriesId) : null;
  const collab = job.collab;
  return `${collab ? collabStatus(collab) : ""}${filmReviewBlock(job)}${ownListBlock(job)}${job.script ? renderScript(job.script) : ""}
    ${job.script ? lazyBlock(job, "research", series ? "Dàn ý của Gemini" : collab ? "Bản nghiên cứu (Claude viết, Gemini góp ý)" : "Bản nghiên cứu của Gemini", "vid-pre") : ""}
    ${collab?.debateCount ? lazyBlock(job, "debate", `Bàn luận giữa các AI (${collab.debateCount} lượt)`) : ""}`;
}

// ---------- log: a readable list, not a text dump ----------
const LOG_SCENE = /^Cảnh (\d+)\/(\d+): (.+)$/;
const logTime = (iso) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const logDay = (iso) => new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
/** Neighbouring "Cảnh n/m: same text" lines (n going up by one) become one line. */
function logEntries(progress) {
  const out = [];
  for (const p of progress) {
    const m = p.text.match(LOG_SCENE);
    const g = out[out.length - 1]?.group;
    if (m && g && g.total === m[2] && g.rest === m[3] && Number(m[1]) === g.to + 1) {
      g.to = Number(m[1]);
      out[out.length - 1].end = p.at;
      continue;
    }
    out.push({ at: p.at, end: null, text: p.text, group: m ? { from: Number(m[1]), to: Number(m[1]), total: m[2], rest: m[3] } : null });
  }
  return out;
}
const logKind = (t) => (/^(Lỗi|⚠ LỖI)/.test(t) ? "err" : t.startsWith("⚠") ? "warn" : t.startsWith("Chạy lại") ? "rerun" : "");
/** Text with its links shortened to the site name; the full address stays in href and title. */
function logTextHtml(text) {
  let out = "";
  let at = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s)"'<>]+/g)) {
    const url = m[0].replace(/[.,;:]+$/, "");
    let label = url;
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^www\./, "");
      label = host === "news.google.com" ? "Google News" : `${host}${u.pathname.length > 1 ? "/…" : ""}`;
    } catch {}
    out += `${esc(text.slice(at, m.index))}<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(url)}">${esc(label)}</a>`;
    at = m.index + url.length;
  }
  return out + esc(text.slice(at));
}
function logItemsHtml(job, d) {
  const entries = logEntries(job.progress);
  let day = "";
  const lastIdx = entries.length - 1;
  return entries
    .map((e, i) => {
      const kind = logKind(e.text);
      let text = kind === "err" || kind === "warn" ? e.text.replace(/^⚠\s*/, "") : e.text;
      text = text.replace(/^(Lỗi ở bước )([a-z_]+)/, (_, a, code) => `${a}${vidStepLabel(code, job.engine)}`);
      if (e.group) text = `Cảnh ${e.group.from === e.group.to ? e.group.from : `${e.group.from}–${e.group.to}`}/${e.group.total}: ${e.group.rest}`;
      const dd = logDay(e.at);
      const head = dd !== day ? `<li class="vid-log-day">${dd}</li>` : "";
      day = dd;
      if (kind === "rerun") return `${head}<li class="vid-log-sep"><span>${esc(text.replace(/\.$/, ""))} · ${logTime(e.at)}</span></li>`;
      const m = text.match(/^([^:\n]{2,48}): ([\s\S]+)$/);
      const html = m && !m[1].includes("http") ? `<b>${logTextHtml(m[1])}</b>: ${logTextHtml(m[2])}` : logTextHtml(text);
      const now = i === lastIdx && d.running === job.id;
      const range = e.end ? `${logTime(e.at)}–${logTime(e.end)}` : logTime(e.at);
      return `${head}<li class="vid-log-row ${kind}${now ? " is-now" : ""}" title="${esc(range)}"><time datetime="${esc(e.at)}">${logTime(e.at)}</time><span class="vid-log-text">${kind ? ico("alert") : ""}${html}${now ? `<span class="vid-log-now">đang làm</span>` : ""}</span></li>`;
    })
    .join("");
}
const logIssueCount = (job) => job.progress.filter((p) => logKind(p.text) === "err" || logKind(p.text) === "warn").length;
function logBlock(job, d) {
  const n = job.progress.length;
  const issues = logIssueCount(job);
  return `<div class="vid-dt-times" data-live="times">${stageTimesBlock(job)}</div>
    <div class="vid-log-bar"><span>Nhật ký · <span data-live="log-count">${n} dòng</span> gần nhất</span>
      <button class="filter" data-action="vid-log-issues" aria-pressed="${state.logIssues}" ${issues ? "" : "disabled"}>${issues ? `Chỉ cảnh báo và lỗi (<span data-live="log-issues">${issues}</span>)` : "Không có cảnh báo"}</button>
      <button class="btn btn-small-inline" data-action="vid-log-copy">Chép</button></div>
    <ol class="vid-log${state.logIssues ? " only-issues" : ""}" data-live="log">${logItemsHtml(job, d)}</ol>`;
}

function detailHtml(job, d) {
  const id = esc(job.id);
  const tabs = detailTabs(job);
  if (!tabs.some(([k]) => k === state.detailTab)) state.detailTab = "overview";
  const waiting = VID_REVIEWABLE.includes(job.stage);
  const title = vidTitle(job, d);
  const panels = { overview: detailOverview(job, d), publish: detailPublish(job, d), script: detailScript(job, d), log: logBlock(job, d) };
  return `<div class="drawer-head"><div class="vid-dt-headtext">
      <div class="vid-dt-line">${vidBadge(job.stage, job.engine)}<span class="muted small">${esc(vidHow(job))} · ${esc(VID_FMT[job.format] ?? "")} · ${esc(VID_DUR[vidDuration(job)] ?? "")} · ${esc(vidDay(job))}</span></div>
      <h2 class="drawer-title" id="vid-detail-title" tabindex="-1">${esc(title)}</h2>
      <div class="small" data-live="status">${esc(jobStatusText(job, d))}</div></div>
      <button class="btn btn-ghost btn-square" data-action="vid-detail-close" aria-label="Đóng (Esc)">${ico("x")}</button></div>
    <div class="vid-dt-actions">${waiting ? `<button class="btn btn-cta" data-action="vid-review" data-job="${id}">${esc(VID_NEED[job.stage])}</button>` : ""}${vidQuickActions(job, d)}${vidRunTools(job)}</div>
    <div class="drawer-tabs" role="tablist">${tabs.map(([k, label]) => `<button class="tab" role="tab" data-action="vid-detail-tab" data-tab="${k}" aria-selected="${k === state.detailTab}">${esc(label)}${k === "log" ? ` <span class="muted">${job.progress.length}</span>` : ""}</button>`).join("")}</div>
    <div class="drawer-body">${tabs.map(([k]) => `<section data-dt-panel="${k}" ${k === state.detailTab ? "" : "hidden"}>${panels[k]}</section>`).join("")}</div>`;
}

/** Same pattern as the cards: structure changes redraw the drawer (keeping typed text), while log lines and the status line are patched in place. */
function renderDetail() {
  const box = $("#vid-detail");
  const d = state.video;
  if (!box || !state.detail || !d) return;
  const job = d.jobs.find((j) => j.id === state.detail);
  if (!job) {
    closeDetail();
    return void toast("Video này không còn trong danh sách.");
  }
  const { progress, phase, work, updatedAt, stageTimes, ...rest } = job;
  const struct = JSON.stringify([rest, d.running === job.id, d.config]);
  const live = JSON.stringify([progress.length, progress.at(-1)?.text, phase, work, d.queued.indexOf(job.id), d.eta?.[job.id] ?? null, stageTimes]);
  const same = box.dataset.job === job.id;
  if (same && box.dataset.struct === struct) {
    if (box.dataset.live === live) return;
    box.dataset.live = live;
    for (const st of box.querySelectorAll('[data-live="status"]')) st.textContent = jobStatusText(job, d);
    const ol = box.querySelector('[data-live="log"]');
    if (ol) {
      const atEnd = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 24;
      ol.innerHTML = logItemsHtml(job, d);
      if (atEnd) ol.scrollTop = ol.scrollHeight;
      const cnt = box.querySelector('[data-live="log-count"]');
      if (cnt) cnt.textContent = `${job.progress.length} dòng`;
      const iss = box.querySelector('[data-live="log-issues"]');
      if (iss) iss.textContent = String(logIssueCount(job));
    }
    const times = box.querySelector('[data-live="times"]');
    if (times) times.innerHTML = stageTimesBlock(job);
    return;
  }
  const kept = same ? [...box.querySelectorAll("[data-k]")].map((x) => [x.dataset.k, x.type === "checkbox" ? x.checked : x.value]) : [];
  const scroll = same ? (box.querySelector(".drawer-body")?.scrollTop ?? 0) : 0;
  box.innerHTML = detailHtml(job, d);
  for (const [k, v] of kept) {
    const x = box.querySelector(`[data-k="${CSS.escape(k ?? "")}"]`);
    if (x && k) x.type === "checkbox" ? (x.checked = v) : (x.value = v);
  }
  const body = box.querySelector(".drawer-body");
  if (body && scroll) body.scrollTop = scroll;
  // Arriving straight on the publish tab (the "Chia sẻ" button) shows the share block opened.
  const shareDet = box.querySelector("details[data-share]");
  if (!same && state.detailTab === "publish" && shareDet) shareDet.open = true;
  fillOpenLazy(box);
  fillOpenShare(box);
  const ol = box.querySelector('[data-live="log"]');
  if (ol) ol.scrollTop = ol.scrollHeight;
  box.dataset.job = job.id;
  box.dataset.struct = struct;
  box.dataset.live = live;
}

// ---------- what waits for you, filters, performance, timings ----------
const VID_NEED = { script_review: "Duyệt kịch bản", image_review: "Duyệt ảnh", final_review: "Xem video", failed: "Xử lý lỗi" };
const vidTitle = (j, d) => j.seo?.title ?? j.script?.title ?? (j.seriesId ? `${d.series.find((s) => s.id === j.seriesId)?.title ?? "Phim"} · Tập ${j.episode}` : j.topic);
function vidAgo(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.round(m / 60)} giờ trước` : `${Math.round(m / 1440)} ngày trước`;
}
const mmss = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/** Top of the page: every video waiting for a decision or broken, oldest first, each with the button that deals with it. */
function renderTodo(d) {
  const box = $("#vid-todo");
  const list = d.jobs.filter((j) => VID_NEED[j.stage]).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  box.hidden = !list.length;
  if (!list.length) return void (box.innerHTML = "");
  box.innerHTML = `<h2 class="panel-title">Cần bạn xử lý <span class="vid-count">${list.length}</span></h2><div class="vid-todo-list">${list
    .map((j) => {
      const err = j.stage === "failed";
      return `<div class="vid-todo-item${err ? " err" : ""}">
        ${vidBadge(j.stage, j.engine)}
        <div class="vid-todo-main"><b>${esc(vidTitle(j, d))}</b><div class="muted small">${esc(vidHow(j))}</div>${err && j.error ? `<div class="muted small">${esc(j.error.slice(0, 160))}</div>` : ""}</div>
        <span class="muted small">${esc(vidAgo(j.updatedAt))}</span>
        <button class="btn btn-small btn-cta${err ? " is-err" : ""}" data-action="${err ? "vid-open" : "vid-review"}" data-job="${esc(j.id)}">${VID_NEED[j.stage]}</button>
      </div>`;
    })
    .join("")}</div>`;
}

const VID_FILTERS = [
  ["all", "Tất cả"],
  ["running", "Đang chạy / xếp hàng"],
  ["review", "Chờ duyệt"],
  ["failed", "Lỗi"],
  ["published", "Đã đăng"],
  ["approved", "Đã duyệt"],
  ["stopped", "Đã dừng"],
];
function vidMatches(j, f) {
  if (f === "running") return VID_RUNNING.includes(j.stage) || j.stage === "paused";
  if (f === "review") return j.stage.endsWith("_review");
  if (f === "failed") return j.stage === "failed";
  if (f === "published") return j.stage === "published";
  if (f === "approved") return j.stage === "approved";
  if (f === "stopped") return j.stage === "stopped";
  return true;
}
const vidVisible = (j, d) =>
  vidMatches(j, state.filter) &&
  !(state.hideStopped && state.filter !== "stopped" && j.stage === "stopped") &&
  (!state.q || `${vidTitle(j, d)} ${j.topic ?? ""} ${j.styled?.name ?? ""} ${j.lumreels?.templateId ?? ""}`.toLowerCase().includes(state.q));

const VID_PREFS = "vid-prefs-v1";
function loadVidPrefs() {
  const p = readJsonStore(localStorage, VID_PREFS);
  state.filter = VID_FILTERS.some(([k]) => k === p.filter) ? p.filter : "all";
  state.hideStopped = typeof p.hideStopped === "boolean" ? p.hideStopped : true;
}
function saveVidPrefs() {
  writeJsonStore(localStorage, VID_PREFS, { filter: state.filter, hideStopped: state.hideStopped });
}
const renderVideoSoon = debounce(() => state.video && renderVideo(), 150);

/** Status chips with counts and a search box; the box is drawn once so typing is not interrupted. */
function renderFilter(d) {
  const box = $("#vid-filter");
  if (!box.querySelector("#vid-search")) box.innerHTML = `<div class="vid-filter-chips" id="vid-filter-chips"></div><input id="vid-search" class="feedback-input" type="search" placeholder="Tìm theo tên hoặc phong cách…" /><div class="muted small vid-filter-note" id="vid-filter-note" hidden></div>`;
  $("#vid-filter-chips").innerHTML = VID_FILTERS.map(([k, label]) => {
    const n = d.jobs.filter((j) => vidMatches(j, k)).length;
    if (!n && k !== "all" && k !== state.filter) return "";
    return `<button class="filter${state.filter === k ? " active" : ""}" data-action="vid-filter" data-filter="${k}">${esc(label)} <span class="muted">${n}</span></button>`;
  }).join("") + `<button class="filter vid-hide-stopped" data-action="vid-hide-stopped" aria-pressed="${state.hideStopped}">${state.hideStopped ? ico("check") : ""}Ẩn đã dừng</button>`;
}

/** Views over time as a tiny line. */
function spark(log) {
  if (!log || log.length < 2) return "";
  const w = 120;
  const h = 26;
  const max = Math.max(...log.map((p) => p.views), 1);
  const pts = log.map((p, i) => `${((i / (log.length - 1)) * w).toFixed(1)},${(h - (p.views / max) * (h - 2) - 1).toFixed(1)}`).join(" ");
  return `<svg class="vid-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" /></svg>`;
}
/** Views gained in the last 7 days, from the daily log. */
function weekGain(log) {
  if (!log?.length) return undefined;
  const since = Date.now() - 7 * 86_400_000;
  const before = [...log].reverse().find((p) => new Date(p.at).getTime() <= since) ?? log[0];
  return log[log.length - 1].views - before.views;
}

/** Which model runs each step, as the dashboard was started; shown in the settings drawer. */
function renderModels(d) {
  const box = $("#vid-models");
  const rows = d.config.models ?? [];
  const key = JSON.stringify(rows);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const noAi = /^(Không dùng AI|Tắt|—)/;
  const used = [...new Set(rows.filter((r) => r.on && !noAi.test(r.model)).map((r) => r.model))];
  const stages = [...new Set(rows.map((r) => r.stage))];
  const body = stages
    .map((s) => {
      const list = rows.filter((r) => r.stage === s);
      return `<tr class="vid-models-stage"><th colspan="7" scope="colgroup">${esc(s)}</th></tr>${list
        .map(
          (r) => `<tr class="${r.on ? "" : "off"}"><td>${esc(r.step)}</td><td class="muted">${esc(r.styles)}</td><td>${esc(r.who)}</td>
          <td class="vid-models-name">${esc(r.model)}${r.on ? "" : ` <span class="vid-models-off">chưa bật</span>`}</td><td class="muted">${esc(r.via)}</td><td class="muted">${esc(r.fallback ?? "—")}</td><td>${r.env ? `<code>${esc(r.env)}</code>` : "—"}</td></tr>`,
        )
        .join("")}`;
    })
    .join("");
  $("#vid-models-btn").textContent = `Model (${used.length})`;
  box.innerHTML = `<div class="panel-title">Model đang dùng <span class="muted small">${rows.length} bước · ${used.length} model</span></div>
    <div class="vid-models-wrap"><table class="vid-models-table"><thead><tr><th scope="col">Bước</th><th scope="col">Kiểu video</th><th scope="col">Ai làm</th><th scope="col">Model</th><th scope="col">Chạy qua</th><th scope="col">Khi lỗi</th><th scope="col">Đổi bằng (.env)</th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="muted small">Theo cấu hình lúc chạy dashboard. Sửa .env xong thì tắt và chạy lại npm run dashboard để bảng cập nhật.</div>`;
}

/** Published videos with their views per platform, the 7-day gain and a line of the daily counts. */
function renderPerf(d) {
  const box = $("#vid-perf");
  const pub = d.jobs.filter((j) => j.publish?.youtube?.id || j.publish?.facebook?.id);
  box.hidden = !pub.length && !d.config.youtube && !d.config.facebook;
  const key = JSON.stringify([pub.map((j) => [j.id, j.publish]), d.config.youtube, d.config.facebook]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const title = `<div class="panel-title">Hiệu quả video đã đăng</div>`;
  if (!pub.length) {
    box.innerHTML = `${title}<div class="muted small">${d.config.youtube || d.config.facebook ? "Chưa có video nào đã đăng." : "Chưa nối YouTube/Facebook nên chưa có số liệu. Sau khi nối và đăng, lượt xem từng video theo ngày sẽ hiện ở đây."}</div>`;
    return;
  }
  const rows = pub.flatMap((j) =>
    [["YouTube", j.publish.youtube], ["Facebook", j.publish.facebook]]
      .filter(([, p]) => p?.id)
      .map(([name, p]) => {
        const gain = weekGain(p.viewsLog);
        return `<tr><td class="vid-claude-name">${esc(vidTitle(j, d))}</td><td><a href="${esc(p.url)}" target="_blank" rel="noopener">${name}</a>${p.scheduledAt && new Date(p.scheduledAt) > new Date() ? ` <span class="muted small">hẹn ${esc(new Date(p.scheduledAt).toLocaleString("vi-VN"))}</span>` : ""}</td>
          <td>${p.views != null ? Number(p.views).toLocaleString("vi-VN") : "—"}</td><td>${gain != null ? `+${gain.toLocaleString("vi-VN")}` : "—"}</td><td>${spark(p.viewsLog)}</td><td class="muted small">${p.statsAt ? esc(vidAgo(p.statsAt)) : "chưa cập nhật"}</td></tr>`;
      }),
  );
  const total = pub.reduce((n, j) => n + (j.publish.youtube?.views ?? 0) + (j.publish.facebook?.views ?? 0), 0);
  box.innerHTML = `${title}<div class="vid-perf-head"><span>Tổng <b>${total.toLocaleString("vi-VN")}</b> lượt xem · ${pub.length} video</span><button class="btn btn-small" data-action="vid-stats-all">Cập nhật lượt xem tất cả</button></div>
    <table class="vid-usage-table vid-perf-table"><thead><tr><th>Video</th><th>Nơi đăng</th><th>Lượt xem</th><th>7 ngày qua</th><th>Theo ngày</th><th>Cập nhật</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

/** How long each step really took: machine work and the time the video waited for you, apart. */
function stageTimesBlock(job) {
  const t = job.stageTimes ?? [];
  if (!t.length) return "";
  const work = t.filter((x) => !x.wait);
  const wait = t.filter((x) => x.wait);
  const sum = (l) => l.reduce((n, x) => n + x.sec, 0);
  const max = Math.max(1, ...t.map((x) => x.sec));
  const row = (x) => `<div class="vid-time-row${x.wait ? " wait" : ""}"><span>${esc(vidStepLabel(x.stage, job.engine))}${x.running ? " (đang chạy)" : ""}</span><span class="vid-time-bar"><span style="width:${Math.max(2, Math.round((x.sec / max) * 100))}%"></span></span><span>${fmtDur(x.sec * 1000)}</span></div>`;
  return `<div class="panel-sub">Thời gian từng bước: máy chạy ${fmtDur(sum(work) * 1000)}${wait.length ? `, chờ bạn ${fmtDur(sum(wait) * 1000)}` : ""}</div><div class="vid-times">${t.map(row).join("")}</div>`;
}

// ---------- review screen ----------
/** Claude's notes from its look at the render, by scene ("- **Cảnh 7:** …"); the rest (thumbnail, captions…) apart. */
function claudeSceneNotes(log) {
  const scenes = {};
  const other = [];
  for (const round of log ?? []) {
    const r = round.match(/^Vòng (\d+)/)?.[1];
    for (const line of round.split("\n")) {
      const m = line.match(/^\s*[-*]\s*\*\*\s*Cảnh\s+(\d+)[^*]*\*\*:?\s*(.*)$/i);
      if (m) (scenes[m[1]] ??= []).push({ round: r, text: m[2].replace(/\*\*/g, "") });
      else if (/^\s*[-*]\s*\*\*/.test(line)) other.push({ round: r, text: line.replace(/^\s*[-*]\s*/, "").replace(/\*\*/g, "") });
    }
  }
  return { scenes, other };
}
/** HH:MM:SS:FF, the editor's way of naming a frame. */
function timecode(sec, fps) {
  const f = Math.floor((sec % 1) * fps);
  const s = Math.floor(sec);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(f)}`;
}
// The monitor's timecode follows the player (media events do not bubble: listen in the capture phase).
document.addEventListener("timeupdate", (e) => {
  if (e.target.id !== "vid-rv-player" || !$("#vid-rv-tc")) return;
  $("#vid-rv-tc").textContent = timecode(e.target.currentTime, Number(e.target.dataset.fps) || 30);
  const t = e.target.currentTime;
  const row = [...document.querySelectorAll("#vid-review .vid-rv-scene[data-from]")].find((r) => Number(r.dataset.from) <= t && t < Number(r.dataset.to));
  if (!row || row.classList.contains("is-playing")) return;
  for (const r of document.querySelectorAll("#vid-review .vid-rv-scene.is-playing")) r.classList.remove("is-playing");
  row.classList.add("is-playing");
  if (state.rvFollow) row.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}, true);

/** The per-scene note box starts hidden behind a small button so a long scene list reads as a script, not a form. */
const sceneNoteButton = (i) => `<button class="btn btn-small-inline vid-sfb-open" data-action="vid-sfb-open" data-i="${i}" aria-expanded="false">${ico("pencil")}Góp ý</button>`;
const sceneNoteInput = (i) => `<input class="feedback-input" data-k="sfb-${i}" placeholder="Góp ý cho cảnh ${i + 1} (tuỳ chọn)" hidden />`;
/** After a redraw: a scene with a typed note shows its box again. */
function revealSceneNotes(box) {
  for (const inp of box.querySelectorAll('[data-k^="sfb-"]')) {
    if (!inp.value.trim()) continue;
    inp.hidden = false;
    inp.closest(".vid-rv-scene")?.querySelector(".vid-sfb-open")?.setAttribute("hidden", "");
  }
}
function syncSceneNoteCount() {
  const n = [...document.querySelectorAll('#vid-review [data-k^="sfb-"]')].filter((x) => x.value.trim()).length;
  const el = $("#vid-rv-sfb-n");
  if (el) el.textContent = n ? `+${n} góp ý cảnh` : "";
}
function setSettingsTab(tab) {
  state.settingsTab = tab;
  for (const t of document.querySelectorAll('#vid-settings [role="tab"]')) t.setAttribute("aria-selected", String(t.dataset.tab === tab));
  for (const p of document.querySelectorAll("#vid-settings [data-set-panel]")) p.hidden = p.dataset.setPanel !== tab;
  if (tab === "lessons") loadLessons();
}

// ---------- lessons (docs/plan-video-lessons.md) ----------
const LESSON_STAGE = { script: "Kịch bản", build: "Dựng phim" };
const stageSelect = (v) => `<select data-f="stage">${Object.entries(LESSON_STAGE).map(([k, n]) => `<option value="${k}"${k === v ? " selected" : ""}>${n}</option>`).join("")}</select>`;
const lessonSources = (l) => l.sources.map((s) => `<button class="btn btn-small-inline" data-action="vid-detail" data-tab="overview" data-job="${esc(s.jobId)}">${esc(s.title)}</button>`).join(" ");
function syncLessonCount() {
  const el = $("#vid-lessons-n");
  if (el) el.textContent = state.video?.lessons?.pending ? String(state.video.lessons.pending) : "";
}
async function loadLessons() {
  const box = $("#vid-lessons");
  if (!box) return;
  const res = await fetch("/api/video/lessons");
  if (!res.ok) return void (box.textContent = "Không tải được bài học.");
  const { lessons, sent } = await res.json();
  const pending = lessons.filter((l) => l.status === "pending");
  const accepted = lessons.filter((l) => l.status === "accepted");
  const pendingHtml = pending.length
    ? pending.map((l) => `<div class="vid-lesson" data-lesson="${esc(l.id)}">
        <div class="vid-voice-row"><label class="panel-sub">Chặng ${stageSelect(l.stage)}</label></div>
        <textarea data-f="text" rows="3" maxlength="300" class="vid-lesson-text">${esc(l.text)}</textarea>
        ${l.evidence ? `<div class="muted small">${esc(l.evidence)}</div>` : ""}
        <div class="muted small">Từ: ${lessonSources(l) || "—"}</div>
        <div class="vid-voice-row"><button class="btn btn-small" data-action="vid-lesson-accept" data-id="${esc(l.id)}">Chấp nhận</button><button class="btn btn-small btn-danger-ghost" data-action="vid-lesson-dismiss" data-id="${esc(l.id)}">Bỏ</button></div>
      </div>`).join("")
    : `<div class="muted small">Không có bài nào chờ duyệt.</div>`;
  const applied = Object.entries(LESSON_STAGE).map(([stage, name]) => {
    const rows = accepted.filter((l) => l.stage === stage);
    return `<div class="panel-sub">${name} (${rows.length})</div>${rows.length ? rows.map((l) => `<div class="vid-lesson" data-lesson="${esc(l.id)}">
        <div class="vid-lesson-view"><div>${esc(l.text)}</div><div class="muted small">gặp ${l.sources.length} lần${sent[stage].includes(l.id) ? "" : " · <b>Ngoài trần, chưa gửi</b>"}</div></div>
        <div class="vid-lesson-edit" hidden>${stageSelect(l.stage)}<textarea data-f="text" rows="3" maxlength="300" class="vid-lesson-text">${esc(l.text)}</textarea><button class="btn btn-small" data-action="vid-lesson-accept" data-id="${esc(l.id)}">Lưu</button></div>
        <div class="vid-voice-row"><button class="btn btn-small" data-action="vid-lesson-edit" data-id="${esc(l.id)}">Sửa</button><button class="btn btn-small btn-danger-ghost" data-action="vid-lesson-remove" data-id="${esc(l.id)}">Xoá</button></div>
      </div>`).join("") : `<div class="muted small">Chưa có.</div>`}`;
  }).join("");
  box.innerHTML = `<div class="panel-title">Chờ duyệt (${pending.length})</div>${pendingHtml}
    <div class="panel-title">Đang áp dụng</div>${applied}
    <div class="panel-title">Thêm bài học</div>
    <div class="vid-lesson" id="vid-lesson-new"><div class="vid-voice-row"><label class="panel-sub">Chặng ${stageSelect("build")}</label></div>
      <textarea data-f="text" rows="3" maxlength="300" class="vid-lesson-text" placeholder="Một quy tắc chung cho các phim sau, tối đa 300 ký tự"></textarea>
      <div class="vid-voice-row"><button class="btn btn-small" data-action="vid-lesson-add">Thêm</button></div></div>`;
}

/** Env variable names and commands in a hint are shown as code. */
const hintHtml = (t) =>
  esc(t)
    .replace(/\b([A-Z][A-Z0-9_]{3,}(?:=[^\s,;()&]*)?)/g, "<code>$1</code>")
    .replace(/(npm run [\w:.-]+(?: -- \w+)?)/g, "<code>$1</code>");

// ---------- create dialog ----------
let createOpener = null;
function selectCreateTab(what) {
  const box = $("#vid-create");
  box.dataset.what = what;
  for (const p of box.querySelectorAll("[data-create]")) p.hidden = p.dataset.create !== what;
  for (const t of box.querySelectorAll(".vid-create-tabs [role=tab]")) t.setAttribute("aria-selected", String(t.dataset.what === what));
  $("#vid-explainer-go").hidden = what !== "explainer";
  $("#vid-series-go").hidden = what !== "series";
  syncCreateFoot();
}
// ---------- photographs the owner attaches (create dialog and review screens) ----------
const OWN_MAX = 8;
const OWN_BYTES = 8 * 1024 * 1024;
const OWN_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ownPickers = new WeakMap(); // picker element → { rows: [{ file, url, caption, credit, use }] }
const ownState = (root) => {
  let st = ownPickers.get(root);
  if (!st) ownPickers.set(root, (st = { rows: [] }));
  return st;
};
/** A picker for photographs, each with a caption (the writers treat it as fact): choose, drop or paste. `withUse` adds a "use for" box. */
function ownPickerHtml(withUse) {
  return `<div class="vid-own" data-own-picker${withUse ? ' data-own-use="1"' : ""}>
    <div class="vid-own-drop" data-own-drop tabindex="0"><button type="button" class="btn btn-small" data-action="vid-own-pick">Chọn ảnh</button><span class="muted small">hoặc kéo thả vào đây, hoặc dán ảnh (${MOD}V)</span><input type="file" data-own-file multiple accept="image/jpeg,image/png,image/webp" hidden /></div>
    <div class="vid-own-list" data-own-list></div>
    <div class="muted small">Chú thích là dữ kiện cho kịch bản: ghi rõ ảnh chụp gì, ở đâu, khi nào. AI viết kịch bản chỉ đọc chú thích, không nhìn ảnh. Để trống ô nguồn thì phim không ghi nguồn cho ảnh đó.</div>
  </div>`;
}
function ownAdd(root, files) {
  const st = ownState(root);
  for (const f of files) {
    if (!OWN_TYPES.includes(f.type)) {
      toast("Ảnh phải là JPG, PNG hoặc WebP. HEIC chưa nhận được: đổi sang JPG hoặc chụp màn hình rồi dán.");
      continue;
    }
    if (f.size > OWN_BYTES) {
      toast("Ảnh lớn quá 8 MB.");
      continue;
    }
    if (st.rows.length >= OWN_MAX) {
      toast(`Tối đa ${OWN_MAX} ảnh.`);
      break;
    }
    st.rows.push({ file: f, url: URL.createObjectURL(f), caption: "", credit: "", use: "" });
  }
  ownRender(root);
}
function ownRender(root) {
  const withUse = root.dataset.ownUse === "1";
  root.querySelector("[data-own-list]").innerHTML = ownState(root)
    .rows.map(
      (r, i) => `<div class="vid-own-row" data-i="${i}">
        <img src="${esc(r.url)}" alt="Ảnh ${i + 1}" />
        <div class="vid-own-fields">
          <input class="feedback-input" data-own-field="caption" maxlength="300" value="${esc(r.caption)}" placeholder="Chú thích (bắt buộc): ảnh chụp gì, ở đâu, khi nào" aria-label="Chú thích ảnh ${i + 1}" />
          <input class="feedback-input" data-own-field="credit" maxlength="80" value="${esc(r.credit)}" placeholder="Nguồn ảnh (tuỳ chọn, để trống thì không ghi)" aria-label="Nguồn ảnh ${i + 1}" />
          ${withUse ? `<input class="feedback-input" data-own-field="use" maxlength="200" value="${esc(r.use)}" placeholder="Dùng cho (tuỳ chọn): ảnh này thay cảnh nào, ảnh nào" aria-label="Dùng cho, ảnh ${i + 1}" />` : ""}
        </div>
        <button type="button" class="btn btn-small" data-action="vid-own-remove" data-i="${i}">Bỏ</button>
      </div>`,
    )
    .join("");
}
function ownClear(root) {
  const st = ownState(root);
  for (const r of st.rows) URL.revokeObjectURL(r.url);
  st.rows = [];
  ownRender(root);
}
/** Uploads the chosen photographs; the list for the server, or null (after a message) when a caption is missing or an upload fails. */
async function ownUpload(root) {
  const rows = ownState(root).rows;
  const bad = rows.findIndex((r) => r.caption.trim().length < 10);
  if (bad >= 0) {
    toast(`Ảnh ${bad + 1}: chú thích cần ít nhất 10 ký tự.`);
    return null;
  }
  const out = [];
  for (const [i, r] of rows.entries()) {
    toast(`Đang tải ảnh ${i + 1}/${rows.length} lên…`);
    const ext = (r.file.name.split(".").pop() || r.file.type.split("/")[1] || "jpg").toLowerCase();
    const res = await fetch(`/api/video/photos?ext=${encodeURIComponent(ext)}`, { method: "POST", body: r.file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(`Ảnh ${i + 1}: ${data.error || `lỗi ${res.status}`}`);
      return null;
    }
    out.push({ id: data.id, caption: r.caption, credit: r.credit, use: r.use });
  }
  return out;
}
const ownRootOf = (el) => el?.closest?.("[data-own-picker]");
document.addEventListener("input", (e) => {
  const f = e.target.dataset?.ownField;
  const root = f && ownRootOf(e.target);
  if (!root) return;
  const row = ownState(root).rows[Number(e.target.closest("[data-i]").dataset.i)];
  if (row) row[f] = e.target.value;
});
document.addEventListener("change", (e) => {
  const root = e.target.matches?.("[data-own-file]") && ownRootOf(e.target);
  if (!root) return;
  ownAdd(root, [...e.target.files]);
  e.target.value = "";
});
document.addEventListener("dragover", (e) => {
  if (e.target.closest?.("[data-own-drop]") && [...(e.dataTransfer?.types ?? [])].includes("Files")) e.preventDefault();
});
document.addEventListener("drop", (e) => {
  const zone = e.target.closest?.("[data-own-drop]");
  if (!zone || !e.dataTransfer?.files?.length) return;
  e.preventDefault();
  ownAdd(ownRootOf(zone), [...e.dataTransfer.files]);
});
// Pasting text into any box works as always: only a clipboard that holds an image goes to the picker of the open dialog or block.
document.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  const scope = e.target.closest?.("#vid-create, [data-own-add]") ?? (!$("#vid-create")?.hidden ? $("#vid-create") : null);
  const root = scope?.querySelector("[data-own-picker]");
  if (!root || root.closest("[hidden]")) return;
  e.preventDefault();
  ownAdd(root, files);
});
/** Review screens of a styled film: add photographs to stand in for scenes; the script is written again with them. */
function ownReviewBlock(job) {
  if (job.engine !== "styled" || (job.stage !== "script_review" && job.stage !== "final_review")) return "";
  const have = job.sourcePhotos?.own?.length ?? 0;
  if (have >= OWN_MAX) return `<div class="muted small">Đã đủ ${OWN_MAX} ảnh đính kèm.</div>`;
  return `<details class="small vid-own-add" data-own-add data-job="${esc(job.id)}"><summary>Thêm ảnh thay thế</summary>
    ${ownPickerHtml(true)}
    <textarea class="feedback-input" rows="2" data-own-note placeholder="Ghi chú chung cho người viết (tuỳ chọn)"></textarea>
    <button class="btn btn-small" data-action="vid-own-add" data-job="${esc(job.id)}">Thêm ảnh và viết lại kịch bản</button>
  </details>`;
}
/** The attached photographs of a video: thumbnail and caption; the "used" line loads with the rest of the detail. */
function ownListBlock(job) {
  const own = job.sourcePhotos?.own ?? [];
  if (!own.length) return "";
  return `<div class="vid-own-have">${own.map((p) => `<div class="vid-own-row"><img src="/api/video/jobs/${encodeURIComponent(job.id)}/own/${encodeURIComponent(p.file)}" alt="${esc(p.file)}" loading="lazy" /><div class="small"><b>${esc(p.file)}</b> · ${esc(p.caption)}${p.credit ? ` · nguồn: ${esc(p.credit)}` : ""}${p.use ? ` · dùng cho: ${esc(p.use)}` : ""}</div></div>`).join("")}</div>
    ${lazyBlock(job, "own", `Ảnh đính kèm (${own.length}): phim đã dùng ảnh nào`)}`;
}

function openCreate(what) {
  const box = $("#vid-create");
  const slot = $("#vid-own-slot");
  if (slot && !slot.firstChild) slot.innerHTML = ownPickerHtml(false);
  if (box.hidden) createOpener = document.activeElement;
  box.hidden = $("#vid-create-backdrop").hidden = false;
  selectCreateTab(what === "series" ? "series" : "explainer");
  syncNoScroll();
  (what === "series" ? $("#vid-premise") : $("#vid-topic"))?.focus();
}
function closeCreate() {
  $("#vid-create").hidden = $("#vid-create-backdrop").hidden = true;
  syncNoScroll();
  if (createOpener?.isConnected) createOpener.focus();
  createOpener = null;
}
/** Footer of the dialog: how many videos the topic box will queue, and the shape they will get. */
function syncCreateFoot() {
  const box = $("#vid-create");
  if (!box || !$("#vid-topic")) return;
  const series = box.dataset.what === "series";
  const n = $("#vid-topic").value.split("\n").filter((t) => t.trim()).length;
  const count = $("#vid-create-count");
  if (series) count.textContent = "";
  else {
    count.textContent = n === 0 ? "Nhập chủ đề, mỗi dòng một video" : n > 20 ? "Tối đa 20 chủ đề mỗi lần" : `${n} video sẽ xếp hàng · tối đa 20`;
    count.style.color = n > 20 ? "var(--red-soft)" : "";
  }
  $("#vid-explainer-go").textContent = n > 1 ? `Xếp ${n} video vào hàng đợi` : "Xếp vào hàng đợi";
  const engineName = $("#vid-engine").selectedOptions[0]?.textContent.replace(/\s*\(.*$/, "").replace(/:.*$/, "") ?? "";
  $("#vid-create-sum").textContent = series
    ? `Phim dài tập · ${VID_FMT[$("#vid-series-format").value] ?? ""} · ${VID_DUR[$("#vid-series-duration").value] ?? ""}/tập`
    : `${engineName} · ${VID_FMT[$("#vid-aspect").value] ?? ""} · ${VID_DUR[$("#vid-duration").value] ?? ""}`;
}
/** The "more options" summary says which of its boxes already hold something. */
function syncMoreBadge() {
  const sum = $("#vid-create .vid-more > summary");
  if (!sum) return;
  sum.dataset.base ??= sum.textContent;
  const has = [["#vid-music-mood", "nhạc nền"], ["#vid-sources", "tài liệu"], ["#vid-notes", "ghi chú"]].filter(([sel]) => $(sel)?.value.trim()).map(([, l]) => l);
  if ($("#vid-ref-file")?.files?.length) has.push("video mẫu");
  sum.textContent = has.length ? `${sum.dataset.base} · có ${has.join(", ")}` : sum.dataset.base;
}

/** Image review: how many scenes are marked for a redraw, on the bar and on the footer button. */
function syncRedoCount() {
  const n = [...document.querySelectorAll('#vid-review [data-k^="redo-"]')].filter((x) => x.checked).length;
  const el = $("#vid-img-redo-n");
  if (el) el.textContent = String(n);
  const btn = document.querySelector('#vid-review .vid-rv-foot [data-act="redo"]');
  if (btn) btn.textContent = `Vẽ lại các cảnh đã đánh dấu${el ? ` (${n})` : ""}`;
}
/** Right-hand column tabs; every panel stays in the DOM (hidden) so typed text, slots and shortcuts keep working. */
function rvTabsHtml(tabs) {
  return `<div class="drawer-tabs" role="tablist">${tabs.map(([k, label]) => `<button class="tab" role="tab" data-action="vid-rv-tab" data-tab="${k}" aria-selected="${k === state.rvTab}">${label}</button>`).join("")}</div>`;
}
const rvPanel = (k, html) => `<section class="vid-rv-panel" data-rv-panel="${k}" ${k === state.rvTab ? "" : "hidden"}>${html}</section>`;
function applyRvTab(box) {
  const names = [...box.querySelectorAll("[data-rv-panel]")].map((x) => x.dataset.rvPanel);
  if (names.length && !names.includes(state.rvTab)) state.rvTab = names[0];
  for (const t of box.querySelectorAll('[data-action="vid-rv-tab"]')) t.setAttribute("aria-selected", String(t.dataset.tab === state.rvTab));
  for (const p of box.querySelectorAll("[data-rv-panel]")) p.hidden = p.dataset.rvPanel !== state.rvTab;
}
/** One line under the player: the checks that used to fill the left column. */
function reviewSummary(job) {
  const r = job.styled?.review;
  const parts = [];
  if (r && (r.rounds.length || r.clean)) {
    const n = r.rounds.length;
    parts.push(`Gemini xem phim: ${!n ? "không thấy lỗi" : r.clean ? `${n} vòng sửa, lần cuối sạch` : r.done ? `${n} vòng sửa, lần cuối chưa xem lại` : `đang ở vòng ${n + 1}`}`);
  }
  if (job.styled?.mix) parts.push(`âm thanh ${Number(job.styled.mix.lufs).toFixed(1)} LUFS`);
  if (job.aiLook) parts.push(`rea-video: ${Math.round(job.aiLook.aiShare * 100)}% AI`);
  return esc(parts.join(" · "));
}

function reviewScriptView(job, d) {
  const id = esc(job.id);
  const sc = job.script;
  let at = 0;
  const scenes = sc.scenes
    .map((s, i) => {
      const words = s.lines.map((l) => l.text).join(" ").split(/\s+/).filter(Boolean).length;
      const from = at;
      at += words / 3.4;
      return `<div class="vid-rv-scene">
        <div class="vid-rv-scene-head"><b>Cảnh ${i + 1}</b><span class="muted small">≈ ${mmss(from)}–${mmss(at)}${s.kind ? ` · ${esc(VID_KIND[s.kind] ?? s.kind)}` : ""}</span>${sceneNoteButton(i)}</div>
        <div class="vid-rv-lines">${s.lines.map((l) => `<p>${l.speaker !== "narrator" ? `<b>${esc(l.speaker)}:</b> ` : ""}${esc(l.text)}</p>`).join("")}</div>
        ${s.onScreenText ? `<div class="small">Chữ trên hình: <b>${esc(s.onScreenText)}</b></div>` : ""}
        ${sceneCue(s) ? `<div class="small">${sceneCue(s)}</div>` : ""}
        <div class="muted small">Hình: ${esc(s.visual)}</div>${sceneAnchor(s)}
        ${sceneNoteInput(i)}
      </div>`;
    })
    .join("");
  const notes = job.scriptNotes ? `<details class="small" open><summary>Claude đọc như người xem lướt và đã sửa</summary><div class="vid-md">${mdLite(job.scriptNotes)}</div></details>` : "";
  const issues = job.scriptIssues?.length ? `<div class="vid-checks">${job.scriptIssues.map((x) => `<div class="small vid-warn">${ico("alert")} ${x.scene ? `Cảnh ${x.scene}` : "Cả kịch bản"}: ${esc(x.text)}</div>`).join("")}</div>` : "";
  const music = job.engine !== "collab" || job.music === "none" ? "" : `<label class="panel-sub">Không khí nhạc nền<span class="vid-inline-row"><input class="feedback-input" data-k="music-mood" maxlength="200" value="${esc(sc.music ?? "")}" /><button class="btn btn-small" data-action="vid-music-mood" data-job="${id}">Lưu</button></span></label>`;
  return `<div class="vid-rv-grid">
    <div class="vid-rv-main"><div class="panel-sub">Tiêu đề: <b>${esc(sc.title)}</b> · ${job.words ?? ""} từ · ≈ ${mmss(at)}</div>${scenes}</div>
    <aside class="vid-rv-side">
      ${rvTabsHtml([["check", "Góp ý & phong cách"], ["research", "Nghiên cứu & token"]])}
      ${rvPanel("check", `<label class="panel-sub">Góp ý chung</label>
        <textarea class="feedback-input" rows="3" data-k="fb" placeholder="Cần sửa gì? Góp ý từng cảnh ở cột trái cũng được gửi kèm."></textarea>
        ${job.collab ? collabStatus(job.collab) : ""}${filmStyleBlock(job)}${ownReviewBlock(job)}${issues}${notes}${music}`)}
      ${rvPanel("research", `${lazyBlock(job, "research", "Bản nghiên cứu", "vid-pre")}<div data-rv-slot="usage">${usageBlock(job)}</div>`)}
    </aside>
  </div>`;
}

/** rea-video's look at the render: the shots that give the AI away most, with its evidence; each one jumps the player there. */
function aiLookBlock(job) {
  if (job.aiLookRunning) return `<div class="vid-ailook small"><b>rea-video đang xem bản dựng…</b> <span class="muted">khoảng 1–2 phút, kết quả hiện ở đây.</span></div>`;
  if (job.aiLookError) return `<div class="vid-ailook small vid-warn">rea-video không xem được bản dựng: ${esc(job.aiLookError)}</div>`;
  const r = job.aiLook;
  if (!r) return "";
  const worst = [...r.shots].filter((s) => s.ai >= 0.6).sort((a, b) => b.ai - a.ai).slice(0, 5);
  return `<div class="vid-ailook small">
    <div><b>Độ "lộ AI" (rea-video${r.vlm ? " + Gemini" : ", chỉ đo điểm ảnh"})</b> · ${Math.round(r.aiShare * 100)}% thời lượng bị nhận là video AI · ${r.shots.length} đoạn${r.report ? ` · <a href="/api/video/jobs/${encodeURIComponent(job.id)}/ai-look/report.html" target="_blank" rel="noopener">báo cáo đầy đủ</a>` : ""}</div>
    ${r.common.length ? `<div class="muted">Dấu hiệu chung cả video: ${r.common.map(esc).join(" · ")}</div>` : ""}
    ${worst.length ? `<div class="vid-ailook-list">${worst.map((s) => `<div><button class="btn btn-small-inline" data-action="vid-seek" data-t="${s.start.toFixed(2)}">${mmss(s.start)}</button> ${s.scene ? `Cảnh ${s.scene} · ` : ""}<b>${Math.round(s.ai * 100)}%</b> AI${s.evidence.length ? `: <span class="muted">${esc(s.evidence.slice(0, 2).join(" · "))}</span>` : ""}</div>`).join("")}</div>` : `<div>Không đoạn nào bị nhận là AI quá 60%.</div>`}
    <div class="muted">Bằng chứng do rea-video ghi (tiếng Anh). Ảnh AI nào cũng bị nhận là AI ở mức nào đó; đáng sửa là đoạn có % cao nhất kèm bằng chứng cụ thể (méo hình, chữ giả, khung hình lặp).</div>
  </div>`;
}

const FIX_KIND = { cut: "Cắt bỏ đoạn hỏng", clip: "Muse làm lại clip", image_edit: "Sửa ảnh (Neon)", image_redraw: "Vẽ lại ảnh (Neon)", edit: "Sửa cách dựng" };
const FIX_VERDICT = { ok: "ổn", minor: "lộ nhẹ", major: "lộ rõ" };

/** Gemini's reading of rea-video's report: what it saw in each shot, the fixes it proposes, and how the fixed scenes compare. */
function aiFixBlock(job, d) {
  const models = d.config.aiFix;
  const f = job.aiFix;
  // A fix in progress, or a recheck that failed, still shows when there is no rea-video report (yet).
  if (!models || job.engine !== "collab" || (!job.aiLook?.shots?.length && (!f || f.status === "failed"))) return "";
  const id = esc(job.id);
  const how = `${esc(models.review)} xem khung hình từng đoạn quay, ${esc(models.propose)} đề xuất cách sửa rẻ nhất cho từng lỗi. Không sửa gì cho tới khi bạn chọn.`;
  const analyze = (label) => `<button class="btn btn-small" data-action="vid-aifix-analyze" data-job="${id}">${label}</button>`;
  if (!f || f.status === "failed")
    return `<div class="vid-ailook vid-aifix small"><div><b>Gemini phân tích lộ AI</b></div><div class="muted">${how}</div>${f?.error ? `<div class="vid-warn">Lần trước lỗi: ${esc(f.error)}</div>` : ""}<div>${analyze(f ? "Phân tích lại" : "Phân tích")}</div></div>`;
  if (f.status === "analyzing") return `<div class="vid-ailook vid-aifix small"><b>Gemini đang xem khung hình và lên đề xuất…</b> <span class="muted">vài phút, theo dõi ở nhật ký.</span></div>`;
  if (f.status === "applying") return `<div class="vid-ailook vid-aifix small"><b>Đang sửa theo ${f.applied?.length ?? 0} đề xuất.</b> <span class="muted">Ảnh sửa sẽ chờ bạn duyệt trước khi Muse làm clip; dựng xong sẽ tự kiểm tra lại các cảnh đã sửa.</span></div>`;
  const reviewList = (f.review ?? [])
    .filter((r) => r.verdict !== "ok" || r.mismatch || r.reaWrong)
    .map((r) => `<div><b>Đoạn ${r.shot}</b>${r.scene ? ` · cảnh ${r.scene}` : ""} · ${FIX_VERDICT[r.verdict]}${r.tells.length ? `: ${esc(r.tells.join("; "))}` : ""}${r.mismatch ? ` · <span class="vid-warn">lệch nội dung: ${esc(r.mismatch)}</span>` : ""}${r.reaWrong ? ` · <span class="muted">rea-video nhầm: ${esc(r.reaWrong)}</span>` : ""}</div>`)
    .join("");
  const compare =
    f.before && Object.keys(f.before).length
      ? `<table class="vid-usage-table vid-aifix-compare"><thead><tr><th>Cảnh</th><th>Trước</th><th>Sau</th></tr></thead><tbody>${Object.entries(f.before)
          .map(([n, b]) => {
            const a = f.after?.[n];
            const pic = (x) => (x?.image ? `<a href="${vidFile("job", job.id, x.image)}" target="_blank" rel="noopener"><img src="${vidFile("job", job.id, x.image)}" alt="" loading="lazy" /></a>` : "");
            const cell = (x) => (x ? `${pic(x)}<div>${x.verdict ? FIX_VERDICT[x.verdict] : "—"}${x.ai != null ? ` · rea ${Math.round(x.ai * 100)}%` : ""}</div>${x.tells?.length ? `<div class="muted">${esc(x.tells.join("; "))}</div>` : ""}` : `<span class="muted">${f.status === "rechecking" ? "đang kiểm tra…" : "—"}</span>`);
            return `<tr><td>${esc(n)}</td><td>${cell(b)}</td><td>${cell(a)}</td></tr>`;
          })
          .join("")}</tbody></table>`
      : "";
  if (f.status === "rechecking" || f.status === "done")
    return `<div class="vid-ailook vid-aifix small"><div><b>${f.status === "done" ? "Đã sửa và kiểm tra lại" : "Đã sửa, đang kiểm tra lại các cảnh"}</b></div>${f.error ? `<div class="vid-warn">${esc(f.error)}</div>` : ""}${compare}<div>${f.status === "done" ? analyze("Phân tích lại cả video") : ""}</div></div>`;
  const items = f.items ?? [];
  return `<div class="vid-ailook vid-aifix small">
    <div><b>Gemini phân tích lộ AI</b></div>
    ${f.summary ? `<div>${esc(f.summary)}</div>` : ""}
    ${reviewList ? `<details><summary>Gemini thấy gì ở từng đoạn</summary><div class="vid-ailook-list">${reviewList}</div></details>` : ""}
    ${
      items.length
        ? `<div class="vid-aifix-items">${items
            .map(
              (it) => `<label class="check vid-aifix-item"><input type="checkbox" data-fix="${esc(it.id)}" data-k="fix-${esc(it.id)}" ${it.severity === "major" ? "checked" : ""} />
              <span><b>Cảnh ${it.scene} · ${esc(FIX_KIND[it.kind] ?? it.kind)}</b>${it.severity === "major" ? "" : ` <span class="muted">(nhẹ)</span>`}${it.problem ? `<br /><span class="muted">${esc(it.problem)}</span>` : ""}<br />${esc(it.fix)}${it.kind === "cut" && it.from != null ? ` <span class="muted">(${mmss(it.from)}–${mmss(it.to ?? it.from)})</span>` : ""}</span></label>`,
            )
            .join("")}</div>
          <div class="decision-row"><button class="btn btn-small btn-primary" data-action="vid-aifix-apply" data-job="${id}">Áp dụng các đề xuất đã chọn</button>${analyze("Phân tích lại")}</div>
          <div class="muted">Sửa hoặc vẽ lại ảnh sẽ chờ bạn duyệt ảnh trước khi Muse làm clip mới; dựng xong tự kiểm tra lại các cảnh đã sửa một lần.</div>`
        : `<div>Không có gì cần sửa.</div><div>${analyze("Phân tích lại")}</div>`
    }
  </div>`;
}

function reviewFinalView(job, d) {
  const id = esc(job.id);
  const aiBy = {};
  for (const s of job.aiLook?.shots ?? []) if (s.scene) aiBy[s.scene] = Math.max(aiBy[s.scene] ?? 0, s.ai);
  const { scenes: notes, other } = claudeSceneNotes(job.collab?.reviewLog);
  let at = 0;
  const rows = (job.scenes ?? [])
    .map((a, i) => {
      // A styled film pauses before some scenes: its own timings say where each one starts.
      const from = job.styled?.spans?.[i]?.start ?? at;
      at += a.durationSec ?? 0;
      const to = job.styled?.spans?.[i]?.end ?? from + (a.durationSec ?? 0);
      const sc = job.script?.scenes[i];
      return `<div class="vid-rv-scene compact" data-from="${from.toFixed(2)}" data-to="${to.toFixed(2)}">
        <div class="vid-rv-scene-head"><button class="btn btn-small-inline" data-action="vid-seek" data-scene-seek="1" data-t="${from.toFixed(2)}">${mmss(from)}</button><b>Cảnh ${i + 1}</b>${aiBy[i + 1] != null ? `<span class="vid-ai-pill${aiBy[i + 1] >= 0.75 ? " hot" : ""}" title="rea-video: khả năng là video AI">AI ${Math.round(aiBy[i + 1] * 100)}%</span>` : ""}${sc?.onScreenText ? `<span class="muted small">${esc(sc.onScreenText)}</span>` : ""}${sceneNoteButton(i)}</div>
        <div class="small">${esc(sc ? sc.lines.map((l) => l.text).join(" ") : "")}</div>
        ${(notes[i + 1] ?? []).map((n) => `<div class="vid-rv-claude small"><b>Claude${n.round ? ` · vòng ${n.round}` : ""}:</b> ${esc(n.text)}</div>`).join("")}
        ${sceneNoteInput(i)}
      </div>`;
    })
    .join("");
  const fps = job.engine === "collab" || job.engine === "styled" ? 24 : 30;
  const total = job.styled?.spans?.length ? job.styled.spans[job.styled.spans.length - 1].end : (job.scenes ?? []).reduce((n, a) => n + (a.durationSec ?? 0), 0);
  const player = job.output
    ? `<video id="vid-rv-player" data-fps="${fps}" controls preload="metadata" src="${vidFile("job", job.id, job.output)}" poster="${job.thumbnail ? vidFile("job", job.id, job.thumbnail) : ""}"></video>
      <div class="vid-monitor-bar"><span class="vid-tc" id="vid-rv-tc">${timecode(0, fps)}</span><span class="vid-tc small">${timecode(total, fps)} · ${fps} fps</span></div>`
    : "";
  return `<div class="vid-rv-grid final ${esc(job.format)}">
    <div class="vid-rv-player">${player}
      <button class="btn btn-small" data-action="vid-mark-time">${ico("pin")}Ghi chú tại giây đang xem</button>
      <div class="vid-rv-sum small" data-rv-slot="sum">${reviewSummary(job)}</div>
    </div>
    <div class="vid-rv-main"><div class="vid-rv-main-head"><span class="panel-sub">${(job.scenes ?? []).length} cảnh</span><button class="filter" data-action="vid-rv-follow" aria-pressed="${state.rvFollow}">Theo dõi cảnh đang phát</button></div>${rows || `<div class="muted">Không có dữ liệu cảnh.</div>`}</div>
    <aside class="vid-rv-side">
      ${rvTabsHtml([["check", "Góp ý & kiểm tra"], ["publish", `Xuất bản${job.seo ? "" : ` <span class="muted">(chưa có gói)</span>`}`]])}
      ${rvPanel("check", `<label class="panel-sub">Góp ý chung</label>
        <textarea class="feedback-input" rows="3" data-k="fb" placeholder="${job.styled?.builtKey ? "Muốn sửa gì? Sửa bản dựng: Claude chỉnh hình, chữ, âm thanh và giữ kịch bản, giọng. Sửa kịch bản: viết lại rồi dựng lại cả phim. Góp ý từng cảnh được gửi kèm." : "Muốn sửa gì? Video sẽ viết lại kịch bản theo ghi chú này (kèm góp ý từng cảnh)."}"></textarea>
        ${filmReviewBlock(job)}
        ${ownReviewBlock(job)}
        <div data-rv-slot="ailook">${aiLookBlock(job)}</div>
        <div data-rv-slot="aifix">${aiFixBlock(job, d)}</div>
        <div data-rv-slot="usage">${usageBlock(job)}</div>
        ${other.length ? `<div class="vid-rv-claude small"><b>Claude sửa thêm:</b> ${other.map((n) => esc(n.text)).join(" · ")}</div>` : ""}
        ${job.collab?.reviewLog?.length ? `<details class="small"><summary>Toàn bộ ghi chú Claude xem bản dựng</summary><div class="vid-md">${mdLite(job.collab.reviewLog.join("\n\n"))}</div></details>` : ""}`)}
      ${rvPanel("publish", `${job.thumbnail ? `<img class="vid-thumb" src="${vidFile("job", job.id, job.thumbnail)}" alt="Ảnh bìa" />` : ""}${renderVidSeo(job, d)}${publishBlock(job, d)}`)}
    </aside>
  </div>`;
}

const VID_REVIEWABLE = ["script_review", "image_review", "final_review"];
const kbd = (k) => `<kbd>${k}</kbd>`;
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

/** The decision, always in view at the bottom of the review screen: approve leads, discard stands apart. */
function reviewFooter(job) {
  const id = esc(job.id);
  const discard = (action) => `<span class="vid-rv-spacer"></span><button class="btn btn-small btn-danger-ghost" data-action="${action}" data-act="reject" data-job="${id}">Bỏ video</button>`;
  if (job.stage === "script_review")
    return `<button class="btn btn-primary" data-action="vid-script" data-act="approve" data-job="${id}">Duyệt, làm video ${kbd(`${MOD}↵`)}</button>
      <button class="btn btn-small" data-action="vid-script" data-act="revise" data-job="${id}">Yêu cầu sửa</button><span class="muted small" id="vid-rv-sfb-n"></span>${discard("vid-script")}`;
  if (job.stage === "image_review")
    return `<button class="btn btn-primary" data-action="vid-images" data-act="approve" data-job="${id}">Duyệt ảnh, dựng clip ${kbd(`${MOD}↵`)}</button>
      <button class="btn btn-small" data-action="vid-images" data-act="redo" data-job="${id}">Vẽ lại các cảnh đã đánh dấu</button>${discard("vid-images")}`;
  const cfg = state.video?.config ?? {};
  const canPost = job.language === "en" ? cfg.publishEn?.youtube || cfg.publishEn?.facebook : cfg.youtube || cfg.facebook;
  const approve = `<button class="btn ${canPost ? "btn-small" : "btn-primary"}" data-action="vid-final" data-act="approve" data-job="${id}">${canPost ? "Duyệt xong, chưa đăng" : "Duyệt xong"} ${kbd(`${MOD}↵`)}</button>`;
  return `${approve}${filmFixButton(job)}<button class="btn btn-small" data-action="vid-final" data-act="revise" data-job="${id}">${job.styled?.builtKey ? "Sửa kịch bản (dựng lại)" : "Yêu cầu sửa"}</button><span class="muted small" id="vid-rv-sfb-n"></span>
    <span class="muted small vid-rv-keys">${canPost ? "Đăng ở cột phải · " : ""}${kbd("Space")} phát/dừng · ${kbd("J")} ${kbd("K")} cảnh trước/sau</span>${discard("vid-final")}`;
}

/** A built styled film: the owner's note goes to Claude as a fix of the build — picture, type, sound — with script and voice kept. */
function filmFixButton(job) {
  return job.styled?.builtKey ? `<button class="btn btn-small" data-action="vid-final" data-act="revise_film" data-job="${esc(job.id)}" title="Claude sửa hình, chữ, âm thanh ngay trong bản dựng; kịch bản và giọng đọc giữ nguyên (thường 5–10 phút)">Sửa bản dựng (giữ kịch bản và giọng)</button>` : "";
}

let reviewOpener = null;
function openReview(id) {
  if (state.detail) closeDetail();
  if (!state.review) reviewOpener = document.activeElement;
  state.review = id;
  const box = $("#vid-review");
  box.dataset.key = "";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "vid-rv-title");
  renderReview();
  box.hidden = $("#vid-review-backdrop").hidden = false;
  syncNoScroll();
  $("#vid-rv-title")?.focus();
}
function closeReview() {
  state.review = null;
  const rv = $("#vid-review");
  const p = $("#vid-rv-player");
  if (p) {
    p.pause();
    p.removeAttribute("src");
    p.load();
  }
  rv.hidden = $("#vid-review-backdrop").hidden = true;
  rv.innerHTML = "";
  rv.dataset.job = "";
  rv.dataset.stage = "";
  rv.dataset.structKey = "";
  rv.dataset.key = "";
  syncNoScroll();
  if (reviewOpener?.isConnected) reviewOpener.focus();
  reviewOpener = null;
}
/** After a decision: straight on to the next video waiting for one, so a review session needs no trip back to the list. */
function reviewNext(doneId) {
  const next = state.video?.jobs.find((j) => j.id !== doneId && VID_REVIEWABLE.includes(j.stage));
  if (next) {
    state.review = null;
    openReview(next.id);
    return true;
  }
  closeReview();
  return false;
}
function reviewMetaHtml(job, d) {
  const left = d.jobs.filter((j) => j.id !== job.id && VID_REVIEWABLE.includes(j.stage)).length;
  return `<span class="muted small">${job.language === "en" ? "Tiếng Anh · " : ""}${esc(VID_FMT[job.format] ?? "")} · ${esc(VID_DUR[vidDuration(job)] ?? "")}</span>${left ? ` <span class="vid-rv-left">còn ${left} việc chờ</span>` : ""}`;
}
function patchReviewSlot(box, name, slotKey, html, preserveOpen = false) {
  const slot = box.querySelector(`[data-rv-slot="${name}"]`);
  if (!slot || slot.dataset.slotKey === slotKey) return;
  const wasOpen = preserveOpen ? Boolean(slot.querySelector("details[open]")) : false;
  const kept = [...slot.querySelectorAll("[data-k]")].map((x) => [x.dataset.k, x.type === "checkbox" ? x.checked : x.value]);
  slot.innerHTML = html;
  slot.dataset.slotKey = slotKey;
  if (wasOpen) {
    const det = slot.querySelector("details");
    if (det) det.open = true;
  }
  for (const [k, v] of kept) {
    const x = slot.querySelector(`[data-k="${CSS.escape(k ?? "")}"]`);
    if (x && k) x.type === "checkbox" ? (x.checked = v) : (x.value = v);
  }
}
/** Full-screen review of one video; redrawn only when structure changes, surgically patching dynamic slots otherwise. */
function renderReview() {
  const box = $("#vid-review");
  const d = state.video;
  const job = state.review && d?.jobs.find((j) => j.id === state.review);
  if (!job || !VID_REVIEWABLE.includes(job.stage)) {
    if (state.review) closeReview();
    return;
  }
  const left = d.jobs.filter((j) => j.id !== job.id && VID_REVIEWABLE.includes(j.stage)).length;
  const usageKey = JSON.stringify(job.styled?.usage ?? null);
  const aiLookKey = `${Boolean(job.aiLookRunning)}|${job.aiLookError ?? ""}|${job.aiLook?.at ?? ""}`;
  const aiFixKey = `${job.aiFix?.status ?? ""}|${job.aiFix?.at ?? ""}|${job.aiFix?.error ?? ""}`;
  const metaKey = `${vidTitle(job, d)}|${job.language ?? ""}|${job.format}|${vidDuration(job)}|${left}`;
  const key = `${job.id}|${job.updatedAt}|${job.stage}|${aiLookKey}|${aiFixKey}|${usageKey}|${metaKey}|${job.styled ? (state.filmStyles?.length ?? 0) : 0}`;
  if (box.dataset.key === key) return;
  const structKey = `${job.id}|${job.stage}|${job.output ?? ""}|${job.thumbnail ?? ""}|${job.seo?.at ?? ""}|${job.script?.title ?? ""}|${job.scenes?.length ?? 0}|${job.styled ? `${job.styled.slug ?? ""}:${state.filmStyles?.length ?? 0}` : ""}`;
  // Same job & stage already open: patch only dynamic slots so video playback, focus and open <details> stay intact.
  if (box.dataset.job === job.id && box.dataset.stage === job.stage && box.dataset.structKey === structKey) {
    const titleEl = $("#vid-rv-title");
    const nextTitle = vidTitle(job, d);
    if (titleEl && titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;
    patchReviewSlot(box, "meta", metaKey, reviewMetaHtml(job, d));
    patchReviewSlot(box, "sum", aiLookKey, reviewSummary(job));
    patchReviewSlot(box, "ailook", aiLookKey, aiLookBlock(job));
    patchReviewSlot(box, "aifix", aiFixKey, aiFixBlock(job, d));
    patchReviewSlot(box, "usage", usageKey, usageBlock(job), true);
    box.dataset.key = key;
    return;
  }
  // Carry typed values and playback position over only when the same video is redrawn, never into the next one.
  const sameJob = box.dataset.job === job.id;
  if (!sameJob) state.rvTab = "check";
  const kept = sameJob ? [...box.querySelectorAll("[data-k]")].map((x) => [x.dataset.k, x.type === "checkbox" ? x.checked : x.value]) : [];
  const player = $("#vid-rv-player");
  const time = sameJob ? (player?.currentTime ?? 0) : 0;
  const content = job.stage === "script_review" ? reviewScriptView(job, d) : job.stage === "final_review" ? reviewFinalView(job, d) : imageReviewView(job, d);
  box.dataset.job = job.id;
  box.dataset.stage = job.stage;
  box.dataset.structKey = structKey;
  box.innerHTML = `<header class="vid-rv-head">${vidBadge(job.stage, job.engine)}<h2 id="vid-rv-title" tabindex="-1">${esc(vidTitle(job, d))}</h2><span class="vid-rv-meta" data-rv-slot="meta" data-slot-key="${esc(metaKey)}">${reviewMetaHtml(job, d)}</span><button class="btn btn-ghost btn-square" data-action="vid-review-close" aria-label="Đóng (Esc)">${ico("x")}</button></header>
    <div class="vid-rv-body ${esc(job.format)}${job.stage === "image_review" ? "" : " is-cols"}">${content}</div>
    <footer class="vid-rv-foot">${reviewFooter(job)}</footer>`;
  fillOpenLazy(box);
  fillOpenShare(box);
  const aiLookSlot = box.querySelector('[data-rv-slot="ailook"]');
  if (aiLookSlot) aiLookSlot.dataset.slotKey = aiLookKey;
  const sumSlot = box.querySelector('[data-rv-slot="sum"]');
  if (sumSlot) sumSlot.dataset.slotKey = aiLookKey;
  const aiFixSlot = box.querySelector('[data-rv-slot="aifix"]');
  if (aiFixSlot) aiFixSlot.dataset.slotKey = aiFixKey;
  const usageSlot = box.querySelector('[data-rv-slot="usage"]');
  if (usageSlot) usageSlot.dataset.slotKey = usageKey;
  for (const [k, v] of kept) {
    const x = box.querySelector(`[data-k="${CSS.escape(k ?? "")}"]`);
    if (x && k) x.type === "checkbox" ? (x.checked = v) : (x.value = v);
  }
  if (time && $("#vid-rv-player")) $("#vid-rv-player").currentTime = time;
  applyRvTab(box);
  revealSceneNotes(box);
  syncSceneNoteCount();
  syncRedoCount();
  box.dataset.key = key;
}

// ---------- the explainer form remembers your last choices & drafts ----------
const FORM_KEYS = ["vid-lang", "vid-engine", "vid-aspect", "vid-duration", "vid-audience", "vid-hook", "vid-voice", "vid-music", "vid-graphics", "vid-clips", "vid-style", "vid-auto-approve", "vid-source-photos", "vid-lr-template", "vid-lr-model"];
const DRAFT_KEYS = ["vid-topic", "vid-notes", "vid-sources", "vid-premise"];
function saveDrafts() {
  const data = {};
  for (const k of DRAFT_KEYS) {
    const el = $(`#${k}`);
    if (el) data[k] = el.value;
  }
  writeJsonStore(sessionStorage, "vid-drafts", data);
}
function restoreDrafts() {
  const saved = readJsonStore(sessionStorage, "vid-drafts");
  for (const k of DRAFT_KEYS) {
    const el = $(`#${k}`);
    if (el && typeof saved[k] === "string" && !el.value) el.value = saved[k];
  }
}
/** "Làm video" on the Trends tab: opens the explainer form on the styled-film engine with the topic and its news as references. Nothing is created until you press the button. */
function applyTrendHandoff() {
  if (state.trendHandoffDone || !state.videoVoices) return;
  state.trendHandoffDone = true;
  const raw = localStorage.getItem("vid-from-trend");
  if (!raw) return;
  localStorage.removeItem("vid-from-trend");
  let h;
  try {
    h = JSON.parse(raw);
  } catch {
    return;
  }
  if (!h || typeof h.topic !== "string" || Date.now() - Number(h.at) > 10 * 60_000) return;
  const engine = $("#vid-engine");
  const styled = engine.querySelector('[value="styled"]');
  if (styled.disabled) return toast("Phim phong cách chưa sẵn sàng nên chưa nhận được chủ đề từ tab Xu hướng.");
  engine.value = "styled";
  syncVideoEngine();
  $("#vid-topic").value = h.topic;
  $("#vid-sources").value = String(h.sources ?? "");
  $("#vid-source-photos").checked = true;
  saveDrafts();
  openCreate("explainer");
  $("#vid-create .vid-more").open = true;
  syncMoreBadge();
  toast("Đã điền chủ đề và tin gốc từ tab Xu hướng. Chọn khung, độ dài rồi bấm tạo.");
}
function saveFormChoices() {
  const entries = FORM_KEYS.map((k) => {
    const el = $(`#${k}`);
    return [k, el?.type === "checkbox" ? el.checked : el?.value];
  });
  writeJsonStore(localStorage, "vid-form", Object.fromEntries(entries));
}
function restoreFormChoices() {
  if (state.formRestored || !state.videoVoices) return;
  state.formRestored = true;
  const saved = readJsonStore(localStorage, "vid-form");
  for (const k of FORM_KEYS) {
    const el = $(`#${k}`);
    if (k === "vid-lang" && $("#vid-lang-wrap").hidden) continue;
    if (el?.type === "checkbox") {
      if (typeof saved[k] === "boolean") el.checked = saved[k];
    } else if (el && saved[k] && [...(el.options ?? [])].some((o) => o.value === saved[k] && !o.disabled)) {
      el.value = saved[k];
    }
    if (k === "vid-lang") syncFormVoices();
  }
  syncVideoEngine();
}

async function videoAction(action, ds) {
  // Inputs are read from the review screen when it shows this video, else from its card.
  const rv = $("#vid-review");
  const dt = $("#vid-detail");
  const card = ds.job ? (rv && !rv.hidden && rv.dataset.job === ds.job ? rv : dt && !dt.hidden && dt.dataset.job === ds.job ? dt : document.querySelector(`[data-vjob="${CSS.escape(ds.job)}"]`)) : null;
  const val = (k, root = card) => root?.querySelector(`[data-k="${k}"]`);
  const jobUrl = (what) => `/api/video/jobs/${encodeURIComponent(ds.job)}/${what}`;
  if (action === "vid-detail") return openDetail(ds.job, ds.tab);
  if (action === "vid-detail-close") return closeDetail();
  if (action === "vid-detail-tab") {
    state.detailTab = ds.tab;
    for (const t of dt.querySelectorAll('[role="tab"]')) t.setAttribute("aria-selected", String(t.dataset.tab === ds.tab));
    for (const p of dt.querySelectorAll("[data-dt-panel]")) p.hidden = p.dataset.dtPanel !== ds.tab;
    if (ds.tab === "publish") {
      const det = dt.querySelector("details[data-share]");
      if (det && !det.open) det.open = true;
    }
    if (ds.tab === "log") {
      const ol = dt.querySelector('[data-live="log"]');
      if (ol) ol.scrollTop = ol.scrollHeight;
    }
    return;
  }
  if (action === "vid-log-issues") {
    state.logIssues = !state.logIssues;
    dt.querySelector(".vid-log")?.classList.toggle("only-issues", state.logIssues);
    dt.querySelector('[data-action="vid-log-issues"]')?.setAttribute("aria-pressed", String(state.logIssues));
    return;
  }
  if (action === "vid-log-copy") {
    const job = state.video?.jobs.find((j) => j.id === state.detail);
    if (!job) return;
    const text = job.progress.map((p) => `${logTime(p.at)}  ${p.text}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("Đã chép nhật ký");
    } catch {
      prompt("Chép nhật ký:", text);
    }
    return;
  }
  if (action === "vid-own-add") {
    const box = document.querySelector(`[data-own-add][data-job="${CSS.escape(ds.job)}"]`);
    const root = box?.querySelector("[data-own-picker]");
    if (!root) return;
    if (!ownState(root).rows.length) return toast("Chọn ít nhất một ảnh.");
    const photos = await ownUpload(root);
    if (!photos) return;
    if (!confirm("Kịch bản sẽ được viết lại và phim dựng lại từ đầu (thường 30–90 phút, tốn thêm hạn mức Claude). Tiếp tục?")) return;
    if (await post(`/api/video/jobs/${encodeURIComponent(ds.job)}/photos`, { photos, note: box.querySelector("[data-own-note]")?.value ?? "" })) {
      ownClear(root);
      closeReview();
      await loadVideo();
      toast("Đã thêm ảnh: Claude viết lại kịch bản với các ảnh này.");
    }
    return;
  }
  if (action === "vid-engine-pick") {
    const sel = $("#vid-engine");
    if (sel.querySelector(`[value="${ds.engine}"]`)?.disabled) return;
    sel.value = ds.engine;
    syncVideoEngine();
    saveFormChoices();
    return;
  }
  if (action === "vid-create") return openCreate(ds.what);
  if (action === "vid-create-close") return closeCreate();
  if (action === "vid-settings") {
    $("#vid-settings").hidden = $("#vid-settings-backdrop").hidden = false;
    syncNoScroll();
    if (ds.tab) setSettingsTab(ds.tab);
    return;
  }
  if (action === "vid-settings-tab") return setSettingsTab(ds.tab);
  if (action === "vid-settings-close") {
    vmPreviewToken++;
    const a = $("#vid-vm-audio");
    if (a) a.pause();
    revokeVmUrl();
    $("#vid-settings").hidden = $("#vid-settings-backdrop").hidden = true;
    syncNoScroll();
    return;
  }
  if (action === "vid-rv-tab") {
    state.rvTab = ds.tab;
    return applyRvTab($("#vid-review"));
  }
  if (action === "vid-rv-follow") {
    state.rvFollow = !state.rvFollow;
    $('#vid-review [data-action="vid-rv-follow"]')?.setAttribute("aria-pressed", String(state.rvFollow));
    return;
  }
  if (action === "vid-sfb-open") {
    const inp = document.querySelector(`#vid-review [data-k="sfb-${ds.i}"]`);
    if (!inp) return;
    inp.hidden = false;
    inp.focus();
    document.querySelector(`#vid-review .vid-sfb-open[data-i="${ds.i}"]`)?.setAttribute("hidden", "");
    return;
  }
  if (action === "vid-img-only") {
    const on = $("#vid-review .vid-imgs")?.classList.toggle("only-marked");
    $('#vid-review [data-action="vid-img-only"]')?.setAttribute("aria-pressed", String(Boolean(on)));
    return;
  }
  if (action === "vid-img-clear") {
    for (const x of document.querySelectorAll('#vid-review [data-k^="redo-"]')) x.checked = false;
    return syncRedoCount();
  }
  if (action === "vid-review") return openReview(ds.job);
  if (action === "vid-review-close") return closeReview();
  if (action === "vid-filter" || action === "vid-hide-stopped") {
    if (action === "vid-filter") state.filter = ds.filter;
    else state.hideStopped = !state.hideStopped;
    saveVidPrefs();
    return renderVideo();
  }
  if (action === "vid-filter-reset") {
    state.filter = "all";
    state.q = "";
    state.hideStopped = false;
    if ($("#vid-search")) $("#vid-search").value = "";
    saveVidPrefs();
    return renderVideo();
  }
  if (action === "vid-open") return openDetail(ds.job, "overview");
  if (action === "vid-seek") {
    const p = $("#vid-rv-player");
    if (p) (p.currentTime = Number(ds.t)), p.play().catch(() => {});
    return;
  }
  if (action === "vid-mark-time") {
    const p = $("#vid-rv-player");
    const fb = $('#vid-review [data-k="fb"]');
    if (!p || !fb) return;
    p.pause();
    fb.value = `${fb.value ? `${fb.value.replace(/\s*$/, "")}\n` : ""}[${mmss(p.currentTime)}] `;
    fb.focus();
    return;
  }
  if (action === "vid-share-create" || action === "vid-share-revoke" || action === "vid-share-copy") {
    const det = (card ?? document).querySelector(`details[data-share][data-job="${CSS.escape(ds.job)}"]`);
    if (action === "vid-share-copy") return void (await copyShare(det.querySelector(`[data-k="share-url-${CSS.escape(ds.token)}"]`)));
    if (action === "vid-share-revoke") {
      if (!confirm("Thu hồi đường dẫn này? Người đã có link sẽ không xem được nữa.")) return;
      if (await post(`/api/video/shares/${encodeURIComponent(ds.token)}/revoke`)) await fillShare(det);
      return;
    }
    const res = await post(jobUrl("shares"), { days: Number(det.querySelector('[data-k="share-days"]').value) });
    if (!res) return;
    await fillShare(det);
    if (det.dataset.hlPending) setTimeout(() => fillShare(det), 6000);
    const input = det.querySelector(`[data-k="share-url-${CSS.escape(res.link.token)}"]`);
    if (input) await copyShare(input);
    return;
  }
  if (action === "vid-hlcut-use" || action === "vid-hlcut-unuse" || action === "vid-hlcut-dismiss" || action === "vid-hlcut-redo") {
    const det = (card ?? document).querySelector(`details[data-share][data-job="${CSS.escape(ds.job)}"]`);
    if (action === "vid-hlcut-use" && ds.use === "all" && !confirm("Đăng bản có cảnh trận đấu lên YouTube/Facebook có thể bị Content ID chặn hoặc kênh bị cảnh cáo. Vẫn dùng bản này để đăng?")) return;
    if (action === "vid-hlcut-dismiss" && !confirm("Bỏ bản có highlight này? Trang chia sẻ và bài đăng quay về phim gốc.")) return;
    const path = { "vid-hlcut-use": "use", "vid-hlcut-unuse": "unuse", "vid-hlcut-dismiss": "dismiss", "vid-hlcut-redo": "redo" }[action];
    if (await post(jobUrl(`highlights/cut/${path}`), action === "vid-hlcut-use" ? { use: ds.use } : {})) await fillShare(det);
    return;
  }
  if (action === "vid-hl-refresh" || action === "vid-hl-attach" || action === "vid-hl-remove") {
    const det = (card ?? document).querySelector(`details[data-share][data-job="${CSS.escape(ds.job)}"]`);
    if (action === "vid-hl-refresh") {
      if (await post(jobUrl("highlights/refresh"))) await fillShare(det);
      return;
    }
    if (action === "vid-hl-remove") {
      if (!confirm("Bỏ highlight này khỏi trang chia sẻ?")) return;
      if (await post(jobUrl("highlights/remove"), { videoId: ds.video })) await fillShare(det);
      return;
    }
    const url = det.querySelector('[data-k="hl-url"]').value.trim();
    if (!url) return toast("Dán link YouTube trước.");
    let res = await post(jobUrl("highlights/attach"), { url });
    if (res?.needsConfirm) {
      if (!confirm(`Kênh "${res.channelTitle}" không nằm trong danh sách kênh chính chủ. Vẫn gắn?`)) return;
      res = await post(jobUrl("highlights/attach"), { url, confirmed: true });
    }
    if (res) await fillShare(det);
    return;
  }
  if (action === "vid-stats-all") {
    const res = await post("/api/video/stats");
    if (res) toast(`Đã cập nhật ${res.refreshed} video${res.errors?.length ? ` · lỗi: ${res.errors.join(" · ")}` : ""}.`);
    return;
  }
  if (action === "vid-lesson-edit") {
    const row = document.querySelector(`#vid-lessons [data-lesson="${ds.id}"]`);
    row.querySelector(".vid-lesson-view").hidden = true;
    row.querySelector(".vid-lesson-edit").hidden = false;
    return;
  }
  if (action === "vid-lesson-accept" || action === "vid-lesson-dismiss" || action === "vid-lesson-remove") {
    const row = document.querySelector(`#vid-lessons [data-lesson="${ds.id}"]`);
    if (action === "vid-lesson-remove" && !confirm("Xoá bài học này? Không khôi phục được.")) return;
    const verb = action.slice("vid-lesson-".length);
    const box = row.querySelector(".vid-lesson-edit:not([hidden])") ?? row;
    const body = verb === "accept" ? { text: box.querySelector('[data-f="text"]').value, stage: box.querySelector('[data-f="stage"]').value } : {};
    if (await post(`/api/video/lessons/${encodeURIComponent(row.dataset.lesson)}/${verb}`, body)) loadLessons();
    return;
  }
  if (action === "vid-lesson-add") {
    const row = $("#vid-lesson-new");
    const text = row.querySelector('[data-f="text"]').value.trim();
    if (!text) return toast("Viết nội dung bài học.");
    if (await post("/api/video/lessons", { stage: row.querySelector('[data-f="stage"]').value, text })) loadLessons();
    return;
  }
  if (action === "vid-lessons-extract") {
    const data = await post(`/api/video/jobs/${encodeURIComponent(ds.job)}/lessons`);
    if (data) toast(`Có ${data.added} bài mới chờ duyệt, ${data.merged} bài trùng bài đã có.`);
    return;
  }
  if (action === "vid-cleanup-plan") {
    const box = $("#vid-cleanup");
    box.textContent = "Đang tính…";
    const res = await fetch("/api/video/cleanup");
    if (!res.ok) return void (box.textContent = "Không tính được dung lượng.");
    const plan = await res.json();
    const gb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${Math.round(n / 1e6)} MB`);
    if (!plan.items.length) return void (box.innerHTML = `<div class="muted small">Không có gì để dọn.</div>`);
    const groups = new Map();
    for (const x of plan.items) {
      const g = groups.get(x.title) ?? { bytes: 0, n: 0, reason: x.reason };
      g.bytes += x.bytes;
      g.n += 1;
      groups.set(x.title, g);
    }
    box.innerHTML = `<div class="vid-clean-list small">${[...groups.entries()].sort((a, b) => b[1].bytes - a[1].bytes).map(([title, g]) => `<div class="vid-clean-row"><span>${esc(title)}${g.reason === "orphan" ? "" : ` · ${g.n} mục`}</span><b>${gb(g.bytes)}</b></div>`).join("")}</div>
      <div class="vid-voice-row"><button class="btn btn-small btn-danger-ghost" data-action="vid-cleanup-run" data-bytes="${plan.totalBytes}">Dọn ${gb(plan.totalBytes)}</button></div>`;
    return;
  }
  if (action === "vid-cleanup-run") {
    if (!confirm("Xoá các mục trong danh sách trên? Không khôi phục được.")) return;
    const data = await post("/api/video/cleanup", {});
    if (data) {
      $("#vid-cleanup").innerHTML = "";
      toast(`Đã dọn ${(data.freed / 1e9).toFixed(2)} GB.`);
    }
    return;
  }
  if (action === "vid-music-reload") {
    const res = await fetch("/api/video/music");
    const list = res.ok ? await res.json() : [];
    await loadVideo();
    return toast(list.length ? `Thư mục nhạc có ${list.length} bài.` : "Thư mục nhạc đang trống.");
  }
  if (action === "vid-clone-play") {
    const file = $("#vid-clone-file").files[0];
    if (file) vidPlay(URL.createObjectURL(file), true);
    return;
  }
  if (action === "vid-clone") {
    const file = $("#vid-clone-file").files[0];
    const name = $("#vid-clone-name").value.trim();
    if (!file || !name) return toast("Chọn file ghi âm và đặt tên giọng.");
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const cloneLang = $("#vid-clone-lang").hidden ? "vi" : $("#vid-clone-lang").value;
    toast(cloneLang === "en" ? "Đang lưu giọng mẫu…" : "Đang gửi giọng mẫu cho VieNeu…");
    const res = await fetch(`/api/video/voices?name=${encodeURIComponent(name)}&ext=${encodeURIComponent(ext)}&lang=${cloneLang}`, { method: "POST", body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return toast(data.error || `Lỗi ${res.status}`);
    $("#vid-clone-name").value = "";
    $("#vid-clone-file").value = "";
    $("#vid-clone-play").disabled = true;
    state.videoVoices = null;
    $("#vid-series").dataset.key = "";
    await loadVideo();
    $("#vid-vm-voice").value = name;
    syncVoiceManager();
    return toast(`Đã thêm giọng "${name}". Bấm Nghe thử để nghe máy đọc bằng giọng này.`);
  }
  const vmName = () => $("#vid-vm-voice").value;
  if (action === "vid-vm-preview") {
    const token = ++vmPreviewToken;
    toast("Đang đọc thử…");
    const res = await fetch(voicePreviewUrl($("#vid-vm-voice"))).catch(() => null);
    if (token !== vmPreviewToken) return;
    if (!res?.ok) return toast((res && (await res.json().catch(() => ({}))).error) || (res ? `Lỗi ${res.status}` : "Không đọc thử được giọng này."));
    const blob = await res.blob().catch(() => null);
    if (token !== vmPreviewToken || !blob) return;
    return vidPlay(URL.createObjectURL(blob), true);
  }
  if (action === "vid-vm-clip") return vidPlay(`/api/video/voices/clip?name=${encodeURIComponent(vmName())}`, false);
  if (action === "vid-vm-save") {
    const body = { name: vmName(), speed: Number($("#vid-vm-speed").value), pitch: Number($("#vid-vm-pitch").value), expr: Number($("#vid-vm-expr").value) };
    if (await post("/api/video/voices/fx", body)) toast("Đã lưu. Câu đọc mới của giọng này sẽ theo thiết lập mới: bấm Nghe thử để nghe.");
    return;
  }
  if (action === "vid-vm-remove") {
    const name = vmName();
    if (!name || !confirm(`Xoá giọng nhái "${name}"? File mẫu sẽ bị xoá.`)) return;
    if (await post("/api/video/voices/remove", { name })) {
      state.videoVoices = null;
      $("#vid-series").dataset.key = "";
      await loadVideo();
      toast(`Đã xoá giọng "${name}".`);
    }
    return;
  }
  if (action === "vid-explainer") {
    const engine = $("#vid-engine").value;
    const topics = $("#vid-topic").value.split("\n").map((t) => t.trim()).filter(Boolean);
    if (!topics.length) return toast("Nhập ít nhất một chủ đề.");
    if (topics.length > 20) return toast("Tối đa 20 chủ đề mỗi lần.");
    const base = {
      format: $("#vid-aspect").value,
      duration: $("#vid-duration").value,
      notes: $("#vid-notes").value,
      voice: $("#vid-voice").value,
      language: formLang(),
      engine,
      music: $("#vid-music").value,
      musicMood: $("#vid-music-mood").value,
      audience: $("#vid-audience").value,
      hook: $("#vid-hook").value,
      sources: $("#vid-sources").value,
      graphics: $("#vid-graphics-wrap").hidden ? undefined : $("#vid-graphics").value || undefined,
      clips: $("#vid-clips-wrap").hidden ? undefined : $("#vid-clips").value,
      style: engine === "styled" ? $("#vid-style").value : undefined,
      autoApprove: engine === "styled" && $("#vid-auto-approve").checked ? true : undefined,
      sourcePhotos: engine === "styled" && $("#vid-source-photos").checked ? true : undefined,
    };
    const ownRoot = engine === "styled" ? $("#vid-own-slot [data-own-picker]") : null;
    if (ownRoot && ownState(ownRoot).rows.length) {
      if (topics.length > 1) return toast("Ảnh đính kèm chỉ dùng khi tạo một video.");
      const photos = await ownUpload(ownRoot);
      if (!photos) return;
      base.ownPhotos = photos.map(({ id, caption, credit }) => ({ id, caption, credit }));
    }
    if (engine === "lumreels") Object.assign(base, { templateId: $("#vid-lr-template").value, model: $("#vid-lr-model").value });
    saveFormChoices();
    const refFile = $("#vid-ref-file")?.files?.[0];
    if (refFile) {
      toast("Đang tải video mẫu lên…");
      const ext = (refFile.name.split(".").pop() || "mp4").toLowerCase();
      const res = await fetch(`/api/video/refs?ext=${encodeURIComponent(ext)}`, { method: "POST", body: refFile });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast(data.error || `Lỗi ${res.status}`);
      base.reference = data.id;
    }
    let made = 0;
    const remaining = [...topics];
    for (const topic of topics) {
      if (await post("/api/video/explainer", { ...base, topic })) {
        made++;
        const idx = remaining.indexOf(topic);
        if (idx >= 0) remaining.splice(idx, 1);
        $("#vid-topic").value = remaining.join("\n");
        saveDrafts();
      }
    }
    if (made) {
      if (remaining.length === 0) {
        $("#vid-notes").value = $("#vid-sources").value = $("#vid-music-mood").value = "";
        if (ownRoot) ownClear(ownRoot);
        if ($("#vid-ref-file")) $("#vid-ref-file").value = "";
        saveDrafts();
      }
      if (!remaining.length) closeCreate();
      toast(made > 1 ? `Đã xếp ${made} video vào hàng đợi: chạy lần lượt, mỗi video dừng lại chờ bạn duyệt kịch bản.` : engine === "collab" ? "Đã tạo video: Claude nghiên cứu và bàn với Gemini trước." : "Đã tạo video: Gemini nghiên cứu, rồi Claude viết kịch bản để bạn duyệt.");
    }
    return;
  }
  if (action === "vid-series-create") {
    toast("Claude đang dựng nhân vật: mất khoảng một phút.");
    const body = { premise: $("#vid-premise").value, genre: $("#vid-genre").value, style: $("#vid-series-style").value, format: $("#vid-series-format").value, duration: $("#vid-series-duration").value, language: $("#vid-series-lang-wrap").hidden ? undefined : $("#vid-series-lang").value };
    if (await post("/api/video/series", body)) {
      $("#vid-premise").value = "";
      saveDrafts();
      closeCreate();
      toast("Đã tạo phim. Mở \"Nhân vật, giọng và phong cách\" để xem lại, rồi bấm Tạo ảnh nhân vật.");
    }
    return;
  }
  const sRoot = ds.series ? document.querySelector(`[data-series="${CSS.escape(ds.series)}"].vid-series`) : null;
  if (action === "vid-series-save") {
    const chars = [...sRoot.querySelectorAll(".vid-char")].map((el) => {
      const i = el.dataset.char;
      return { name: val(`name-${i}`, el).value, look: val(`look-${i}`, el).value, personality: val(`pers-${i}`, el).value, voice: val(`voice-${i}`, el).value };
    });
    const body = { characters: chars, style: val("style", sRoot).value, narratorVoice: val("narrator", sRoot).value, format: val("s-format", sRoot).value, duration: val("s-duration", sRoot).value };
    if (await post(`/api/video/series/${encodeURIComponent(ds.series)}`, body)) toast("Đã lưu. Nhân vật đổi ngoại hình sẽ cần tạo lại ảnh; khung hình và thời lượng mới dùng cho các tập sau.");
    return;
  }
  if (action === "vid-portraits") {
    toast("Đang tạo ảnh nhân vật…");
    if (await post(`/api/video/series/${encodeURIComponent(ds.series)}/portraits`)) toast("Đã có ảnh nhân vật: các cảnh sẽ vẽ theo ảnh này.");
    return;
  }
  if (action === "vid-episode") {
    if (await post(`/api/video/series/${encodeURIComponent(ds.series)}/episode`, { topic: val("ep-topic", sRoot).value })) {
      val("ep-topic", sRoot).value = "";
      toast("Đã xếp tập mới vào hàng đợi.");
    }
    return;
  }
  if (action === "vid-aifix-analyze") {
    if (await post(jobUrl("ai-fix/analyze"))) toast("Gemini đang xem khung hình, vài phút");
    return;
  }
  if (action === "vid-aifix-apply") {
    const items = [...card.querySelectorAll("[data-fix]")].filter((el) => el.checked).map((el) => el.dataset.fix);
    if (!items.length) return toast("Chọn ít nhất một đề xuất.");
    if (!confirm(`Áp dụng ${items.length} đề xuất? Video sẽ quay lại bước cần làm lại (ảnh sửa chờ bạn duyệt).`)) return;
    if (await post(jobUrl("ai-fix/apply"), { items })) toast("Đang sửa theo đề xuất");
    return;
  }
  if (action === "vid-images") {
    if (ds.act === "reject" && !confirm("Bỏ video này?")) return;
    const redo = [...card.querySelectorAll('[data-k^="redo-"]')].filter((el) => el.checked).map((el) => {
      const i = Number(el.dataset.k.slice(5));
      return { scene: i + 1, note: val(`note-${i}`)?.value ?? "" };
    });
    if (ds.act === "redo" && !redo.length) return toast("Đánh dấu ít nhất một cảnh cần vẽ lại.");
    if (await post(jobUrl("images"), { action: ds.act, redo })) {
      const done = ds.act === "approve" ? "Đã duyệt ảnh, video chạy tiếp" : ds.act === "redo" ? "Đang vẽ lại các cảnh đã đánh dấu" : "Đã bỏ video";
      toast(card === rv && reviewNext(ds.job) ? `${done}. Mở việc tiếp theo` : done);
    }
    return;
  }
  if (action === "vid-script" || action === "vid-final") {
    // Notes on single scenes go along with the general one, each naming its scene.
    const perScene = [...(card?.querySelectorAll('[data-k^="sfb-"]') ?? [])].map((el) => [Number(el.dataset.k.slice(4)) + 1, el.value.trim()]).filter(([, t]) => t).map(([n, t]) => `Cảnh ${n}: ${t}`);
    const feedback = [(val("fb")?.value ?? "").trim(), ...perScene].filter(Boolean).join("\n");
    if (ds.act === "reject" && !confirm("Bỏ video này?")) return;
    if (await post(jobUrl(action === "vid-script" ? "script" : "final"), { action: ds.act, feedback })) {
      if (val("fb")) val("fb").value = "";
      for (const el of card?.querySelectorAll('[data-k^="sfb-"]') ?? []) el.value = "";
      const done = ds.act === "approve" ? (action === "vid-final" ? "Đã duyệt bản cuối (chưa đăng)" : "Đã duyệt, video chạy tiếp") : ds.act === "revise" ? "Đã gửi yêu cầu sửa" : ds.act === "revise_film" ? "Claude đang sửa bản dựng, kịch bản và giọng giữ nguyên" : "Đã bỏ video";
      toast(card === rv && reviewNext(ds.job) ? `${done}. Mở việc tiếp theo` : done);
    }
    return;
  }
  if (action === "vid-seo-save") {
    const k = (name) => val(`seo-${name}-${ds.at}`)?.value;
    const body = { title: k("title"), description: k("description"), keyPoints: k("points"), hashtags: k("hashtags"), tags: k("tags"), thumbnailText: k("thumb") };
    if (await post(jobUrl("seo"), body)) toast("Đã lưu gói xuất bản.");
    return;
  }
  if (action === "vid-seo-title") {
    if (await post(jobUrl("seo"), { title: ds.title })) toast("Đã đổi tiêu đề.");
    return;
  }
  if (action === "vid-seo-regen") {
    const what = { all: "cả gói xuất bản", titles: "3 phương án tiêu đề", points: "3 ý chính", followups: "gợi ý tập tiếp theo" }[ds.part] ?? "gói xuất bản";
    if (await post(jobUrl("seo"), { action: "regen", part: ds.part })) toast(`AI đang viết ${what}…`);
    return;
  }
  if (action === "vid-copy-post") {
    const k = (name) => val(`seo-${name}-${ds.at}`)?.value ?? "";
    const points = k("points").split("\n").map((x) => x.trim()).filter(Boolean);
    const tags = k("hashtags").split(/[,\s]+/).filter(Boolean).map((h) => (h.startsWith("#") ? h : `#${h}`));
    const text = [k("title"), k("description"), points.length ? `Ý chính:\n${points.map((p) => `• ${p}`).join("\n")}` : "", tags.join(" ")].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("Đã sao chép bài đăng kèm (tiêu đề, mô tả, 3 ý chính, hashtag).");
    } catch {
      prompt("Sao chép bài đăng kèm:", text);
    }
    return;
  }
  if (action === "vid-film-style") {
    const pick = val("film-style");
    if (!pick?.value) return toast("Chọn một phong cách trong danh sách trước.");
    const name = pick.selectedOptions[0]?.textContent ?? pick.value;
    // One stray click used to throw away the look the AIs had agreed on (03/12/2026).
    if (!confirm(`Đổi phong cách phim sang "${name}"? Hướng hình đã thống nhất sẽ bị bỏ: AI bàn lại hướng hình và viết lại phần hình của kịch bản (lời đọc giữ nguyên).`)) return;
    if (await post(jobUrl("style"), { style: pick.value })) toast(`Đã đổi phong cách sang "${name}": AI bàn lại hướng hình và viết lại phần hình.`);
    return;
  }
  if (action === "vid-music-mood") {
    if (await post(jobUrl("music"), { mood: val("music-mood")?.value ?? "" })) toast("Đã lưu không khí nhạc nền: áp dụng khi dựng video.");
    return;
  }
  if (action === "vid-followup") {
    if (await post(jobUrl("followup"), { index: Number(ds.index) })) toast("Đã xếp video tiếp theo vào hàng đợi, cùng thiết lập với video này.");
    return;
  }
  if (action === "vid-publish" || action === "vid-quick-publish") {
    const quick = action === "vid-quick-publish";
    const body = quick
      ? { youtube: ds.to === "youtube", facebook: ds.to === "facebook", privacy: val("privacy")?.value ?? state.video.config.defaultPrivacy }
      : { youtube: Boolean(val("yt")?.checked), facebook: Boolean(val("fb-on")?.checked), privacy: val("privacy")?.value, publishAt: val("publish-at")?.value ? new Date(val("publish-at").value).toISOString() : undefined };
    const where = [body.youtube && "YouTube", body.facebook && "Facebook"].filter(Boolean).join(" + ");
    if (!where) return toast("Chọn nơi đăng.");
    const job = state.video.jobs.find((j) => j.id === ds.job);
    if (!confirm(`Đăng "${job?.seo?.title ?? job?.script?.title ?? ""}" lên ${where} (${body.publishAt ? `hẹn công khai lúc ${new Date(body.publishAt).toLocaleString("vi-VN")}` : VID_PRIVACY[body.privacy] ?? body.privacy})?`)) return;
    if (await post(jobUrl("publish"), body)) toast("Đang tải lên…");
    return;
  }
  if (action === "vid-stats") (await post(jobUrl("stats"))) && toast("Đã cập nhật lượt xem.");
  if (action === "vid-retry") (await post(jobUrl("retry"))) && toast("Chạy lại: cảnh đã xong được giữ nguyên.");
  if (action === "vid-retry-from") (await post(jobUrl("retry"), { from: ds.from })) && toast(ds.from === "skip" ? "Bỏ qua bước lỗi, video đi tiếp." : "Đã chạy lại từ bước bạn chọn.");
  if (action === "vid-retry-scene") (await post(jobUrl("retry"), { scene: Number(ds.scene) })) && toast(`Chạy lại cảnh ${ds.scene}.`);
  if (action === "vid-pause") (await post(jobUrl("pause"))) && toast("Đã tạm dừng: bấm Tiếp tục để chạy tiếp từ bước này.");
  if (action === "vid-resume") (await post(jobUrl("resume"))) && toast("Đã xếp lại vào hàng đợi.");
  if (action === "vid-stop") confirm("Huỷ video này? Không chạy tiếp được nữa.") && (await post(jobUrl("stop")));
  if (action === "vid-remove") confirm("Xoá video này khỏi danh sách?") && (await post(jobUrl("remove")));
}

document.addEventListener("click", async (e) => {
  for (const m of document.querySelectorAll(".vid-menu[open]"))
    if (!m.contains(e.target) || e.target.closest(".vid-menu-list a, .vid-menu-list button")) m.open = false;
  const btn = e.target.closest("[data-action]");
  if (!btn || !btn.dataset.action.startsWith("vid-")) return;
  if (btn.dataset.action === "vid-voice-play") return playVoiceSample(btn);
  if (btn.dataset.action === "vid-own-pick") return ownRootOf(btn)?.querySelector("[data-own-file]")?.click();
  if (btn.dataset.action === "vid-own-remove") {
    const root = ownRootOf(btn);
    if (!root) return;
    const [gone] = ownState(root).rows.splice(Number(btn.dataset.i), 1);
    if (gone) URL.revokeObjectURL(gone.url);
    ownRender(root);
    return;
  }
  btn.disabled = true;
  try {
    await videoAction(btn.dataset.action, btn.dataset);
  } finally {
    btn.disabled = false;
  }
});
$("#theme-btn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));
document.addEventListener("input", (e) => {
  if (DRAFT_KEYS.includes(e.target.id)) {
    saveDrafts();
    if (e.target.id === "vid-topic") syncCreateFoot();
    if (e.target.id === "vid-sources" || e.target.id === "vid-notes") syncMoreBadge();
    return;
  }
  if (e.target.id === "vid-music-mood") syncMoreBadge();
  const note = e.target.dataset?.k?.match(/^note-(\d+)$/);
  if (note) {
    const box = e.target.closest(".vid-img")?.querySelector(`[data-k="redo-${note[1]}"]`);
    if (box && e.target.value.trim()) box.checked = true;
    syncRedoCount();
    return;
  }
  if (e.target.dataset?.k?.startsWith("sfb-")) return syncSceneNoteCount();
  if (e.target.id !== "vid-search") return;
  state.q = e.target.value.trim().toLowerCase();
  renderVideoSoon();
});
document.addEventListener("keydown", (e) => {
  const rv = $("#vid-review");
  const open = rv && !rv.hidden;
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.('[role="button"][data-action^="vid-"]') && e.target.tagName !== "BUTTON") {
    e.preventDefault();
    e.target.click();
    return;
  }
  if (e.key === "Escape") {
    const menus = document.querySelectorAll(".vid-menu[open]");
    if (menus.length) {
      for (const m of menus) m.open = false;
      return;
    }
    if (open) closeReview();
    else if (!$("#vid-create")?.hidden) closeCreate();
    else if (!$("#vid-detail")?.hidden) closeDetail();
    else if (!$("#vid-settings")?.hidden) videoAction("vid-settings-close", {});
    return;
  }
  if (e.key === "Tab") {
    const dt = $("#vid-detail");
    const cr = $("#vid-create");
    const top = open ? rv : cr && !cr.hidden ? cr : dt && !dt.hidden ? dt : null;
    if (top) trapTab(e, top);
    return;
  }
  if (!open) return;
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    const hasFeedback = [...rv.querySelectorAll('[data-k="fb"], [data-k^="sfb-"], [data-k^="note-"]')].some((el) => el.value.trim().length > 0);
    const inFeedback = Boolean(e.target.closest?.('textarea, [data-k="fb"], [data-k^="sfb-"], [data-k^="note-"]'));
    if (e.shiftKey) {
      rv.querySelector('.vid-rv-foot [data-act="approve"]')?.click();
      e.preventDefault();
    } else if (hasFeedback) {
      rv.querySelector('.vid-rv-foot [data-act="revise"], .vid-rv-foot [data-act="redo"]')?.click();
      e.preventDefault();
    } else if (!inFeedback) {
      rv.querySelector('.vid-rv-foot [data-act="approve"]')?.click();
      e.preventDefault();
    }
    return;
  }
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  const player = $("#vid-rv-player");
  if (typing || !player || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (e.key === " ") {
    player.paused ? player.play().catch(() => {}) : player.pause();
    e.preventDefault();
  } else if (key === "j" || key === "k") {
    // Jump to the previous / next scene start (deduplicated).
    const starts = [...new Set([...rv.querySelectorAll('[data-action="vid-seek"][data-scene-seek]')].map((b) => Number(b.dataset.t)).filter((t) => Number.isFinite(t)))].sort((a, b) => a - b);
    const t = player.currentTime;
    const to = key === "k" ? starts.find((x) => x > t + 0.3) : [...starts].reverse().find((x) => x < t - 0.8);
    if (to !== undefined) player.currentTime = to;
  }
});

loadVidPrefs();
loadVideo();
liveEvents("video", { video: (d) => ((state.video = d), renderVideo()) }, () => loadVideo());
