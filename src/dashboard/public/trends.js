/* "Xu hướng" page: the Trend Radar tool's topics, its feeds' health and a button to collect now. */
const state = { data: null, category: "", fitOnly: false, hideSensitive: false, q: "" };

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
const STEPS = { collect: "đang thu tin từ các nguồn", cluster: "đang gom chủ đề và chấm điểm", classify: "Gemini đang phân loại", apply: "đang ghép kết quả phân loại" };
const FIT = ["Không hợp 18–40", "Ít hợp 18–40", "Hợp 18–40", "Rất hợp 18–40"];
const TREND = { new: ["tr-new", "", "Mới"], up: ["tr-up", "up", "Tăng"], down: ["tr-down", "down", "Giảm"] };

const when = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "—");

async function loadTrends() {
  const res = await fetch("/api/trends");
  state.data = await res.json();
  render();
}

function visibleTopics() {
  const q = state.q.trim().toLowerCase();
  return (state.data?.topics ?? []).filter(
    (t) =>
      (!state.category || t.category === state.category) &&
      (!state.fitOnly || (t.audienceFit ?? 0) >= 2) &&
      (!state.hideSensitive || !t.sensitive) &&
      (!q || `${t.title} ${t.summary} ${t.keywords.join(" ")}`.toLowerCase().includes(q)),
  );
}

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
      <div class="gh-filters">
        <input id="tr-search" class="gh-search" type="search" placeholder="Tìm chủ đề, từ khoá…" aria-label="Tìm chủ đề" />
        <div id="tr-cats" class="gh-chips" role="group" aria-label="Lọc theo lĩnh vực"></div>
        <div id="tr-flags" class="gh-chips" role="group" aria-label="Lọc khác"></div>
      </div>
      <p id="tr-count" class="muted small"></p>
      <ol id="tr-list" class="tr-list"></ol>
      <details class="tr-box"><summary id="tr-report-sum"></summary><div id="tr-report"></div></details>
      <details class="tr-box"><summary id="tr-feeds-sum"></summary><div id="tr-feeds"></div></details>
      <details class="tr-box"><summary>Các lượt thu gần đây</summary><div id="tr-runs"></div></details>`;
    $("#tr-search").addEventListener("input", (e) => {
      state.q = e.target.value;
      renderList();
    });
  }
  renderStatus();
  renderChips();
  renderList();
  renderReport();
  renderFeeds();
  renderRuns();
}

function renderStatus() {
  const d = state.data;
  const run = d.current;
  const last = d.runs[0];
  $("#tr-status").innerHTML = `
    ${run ? `<span class="qstate q-running">Đang thu</span><span class="tr-stat">${esc(STEPS[run.step] ?? "đang khởi động")}${run.classify ? ` <b>${run.classify.answered}/${run.classify.batches}</b> lô` : ""}</span>` : ""}
    <span class="tr-stat">Dữ liệu lúc <b>${esc(when(d.generatedAt))}</b></span>
    <span class="tr-stat">${d.slots.length ? `Lần thu tới <b>${esc(when(d.nextRunAt))}</b> · mốc ${esc(d.slots.join(", "))}` : "Hẹn giờ đang tắt"}</span>
    <span class="tr-stat">Phân loại: <code>${esc(d.model)}</code>${d.gemini ? "" : " (chưa cấu hình)"}</span>
    <button class="btn btn-primary" data-action="tr-run"${run ? " disabled" : ""}>${ico("refresh")}Thu ngay</button>`;
  const notes = [];
  if (d.check && !d.check.ok) notes.push(`Công cụ chưa sẵn sàng: ${d.check.problems.join("; ") || "lệnh check lỗi"}`);
  if (!run && last && last.ok === false) notes.push(`Lượt thu lúc ${when(last.startedAt)} lỗi: ${last.error ?? ""}`);
  if (!run && last?.classify?.error) notes.push(`Gemini chưa phân loại xong (${last.classify.answered}/${last.classify.batches} lô): ${last.classify.error} Các chủ đề còn lại sẽ được phân loại ở lượt thu sau.`);
  $("#tr-notes").innerHTML = notes.map((n) => `<div class="feedback-box is-error">${ico("alert")}${esc(n)}</div>`).join("");
}

function renderChips() {
  const counts = {};
  for (const t of state.data.topics) counts[t.category] = (counts[t.category] ?? 0) + 1;
  const chip = (attr, on, label) => `<button class="gh-chip${on ? " on" : ""}" ${attr} aria-pressed="${on}">${esc(label)}</button>`;
  $("#tr-cats").innerHTML =
    chip('data-cat=""', !state.category, `Tất cả ${state.data.topics.length}`) +
    Object.keys(CATEGORIES)
      .filter((c) => counts[c])
      .map((c) => chip(`data-cat="${c}"`, state.category === c, `${CATEGORIES[c]} ${counts[c]}`))
      .join("");
  $("#tr-flags").innerHTML = chip('data-flag="fitOnly"', state.fitOnly, "Chỉ chủ đề hợp 18–40") + chip('data-flag="hideSensitive"', state.hideSensitive, "Ẩn tin nhạy cảm");
}

function renderList() {
  const topics = visibleTopics();
  const all = state.data.topics;
  const pending = all.filter((t) => !t.classified).length;
  $("#tr-count").textContent = all.length
    ? `${topics.length} / ${all.length} chủ đề${pending ? ` · ${pending} chủ đề chưa được Gemini phân loại` : ""}`
    : "Chưa có chủ đề nào. Bấm Thu ngay để chạy lượt đầu tiên.";
  $("#tr-list").innerHTML = topics
    .map((t) => {
      const tr = TREND[t.trend];
      const tags = [
        tr ? `<span class="tr-tag ${tr[0]}">${tr[1] ? ico(tr[1]) : ""}${tr[2]}</span>` : "",
        `<span class="tr-tag">${esc(CATEGORIES[t.category] ?? t.category)}</span>`,
        `<span class="tr-tag">${t.sources.length} nguồn</span>`,
        t.classified && t.audienceFit !== null ? `<span class="tr-tag${t.audienceFit >= 2 ? " tr-fit" : ""}" title="${esc(t.audienceReason)}">${FIT[Math.round(t.audienceFit)]}</span>` : `<span class="tr-tag">Chưa phân loại</span>`,
        t.sensitive ? `<span class="tr-tag tr-sensitive">${ico("alert")}Nhạy cảm</span>` : "",
      ].join("");
      return `<li class="tr-topic">
        <div class="tr-score" title="Điểm độ nóng (0–100)">${Math.round(t.score)}</div>
        <div class="tr-body">
          <h3 class="tr-title">${esc(t.title)}</h3>
          <div class="tr-tags">${tags}</div>
          ${t.summary ? `<p class="tr-summary">${esc(t.summary)}</p>` : ""}
          ${t.angles.length ? `<ul class="tr-angles">${t.angles.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
          <details class="tr-items"><summary>${t.items.length} tin · ${esc(t.sources.join(", "))} · thấy lần đầu ${esc(when(t.firstSeenAt))}</summary>
            <ul>${t.items.map((i) => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a> <span class="muted small">${esc(i.source)}${i.publishedAt ? ` · ${esc(when(i.publishedAt))}` : ""}</span></li>`).join("")}</ul>
          </details>
        </div>
      </li>`;
    })
    .join("");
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
  if (!r || !r.days.length) return void ($("#tr-report").innerHTML = `<div class="muted">Chưa có số đo.</div>`);
  const pct = (n) => `${Math.round(n * 100)}%`;
  const rows = [...r.days].reverse().map((d) => {
    const [, m, day] = d.date.split("-");
    return `<tr><td>${day}/${m}</td>
      <td>${d.runs}${d.failedRuns ? ` <span class="tr-bad">(${d.failedRuns} lỗi)</span>` : ""}</td>
      <td>${d.expected === null ? "—" : d.missed ? `<span class="tr-bad">${d.missed}</span> / ${d.expected}` : `0 / ${d.expected}`}</td>
      <td>${d.topics ?? "—"}${d.newTopics ? ` <span class="muted small">(${d.newTopics} mới)</span>` : ""}</td>
      <td>${d.classifiedShare === null ? "—" : pct(d.classifiedShare)}</td>
      <td>${d.agyAnswered}/${d.agyAsked}</td>
      <td>${d.feedChecks ? `${d.feedFailures}/${d.feedChecks} (${pct(d.feedFailures / d.feedChecks)})` : "—"}</td></tr>`;
  });
  $("#tr-report").innerHTML =
    warns.map((w) => `<div class="feedback-box is-error">${ico("alert")}${esc(w)}</div>`).join("") +
    `<table class="seo-table"><thead><tr><th>Ngày</th><th>Lượt thu</th><th>Mốc lỡ</th><th>Chủ đề</th><th>Đã phân loại</th><th>Lô Gemini (agy)</th><th>Nguồn lỗi</th></tr></thead><tbody>${rows.join("")}</tbody></table>
     <p class="muted small">Tin tóm tắt này cũng gửi Telegram 30 phút sau mốc cuối ngày (${esc(reportTime(r.slots))}) khi hẹn giờ đang bật và dashboard đang mở. Chạy <code>npm run trends:report</code> để xem trong terminal.</p>`;
}

function renderFeeds() {
  const feeds = state.data.feeds;
  const bad = feeds.filter((f) => !f.ok).length;
  $("#tr-feeds-sum").innerHTML = `Tình trạng nguồn: ${feeds.length - bad}/${feeds.length} nguồn chạy tốt${bad ? ` · <span class="tr-bad">${bad} nguồn lỗi</span>` : ""}`;
  $("#tr-feeds").innerHTML = feeds.length
    ? `<table class="seo-table"><thead><tr><th>Nguồn</th><th>Kết quả</th><th>Số tin</th><th>Lỗi</th></tr></thead><tbody>${feeds
        .map((f) => `<tr><td><code>${esc(f.feedId)}</code></td><td><span class="qstate ${f.ok ? "q-done" : "q-error"}">${f.ok ? "Tốt" : "Lỗi"}</span></td><td>${f.itemCount}</td><td class="small">${esc(f.error ?? "")}</td></tr>`)
        .join("")}</tbody></table>`
    : `<div class="muted">Chưa có lượt thu nào.</div>`;
}

function renderRuns() {
  const runs = state.data.runs;
  $("#tr-runs").innerHTML = runs.length
    ? `<table class="seo-table"><thead><tr><th>Bắt đầu</th><th>Kiểu</th><th>Kết quả</th><th>Chủ đề</th><th>Gemini</th></tr></thead><tbody>${runs
        .map(
          (r) => `<tr><td class="small">${esc(when(r.startedAt))}</td><td>${r.trigger === "timer" ? "Hẹn giờ" : "Bấm tay"}</td>
            <td><span class="qstate ${r.ok ? "q-done" : "q-error"}">${r.ok ? "Xong" : "Lỗi"}</span>${r.error ? `<div class="muted small">${esc(r.error)}</div>` : ""}</td>
            <td>${r.topics ?? "—"}${r.newTopics ? ` <span class="muted small">(${r.newTopics} mới)</span>` : ""}</td>
            <td class="small">${r.classify ? `${r.classify.answered}/${r.classify.batches} lô` : "—"}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<div class="muted">Chưa có lượt nào.</div>`;
}

document.addEventListener("click", async (e) => {
  const chip = e.target.closest("[data-cat], [data-flag]");
  if (chip) {
    if (chip.dataset.flag) state[chip.dataset.flag] = !state[chip.dataset.flag];
    else state.category = chip.dataset.cat;
    renderChips();
    renderList();
    return;
  }
  const btn = e.target.closest('[data-action="tr-run"]');
  if (!btn) return;
  btn.disabled = true;
  if (await post("/api/trends/run")) toast("Đã bắt đầu thu tin: mất vài phút, trang tự cập nhật.");
  else btn.disabled = false;
});
$("#theme-btn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));

liveEvents("trends", { trends: (d) => ((state.data = d), render()) }, () => loadTrends());
