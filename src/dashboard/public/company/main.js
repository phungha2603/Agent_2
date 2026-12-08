// Company page: status loading, SSE, startup.
// ---------- data ----------
function applyStatus(data) {
  state.slots = new Map(data.slots.map((s) => [s.id, s]));
  state.plan = data.plan;
  state.teamsDef = data.teams ?? [];
  state.lessons = data.lessons ?? { pending: {}, accepted: {} };
  renderLessonBadges();
  const dirInput = $("#project-dir-input");
  state.projectsRoot = data.settings?.projectsRoot || null;
  const gh = $("#opt-github");
  if (gh) {
    gh.disabled = !data.settings?.githubAvailable;
    $("#opt-github-label").title = gh.disabled
      ? "Chưa dùng được: cần đăng nhập GitHub CLI (gh auth login) rồi khởi động lại dashboard."
      : "Khi duyệt kế hoạch: tạo repo GitHub riêng tư cho dự án; mỗi task được duyệt sẽ được commit và push lên đó.";
  }
  if (dirInput && state.projectsRoot) {
    dirInput.placeholder = `Để trống = thư mục mới riêng trong ${state.projectsRoot}`;
  } else if (dirInput && !dirInput.value && !dirInput.dataset.filled && data.settings?.defaultProjectDir) {
    dirInput.value = data.settings.defaultProjectDir;
    dirInput.dataset.filled = "1";
  }
  state.engines = data.engines;
  state.telemetry = data.telemetry;
  state.insights = data.insights;
  state.control = data.control;
  state.rebalance = data.rebalance;
  renderTelemetry();
  renderCompanyDirectives();
  renderOrg();
  renderPlanPanel();
  renderFlowPanel();
  renderRebalance();
  renderReviewBadges();
  renderFocusChip();
  renderInbox();
  if (state.view === "flow") renderFlowView();
  scheduleA11y();
}

let statusLoaded = false;
async function loadStatus() {
  loadAgyQuota();
  try {
    const res = await fetch("/api/status");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    applyStatus(await res.json());
    statusLoaded = true;
    return true;
  } catch (err) {
    const conn = $("#conn");
    if (conn) {
      conn.textContent = "Không tải được trạng thái, đang thử lại";
      conn.className = "conn bad";
    }
    console.warn("loadStatus:", err);
    return false;
  }
}

const rerenderFlow = debounce(() => state.view === "flow" && renderFlowView(), 300);

const renderTelemetryOnce = debounce(() => renderTelemetry(), 40);

/** After a reconnect, whatever the CEO is looking at may have changed while no events arrived. */
function resyncOpenViews() {
  if (state.view === "timeline") loadTimeline();
  if (state.view === "artifacts") loadArtifacts();
  if (state.view === "roles") loadScoreboard();
  if (state.view === "talk") loadTalk();
  if (state.drawer.taskId) loadDrawer();
  if (state.role.slotId) loadRole(state.role.slotId);
  if (typeof loadNavBadges === "function") loadNavBadges();
}

/** An event whose data is damaged or whose handler throws is logged and skipped; it must not stop the next event. */
function onEvent(es, name, fn) {
  es.addEventListener(name, (e) => {
    try {
      fn(e);
    } catch (err) {
      console.warn(`SSE ${name}:`, err);
    }
  });
}

function connect() {
  let reconnected = false;
  const es = new EventSource("/api/events?topic=company");
  const conn = $("#conn");
  es.addEventListener("open", () => {
    conn.textContent = "Trực tiếp";
    conn.className = "conn ok";
    // The first load has just run (or is running); only a reconnect needs to resync what was missed.
    if (statusLoaded || reconnected) {
      loadStatus();
      resyncOpenViews();
    }
    reconnected = true;
  });
  es.addEventListener("error", () => {
    conn.textContent = "Mất kết nối, đang thử lại";
    conn.className = "conn bad";
  });
  onEvent(es, "slot", (e) => {
    const slot = JSON.parse(e.data);
    if (!slot) return;
    state.slots.set(slot.id, slot);
    updateCard(slot);
    refreshTeamOf(slot.id);
    renderReviewBadges();
    if (state.inbox.open) renderInbox();
    scheduleA11y();
    scheduleEdges();
    rerenderFlow();
    refreshTimeline();
    refreshArtifacts();
    const dt = state.drawer.taskId && slot.tasks.find((t) => t.id === state.drawer.taskId);
    if (dt && drawerSig(dt) !== state.drawer.sig) refreshDrawer();
  });
  onEvent(es, "plan", (e) => {
    state.plan = JSON.parse(e.data);
    renderPlanPanel();
    renderComposer();
    renderDoneBanner();
    renderReviewBadges();
    if (state.inbox.open) renderInbox();
    const boss = [...state.slots.values()].find((s) => s.isBoss);
    if (boss) updateCard(boss);
    rerenderFlow();
  });
  onEvent(es, "engines", (e) => {
    state.engines = JSON.parse(e.data);
    renderTelemetry();
    if (state.engineModal && !$("#modal").hidden) renderEngineModal();
  });
  onEvent(es, "telemetry", (e) => {
    state.telemetry = JSON.parse(e.data);
    renderTelemetryOnce();
  });
  onEvent(es, "insights", (e) => {
    state.insights = JSON.parse(e.data);
    renderFlowPanel();
  });
  onEvent(es, "rebalance", (e) => {
    const next = JSON.parse(e.data);
    const was = state.rebalance?.status;
    state.rebalance = next;
    renderRebalance();
    renderReviewBadges();
    if (state.inbox.open) renderInbox();
    if (was === "drafting" && next?.status === "ready") {
      toast(next.moves.length ? `Sếp đề xuất ${next.moves.length} thay đổi: chọn và bấm Áp dụng.` : "Sếp thấy phân bổ hiện tại ổn.");
    }
  });
  onEvent(es, "agyQuota", (e) => {
    const was = state.agyQuota;
    state.agyQuota = JSON.parse(e.data);
    renderAgyBanner();
    if (was && !state.agyQuota) toast("Hạn mức agy đã reset: các bước của Gemini quay lại agy.");
  });
  onEvent(es, "control", (e) => {
    state.control = JSON.parse(e.data);
    renderTelemetryOnce(); // arrives with "telemetry" in one burst: drawn once
    renderCompanyDirectives();
  });
  onEvent(es, "lessons", (e) => {
    const before = state.lessons;
    state.lessons = JSON.parse(e.data) ?? { pending: {}, accepted: {} };
    renderLessonBadges();
    // Only the cards whose lesson counts changed are redrawn, not all sixteen.
    for (const slot of state.slots.values()) {
      const same = (before.pending?.[slot.id] ?? 0) === (state.lessons.pending?.[slot.id] ?? 0) && (before.accepted?.[slot.id] ?? 0) === (state.lessons.accepted?.[slot.id] ?? 0);
      if (!same) updateCard(slot);
    }
    if (state.role.slotId) loadRole(state.role.slotId);
    if (state.view === "roles") loadScoreboard();
  });
  // A call finished and was logged: the conversation view picks it up.
  es.addEventListener("call", refreshTalk);
  // A task starting or stopping shows or hides its "đang trả lời" bubble.
  es.addEventListener("slot", rerenderTalk);
  onEvent(es, "live", (e) => {
    const { id, stage, start, text } = JSON.parse(e.data);
    const next = appendLive(id, stage, start, text);
    for (const el of document.querySelectorAll(`pre.live[data-live="${CSS.escape(id)}"]`)) {
      el.textContent = next;
      el.scrollTop = el.scrollHeight;
    }
  });
}

setInterval(() => {
  if (document.hidden) return; // nobody is looking: no work for a hidden tab
  for (const el of document.querySelectorAll(".elapsed[data-since]")) el.textContent = elapsed(el.dataset.since);
  const clock = $(".run-clock");
  if (clock && !clock.dataset.end) clock.textContent = fmtDur(Date.now() - new Date(clock.dataset.start).getTime());
  const agyCount = $(".agy-count");
  if (agyCount) agyCount.textContent = agyLeft(state.agyQuota);
}, 1000);
setInterval(() => !document.hidden && state.view === "timeline" && renderTimeline(), 5000);
window.addEventListener("resize", scheduleEdges);
// Opening or closing a <details> inside a column moves every card below it, so the lines must follow.
$("#org").addEventListener("toggle", scheduleEdges, true);
new ResizeObserver(scheduleEdges).observe($("#org"));
renderSideTabs();
applyOrgDensity();
for (const b of $$(".tabs .tab, .side-tab")) b.setAttribute("role", "tab");
setView(state.view);

// Clickable cards that are not buttons (task cards, flow cards, tree rows) become keyboard-reachable, and icon-only buttons get a name.
function enhanceA11y(root) {
  for (const el of root.querySelectorAll('[data-action="open-drawer"]:not(button):not(a)')) {
    if (el.hasAttribute("tabindex")) continue;
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
  }
  for (const b of root.querySelectorAll("button[title]:not([aria-label])")) if (!b.textContent.trim()) b.setAttribute("aria-label", b.title);
}
enhanceA11y(document);
// Re-run only after a render, never from a MutationObserver: that fired on every elapsed-clock tick and every live-output chunk.
var a11yPending = false; // var: setView() calls scheduleA11y() once before this line runs at startup
function scheduleA11y() {
  if (a11yPending) return;
  a11yPending = true;
  requestAnimationFrame(() => {
    a11yPending = false;
    enhanceA11y(document);
  });
}
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.('[data-action="open-drawer"][role="button"]') && !e.isComposing) {
    e.preventDefault();
    e.target.click();
  }
});

// Connect whether or not the first load worked: EventSource retries by itself and its "open" loads the status again.
loadStatus().finally(() => {
  connect();
  // Links from a phone notification: /?task=<id> opens that task, /?inbox=waiting opens the approval inbox.
  const params = new URLSearchParams(location.search);
  if (params.get("task")) openDrawer(params.get("task"));
  else if (params.get("inbox")) {
    state.inbox.open = true;
    state.inbox.tab = params.get("inbox") === "waiting" ? "waiting" : state.inbox.tab;
    renderInbox();
  }
});

// ---------- "Model đang dùng": which model each step and each role runs on, shown in a modal opened from the engines row ----------
const MODEL_VIA_CLASS = { agy: "via-agy", Muse: "via-muse", mock: "via-mock", API: "via-claude", "Claude CLI": "via-claude" };
const MODEL_TIER_LABEL = { light: "Nhẹ", standard: "Chuẩn", strong: "Mạnh" };

function modelPill(model) {
  const mock = model === "agent giả";
  return `<code class="mdl-pill${mock ? " is-mock" : ""}">${esc(model)}</code>`;
}

function modelsStepsHtml(steps) {
  return `<div class="mdl-steps">${steps
    .map(
      (r) =>
        `<div class="mdl-step"><div class="mdl-step-name">${esc(r.step)}</div>${modelPill(r.model)}<span class="mdl-via ${MODEL_VIA_CLASS[r.via] ?? ""}">${esc(r.via)}</span></div>`,
    )
    .join("")}</div>`;
}

function modelsRolesHtml(roles) {
  const groups = [];
  for (const r of roles) {
    let g = groups.find((x) => x.team === r.team);
    if (!g) groups.push((g = { team: r.team, name: r.teamName, rows: [] }));
    g.rows.push(r);
  }
  return groups
    .map(
      (g) =>
        `<div class="mdl-group"><div class="mdl-group-name">${esc(g.name)}</div>${g.rows
          .map(
            (r) =>
              `<div class="mdl-role"><span class="mdl-role-id">${esc(r.id)}</span><span class="mdl-role-name">${esc(r.name)}</span><span class="mdl-tier tier-${r.tier}">${MODEL_TIER_LABEL[r.tier]}</span><span class="mdl-role-model"><small>Thiết kế</small>${modelPill(r.architecture)}</span><span class="mdl-role-model"><small>Review</small>${modelPill(r.review)}</span></div>`,
          )
          .join("")}</div>`,
    )
    .join("");
}

async function openModelsModal() {
  openModal(`<div class="modal-title mdl-wrap">${ico("settings")}Model đang dùng</div><div id="models-body" class="models-body muted small">Đang tải…</div><div class="decision-row"><button class="btn btn-ghost" data-action="modal-close">Đóng</button></div>`);
  const res = await fetchJsonOrError("/api/models");
  const body = $("#models-body");
  if (!body) return;
  if (!res || !Array.isArray(res.steps)) {
    body.innerHTML = `<div class="feedback-box is-error">${esc(res?.error ?? "Không tải được.")}</div>`;
    return;
  }
  body.className = "models-body";
  body.innerHTML = `<div class="mdl-section">Theo bước của pipeline</div>${modelsStepsHtml(res.steps)}<div class="mdl-section">Theo vị trí (Claude)</div><div class="mdl-note">Viết code luôn chạy qua Muse. Vị trí Mạnh dùng model mạnh cho cả thiết kế và review; vị trí Nhẹ chỉ nhẹ ở bước thiết kế; vị trí Chuẩn dùng model mặc định.</div>${modelsRolesHtml(res.roles ?? [])}`;
}
