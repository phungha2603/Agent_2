// Company page: telemetry, composer, banners, org-chart cards, plan and flow side panels, rebalance proposal.
// ---------- telemetry & control ----------
function renderTelemetry() {
  const t = state.telemetry;
  const el = $("#telemetry");
  if (!t) return;
  const end = t.runEndedAt ? new Date(t.runEndedAt).getTime() : null;
  const runClock = t.runStartedAt
    ? `<span class="tm"><b class="run-clock" data-start="${esc(t.runStartedAt)}" ${end ? `data-end="${end}"` : ""}>${fmtDur((end ?? Date.now()) - new Date(t.runStartedAt).getTime())}</b> thời gian chạy</span>`
    : `<span class="tm muted">Chưa chạy</span>`;
  const engines = state.engines
    ? Object.entries(state.engines)
        .map(([name, s]) => `<button class="engine eng-${name} ${s.running >= s.limit ? "busy" : ""}" data-action="engine-open" data-engine="${esc(name)}" title="${esc(ENGINE_LABEL[name])}: ${s.running}/${s.limit} đang chạy${s.waiting ? `, ${s.waiting} đang chờ lượt` : ""}: bấm để xem hàng đợi"><b>${ENGINE_LABEL[name] ?? name}</b> ${s.running}/${s.limit}${s.waiting ? ` · chờ ${s.waiting}` : ""}</button>`)
        .join("")
    : "";
  const c = t.counts;
  const waitingAll = t.waitingAll ?? c.waitingYou;
  const kpi = (cls, n, label, extra = "") => `<div class="kpi ${cls}${n > 0 ? " hot" : ""}"${extra}><b>${n}</b><span>${label}</span></div>`;
  el.innerHTML = `
    <div class="tm-progress" title="% hoàn thành toàn công ty (theo bước của từng task)">
      <div class="ring${c.total && c.done === c.total ? " full" : ""}" style="--p:${t.percent}"><span class="tm-pct">${t.percent}<small>%</small></span></div>
      <div class="tm-progress-text"><b>${c.total && c.done === c.total ? "Hoàn tất" : c.running ? "Đang chạy" : t.paused ? "Tạm dừng" : "Tiến độ"}</b><span class="muted small">${c.done}/${c.total} task xong</span></div>
    </div>
    <div class="kpi-group">
      ${kpi("q-running", c.running, "Đang chạy")}
      ${kpi("q-queued", c.queued, "Hàng đợi")}
      <button class="kpi tm-link q-waiting_you${waitingAll > 0 ? " hot" : ""}" data-action="inbox-open" data-tab="waiting" title="Mọi việc đang chờ bạn, kể cả kế hoạch chờ duyệt và task của kế hoạch cũ: bấm để mở hộp duyệt"><b>${waitingAll}</b><span>Chờ bạn duyệt${snoozedCount() ? ` (+${snoozedCount()} để sau)` : ""}</span></button>
      ${kpi("q-error", c.errors, "Lỗi / chặn")}
      <div class="kpi q-done${c.total && c.done === c.total ? " hot" : ""}"><b>${c.done}<small>/${c.total}</small></b><span>Đã xong</span></div>
    </div>
    <div class="kpi-group">
      ${t.runStartedAt
        ? `<div class="kpi"><b class="run-clock" data-start="${esc(t.runStartedAt)}" ${end ? `data-end="${end}"` : ""}>${fmtDur((end ?? Date.now()) - new Date(t.runStartedAt).getTime())}</b><span>Thời gian chạy</span></div>`
        : `<div class="kpi"><b>—</b><span>Chưa chạy</span></div>`}
      ${t.paused ? `<span class="paused-pill">${ico("pause")} Đang tạm dừng</span>` : ""}
    </div>
    <button class="tm-more" data-action="telemetry-toggle" aria-expanded="false">Chi tiết</button>
    <div class="engines">${engines}<button class="engine" data-action="models-open" title="Model mỗi bước đang chạy trên">${ico("settings")}<b>Model</b></button></div>`;
  const pauseBtn = $("#pause-btn");
  pauseBtn.innerHTML = state.control.paused ? `${ico("play")}<span class="btn-label">Tiếp tục</span>` : `${ico("pause")}<span class="btn-label">Tạm dừng</span>`;
  pauseBtn.classList.toggle("btn-resume", state.control.paused);
  renderDoneBanner();
  renderComposer();
  renderCeoNode();
}

function renderCompanyDirectives() {
  $("#company-directives").innerHTML = (state.control.directives || [])
    .map((d) => directiveChip(d, fmtTime(d.at)))
    .join("");
}

/** The count feeds the inbox's "Duyệt tất cả" button; it no longer sits on the topbar where it could be hit before looking. */
function approveAllCount() {
  return [...state.slots.values()].reduce((sum, s) => sum + s.counts.waitingYou, 0);
}

// ---------- composer, completion banner, theme ----------
function planFinished() {
  const t = state.telemetry;
  return !!(state.plan?.status === "approved" && t && t.counts.total > 0 && t.counts.done === t.counts.total);
}

/** The new-project form is open when there is nothing running to look at; it folds away while a plan is in flight. */
function renderComposer() {
  const plan = state.plan;
  const sig = `${plan?.id ?? ""}|${plan?.status ?? ""}|${planFinished()}`;
  if (state.composer.sig !== sig) {
    state.composer.sig = sig;
    state.composer.manual = null;
  }
  const auto = !plan || plan.status === "failed" || plan.status === "discarded";
  const open = state.composer.manual ?? auto;
  $("#composer").classList.toggle("collapsed", !open);
  // Folded away but still in the tab order would put focus on six invisible controls.
  $("#composer").inert = !open;
  const btn = $("#composer-toggle");
  btn.setAttribute("aria-expanded", String(open));
  btn.innerHTML = open ? `${ico("x")}Đóng khung dự án mới` : `${ico("plus")}Dự án mới`;
  btn.classList.toggle("active", open);
  // first paint lands in the right state without animating; later toggles slide
  requestAnimationFrame(() => $("#composer").classList.remove("no-anim"));
}

// ---------- agy (strong Gemini) out of quota: the CEO picks how its steps go on ----------
const AGY_CHOICE_LABEL = { claude: "Claude Sonnet 5.5", light: "Gemini nhẹ", wait: "chờ tới lúc reset" };

function agyLeft(q) {
  if (!q?.resetAt) return null;
  const s = Math.max(0, Math.round((new Date(q.resetAt).getTime() - Date.now()) / 1000));
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

function renderAgyBanner() {
  const el = $("#agy-banner");
  const q = state.agyQuota;
  if (!q) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  el.hidden = false;
  const left = agyLeft(q);
  const at = q.resetAt ? new Date(q.resetAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "";
  const choice = (c, label, cls, title) =>
    `<button class="btn ${q.choice === c ? "btn-primary" : cls}" data-action="agy-choice" data-choice="${esc(c)}" title="${esc(title)}" ${q.choice === c ? 'aria-pressed="true"' : ""}>${label}</button>`;
  el.innerHTML = `
    <div class="agy-main">
      <div class="agy-title">Gemini (agy) đã hết hạn mức</div>
      <div class="agy-when">${left ? `Reset sau <b class="agy-count">${left}</b> (lúc ${esc(at)})` : "agy không báo giờ reset: sau 30 phút hệ thống thử lại agy."}</div>
      <div class="agy-state muted small">${q.choice ? `Đang chạy: các bước của agy dùng <b>${esc(AGY_CHOICE_LABEL[q.choice])}</b>. Đổi được bất cứ lúc nào; tới giờ reset sẽ tự quay lại agy.` : "Các bước cần agy (ý tưởng, thẩm định architecture, review code, thẩm định kế hoạch) đang chờ bạn chọn. Việc khác vẫn chạy."}</div>
    </div>
    <div class="agy-actions">
      ${choice("claude", "Chuyển sang Claude Sonnet 5.5", "btn-soft", "Claude Sonnet 5.5 trả lời thay, không công cụ. Tốn hạn mức Claude; Claude sẽ tự thẩm định architecture do chính Claude viết.")}
      ${choice("light", "Dùng Gemini nhẹ", "btn-soft", "Gemini nhẹ qua API key trả lời thay (cách cũ khi agy lỗi).")}
      ${choice("wait", "Chờ reset", "btn-ghost", "Các bước cần agy đứng yên tới giờ reset rồi tự chạy tiếp.")}
    </div>`;
}

async function loadAgyQuota() {
  state.agyQuota = await fetch("/api/agy-quota").then((r) => r.json()).catch(() => state.agyQuota);
  renderAgyBanner();
}

function renderDoneBanner() {
  const el = $("#done-banner");
  const plan = state.plan;
  const t = state.telemetry;
  if (!planFinished() || localStorage.getItem("dash-banner-dismissed") === plan.id) {
    el.hidden = true;
    return;
  }
  const end = t.runEndedAt ? new Date(t.runEndedAt).getTime() : Date.now();
  const dur = t.runStartedAt ? fmtDur(end - new Date(t.runStartedAt).getTime()) : "—";
  const gh = plan.project?.githubUrl;
  el.hidden = false;
  el.innerHTML = `
    <div class="db-icon" aria-hidden="true">${ico("check")}</div>
    <div class="db-main">
      <div class="db-title">Dự án hoàn tất</div>
      <div class="db-goal" title="${esc(plan.goal)}">${esc(plan.goal)}</div>
      <div class="db-stats">
        <span><b>${t.counts.done}/${t.counts.total}</b> task</span>
        <span><b>${dur}</b> thời gian chạy</span>
      </div>
    </div>
    <div class="db-actions">
      <button class="btn btn-soft" data-action="view" data-view="artifacts">${ico("package")}Xem sản phẩm</button>
      <button class="btn btn-soft" data-action="view" data-view="timeline">${ico("chart")}Tiến độ</button>
      ${gh ? `<a class="btn btn-soft" href="${esc(gh)}" target="_blank" rel="noopener">GitHub ${ico("external")}</a>` : ""}
      <button class="btn btn-primary" data-action="composer-open">${ico("plus")}Dự án mới</button>
      <button class="btn btn-ghost btn-square" data-action="banner-dismiss" data-plan="${esc(plan.id)}" title="Ẩn banner">${ico("x")}</button>
    </div>`;
}

function setTheme(theme) {
  applyTheme(theme);
  scheduleEdges();
}

// ---------- cards ----------
function initials(name) {
  const words = String(name ?? "").replace(/^AI /, "").split(/[\s&·/-]+/).filter(Boolean);
  if (!words.length) return "?";
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}
/** Initials on a tinted disc: hue from the slot number so each agent is recognisable, ring colour from its tier. */
function avatar(slot) {
  const n = Number(String(slot.id).replace(/\D/g, "")) || 0;
  const hue = (n * 47 + 190) % 360;
  return `<span class="avatar tier-${slot.tier ?? 3}" style="--h:${hue}" title="${esc(slot.name)}" aria-hidden="true">${esc(initials(slot.name))}<span class="avatar-dot"></span></span>`;
}
/** A directive chip whose text is clamped to a few lines; clicking the text expands it. */
function directiveChip(d, tip = "") {
  const key = `dir:${d.id}`;
  const open = state.open.has(key);
  const staleTip = d.stale ? "Chỉ thị của kế hoạch cũ: không còn áp dụng." : "";
  const title = [staleTip, tip].filter(Boolean).join(" · ");
  return `<span class="directive${open ? " expanded" : ""}${d.stale ? " stale" : ""}"${title ? ` title="${esc(title)}"` : ""}><span class="d-text" data-action="expand" data-key="${esc(key)}" title="${open ? "Thu gọn" : "Bấm để xem đầy đủ"}">${ico("pin")} ${d.stale ? "(kế hoạch cũ) " : ""}${esc(d.text)}</span><button class="x" data-action="directive-remove" data-id="${esc(d.id)}" title="Gỡ chỉ thị" aria-label="Gỡ chỉ thị">${ico("x")}</button></span>`;
}
const STATE_ICON = { running: ico("play"), needs_review: ico("hand"), blocked: ico("ban"), waiting_input: ico("hourglass"), ready: ico("dot"), paused: ico("pause"), done: ico("check"), idle: ico("circle") };

function cardSkeleton(slot) {
  return `
    <div class="card${slot.isBoss ? " card-boss" : ""}" data-slot="${esc(slot.id)}">
      <div class="card-header">
        ${avatar(slot)}
        <span class="card-name" title="${esc(slot.name)}"><span class="card-role">${esc(slot.name.replace(/^AI /, ""))}</span><span class="card-id">${slot.id}</span></span>
        <span class="card-tools" data-part="tools"></span>
      </div>
      ${slot.tier === 2 ? `<div class="team-summary" data-part="team"></div>` : ""}
      <div data-part="state"></div>
      <div class="cmp" data-part="compact"></div>
      <div data-part="links"></div>
      <div class="card-body" data-part="body"></div>
      <div data-part="actions"></div>
      <div class="queue" data-part="queue"></div>
      <div data-part="directives"></div>
      <div class="card-footer">
        <button class="btn btn-small" data-action="run" data-slot="${esc(slot.id)}">Chạy riêng khung này</button>
        <button class="btn btn-icon" data-action="steer-open" data-slot="${esc(slot.id)}" title="Gửi chỉ thị riêng cho ${slot.id}">${ico("pencil")}Chỉ thị</button>
      </div>
      ${slot.isBoss ? `<button class="btn btn-small rebalance-btn" data-action="rebalance" title="Claude (Sếp) xem tải của từng người và đề xuất gán lại / đổi thứ tự: bạn chọn áp dụng">${ico("scale")} Sếp đề xuất cân tải</button>` : ""}
    </div>`;
}

function selectedTask(slot) {
  const want = state.selected.get(slot.id);
  return slot.tasks.find((t) => t.id === want) ?? slot.tasks[0];
}

function activityLine(t) {
  if (t.activity) {
    const verb = t.activity.state === "waiting" ? "đang chờ lượt" : "đang xử lý";
    return `<div class="activity ${t.activity.state}">${ico("clock")} <span class="elapsed" data-since="${esc(t.activity.since)}">${elapsed(t.activity.since)}</span> · ${ENGINE_LABEL[t.activity.engine] ?? t.activity.engine} ${verb}</div>`;
  }
  if (t.queueState === "running" && t.stageStartedAt) {
    return `<div class="activity running">${ico("clock")} <span class="elapsed" data-since="${esc(t.stageStartedAt)}">${elapsed(t.stageStartedAt)}</span> · ${esc(stageVi(t.stage))}</div>`;
  }
  return "";
}

function metricsLine(t) {
  const parts = [];
  if (t.lastRun) {
    const lr = t.lastRun;
    parts.push(`lượt cuối ${esc(stageVi(lr.stage))}: ${fmtDur(lr.durationMs)}${lr.waitMs > 1000 ? ` (chờ ${fmtDur(lr.waitMs)})` : ""}`);
  }
  if (t.totals.runs) parts.push(`tổng ${t.totals.runs} lượt · ${fmtDur(t.totals.activeMs)}`);
  return parts.length ? `<div class="metrics">${parts.map((p) => `<div>${p}</div>`).join("")}</div>` : "";
}

function taskBody(slot, t) {
  if (!t) {
    if (slot.isBoss && state.plan) {
      return `<div class="current"><div class="current-label">Đang điều phối</div><div class="task-title">${esc(state.plan.goal)}</div><div class="muted small">${esc(PLAN_STATUS[state.plan.status] ?? state.plan.status)} · xem cây việc bên phải →</div></div>`;
    }
    return `<div class="task-title muted">Chưa có task. Gõ mục tiêu ở trên rồi bấm "Chạy riêng khung này".</div>`;
  }
  const live = liveText(t.id, t.stage, t.liveTail, t.liveTotal);
  const ac = t.acceptanceCriteria.length
    ? details(`ac:${t.id}`, `Tiêu chí nghiệm thu (${t.acceptanceCriteria.length})`, `<ul class="ac">${t.acceptanceCriteria.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`)
    : "";
  const logs = t.logs.length ? t.logs.slice(-3).map((l) => `<div class="log-line" title="${esc(l.text)}">${esc(l.at)}: ${esc(l.text)}</div>`).join("") : "";
  const history = `
    ${logs ? `<div class="logs">${logs}</div>` : ""}
    ${t.lastError ? `<div class="feedback-box is-error">${ico("alert")} ${esc(t.lastError)}</div>` : ""}
    ${alertsBlock(t)}
    ${!t.waitingForYou && t.lastFeedback ? `<div class="feedback-box reject-hint">${ico("message")} ${esc(truncate(t.lastFeedback, 220))}</div>${t.lastFeedback.length > 220 ? details(`fb:${t.id}`, "Xem toàn bộ phản hồi", `<div class="feedback-box">${esc(t.lastFeedback)}</div>`) : ""}` : ""}`;
  const remaining = slot.queueRemaining ? `<span class="muted"> · còn ${slot.queueRemaining} trong hàng đợi</span>` : "";
  return `
    <div class="current" tabindex="0" role="button" data-action="open-drawer" data-task="${esc(t.id)}" title="Bấm để xem đầy đủ output, prompt, artifact và lịch sử">
      <div class="current-label">Task hiện tại${remaining}</div>
      <div class="task-title">${esc(t.title)}${planTag(t.planRef)}</div>
      <div class="badges">
        <span class="badge ${t.colorClass}">${esc(t.label)}</span>
        <span class="qstate q-${t.queueState}">${QUEUE_LABEL[t.queueState]}</span>
        ${t.handedOff ? `<span class="qstate q-done" title="Kết quả đã bàn giao cho task phụ thuộc">${ico("forward")} đã bàn giao</span>` : ""}
        ${t.redoPending ? `<span class="qstate q-waiting_you" title="Sẽ quay lại architecture khi bước hiện tại xong">${ico("refresh")} chờ làm lại</span>` : ""}
        ${t.architectureRounds ? `<span class="qstate round-badge" title="Số vòng Claude ↔ Gemini bàn bạc architecture">${ico("repeat")} vòng ${t.architectureRounds}</span>` : ""}
        ${t.reviewRejections ? `<span class="qstate round-badge" title="Số lần bị từ chối ở review">${ico("x")} từ chối ${t.reviewRejections}x</span>` : ""}
        <span class="stage-raw" title="${esc(t.stage)}">${esc(stageVi(t.stage))}</span>
      </div>
      <div class="progress-track"><div class="progress-fill ${t.colorClass}" style="width:${t.progress}%"></div></div>
    </div>
    ${activityLine(t)}
    ${metricsLine(t)}
    ${t.queueState === "running" ? `<pre class="live" data-live="${esc(t.id)}">${esc(live || "…")}</pre>` : ""}
    ${ac}
    ${t.queueState === "done" ? doneHistory(t, history) : history}`;
}

/** A finished task keeps its old warnings and logs, but folded away so the card reads as "done". */
function doneHistory(t, html) {
  const n = (t.logs.length ? 1 : 0) + (t.lastError ? 1 : 0) + (t.alerts?.length ?? 0) + (!t.waitingForYou && t.lastFeedback ? 1 : 0);
  if (!n) return "";
  const warn = (t.lastError ? 1 : 0) + (t.alerts ?? []).filter((a) => a.level === "warn").length;
  return details(`hist:${t.id}`, `Lịch sử & ghi chú${warn ? ` · <span class="hist-warn">${warn} cảnh báo cũ</span>` : ""}`, html, "history");
}

function taskActions(t) {
  if (!t) return "";
  if (t.waitingForYou) {
    const box = t.checkpointBrief || t.lastFeedback;
    const final = t.stage === "checkpoint_final";
    return `
      ${box ? `<div class="checkpoint-box">${esc(box)}</div>` : ""}
      ${final && t.gated ? `<div class="gate-note">${ico("lock")} Cổng duyệt: kết quả chỉ bàn giao cho bước sau khi bạn duyệt.</div>` : ""}
      ${final ? shipWarningNote(t) : ""}
      <input class="feedback-input" placeholder="${final ? "Yêu cầu sửa / lý do từ chối (tuỳ chọn)" : "Lý do từ chối (tuỳ chọn)"}" data-feedback-for="${esc(t.id)}" />
      <div class="decision-row">
        <button class="btn btn-approve" data-action="approve" data-task="${esc(t.id)}">Duyệt</button>
        ${final ? `<button class="btn btn-revise" data-action="revise" data-task="${esc(t.id)}" title="Giữ thiết kế, chỉ sửa theo yêu cầu">Yêu cầu sửa</button>` : ""}
        <button class="btn btn-reject" data-action="reject" data-task="${esc(t.id)}" title="${final ? "Làm lại từ ý tưởng (đổi hướng)" : "Viết lại ý tưởng"}">Từ chối</button>
      </div>`;
  }
  if (t.queueState === "error" || t.queueState === "rejected") {
    return `<button class="btn btn-small btn-retry" data-action="retry" data-task="${esc(t.id)}">${ico("refresh")} Thử lại task này</button>`;
  }
  return "";
}

const MOVABLE = new Set(["queued", "waiting_deps", "blocked", "error", "rejected", "waiting_you"]);
function queueList(slot, current) {
  if (slot.tasks.length <= 1) return "";
  return `<div class="queue-head">Hàng đợi (${slot.tasks.length}) <span class="muted">— kéo sang thẻ khác để gán lại</span></div>` +
    slot.tasks
      .map((t, i) => {
        const movable = MOVABLE.has(t.queueState);
        return `<div class="queue-row${current && t.id === current.id ? " selected" : ""}${movable ? " movable" : ""}" ${movable ? `draggable="true" data-drag-task="${esc(t.id)}"` : ""} data-action="select" data-slot="${esc(slot.id)}" data-task="${esc(t.id)}" title="${esc(t.title)}">
          <span class="qdot q-${t.queueState}"></span><span class="queue-title">${esc(t.title)}</span><span class="queue-stage">${esc(QUEUE_LABEL[t.queueState])}</span>
          ${movable && i > 0 ? `<button class="mini" data-action="prioritize" data-task="${esc(t.id)}" data-slot="${esc(slot.id)}" title="Đưa lên đầu hàng đợi" aria-label="Đưa lên đầu hàng đợi">${ico("up")}</button>` : ""}
        </div>`;
      })
      .join("");
}

function slotLinks(slot, t) {
  const bits = [];
  if (t?.assignedBy) bits.push(`<span class="link assign" title="Người giao việc">${ico("down")} giao bởi ${esc(t.assignedBy.split(" ")[0])}</span>`);
  if (slot.inFrom.length) {
    const tip = slot.tasks.flatMap((x) => x.inputsFrom).map((i) => `${i.slotId}: ${i.title}${i.handedOff ? " (đã bàn giao)" : " (đang chờ)"}`).join("\n");
    bits.push(`<span class="link in" title="${esc(tip)}">← từ ${slot.inFrom.map((s) => `<b data-hover-slot="${esc(s)}">${s}</b>`).join(", ")}</span>`);
  }
  if (slot.outTo.length) {
    const tip = slot.tasks.flatMap((x) => x.outputsTo).map((o) => `${o.slotId}: ${o.title}`).join("\n");
    bits.push(`<span class="link out" title="${esc(tip)}">→ giao ${slot.outTo.map((s) => `<b data-hover-slot="${esc(s)}">${s}</b>`).join(", ")}</span>`);
  }
  return bits.length ? `<div class="links">${bits.join("")}</div>` : "";
}

/** Patches one card in place. The actions part is only rebuilt when it actually changes, so text typed into a feedback box survives updates. */
function updateCard(slot) {
  const card = $(`#org .card[data-slot="${esc(slot.id)}"]`);
  if (!card) return;
  const t = selectedTask(slot);
  const st = !t && slot.isBoss && state.plan ? bossState(state.plan) : slot.state;
  if (card.dataset.state && card.dataset.state !== st.kind) {
    card.classList.remove("state-changed");
    void card.offsetWidth; // restart the animation
    card.classList.add("state-changed");
  }
  card.dataset.state = st.kind;
  card.querySelector('[data-part="tools"]').innerHTML = `
    ${slot.isBoss ? `<span class="gate on" title="Kế hoạch của Sếp luôn chờ bạn duyệt">${ico("lock")}</span>` : `<button class="gate ${slot.gated ? "on" : ""}" data-action="gate" data-slot="${esc(slot.id)}" data-enabled="${slot.gated ? "0" : "1"}" title="${slot.gated ? "Cổng duyệt đang BẬT: kết quả chỉ bàn giao sau khi bạn duyệt. Bấm để tắt." : "Cổng duyệt đang tắt: bàn giao ngay khi Claude đã duyệt. Bấm để bật."}">${slot.gated ? ico("lock") : ico("unlock")}</button>`}
    <button class="pin playbook-btn" data-action="role-open" data-slot="${esc(slot.id)}" title="Playbook & bài học của ${slot.id}${state.lessons.pending[slot.id] ? `: ${state.lessons.pending[slot.id]} bài học chờ duyệt` : ""}">${ico("book")}${state.lessons.pending[slot.id] ? `<span class="lesson-dot">${state.lessons.pending[slot.id]}</span>` : ""}</button>
    <button class="pin ${state.focusSlot === slot.id ? "on" : ""}" data-action="focus" data-slot="${esc(slot.id)}" title="${state.focusSlot === slot.id ? "Bỏ tập trung" : `Tập trung vào ${slot.id}: làm mờ nhân sự không liên quan, hiện đường nối`}">${ico("target")}</button>
    <span class="parallel" title="Số task đang chạy / tối đa">${slot.counts.running}/${slot.parallel}</span>`;
  card.querySelector('[data-part="state"]').innerHTML = `
    <div class="state-row"><span class="state-pill s-${st.kind}">${STATE_ICON[st.kind] ?? ""} ${esc(st.label)}</span>${
      st.kind === "running" ? engineBadge(slot.tasks.find((x) => x.queueState === "running")) : st.detail ? `<span class="state-detail" title="${esc(st.detail)}">${esc(st.detail)}</span>` : ""
    }</div>`;
  card.querySelector('[data-part="compact"]').innerHTML = compactBody(slot, t);
  card.querySelector(".avatar")?.style.setProperty("--p", slotProgress(slot));
  if (slot.tier === 2) renderTeamSummary(slot);
  card.querySelector('[data-part="links"]').innerHTML = slotLinks(slot, t);
  card.querySelector('[data-part="body"]').innerHTML = taskBody(slot, t);
  const actions = card.querySelector('[data-part="actions"]');
  const sig = t ? `${t.id}|${t.queueState}|${t.stage}|${t.checkpointBrief ? 1 : 0}|${t.gated}` : "";
  if (actions.dataset.sig !== sig) {
    actions.dataset.sig = sig;
    actions.innerHTML = taskActions(t);
  }
  card.querySelector('[data-part="queue"]').innerHTML = queueList(slot, t);
  const chips = slot.directives.length ? `<div class="directive-chips">${slot.directives.map((d) => directiveChip(d)).join("")}</div>` : "";
  card.querySelector('[data-part="directives"]').innerHTML =
    chips && st.kind === "done" ? details(`dirs:${slot.id}`, `${ico("pin")} Chỉ thị riêng (${slot.directives.length})`, chips, "history") : chips;
  const liveEl = card.querySelector("pre.live");
  if (liveEl) liveEl.scrollTop = liveEl.scrollHeight;
  applyFilter(card, slot);
}

/** The boss's own work is the plan: its card reflects where the plan is, not an empty task queue. */
function bossState(plan) {
  switch (plan.status) {
    case "drafting":
      return { kind: "running", label: "Đang chạy", detail: plan.phase || "đang lập kế hoạch" };
    case "awaiting_approval":
      return { kind: "needs_review", label: "Chờ duyệt", detail: "chờ bạn duyệt kế hoạch" };
    case "failed":
      return { kind: "blocked", label: "Bị chặn", detail: "lập kế hoạch thất bại" };
    case "approved":
      return { kind: "done", label: "Điều phối", detail: "kế hoạch đã duyệt · đội đang làm" };
    default:
      return { kind: "idle", label: "Rảnh" };
  }
}

/** The search box on the filter bar: a staff member matches by code or name, or by the title of one of their tasks. */
function matchesSearch(slot) {
  const q = (state.orgQuery ?? "").trim().toLowerCase();
  if (!q) return true;
  return `${slot.id} ${slot.name} ${(slot.tasks ?? []).map((t) => t.title).join(" ")}`.toLowerCase().includes(q);
}
function matchesFilter(slot) {
  return matchesStatus(slot) && matchesSearch(slot);
}
function matchesStatus(slot) {
  // The boss's work is the plan, not a task queue: its card follows where the plan is.
  const boss = slot.isBoss && state.plan ? bossState(state.plan) : null;
  switch (state.filter) {
    case "running":
      return slot.counts.running > 0 || boss?.kind === "running";
    case "attention":
      return slot.counts.waitingYou > 0 || slot.counts.problems > 0 || slot.state.kind === "blocked" || boss?.kind === "needs_review" || boss?.kind === "blocked";
    case "done":
      return slot.counts.done > 0 && slot.counts.running + slot.counts.queued + slot.counts.waitingYou + slot.counts.problems === 0;
    default:
      return true;
  }
}
function applyFilter(card, slot) {
  card.classList.toggle("filtered-out", !matchesFilter(slot));
}

/**
 * Groups staff under team leads. There is no fixed reporting line in the data, so each staff member joins
 * the lead they hand the most work to (counted over the lead's task inputs). Anyone with no direct hand-off
 * follows the colleagues they work with, and otherwise goes to the smallest team, so every team stays visible.
 */
function computeTeams() {
  const slots = [...state.slots.values()];
  // The server defines the teams: each lead manages the staff of its team.
  const defined = (state.teamsDef ?? []).filter((t) => t.leadId && state.slots.has(t.leadId));
  if (defined.length) {
    const teams = new Map(defined.map((t) => [t.leadId, slots.filter((s) => s.team === t.id && s.tier === 3).map((s) => s.id)]));
    const placed = new Set([...teams.values()].flat());
    return { teams, loose: slots.filter((s) => s.tier === 3 && !placed.has(s.id)).map((s) => s.id) };
  }
  // Older servers without teams: infer them from who hands work to whom.
  const leads = slots.filter((s) => s.tier === 2);
  const staff = slots.filter((s) => s.tier === 3);
  const teams = new Map(leads.map((l) => [l.id, []]));
  if (!leads.length) return { teams, loose: staff.map((s) => s.id) };
  const teamOf = new Map();
  const pick = (s, scores) => {
    let best = null;
    for (const l of leads) {
      const sc = scores.get(l.id) ?? 0;
      const b = best && (scores.get(best.id) ?? 0);
      if (!best || sc > b || (sc === b && teams.get(l.id).length < teams.get(best.id).length)) best = l;
    }
    teams.get(best.id).push(s.id);
    teamOf.set(s.id, best.id);
  };
  const direct = new Map(
    staff.map((s) => {
      const scores = new Map();
      for (const l of leads) {
        let n = l.inFrom.includes(s.id) ? 1 : 0;
        for (const t of l.tasks) n += t.inputsFrom.filter((i) => i.slotId === s.id).length;
        scores.set(l.id, n);
      }
      return [s.id, scores];
    }),
  );
  const strongest = (id) => Math.max(0, ...direct.get(id).values());
  const ordered = [...staff].sort((x, y) => strongest(y.id) - strongest(x.id) || x.id.localeCompare(y.id));
  const later = [];
  for (const s of ordered) (strongest(s.id) > 0 ? pick(s, direct.get(s.id)) : later.push(s));
  for (const s of later) {
    const scores = new Map();
    for (const other of [...s.outTo, ...s.inFrom]) {
      const lead = teamOf.get(other) ?? (teams.has(other) ? other : null);
      if (lead) scores.set(lead, (scores.get(lead) ?? 0) + 1);
    }
    pick(s, scores);
  }
  for (const [lead, members] of teams) members.sort((x, y) => (direct.get(y)?.get(lead) ?? 0) - (direct.get(x)?.get(lead) ?? 0) || x.localeCompare(y));
  return { teams, loose: [] };
}

/** You, above the boss: what is waiting for your decision right now. */
function renderCeoNode() {
  const el = $("#ceo-node");
  if (!el) return;
  const n = state.telemetry?.waitingAll ?? 0;
  el.innerHTML = `<span class="ceo-avatar">CEO</span><div class="ceo-text"><b>Bạn · CEO</b><span>Duyệt kế hoạch, chốt kết quả, ra chỉ thị</span></div>${
    n ? `<button class="ceo-wait" data-action="inbox-open" data-tab="waiting">${ico("hand")} ${n} chờ bạn</button>` : `<span class="ceo-idle">Không có gì chờ duyệt</span>`
  }`;
}

function renderAuditorCount() {
  const el = $("#auditor-count");
  if (!el) return;
  const n = inboxData().reviewingCount;
  el.textContent = n ? `Đang thẩm định ${n} bước` : "Thẩm định độc lập";
}

function renderOrg() {
  // Feedback being typed on a card survives the rebuild (a reconnect re-renders every card).
  const typed = new Map();
  for (const t of $$("#org [data-feedback-for]")) if (t.value) typed.set(t.dataset.feedbackFor, { value: t.value, focus: document.activeElement === t });
  const slots = [...state.slots.values()];
  const { teams, loose } = computeTeams();
  state.teams = teams;
  const card = (id) => (state.slots.get(id) ? cardSkeleton(state.slots.get(id)) : "");
  $("#row-0").innerHTML = `<div class="ceo-node" id="ceo-node"></div>`;
  $("#row-1").innerHTML = `<div class="boss-row"><span></span>${slots.filter((s) => s.tier === 1).map(cardSkeleton).join("")}<button class="auditor" data-action="inbox-open" data-tab="reviewing" title="Gemini thẩm định độc lập: phản biện kế hoạch của Sếp, bản thiết kế của từng task và kết quả code trước khi Claude ký duyệt. Bấm để xem các bước đang thẩm định.">
    <span class="auditor-icon">${ico("scale")}</span><div><b>Gemini</b><span id="auditor-count">Thẩm định độc lập</span></div></button></div>`;
  renderAuditorCount();
  renderCeoNode();
  const row2 = $("#row-2");
  row2.style.setProperty("--teams", Math.max(1, teams.size));
  row2.innerHTML = [...teams]
    .map(([lead, members]) => `<div class="team${state.collapsedTeams.has(lead) ? " collapsed" : ""}" data-team="${esc(lead)}"><div class="team-name"><button class="team-toggle" data-action="team-toggle" data-team="${esc(lead)}" aria-expanded="${state.collapsedTeams.has(lead) ? "false" : "true"}" title="Thu gọn / mở khối này">${ico(state.collapsedTeams.has(lead) ? "chev-down" : "chev-up")}${esc(state.slots.get(lead)?.teamName ?? "")}${state.collapsedTeams.has(lead) ? ` <span class="muted">(${members.length} nhân sự)</span>` : ""}</button></div><div class="team-lead">${card(lead)}</div><div class="team-members">${members.map(card).join("")}</div></div>`)
    .join("");
  const extra = [...loose, ...slots.filter((s) => ![1, 2, 3].includes(s.tier)).map((s) => s.id)];
  $("#row-3").innerHTML = extra.length ? `<div class="loose-head">Chưa xếp nhóm</div><div class="loose-grid">${extra.map(card).join("")}</div>` : "";
  applyOrgDensity();
  for (const slot of slots) updateCard(slot);
  applyOrgSide();
  for (const t of $$("#org [data-feedback-for]")) {
    const e = typed.get(t.dataset.feedbackFor);
    if (!e) continue;
    t.value = e.value;
    if (e.focus) t.focus();
  }
  scheduleEdges();
}

/** The right-hand plan column can fold away so the four team columns get the whole width. Open by default only while a plan needs the CEO. */
function sideCollapsed() {
  const saved = localStorage.getItem("dash-org-side");
  if (state.plan && (state.plan.status === "awaiting_approval" || state.plan.status === "drafting") && saved === null) return false;
  return saved === "collapsed";
}
function applyOrgSide() {
  const collapsed = sideCollapsed();
  $(".org-layout").classList.toggle("side-collapsed", collapsed);
  const btn = $("#side-toggle");
  btn.setAttribute("aria-expanded", String(!collapsed));
  btn.innerHTML = `${ico(collapsed ? "chev-left" : "chev-right")}${collapsed ? "Mở bảng kế hoạch" : "Thu gọn bảng kế hoạch"}`;
  scheduleEdges();
}

function applyOrgDensity() {
  $("#org").classList.toggle("compact", state.orgDensity === "compact");
  $$('.seg[data-action="org-density"]').forEach((b) => b.classList.toggle("active", b.dataset.value === state.orgDensity));
}

function renderSideTabs() {
  $$(".side-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === state.sideTab);
    b.setAttribute("aria-selected", String(b.dataset.tab === state.sideTab));
  });
  $("#plan-panel").hidden = state.sideTab !== "plan";
  $("#flow-panel").hidden = state.sideTab !== "flow";
}

/** Average progress of the slot's tasks (the boss shows the whole company's), drawn as the ring around the avatar. */
function slotProgress(slot) {
  if (slot.isBoss && !slot.tasks.length) return state.telemetry?.percent ?? 0;
  if (!slot.tasks.length) return 0;
  // slot.tasks holds only the latest finished tasks; the counts cover all of them.
  const open = slot.tasks.filter((t) => t.queueState !== "done");
  const total = slot.counts.total ?? slot.tasks.length;
  return Math.round((open.reduce((sum, t) => sum + (t.progress ?? 0), 0) + (total - open.length) * 100) / total);
}

/** The few lines a compact node shows: current task, its progress, and the slot's counters. */
function compactBody(slot, t) {
  if (!t) {
    if (slot.isBoss && state.plan) {
      return `<div class="cmp-task" title="${esc(state.plan.goal)}">${esc(state.plan.goal)}</div><div class="cmp-meta"><span>${esc(PLAN_STATUS[state.plan.status] ?? state.plan.status)}</span></div>`;
    }
    return `<div class="cmp-task muted" tabindex="0" role="button" data-action="role-open" data-slot="${esc(slot.id)}" title="Mở playbook của ${esc(slot.id)}">Đang rảnh: chưa có task. Mở playbook</div>`;
  }
  const c = slot.counts;
  const total = c.total ?? slot.tasks.length;
  const done = c.done;
  const queuedN = slot.tasks.filter((x) => x.queueState === "queued").length;
  const act = t.activity
    ? `<span class="cmp-act ${t.activity.state}">${ico("clock")} <span class="elapsed" data-since="${esc(t.activity.since)}">${elapsed(t.activity.since)}</span> · ${esc(ENGINE_LABEL[t.activity.engine] ?? t.activity.engine)}</span>`
    : "";
  return `
    <div class="cmp-task" tabindex="0" role="button" data-action="open-drawer" data-task="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</div>
    <div class="cmp-row"><div class="progress-track"><div class="progress-fill ${t.colorClass}" style="width:${t.progress}%"></div></div><span class="cmp-pct">${t.progress}%</span></div>
    <div class="cmp-meta">
      <span title="Task đã xong / tổng số task của người này">${ico("check")}${done}/${total}</span>
      ${c.running ? `<span class="q-running" title="Đang chạy">${ico("play")} ${c.running}</span>` : ""}
      ${c.waitingYou ? `<span class="q-waiting_you" title="Chờ bạn duyệt">${ico("hand")} ${c.waitingYou}</span>` : ""}
      ${c.problems ? `<span class="q-error" title="Lỗi / bị chặn">${ico("alert")} ${c.problems}</span>` : ""}
      ${queuedN ? `<span title="Task đang chờ tới lượt">+${queuedN} task chờ</span>` : ""}
      ${act}
    </div>`;
}

/** "Nhóm 3 người · 1 đang chạy · 1 chờ duyệt" on a lead's card, summed over the lead and their team. */
function renderTeamSummary(lead) {
  const el = $(`#org .card[data-slot="${esc(lead.id)}"] [data-part="team"]`);
  if (!el) return;
  const people = [lead, ...(state.teams.get(lead.id) ?? []).map((id) => state.slots.get(id)).filter(Boolean)];
  const sum = (k) => people.reduce((n, p) => n + (p.counts[k] ?? 0), 0);
  const running = sum("running");
  const waiting = sum("waitingYou");
  const problems = sum("problems");
  const tasks = people.reduce((n, p) => n + (p.counts.total ?? p.tasks.length), 0);
  const done = sum("done");
  el.innerHTML = `<span class="ts-size">${esc(lead.teamName ?? "Nhóm")} · ${people.length} người</span><span>${ico("check")} ${done}/${tasks}</span>${running ? `<span class="q-running">${ico("play")} ${running} đang chạy</span>` : ""}${waiting ? `<span class="q-waiting_you">${ico("hand")} ${waiting} chờ duyệt</span>` : ""}${problems ? `<span class="q-error">${ico("alert")} ${problems} lỗi</span>` : ""}`;
}

/** A staff update changes its lead's team summary too. */
function refreshTeamOf(slotId) {
  for (const [lead, members] of state.teams) if (members.includes(slotId)) renderTeamSummary(state.slots.get(lead));
}

// ---------- side panels ----------
function stageChip(plan, taskId) {
  const st = taskId && plan.taskStages?.[taskId];
  if (!st) return "";
  return `<span class="plan-stage q-${st.queueState}" title="${esc(st.stage)}">${esc(QUEUE_LABEL[st.queueState])}</span>`;
}

/** The approved plan's call budget (COMPANY_GOAL_CALLS_PER_TASK): a box with the raise form once it nears or reaches the limit. */
function budgetBox(plan) {
  const b = plan.status === "approved" ? plan.budget : null;
  if (!b || (!b.warnedAt && !b.stoppedAt)) return "";
  const text = b.stoppedAt
    ? `Goal đã dùng hết ${b.used}/${b.limit} lượt gọi AI: task của Goal không bắt đầu bước mới. Nâng hạn mức để chạy tiếp, hoặc để nguyên nếu muốn dừng Goal ở đây.`
    : `Goal đã dùng ${b.used}/${b.limit} lượt gọi AI. Tới ${b.limit} lượt thì task của Goal dừng ở bước đang chạy; nâng hạn mức trước nếu cần.`;
  return `<div class="feedback-box ${b.stoppedAt ? "is-error" : "reject-hint"}">${ico("alert")} ${esc(text)}</div>
    <div class="decision-row"><input type="number" class="feedback-input" min="${b.used + 1}" step="1" value="${Math.max(b.used + 1, Math.ceil(b.limit * 1.5))}" data-plan-budget="${esc(plan.id)}" aria-label="Hạn mức lượt gọi AI mới" /><button class="btn btn-approve" data-action="plan-budget" data-plan="${esc(plan.id)}">${b.stoppedAt ? "Nâng hạn mức & chạy tiếp" : "Nâng hạn mức"}</button></div>`;
}

function renderPlanPanel() {
  const panel = $("#plan-panel");
  const plan = state.plan;
  if (!plan) {
    panel.innerHTML = `<div class="panel-title">Mục tiêu & cây phân việc</div><div class="muted small">Chưa có mục tiêu. Gõ mục tiêu ở thanh trên cùng rồi bấm <b>Chạy luồng cả công ty</b>: Sếp sẽ lập cây việc (Epic → Subtask + tiêu chí nghiệm thu) để bạn duyệt.</div>`;
    return;
  }
  const key = `plan:${plan.id}`;
  let body = "";
  if (plan.status === "drafting") {
    const live = liveText(key, plan.phase ?? "", plan.liveTail, plan.liveTotal);
    body += `<div class="activity running">${plan.activity ? `${ico("clock")} <span class="elapsed" data-since="${esc(plan.activity.since)}">${elapsed(plan.activity.since)}</span> · ` : ""}${esc(plan.phase ?? "Đang khởi động…")}</div>`;
    body += `<pre class="live" data-live="${esc(key)}">${esc(live || "…")}</pre>`;
  }
  if (plan.status === "failed") {
    body += `<div class="feedback-box is-error">${ico("alert")} ${esc(plan.error)}</div><button class="btn btn-small btn-retry" data-action="plan-retry" data-plan="${esc(plan.id)}">${ico("refresh")} Lập lại kế hoạch</button>`;
  }
  if (plan.notes?.length) body += details(`notes:${plan.id}`, `Hệ thống đã tự chỉnh ${plan.notes.length} điểm`, `<ul class="ac">${plan.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`);
  if (plan.unresolvedReview && plan.status === "awaiting_approval") {
    body += details(`unres:${plan.id}`, ico("alert") + " Gemini vẫn còn ý kiến chưa giải quyết", `<div class="feedback-box">${esc(plan.unresolvedReview)}</div>`);
  }
  if (plan.epics?.length) {
    body += `<div class="tree">${plan.epics
      .map(
        (e) => `
        <div class="epic">
          <div class="epic-head"><b>${esc(e.id)}</b> ${esc(e.title)} ${ownerChip(e.owner, true)} ${stageChip(plan, e.taskId)}</div>
          ${details(`erat:${plan.id}:${e.id}`, "Lý do & tiêu chí", `${e.rationale ? `<div class="why">${esc(e.rationale)}</div>` : ""}<ul class="ac">${e.acceptanceCriteria.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>${ownCmdsBox(plan, e)}`)}
          ${e.subtasks
            .map(
              (s) => `
            <div class="subtask"${s.taskId ? ` tabindex="0" role="button" data-action="open-drawer" data-task="${esc(s.taskId)}"` : ""}>
              <div><b>${esc(s.id)}</b> ${esc(s.title)} ${ownerChip(s.owner)} ${stageChip(plan, s.taskId)}</div>
              ${s.dependsOn.length ? `<div class="deps">${ico("hourglass")} sau ${esc(s.dependsOn.join(", "))}</div>` : ""}
              ${details(`srat:${plan.id}:${s.id}`, "Vì sao giao cho người này?", `${s.rationale ? `<div class="why">${esc(s.rationale)}</div>` : `<div class="muted">Sếp không nêu lý do.</div>`}${s.inputs ? `<div class="why">${ico("inbox")} Dựa trên: ${esc(s.inputs)}</div>` : ""}<div class="epic-goal">${esc(s.description)}</div><ul class="ac">${s.acceptanceCriteria.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>${ownCmdsBox(plan, s)}`)}
            </div>`,
            )
            .join("")}
        </div>`,
      )
      .join("")}</div>`;
  }
  applyOrgSide();
  const goalKey = `goal:${plan.id}`;
  const goalOpen = state.open.has(goalKey);
  const longGoal = (plan.goal?.length ?? 0) > 260 || (plan.summary?.length ?? 0) > 200;
  const sig = `${plan.id}|${plan.status}|${JSON.stringify(plan.project ?? null)}|${plan.budget?.limit ?? ""}|${plan.budget?.warnedAt ?? ""}|${plan.budget?.stoppedAt ?? ""}`;
  // Per-item command boxes being edited keep their text (and caret) across a re-render of the same plan.
  const edited = new Map();
  for (const t of panel.querySelectorAll("[data-plan-own-cmds]")) if (t.dataset.dirty === "1") edited.set(t.dataset.cmdsFor, { value: t.value, focus: document.activeElement === t, at: t.selectionStart });
  const panelScroll = panel.scrollTop;
  const prev = panel.querySelector('[data-part="plan-actions"]');
  const keep = prev && prev.dataset.sig === sig ? prev : null;
  panel.innerHTML = `
    <div class="panel-title">Mục tiêu & cây phân việc <span class="plan-status s-${plan.status}">${esc(PLAN_STATUS[plan.status] ?? plan.status)}</span>${plan.epics?.length ? ` <span class="muted small">${plan.epics.length} epic · ${plan.epics.reduce((n, e) => n + e.subtasks.length, 0)} subtask</span>` : ""}</div>
    <div class="plan-goal${goalOpen ? "" : " clamp-3"}">${esc(plan.goal)}</div>
    ${plan.summary ? `<div class="plan-summary${goalOpen ? "" : " clamp-2"}">${esc(plan.summary)}</div>` : ""}
    ${longGoal ? `<button class="link-btn" data-action="expand" data-key="${esc(goalKey)}">${goalOpen ? ico("chev-up") + " Thu gọn" : ico("chev-down") + " Xem đầy đủ mục tiêu"}</button>` : ""}
    ${plan.reviewRounds ? `<div class="muted small">${plan.reviewRounds} vòng Claude ↔ Gemini</div>` : ""}
    ${plan.status === "approved" && plan.budget ? `<div class="muted small">Lượt gọi AI: ${plan.budget.used}/${plan.budget.limit}</div>` : ""}
    ${body}
    <div data-part="plan-actions"></div>`;
  for (const t of panel.querySelectorAll("[data-plan-own-cmds]")) {
    const e = edited.get(t.dataset.cmdsFor);
    if (!e) continue;
    t.value = e.value;
    t.dataset.dirty = "1";
    if (e.focus) {
      t.focus();
      t.setSelectionRange(e.at, e.at);
    }
  }
  panel.scrollTop = panelScroll;
  const actions = panel.querySelector('[data-part="plan-actions"]');
  if (keep) actions.replaceWith(keep);
  else {
    actions.dataset.sig = sig;
    actions.innerHTML =
      plan.status === "awaiting_approval"
        ? `${planProjectBlock(plan, true)}
           <input class="feedback-input" placeholder="Góp ý nếu từ chối (Sếp sẽ lập lại theo ý này)" data-plan-feedback="${esc(plan.id)}" />
           <div class="decision-row"><button class="btn btn-approve" data-action="plan-approve" data-plan="${esc(plan.id)}">Duyệt kế hoạch: giao việc</button><button class="btn btn-reject" data-action="plan-reject" data-plan="${esc(plan.id)}">Từ chối & lập lại</button></div>`
        : budgetBox(plan);
  }
  const liveEl = panel.querySelector("pre.live");
  if (liveEl) liveEl.scrollTop = liveEl.scrollHeight;
}

function ensureFlowPanel() {
  const panel = $("#flow-panel");
  if (!panel.querySelector("#flow-insights")) {
    panel.innerHTML = `
      <div class="panel-title">Luồng bàn giao & điểm nghẽn
        <button class="btn btn-small-inline rebalance-btn" data-action="rebalance" title="Claude (Sếp) xem tải của từng người và đề xuất gán lại / đổi thứ tự: bạn chọn áp dụng">${ico("scale")}Sếp đề xuất cân tải</button>
      </div>
      <div id="rebalance-box"></div>
      <div id="flow-insights"></div>`;
  }
}

/** Tasks currently in (or that went through) a Claude↔Gemini discuss/reject loop, for the flow panel below. */
function discussionTasks() {
  const out = [];
  for (const slot of state.slots.values()) {
    for (const t of slot.tasks) {
      if (t.queueState === "done") continue;
      if (!t.architectureRounds && !t.reviewRejections) continue;
      out.push({ slotId: slot.id, title: t.title, architectureRounds: t.architectureRounds, reviewRejections: t.reviewRejections, feedback: t.waitingForYou ? undefined : t.lastFeedback });
    }
  }
  return out;
}

function renderFlowPanel() {
  const ins = state.insights;
  ensureFlowPanel();
  const panel = $("#flow-insights");
  if (!ins) return;
  const alerts = ins.alerts.length
    ? ins.alerts.map((a) => `<li class="alert ${a.level}">${a.level === "error" ? ico("ban") : a.level === "warn" ? ico("alert") : ico("info")} ${esc(a.text)}</li>`).join("")
    : `<li class="muted">Không có điểm nghẽn.</li>`;
  const discussions = discussionTasks();
  const discussionsHtml = discussions.length
    ? discussions
        .map(
          (d) =>
            `<li><b data-hover-slot="${esc(d.slotId)}">${d.slotId}</b> ${d.architectureRounds ? `${ico("repeat")} vòng ${d.architectureRounds}` : ""}${d.reviewRejections ? ` ${ico("x")} từ chối ${d.reviewRejections}x` : ""}<div class="flow-title">${esc(d.title)}</div>${d.feedback ? `<div class="flow-reason">${ico("message")} ${esc(truncate(d.feedback, 160))}</div>` : ""}</li>`,
        )
        .join("")
    : `<li class="muted">Không có vòng bàn bạc/từ chối nào đang diễn ra.</li>`;
  const handoffs = ins.handoffs.length
    ? ins.handoffs
        .map((h) => `<li><span class="vtl-time">${esc(fmtTime(h.at))}</span><span class="flow-edge"><b data-hover-slot="${esc(h.from)}">${h.from}</b> → ${h.to.length ? h.to.map((s) => `<b data-hover-slot="${esc(s)}">${s}</b>`).join(", ") : "<i>(không ai phụ thuộc)</i>"}</span><div class="flow-title">${esc(h.title)}</div></li>`)
        .join("")
    : `<li class="muted">Chưa có bàn giao nào.</li>`;
  const waits = ins.waits.length
    ? ins.waits.map((w) => `<li><b data-hover-slot="${esc(w.slotId)}">${w.slotId}</b> chờ ${w.waitingOn.map((s) => `<b data-hover-slot="${esc(s)}">${s}</b>`).join(", ")} · ${fmtDur(w.sinceMs)}<div class="flow-title">${esc(w.title)}</div></li>`).join("")
    : `<li class="muted">Không ai đang chờ đầu vào.</li>`;
  const badge = $("#flow-tab-badge");
  const hot = ins.alerts.filter((a) => a.level !== "info").length + ins.waits.length;
  badge.hidden = !hot;
  badge.textContent = String(hot);
  panel.innerHTML = `
    <div class="panel-sub">Cảnh báo</div><ul class="flow-list">${alerts}</ul>
    <div class="panel-sub">Đang thảo luận / bị từ chối</div><ul class="flow-list">${discussionsHtml}</ul>
    <div class="panel-sub">Bàn giao gần đây</div><ul class="flow-list vtl">${handoffs}</ul>
    <div class="panel-sub">Đang chờ đầu vào</div><ul class="flow-list">${waits}</ul>`;
}

// ---------- boss rebalance proposal ----------
function renderRebalance() {
  ensureFlowPanel();
  const box = $("#rebalance-box");
  const p = state.rebalance;
  $$(".rebalance-btn").forEach((b) => (b.disabled = p?.status === "drafting"));
  if (!p) {
    box.innerHTML = "";
    box.dataset.sig = "";
    return;
  }
  // Rebuilt only when the proposal itself changes, so ticked boxes survive live updates.
  const sig = `${p.id}|${p.status}|${p.moves.length}|${p.notes.length}|${p.activity?.state ?? ""}`;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  const notes = p.notes.length ? details(`rbn:${p.id}`, `Đã loại ${p.notes.length} đề xuất không hợp lệ / không áp dụng được`, `<ul class="ac">${p.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`) : "";
  const close = `<button class="btn btn-small-inline" data-action="rebalance-dismiss">Đóng</button>`;
  let inner = "";
  if (p.status === "drafting") {
    const live = liveText("rebalance", "", p.liveTail, p.liveTotal);
    inner = `<div class="activity running">${p.activity ? `${ico("clock")} <span class="elapsed" data-since="${esc(p.activity.since)}">${elapsed(p.activity.since)}</span> · Claude ${p.activity.state === "waiting" ? "đang chờ lượt" : "đang phân tích tải"}` : "Đang chuẩn bị…"}</div><pre class="live" data-live="rebalance">${esc(live || "…")}</pre>`;
  } else if (p.status === "failed") {
    inner = `<div class="feedback-box is-error">${ico("alert")} ${esc(p.error)}</div><div class="row-inline"><button class="btn btn-small-inline" data-action="rebalance">${ico("refresh")} Đề xuất lại</button>${close}</div>`;
  } else if (p.status === "applied") {
    inner = `<div class="rb-done">${ico("check")} Đã áp dụng ${p.applied}/${p.moves.length} đề xuất.</div>${notes}<div class="row-inline">${close}</div>`;
  } else if (!p.moves.length) {
    inner = `<div class="why">${esc(p.summary || "Sếp thấy phân bổ hiện tại ổn, không cần thay đổi.")}</div>${notes}<div class="row-inline">${close}</div>`;
  } else {
    inner = `
      ${p.summary ? `<div class="why">${esc(p.summary)}</div>` : ""}
      <div class="rb-moves">${p.moves
        .map(
          (m, i) => `<label class="rb-move">
            <input type="checkbox" data-rb-idx="${i}" checked />
            <span class="rb-main">
              <span class="rb-route">${m.kind === "priority" ? `${ico("up")} Ưu tiên lên đầu trong <b data-hover-slot="${esc(m.to)}">${m.to}</b>` : `<b data-hover-slot="${esc(m.from)}">${m.from}</b> → <b data-hover-slot="${esc(m.to)}">${m.to}</b>`}</span>
              <span class="rb-title">${esc(m.title)}</span>
              <span class="why">${esc(m.reason)}</span>
            </span>
          </label>`,
        )
        .join("")}</div>
      ${notes}
      <div class="decision-row"><button class="btn btn-approve" data-action="rebalance-apply" data-id="${esc(p.id)}">Áp dụng đề xuất đã chọn</button><button class="btn btn-ghost" data-action="rebalance-dismiss">Bỏ qua</button></div>`;
  }
  box.innerHTML = `<div class="rb"><div class="panel-sub">${ico("scale")} Đề xuất cân tải của Sếp</div>${inner}</div>`;
}
