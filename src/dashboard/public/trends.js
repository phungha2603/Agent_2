/* "Xu hướng" page: the Trend Radar tool's topics, its feeds' health, and the buttons to collect now / stop / check. */
const PREFS_KEY = "trends-prefs-v1";
const PINS_KEY = "trends-pinned-v1";
const PAGE_SIZE = 40;
const MAX_PINS = 100;

const state = {
  data: null,
  category: "",
  trend: "",
  classified: "",
  fitOnly: false,
  hideSensitive: false,
  multiSource: false,
  pinnedOnly: false,
  sort: "score",
  q: "",
  limit: PAGE_SIZE,
  openTopics: new Set(),
  listSig: "",
  autoOpened: new Set(),
};

const CATEGORIES = {
  "thoi-su": "Thời sự",
  "kinh-te": "Kinh tế",
  "cong-nghe": "Công nghệ",
  "giai-tri": "Giải trí",
  "the-thao": "Thể thao",
  "doi-song": "Đời sống",
  "suc-khoe": "Sức khoẻ",
  "giao-duc-viec-lam": "Giáo dục & việc làm",
  "du-lich-am-thuc": "Du lịch & ẩm thực",
  xe: "Xe",
  khac: "Khác",
};
const STEP_LIST = [
  ["collect", "Thu tin"],
  ["cluster", "Gom chủ đề"],
  ["classify", "Gemini phân loại"],
  ["apply", "Ghép kết quả"],
];
const FIT = ["Không hợp 18–40", "Ít hợp 18–40", "Hợp 18–40", "Rất hợp 18–40"];
const TREND = { new: ["tr-new", "", "Mới"], up: ["tr-up", "up", "Tăng"], down: ["tr-down", "down", "Giảm"] };
const SORTS = { score: "Điểm độ nóng", recent: "Mới cập nhật", sources: "Nhiều nguồn nhất" };
const PART_LABELS = [["recency", "Độ mới"], ["breadth", "Độ rộng"], ["velocity", "Tăng tốc"], ["audience", "18–40"]];

const when = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "—");

// ---------- remembered choices ----------
function readJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function loadPrefs() {
  const p = readJson(PREFS_KEY, {});
  for (const k of ["fitOnly", "hideSensitive", "multiSource"]) if (typeof p[k] === "boolean") state[k] = p[k];
  if (p.sort in SORTS) state.sort = p.sort;
}
function savePrefs() {
  const { fitOnly, hideSensitive, multiSource, sort } = state;
  localStorage.setItem(PREFS_KEY, JSON.stringify({ fitOnly, hideSensitive, multiSource, sort }));
}
/** Pins keep a small copy of the topic: the page only receives the top 200, and a pinned idea must outlive its place in them. */
const pins = () => readJson(PINS_KEY, {});
function togglePin(id) {
  const all = pins();
  if (all[id]) delete all[id];
  else {
    const t = state.data?.topics.find((x) => x.id === id);
    if (!t) return;
    all[id] = { id, title: t.title, summary: t.summary, angles: t.angles, items: t.items.slice(0, 3).map((i) => ({ url: i.url, title: i.title, source: srcName(i) })), pinnedAt: Date.now() };
    const keep = Object.values(all).sort((a, b) => b.pinnedAt - a.pinnedAt).slice(0, MAX_PINS);
    for (const k of Object.keys(all)) if (!keep.some((p) => p.id === k)) delete all[k];
  }
  localStorage.setItem(PINS_KEY, JSON.stringify(all));
}

// ---------- data ----------
async function loadTrends() {
  const res = await fetch("/api/trends");
  state.data = await res.json();
  render();
}

const isDefault = () => !state.q.trim() && !state.category && !state.trend && !state.classified && !state.fitOnly && !state.hideSensitive && !state.multiSource && !state.pinnedOnly && state.sort === "score";

function pinnedTopics() {
  const live = new Map((state.data?.topics ?? []).map((t) => [t.id, t]));
  return Object.values(pins())
    .sort((a, b) => b.pinnedAt - a.pinnedAt)
    .map(
      (p) =>
        live.get(p.id) ?? {
          id: p.id, title: p.title, summary: p.summary, angles: p.angles, category: "khac", keywords: [], sources: [], trend: "flat", classified: false,
          audienceFit: null, audienceReason: "", sensitive: false, score: 0, firstSeenAt: "", lastSeenAt: "", stale: true,
          items: p.items.map((i) => ({ ...i, publishedAt: null })),
        },
    );
}

function visibleTopics() {
  const q = state.q.trim().toLowerCase();
  const list = (state.pinnedOnly ? pinnedTopics() : state.data?.topics ?? []).filter(
    (t) =>
      (!state.category || t.category === state.category) &&
      (!state.trend || t.trend === state.trend) &&
      (!state.classified || (state.classified === "yes") === t.classified) &&
      (!state.fitOnly || (t.audienceFit ?? 0) >= 2) &&
      (!state.multiSource || t.sources.length >= 2) &&
      (!state.hideSensitive || !t.sensitive) &&
      (!q || `${t.title} ${t.summary} ${t.keywords.join(" ")} ${t.angles.join(" ")} ${t.sources.join(" ")}`.toLowerCase().includes(q)),
  );
  if (state.pinnedOnly) return list;
  if (state.sort === "recent") list.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt) || b.score - a.score);
  else if (state.sort === "sources") list.sort((a, b) => b.sources.length - a.sources.length || b.score - a.score);
  else list.sort((a, b) => b.score - a.score);
  return list;
}

// ---------- frame and rendering ----------
/** The frame is drawn once so the search box keeps its text and focus; status, chips, list and tables redraw on every update. */
function render() {
  const el = $("#view-trends");
  const d = state.data;
  if (!d) {
    el.innerHTML = `<div class="view-intro">Chưa cấu hình. Thêm <code>TRENDRADAR_DIR=/đường/dẫn/tới/trend-radar</code> vào <code>.env</code> của dashboard rồi khởi động lại.</div>`;
    return;
  }
  if (!$("#tr-list")) {
    el.innerHTML = `
      <div id="tr-status" class="tr-status"></div>
      <div id="tr-notes"></div>
      <div id="tr-kpis" class="tr-kpis"></div>
      <div class="tr-filters">
        <div class="tr-filter-row">
          <input id="tr-search" class="tr-search" type="search" placeholder="Tìm chủ đề, từ khoá, nguồn…" aria-label="Tìm chủ đề" autocomplete="off" />
          <select id="tr-sort" class="tr-select" aria-label="Sắp xếp">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
          <select id="tr-trend" class="tr-select" aria-label="Lọc theo xu hướng"><option value="">Mọi xu hướng</option><option value="new">Mới</option><option value="up">Tăng</option><option value="flat">Ổn định</option><option value="down">Giảm</option></select>
          <select id="tr-classified" class="tr-select" aria-label="Lọc theo phân loại"><option value="">Mọi phân loại</option><option value="yes">Đã phân loại</option><option value="no">Chưa phân loại</option></select>
        </div>
        <div class="tr-filter-row">
          <div id="tr-cats" class="tr-chips" role="group" aria-label="Lọc theo lĩnh vực"></div>
          <div id="tr-flags" class="tr-chips" role="group" aria-label="Lọc khác"></div>
          <button id="tr-reset" class="btn btn-ghost tr-reset" data-action="tr-reset" aria-label="Đặt lại bộ lọc" hidden>${ico("x")}Đặt lại</button>
        </div>
      </div>
      <p id="tr-count" class="muted small tr-count" aria-live="polite"></p>
      <ol id="tr-list" class="tr-list"></ol>
      <div id="tr-more" class="tr-more"></div>
      <details id="tr-report-box" class="tr-box"><summary id="tr-report-sum"></summary><div id="tr-report"></div></details>
      <details id="tr-feeds-box" class="tr-box"><summary id="tr-feeds-sum"></summary><div id="tr-feeds"></div></details>
      <details class="tr-box"><summary>Các lượt thu gần đây</summary><div id="tr-runs"></div></details>`;
    bindFrame();
  }
  renderStatus();
  renderKpis();
  renderControls();
  const sig = `${d.generatedAt}|${d.topics.length}`;
  if (sig !== state.listSig) {
    state.listSig = sig;
    renderList();
  }
  renderReport();
  renderFeeds();
  renderRuns();
}

function bindFrame() {
  // Vietnamese input methods compose a letter over several key presses: searching mid-composition would drop the accent.
  let composing = false;
  const search = $("#tr-search");
  const apply = debounce(() => {
    state.q = search.value;
    state.limit = PAGE_SIZE;
    renderControls();
    renderList();
  }, 180);
  search.addEventListener("compositionstart", () => (composing = true));
  search.addEventListener("compositionend", () => ((composing = false), apply()));
  search.addEventListener("input", (e) => {
    if (!composing && !e.isComposing) apply();
  });
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && search.value) {
      search.value = "";
      state.q = "";
      state.limit = PAGE_SIZE;
      renderControls();
      renderList();
    }
  });
  for (const [id, key] of [["tr-sort", "sort"], ["tr-trend", "trend"], ["tr-classified", "classified"]]) {
    $(`#${id}`).addEventListener("change", (e) => setFilter(key, e.target.value));
  }
  // `toggle` does not bubble: capture it to remember which cards the reader opened, so a live update does not close them.
  $("#tr-list").addEventListener(
    "toggle",
    (e) => {
      const id = e.target.dataset?.id;
      if (!id) return;
      if (e.target.open) state.openTopics.add(id);
      else state.openTopics.delete(id);
    },
    true,
  );
  for (const box of $$("details.tr-box")) {
    box.addEventListener("toggle", () => {
      // An automatic opening is not the reader's choice: only a click that follows it counts.
      if (box.dataset.auto) return void delete box.dataset.auto;
      state.autoOpened.add(box.id);
    });
  }
}

function setFilter(key, value) {
  state[key] = value;
  state.limit = PAGE_SIZE;
  if (["sort", "fitOnly", "hideSensitive", "multiSource"].includes(key)) savePrefs();
  renderControls();
  renderList();
}

/** Opens a box once when something in it needs a look, unless the reader already opened or closed it. */
function autoOpen(box, needed) {
  if (!needed || box.open || state.autoOpened.has(box.id)) return;
  state.autoOpened.add(box.id);
  box.dataset.auto = "1";
  box.open = true;
}

function stepList(run) {
  const at = STEP_LIST.findIndex(([k]) => k === run.step);
  return `<ol class="tr-stepper" aria-label="Các bước của lượt thu">${STEP_LIST.map(([k, label], i) => {
    const cls = i < at ? "is-done" : i === at ? "is-active" : "";
    const extra = k === "classify" && run.classify ? ` <b>${run.classify.answered}/${run.classify.batches}</b>` : "";
    return `<li class="${cls}"${i === at ? ' aria-current="step"' : ""}>${i < at ? ico("check") : ""}${i + 1}. ${esc(label)}${extra}</li>`;
  }).join("")}</ol>`;
}

let ticker = null;
function tickElapsed() {
  const run = state.data?.current;
  const el = $("#tr-elapsed");
  if (!run || !el) {
    clearInterval(ticker);
    ticker = null;
    return;
  }
  el.textContent = elapsed(run.startedAt);
}

function renderStatus() {
  const d = state.data;
  const run = d.current;
  const last = d.runs[0];
  $("#tr-status").innerHTML = run
    ? `<span class="qstate q-running">Đang thu</span>
       ${stepList(run)}
       <span class="tr-stat">Đã chạy <b id="tr-elapsed">${esc(elapsed(run.startedAt))}</b></span>
       <div class="tr-actions-bar"><button class="btn btn-ghost btn-danger-ghost" data-action="tr-stop">${ico("stop")}Dừng</button></div>`
    : `<span class="tr-stat">Dữ liệu lúc <b>${esc(when(d.generatedAt))}</b></span>
       <span class="tr-stat">${d.slots.length ? `Lần thu tới <b>${esc(when(d.nextRunAt))}</b> · mốc ${esc(d.slots.join(", "))}` : "Hẹn giờ đang tắt"}</span>
       <span class="tr-stat">Phân loại: <code>${esc(d.model)}</code>${d.gemini ? "" : " (chưa cấu hình)"}</span>
       <div class="tr-actions-bar">
         <button class="btn btn-ghost" data-action="tr-check">${ico("check")}Kiểm tra cấu hình</button>
         <button class="btn btn-primary" data-action="tr-run">${ico("refresh")}Thu ngay</button>
       </div>`;
  if (run && !ticker) ticker = setInterval(tickElapsed, 1000);
  const notes = [];
  if (d.check && !d.check.ok) notes.push(`Công cụ chưa sẵn sàng: ${d.check.problems.join("; ") || "lệnh check lỗi"}`);
  if (!run && last && last.ok === false && !last.userStopped) notes.push(`Lượt thu lúc ${when(last.startedAt)} lỗi: ${last.error ?? ""}`);
  if (!run && last?.classify?.error) notes.push(`Gemini chưa phân loại xong (${last.classify.answered}/${last.classify.batches} lô): ${last.classify.error} Các chủ đề còn lại sẽ được phân loại ở lượt thu sau.`);
  $("#tr-notes").innerHTML = notes.map((n) => `<div class="feedback-box is-error">${ico("alert")}${esc(n)}</div>`).join("");
}

function renderKpis() {
  const d = state.data;
  const all = d.topics;
  const multi = all.filter((t) => t.sources.length >= 2).length;
  const fresh = all.filter((t) => t.trend === "new").length;
  const up = all.filter((t) => t.trend === "up").length;
  const done = all.filter((t) => t.classified).length;
  const pct = all.length ? Math.round((done / all.length) * 100) : 0;
  const bad = d.feeds.filter((f) => !f.ok).length;
  const kpi = (cls, label, value, sub, attr = "") => {
    const tag = attr ? "button" : "div";
    return `<${tag} class="tr-kpi${cls ? ` ${cls}` : ""}" ${attr}><span class="tr-kpi-label">${label}</span><span class="tr-kpi-value">${value}</span><span class="tr-kpi-sub">${sub}</span></${tag}>`;
  };
  $("#tr-kpis").innerHTML =
    kpi("", "Chủ đề trên tab", all.length, `${multi} chủ đề từ 2 nguồn trở lên`) +
    kpi("", "Mới / đang tăng", `${fresh} / ${up}`, "bấm để lọc chủ đề mới", 'data-action="tr-kpi" data-kpi="new" type="button"') +
    kpi(all.length && pct < 50 ? "is-warn" : "", "Đã phân loại", `${pct}%`, `${done}/${all.length} chủ đề`) +
    kpi(bad ? "is-bad" : "", "Nguồn tin", `${d.feeds.length - bad}/${d.feeds.length}`, bad ? `${bad} nguồn lỗi, bấm để xem` : "chạy tốt", 'data-action="tr-kpi" data-kpi="feeds" type="button"');
}

/** Chips, selects and the reset button follow the state; the search box is left alone so it keeps its text. */
function renderControls() {
  const all = state.data.topics;
  const counts = {};
  for (const t of all) counts[t.category] = (counts[t.category] ?? 0) + 1;
  const chip = (attr, on, label) => `<button class="tr-chip${on ? " on" : ""}" ${attr} aria-pressed="${on}">${esc(label)}</button>`;
  $("#tr-cats").innerHTML =
    chip('data-cat=""', !state.category, `Tất cả ${all.length}`) +
    Object.keys(CATEGORIES)
      .filter((c) => counts[c])
      .map((c) => chip(`data-cat="${c}"`, state.category === c, `${CATEGORIES[c]} ${counts[c]}`))
      .join("");
  const sensitive = all.filter((t) => t.sensitive).length;
  const pinned = Object.keys(pins()).length;
  $("#tr-flags").innerHTML =
    chip('data-flag="fitOnly"', state.fitOnly, "Hợp 18–40") +
    chip('data-flag="multiSource"', state.multiSource, "Đa nguồn (≥2)") +
    chip('data-flag="hideSensitive"', state.hideSensitive, `Ẩn nhạy cảm${sensitive ? ` (${sensitive})` : ""}`) +
    chip('data-flag="pinnedOnly"', state.pinnedOnly, `Đã ghim (${pinned})`);
  $("#tr-sort").value = state.sort;
  $("#tr-trend").value = state.trend;
  $("#tr-classified").value = state.classified;
  $("#tr-reset").hidden = isDefault();
}

function scoreTitle(t) {
  const p = t.scoreParts;
  if (!p) return "Điểm độ nóng (0–100)";
  const parts = PART_LABELS.map(([k, label]) => `${label}: ${p[k].toFixed(1)}`).join(" · ");
  return `${parts} · Hệ số: ×${p.penalty}${p.penalty < 1 ? " (1 nguồn)" : ""}`;
}

function topicCard(t, pinnedIds) {
  const tr = TREND[t.trend];
  const tags = [
    tr ? `<span class="tr-tag ${tr[0]}">${tr[1] ? ico(tr[1]) : ""}${tr[2]}</span>` : "",
    `<span class="tr-tag">${esc(CATEGORIES[t.category] ?? t.category)}</span>`,
    t.stale ? `<span class="tr-tag">Không còn trong top 200</span>` : `<span class="tr-tag">${t.sources.length} nguồn</span>`,
    t.classified && t.audienceFit !== null ? `<span class="tr-tag${t.audienceFit >= 2 ? " tr-fit" : ""}">${FIT[Math.round(t.audienceFit)]}</span>` : t.stale ? "" : `<span class="tr-tag">Chưa phân loại</span>`,
    t.sensitive ? `<span class="tr-tag tr-sensitive">${ico("alert")}Nhạy cảm</span>` : "",
  ].join("");
  const pinned = pinnedIds.has(t.id);
  const parts = t.scoreParts
    ? `<div class="tr-breakdown">Điểm ${Math.round(t.score)} = ${esc(scoreTitle(t))}</div>`
    : "";
  const kws = t.keywords.length ? `<div class="tr-kws">${t.keywords.slice(0, 5).map((k) => `<button class="tr-kw" data-action="tr-kw" data-kw="${esc(k)}" aria-label="Lọc theo từ khoá ${esc(k)}">${esc(k)}</button>`).join("")}</div>` : "";
  const reason = t.audienceReason ? `<div class="tr-breakdown">Lý do 18–40: ${esc(t.audienceReason)}</div>` : "";
  const sum = t.stale ? `${t.items.length} tin đã lưu` : `${t.items.length} tin · ${esc(t.sources.join(", "))} · cập nhật ${esc(when(t.lastSeenAt))} · thấy lần đầu ${esc(when(t.firstSeenAt))}`;
  return `<li class="tr-topic${t.sensitive ? " is-sensitive" : ""}${t.stale ? " is-stale" : ""}">
    <div class="tr-score" title="${esc(scoreTitle(t))}">${t.stale ? "—" : Math.round(t.score)}</div>
    <div class="tr-body">
      <div class="tr-head">
        <h3 class="tr-title">${esc(t.title)}</h3>
        <div class="tr-actions">
          <button class="tr-icon-btn" data-action="tr-copy" data-id="${esc(t.id)}" title="Sao chép ý tưởng" aria-label="Sao chép ý tưởng">${ico("copy")}</button>
          <button class="tr-icon-btn" data-action="tr-video" data-id="${esc(t.id)}" title="Làm Auto Video từ chủ đề này (phim phong cách, có sẵn nguồn tin để trích dẫn)" aria-label="Làm Auto Video từ chủ đề này">${ico("play")}</button>
          <button class="tr-icon-btn" data-action="tr-pin" data-id="${esc(t.id)}" title="${pinned ? "Bỏ ghim" : "Ghim chủ đề"}" aria-label="${pinned ? "Bỏ ghim chủ đề" : "Ghim chủ đề"}" aria-pressed="${pinned}">${ico("star")}</button>
        </div>
      </div>
      <div class="tr-tags">${tags}</div>
      ${t.summary ? `<p class="tr-summary">${esc(t.summary)}</p>` : ""}
      ${t.angles.length ? `<ul class="tr-angles">${t.angles.map((a, i) => `<li>${esc(a)}<button class="tr-icon-btn" data-action="tr-copy-angle" data-id="${esc(t.id)}" data-i="${i}" title="Sao chép góc khai thác này" aria-label="Sao chép góc khai thác này">${ico("copy")}</button></li>`).join("")}</ul>` : ""}
      <details class="tr-items" data-id="${esc(t.id)}"${state.openTopics.has(t.id) ? " open" : ""}><summary>${sum}</summary>
        <div class="tr-items-body">
          ${parts}${reason}${kws}
          <ul class="tr-links">${t.items.map((i) => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a> <span class="muted small">${esc(srcName(i))}${i.publishedAt ? ` · ${esc(when(i.publishedAt))}` : ""}</span></li>`).join("")}</ul>
        </div>
      </details>
    </div>
  </li>`;
}

function renderList() {
  const topics = visibleTopics();
  const all = state.data.topics;
  const pending = all.filter((t) => !t.classified).length;
  const hidden = state.hideSensitive ? all.filter((t) => t.sensitive).length : 0;
  $("#tr-count").textContent = all.length
    ? `${topics.length} / ${state.pinnedOnly ? Object.keys(pins()).length : all.length} chủ đề${pending ? ` · ${pending} chủ đề chưa được Gemini phân loại` : ""}${hidden ? ` · ${hidden} tin nhạy cảm đang ẩn` : ""}`
    : "Chưa có chủ đề nào. Bấm Thu ngay để chạy lượt đầu tiên.";
  const shown = topics.slice(0, state.limit);
  const pinnedIds = new Set(Object.keys(pins()));
  $("#tr-list").innerHTML = shown.map((t) => topicCard(t, pinnedIds)).join("");
  $("#tr-more").innerHTML =
    topics.length > shown.length
      ? `<span class="muted small">Đang hiện ${shown.length} / ${topics.length} chủ đề</span>
         <button class="btn btn-ghost" data-action="tr-more">Xem thêm ${Math.min(PAGE_SIZE, topics.length - shown.length)}</button>
         <button class="btn btn-ghost" data-action="tr-all">Hiện tất cả</button>`
      : "";
}

function reportTime(slots) {
  const last = slots[slots.length - 1];
  if (!last) return "—";
  const [h, m] = last.split(":").map(Number);
  const t = Math.min(h * 60 + m + 30, 1439);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function renderReport() {
  const r = state.data.report;
  const warns = r?.warnings ?? [];
  $("#tr-report-sum").innerHTML = `Số đo theo ngày${warns.length ? ` · <span class="tr-bad">${warns.length} cảnh báo</span>` : ""}`;
  autoOpen($("#tr-report-box"), warns.length > 0);
  if (!r || !r.days.length) return void ($("#tr-report").innerHTML = `<div class="muted">Chưa có số đo.</div>`);
  const pct = (n) => `${Math.round(n * 100)}%`;
  const rows = [...r.days].reverse().map((d) => {
    const [, m, day] = d.date.split("-");
    const share = d.classifiedShare !== null ? pct(d.classifiedShare) : d.topics !== null ? `<span title="Lượt chạy trước khi bật ghi nhận tỉ lệ phân loại">—</span>` : "—";
    return `<tr><td>${day}/${m}</td>
      <td class="num">${d.runs}${d.failedRuns ? ` <span class="tr-bad">(${d.failedRuns} lỗi)</span>` : ""}</td>
      <td class="num">${d.expected === null ? "—" : d.missed ? `<span class="tr-bad">${d.missed}</span> / ${d.expected}` : `0 / ${d.expected}`}</td>
      <td class="num">${d.topics ?? "—"}${d.newTopics ? ` <span class="muted small">(${d.newTopics} mới)</span>` : ""}</td>
      <td class="num">${share}</td>
      <td class="num">${d.agyAnswered}/${d.agyAsked}</td>
      <td class="num">${d.feedChecks ? `${d.feedFailures}/${d.feedChecks} (${pct(d.feedFailures / d.feedChecks)})` : "—"}</td></tr>`;
  });
  $("#tr-report").innerHTML =
    warns.map((w) => `<div class="feedback-box is-error">${ico("alert")}${esc(w)}</div>`).join("") +
    `<table class="tr-table"><thead><tr><th>Ngày</th><th class="num">Lượt thu</th><th class="num">Mốc lỡ</th><th class="num">Chủ đề</th><th class="num">Đã phân loại</th><th class="num">Lô Gemini (agy)</th><th class="num">Nguồn lỗi</th></tr></thead><tbody>${rows.join("")}</tbody></table>
     <p class="muted small">Tin tóm tắt này cũng gửi Telegram 30 phút sau mốc cuối ngày (${esc(reportTime(r.slots))}) khi hẹn giờ đang bật và dashboard đang mở. Chạy <code>npm run trends:report</code> để xem trong terminal.</p>`;
}

function renderFeeds() {
  // Failing sources first: with 26 feeds the one that broke should not hide in the middle of the table.
  const feeds = [...state.data.feeds].sort((a, b) => Number(a.ok) - Number(b.ok) || a.feedId.localeCompare(b.feedId));
  const bad = feeds.filter((f) => !f.ok).length;
  $("#tr-feeds-sum").innerHTML = `Tình trạng nguồn: ${feeds.length - bad}/${feeds.length} nguồn chạy tốt${bad ? ` · <span class="tr-bad">${bad} nguồn lỗi</span>` : ""}`;
  autoOpen($("#tr-feeds-box"), bad > 0);
  $("#tr-feeds").innerHTML = feeds.length
    ? `<table class="tr-table"><thead><tr><th>Nguồn</th><th>Kết quả</th><th class="num">Số tin</th><th>Lỗi</th></tr></thead><tbody>${feeds
        .map((f) => `<tr><td><code>${esc(f.feedId)}</code></td><td><span class="qstate ${f.ok ? "q-done" : "q-error"}">${f.ok ? "Tốt" : "Lỗi"}</span></td><td class="num">${f.itemCount}</td><td class="small">${esc(f.error ?? "")}</td></tr>`)
        .join("")}</tbody></table>`
    : `<div class="muted">Chưa có lượt thu nào.</div>`;
}

function renderRuns() {
  const runs = state.data.runs;
  const result = (r) =>
    r.userStopped
      ? `<span class="qstate">Đã dừng</span>`
      : `<span class="qstate ${r.ok ? "q-done" : "q-error"}">${r.ok ? "Xong" : "Lỗi"}</span>${r.error ? `<div class="muted small">${esc(r.error)}</div>` : ""}`;
  $("#tr-runs").innerHTML = runs.length
    ? `<table class="tr-table"><thead><tr><th>Bắt đầu</th><th>Kiểu</th><th>Kết quả</th><th class="num">Thời lượng</th><th class="num">Chủ đề</th><th class="num">Nguồn</th><th class="num">Gemini</th></tr></thead><tbody>${runs
        .map(
          (r) => `<tr><td class="small">${esc(when(r.startedAt))}</td><td>${r.trigger === "timer" ? "Hẹn giờ" : "Bấm tay"}</td>
            <td>${result(r)}</td>
            <td class="num">${r.endedAt ? esc(fmtDur(Date.parse(r.endedAt) - Date.parse(r.startedAt))) : "—"}</td>
            <td class="num">${r.topics ?? "—"}${r.newTopics ? ` <span class="muted small">(${r.newTopics} mới)</span>` : ""}</td>
            <td class="num">${r.feedsTotal ? `${r.feedsOk}/${r.feedsTotal}` : "—"}</td>
            <td class="num small">${r.classify ? `${r.classify.answered}/${r.classify.batches} lô` : "—"}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<div class="muted">Chưa có lượt nào.</div>`;
}

// ---------- copying ----------
function ideaText(t) {
  const links = t.items.slice(0, 5).map((i) => i.url).join(", ");
  return [`Chủ đề: ${t.title}`, t.summary && `Tóm tắt: ${t.summary}`, t.angles.length && `Góc khai thác:\n${t.angles.map((a) => `- ${a}`).join("\n")}`, links && `Nguồn: ${links}`].filter(Boolean).join("\n");
}
/** The topic's own news as the "tài liệu tham khảo" of an Auto Video, so the script can cite them. */
/** The newspaper's name when the tool knows it (Google News items), else the feed's source. */
function srcName(i) {
  return i.publisher || i.source;
}
function videoSources(t) {
  const lines = t.items.slice(0, 12).map((i) => `- [${srcName(i)}] ${i.title} — ${i.url}`);
  return [`Chủ đề đang nóng: ${t.title}`, t.summary && `Tóm tắt: ${t.summary}`, t.angles.length && `Góc khai thác:\n${t.angles.map((x) => `- ${x}`).join("\n")}`, `Tin gốc (khi dùng thông tin từ tin nào thì nêu nguồn của tin đó):\n${lines.join("\n")}`].filter(Boolean).join("\n\n").slice(0, 8000);
}
async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Plain http (opened over the network) has no clipboard API.
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (!ok) return toast("Không sao chép được: trình duyệt chặn clipboard.");
  }
  toast(done);
}
const findTopic = (id) => state.data.topics.find((t) => t.id === id) ?? pinnedTopics().find((t) => t.id === id);

// ---------- clicks ----------
document.addEventListener("click", async (e) => {
  const chip = e.target.closest("[data-cat], [data-flag]");
  if (chip) {
    if (chip.dataset.flag) setFilter(chip.dataset.flag, !state[chip.dataset.flag]);
    else setFilter("category", chip.dataset.cat);
    return;
  }
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (action === "tr-run") {
    btn.disabled = true;
    if (await post("/api/trends/run")) toast("Đã bắt đầu thu tin: mất vài phút, trang tự cập nhật.");
    else btn.disabled = false;
  } else if (action === "tr-stop") {
    btn.disabled = true;
    if (await post("/api/trends/stop")) toast("Đang dừng lượt thu.");
    else btn.disabled = false;
  } else if (action === "tr-check") {
    btn.disabled = true;
    const res = await post("/api/trends/check");
    btn.disabled = false;
    if (res?.check) toast(res.check.ok ? "Công cụ sẵn sàng: cấu hình đọc được." : `Công cụ chưa sẵn sàng: ${res.check.problems.join("; ")}`);
  } else if (action === "tr-reset") {
    Object.assign(state, { category: "", trend: "", classified: "", fitOnly: false, hideSensitive: false, multiSource: false, pinnedOnly: false, sort: "score", q: "", limit: PAGE_SIZE });
    $("#tr-search").value = "";
    savePrefs();
    renderControls();
    renderList();
  } else if (action === "tr-more" || action === "tr-all") {
    state.limit = action === "tr-all" ? Infinity : state.limit + PAGE_SIZE;
    renderList();
  } else if (action === "tr-kpi") {
    if (btn.dataset.kpi === "new") setFilter("trend", state.trend === "new" ? "" : "new");
    else {
      const box = $("#tr-feeds-box");
      state.autoOpened.add(box.id);
      box.open = true;
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } else if (action === "tr-kw") {
    $("#tr-search").value = btn.dataset.kw;
    state.q = btn.dataset.kw;
    state.limit = PAGE_SIZE;
    renderControls();
    renderList();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else if (action === "tr-copy") {
    const t = findTopic(id);
    if (t) copyText(ideaText(t), "Đã sao chép ý tưởng chủ đề.");
  } else if (action === "tr-copy-angle") {
    const t = findTopic(id);
    const angle = t?.angles[Number(btn.dataset.i)];
    if (angle) copyText(`${t.title}\n${angle}`, "Đã sao chép góc khai thác.");
  } else if (action === "tr-video") {
    const t = findTopic(id);
    if (!t) return;
    try {
      localStorage.setItem("vid-from-trend", JSON.stringify({ topic: t.title, sources: videoSources(t), at: Date.now() }));
    } catch {
      return toast("Trình duyệt không cho lưu tạm: không chuyển được sang Auto Video.");
    }
    location.href = "/video";
  } else if (action === "tr-pin") {
    togglePin(id);
    renderControls();
    renderList();
  }
});
$("#theme-btn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));

loadPrefs();
liveEvents("trends", { trends: (d) => ((state.data = d), render()) }, () => loadTrends());
