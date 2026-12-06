// Company page: focus, engine queues and the approval inbox (list + detail).
// ---------- focus, engine slots, review inbox ----------
/** The agent itself plus everyone it takes input from, hands output to, or was assigned by / assigns to. */
function relatedSlots(id) {
  const out = new Set([id]);
  const s = state.slots.get(id);
  if (!s) return out;
  s.inFrom.forEach((x) => out.add(x));
  s.outTo.forEach((x) => out.add(x));
  if (s.isBoss) {
    for (const o of state.slots.values()) if (o.tasks.some((t) => t.assignedBy?.startsWith("AG-01"))) out.add(o.id);
  } else if (s.tasks.some((t) => t.assignedBy?.startsWith("AG-01"))) {
    out.add("AG-01");
  }
  return out;
}

function setFocus(slotId) {
  state.focusSlot = slotId;
  state.tl.agents = slotId ? relatedSlots(slotId) : null;
  renderFocusChip();
  for (const slot of state.slots.values()) updateCard(slot);
  drawEdges();
  if (state.view === "flow") renderFlowView();
  if (state.view === "timeline") renderTimeline();
}

function renderFocusChip() {
  const chip = $("#focus-chip");
  const s = state.focusSlot && state.slots.get(state.focusSlot);
  chip.hidden = !s;
  if (s) chip.innerHTML = `${ico("target")} Tập trung: <b>${s.id}</b> ${esc(s.name.replace(/^AI /, ""))} <span class="muted">(+${relatedSlots(s.id).size - 1} liên quan)</span> <button class="x" data-action="focus-clear" title="Bỏ tập trung (Esc)" aria-label="Bỏ tập trung">${ico("x")}</button>`;
}

const ENGINE_HINT = { claude: "Claude", gemini: "Gemini", muse: "Muse", workspace: "Thư mục dự án" };
/** Which engine the running task is on right now: or which slot queue it is waiting in, and where. */
function engineBadge(t) {
  if (!t) return "";
  const q = t.engineQueue;
  if (!q) return `<span class="eng-badge eng-none" title="Bước này không gọi AI (ví dụ đang chạy build/test hoặc chuyển bước)">${ico("settings")} ${esc(stageVi(t.stage))}</span>`;
  const name = ENGINE_HINT[q.engine] ?? q.engine;
  if (q.state === "running") {
    return `<button class="eng-badge eng-${q.engine}" data-action="engine-open" data-engine="${esc(q.engine)}" title="Đang dùng ${esc(name)}: bấm để xem hàng đợi của engine này">${ico("dot")} ${esc(name)}</button>`;
  }
  return `<span class="eng-badge waiting eng-${q.engine}"><button class="eng-link" data-action="engine-open" data-engine="${esc(q.engine)}" title="Đang chờ tới lượt dùng ${esc(name)}: bấm để xem hàng đợi">${ico("hourglass")} Chờ slot ${esc(name)} #${q.position}/${q.of}</button>${
    q.position > 1 ? `<button class="mini" data-action="promote" data-engine="${esc(q.engine)}" data-id="${esc(t.id)}" title="Ưu tiên lượt này lên đầu hàng đợi ${esc(name)}" aria-label="Ưu tiên lượt này">${ico("up")}</button>` : ""
  }</span>`;
}

function renderEngineModal() {
  const name = state.engineModal;
  if (!name || !state.engines?.[name]) return;
  const e = state.engines[name];
  const row = (x, i, waiting) => `
    <div class="eq-row">
      <span class="eq-pos">${waiting ? `#${i + 1}` : ico("dot")}</span>
      ${x.slotId ? ownerChip(x.slotId) : ""}
      <span class="eq-title" ${x.id.includes(":") || x.id === "rebalance" ? "" : `data-action="open-drawer" data-task="${esc(x.id)}"`}>${esc(x.label)}</span>
      ${x.since ? `<span class="muted small">${waiting ? "chờ" : "chạy"} <span class="elapsed" data-since="${esc(x.since)}">${elapsed(x.since)}</span></span>` : ""}
      ${waiting && i > 0 ? `<button class="btn btn-small-inline" data-action="promote" data-engine="${esc(name)}" data-id="${esc(x.id)}">${ico("up")}Ưu tiên</button>` : ""}
    </div>`;
  openModal(`
    <div class="modal-title">Hàng đợi ${esc(ENGINE_LABEL[name] ?? name)} · ${e.running}/${e.limit} đang chạy${e.waiting ? ` · ${e.waiting} đang chờ` : ""}</div>
    <div class="muted small">${name === "muse" ? (e.limit > 1 ? `Bể ${e.limit} tài khoản Muse: mỗi tài khoản 1 trình duyệt, chạy song song tối đa ${e.limit} lượt.` : "Muse chỉ có 1 trình duyệt nên luôn chạy từng lượt một.") : name === "workspace" ? "Bước ghi file + build/test của các task dùng chung thư mục dự án nên chạy lần lượt (không tính lúc đang chờ Muse trả lời)." : `Tối đa ${e.limit} lượt cùng lúc (đổi trong .env).`} Ưu tiên chỉ đổi thứ tự chờ, không đổi engine: mỗi bước vẫn do đúng vai trò của nó thực hiện.</div>
    <div class="panel-sub">Đang chạy</div>
    ${e.queue.running.map((x, i) => row(x, i, false)).join("") || `<div class="muted small">Không có.</div>`}
    <div class="panel-sub">Đang chờ (theo thứ tự được phục vụ)</div>
    ${e.queue.waiting.map((x, i) => row(x, i, true)).join("") || `<div class="muted small">Không ai đang chờ.</div>`}
    <div class="decision-row"><button class="btn btn-ghost" data-action="modal-close">Đóng</button></div>`);
}

function saveSnoozed() {
  localStorage.setItem("dash-snoozed", JSON.stringify([...state.snoozed]));
}

function inboxData() {
  const waiting = [];
  const reviewing = [];
  const snoozed = [];
  const waitingIds = new Set();
  for (const slot of state.slots.values()) {
    for (const t of slot.tasks) {
      if (t.queueState === "waiting_you") {
        waitingIds.add(t.id);
        (state.snoozed.has(t.id) ? snoozed : waiting).push({ slot, t });
      }
      if ((t.stage === "architecture_review" || t.stage === "review_gemini") && (t.queueState === "running" || t.queueState === "queued")) reviewing.push({ slot, t });
    }
  }
  // Pruned only once the status has loaded, or an empty first render would forget everything that was set aside.
  if (statusLoaded) {
    const before = state.snoozed.size;
    for (const id of [...state.snoozed]) if (!waitingIds.has(id)) state.snoozed.delete(id);
    if (state.snoozed.size !== before) saveSnoozed();
  }
  waiting.sort((a, b) => (a.t.waitingSince ?? "").localeCompare(b.t.waitingSince ?? ""));
  const plan = state.plan;
  const planWaiting = plan?.status === "awaiting_approval";
  const planReviewing = plan?.status === "drafting" && /Gemini/.test(plan.phase ?? "");
  const rb = state.rebalance;
  const rbWaiting = rb?.status === "ready" && rb.moves.length > 0;
  return {
    waiting,
    reviewing,
    snoozed,
    planWaiting,
    planReviewing,
    rbWaiting,
    waitingCount: waiting.length + (planWaiting ? 1 : 0) + (rbWaiting ? 1 : 0),
    reviewingCount: reviewing.length + (planReviewing ? 1 : 0),
  };
}

function renderReviewBadges() {
  const d = inboxData();
  renderAuditorCount();
  const bar = $("#co-mobile-bar");
  if (bar) {
    bar.hidden = !d.waitingCount;
    $("button", bar).innerHTML = `${ico("hand")}Chờ bạn duyệt (${d.waitingCount}) ${ico("chev-right")} Mở hộp duyệt`;
  }
  $("#review-badges").innerHTML = `
    <button class="rv-badge rv-reviewing${d.reviewingCount ? " has" : ""}" data-action="inbox-open" data-tab="reviewing" title="Các bước Gemini đang thẩm định (thiết kế, code, kế hoạch)">${ico("search")}Đang thẩm định <b>${d.reviewingCount}</b></button>
    <button class="rv-badge rv-waiting${d.waitingCount ? " has" : ""}" data-action="inbox-open" data-tab="waiting" title="Các mục đang chờ bạn quyết định: bấm để duyệt nhanh">${ico("hand")}Chờ bạn duyệt <b>${d.waitingCount}</b>${d.snoozed.length ? ` <span class="muted">(+${d.snoozed.length} để sau)</span>` : ""}</button>`;
}

const STAGE_VI = {
  ideation: "Ý tưởng", checkpoint_idea: "Chờ duyệt ý tưởng", architecture: "Thiết kế", architecture_review: "Thẩm định thiết kế",
  implementation: "Viết code", verification: "Kiểm tra", review_gemini: "Gemini review", review_claude: "Claude review",
  checkpoint_final: "Chờ duyệt cuối", done: "Xong", rejected: "Bị trả về",
};
const stageVi = (stage) => STAGE_VI[stage] ?? stage;
const VERDICT_VI = { approve: "Duyệt", reject: "Trả về", passed: "Đạt", failed: "Không đạt" };
const verdictVi = (v) => VERDICT_VI[v] ?? v;

function verdictChip(v, label) {
  const cls = v === "approve" || v === "passed" ? "ok" : v === "reject" || v === "failed" ? "bad" : "na";
  const mark = cls === "ok" ? ico("check") : cls === "bad" ? ico("x") : "—";
  return `<span class="rv-chip ${cls}">${label} ${mark}</span>`;
}

function inboxWaitingItem({ slot, t }, snoozed, wide = false) {
  const final = t.stage === "checkpoint_final";
  const r = t.review;
  const body = final
    ? `<div class="rv-chips">${verdictChip(r.verification, "Build/test")}${verdictChip(r.gemini, r.geminiStandIn ? "Claude (thay Gemini)" : "Gemini")}${verdictChip(r.claude, "Claude chốt")}${t.acceptanceCriteria.length ? `<span class="rv-chip na">${t.acceptanceCriteria.length} tiêu chí</span>` : ""}${t.gated ? `<span class="rv-chip gate">${ico("lock")} cổng duyệt</span>` : ""}</div>${alertsBlock(t)}${t.lastFeedback ? details(`rvfb:${t.id}`, "Phản hồi gần nhất", `<div class="feedback-box">${esc(t.lastFeedback)}</div>`) : ""}`
    : wide
      ? ""
      : `<div class="rv-brief">${esc((t.checkpointBrief || "").slice(0, 420))}${(t.checkpointBrief || "").length > 420 ? "…" : ""}</div>`;
  const changes = final && t.changes
    ? `<div class="rv-changes small"><b>${t.changes.files.length} file:</b> ${t.changes.files.map((f) => `<code>${esc(f.path)}</code> ${f.deleted ? "(xoá)" : `<span class="muted">${f.lines} dòng</span>`}`).join(" · ")}</div>${t.changes.verifyTail ? details(`rvlog:${t.id}`, "Cuối nhật ký kiểm tra", `<pre class="out-pre">${esc(t.changes.verifyTail)}</pre>`, "small") : ""}`
    : "";
  return `
    <div class="rv-item" data-rv-task="${esc(t.id)}">
      <div class="rv-head">${ownerChip(slot.id)} <span class="qstate q-waiting_you">${final ? "Duyệt kết quả" : "Duyệt ý tưởng"}</span>${t.waitingSince ? `<span class="muted small">chờ <span class="elapsed" data-since="${esc(t.waitingSince)}">${elapsed(t.waitingSince)}</span></span>` : ""}</div>
      <div class="rv-title">${esc(t.title)}</div>
      ${body}
      ${changes}
      ${snoozed
        ? `<div class="row-inline"><button class="btn btn-small-inline" data-action="unsnooze" data-task="${esc(t.id)}">Đưa lại vào danh sách</button><button class="btn btn-small-inline" data-action="open-drawer" data-task="${esc(t.id)}">Chi tiết</button></div>`
        : `${wide ? inboxQuickView(t) : ""}<div class="rv-decision"><textarea rows="1" data-keep="rv:${esc(t.id)}" data-feedback-for="${esc(t.id)}" placeholder="${final ? "Yêu cầu sửa / lý do từ chối (tuỳ chọn)" : "Lý do từ chối (tuỳ chọn)"}"></textarea>
      <div class="decision-row">
        <button class="btn btn-approve" data-action="approve" data-task="${esc(t.id)}">Duyệt</button>
        ${final ? `<button class="btn btn-revise" data-action="revise" data-task="${esc(t.id)}">Yêu cầu sửa</button>` : ""}
        <button class="btn btn-reject" data-action="reject" data-task="${esc(t.id)}">Từ chối</button>
        <button class="btn btn-ghost" data-action="snooze" data-task="${esc(t.id)}" title="Để sau: ẩn khỏi danh sách, task vẫn chờ bạn">Bỏ qua</button>
        <button class="btn btn-ghost" data-action="open-drawer" data-task="${esc(t.id)}">${wide ? "Mở đầy đủ" : "Chi tiết"}</button>
      </div></div>`}
    </div>`;
}

/** Read the design, Muse's work and the check log without opening the task drawer on top of the inbox. Loaded once per task and stage. */
const QV_TABS = [["summary", "Tóm tắt"], ["spec", "Thiết kế"], ["impl", "Bài làm Muse"], ["verify", "Nhật ký kiểm tra"]];
function inboxDetailKey(t) {
  return `${t.id}|${t.stage}`;
}
async function loadInboxDetail(t) {
  const key = inboxDetailKey(t);
  if (state.inbox.detail.has(key)) return;
  state.inbox.detail.set(key, "loading");
  const res = await fetchJsonOrError(`/api/tasks/${encodeURIComponent(t.id)}/detail`);
  state.inbox.detail.set(key, res.error ? { error: res.error } : (res.task?.context ?? {}));
  state.inbox.sig = "";
  renderInbox();
}
function inboxQuickView(t) {
  const key = inboxDetailKey(t);
  const data = state.inbox.detail.get(key);
  if (data === undefined) loadInboxDetail(t);
  const tab = state.inbox.qv;
  let content;
  if (data === undefined || data === "loading") content = `<div class="muted small">Đang tải…</div>`;
  else if (data.error) content = `<div class="feedback-box is-error">${esc(data.error)}</div>`;
  else if (tab === "summary") content = data.ideaBrief || t.checkpointBrief ? `<div class="md">${miniMarkdown(data.ideaBrief || t.checkpointBrief)}</div>` : `<div class="muted small">Chưa có tóm tắt.</div>`;
  else if (tab === "spec") content = data.architectureSpec ? `<div class="md">${miniMarkdown(data.architectureSpec)}</div>` : `<div class="muted small">Chưa có thiết kế.</div>`;
  else if (tab === "impl") content = data.implementationDiff ? `<pre class="out-pre">${esc(data.implementationDiff)}</pre>` : `<div class="muted small">Chưa có bài làm.</div>`;
  else content = data.verificationLog ? `<pre class="out-pre">${esc(data.verificationLog)}</pre>` : `<div class="muted small">Chưa có nhật ký kiểm tra.</div>`;
  return `<div class="qv"><div class="qv-tabs" role="tablist">${QV_TABS.map(([k, label]) => `<button class="qv-tab${tab === k ? " active" : ""}" role="tab" aria-selected="${tab === k}" data-action="qv-tab" data-tab="${k}">${label}</button>`).join("")}</div><div class="qv-body">${content}</div></div>`;
}

/** Everything in "Chờ bạn duyệt" as one ordered list: the list on the left and the detail on the right share it. */
function waitingEntries(d) {
  const out = [];
  if (d.planWaiting) out.push({ key: "plan", owner: "AG-01", label: "Duyệt kế hoạch", title: state.plan.goal });
  if (d.rbWaiting) out.push({ key: "rb", owner: "AG-01", label: "Đề xuất cân tải", title: `${state.rebalance.moves.length} thay đổi được đề xuất` });
  for (const x of d.waiting) out.push({ key: x.t.id, owner: x.slot.id, label: x.t.stage === "checkpoint_final" ? "Duyệt kết quả" : "Duyệt ý tưởng", title: x.t.title, x });
  return out;
}

function inboxPlanDetail() {
  const plan = state.plan;
  const subs = (plan.epics ?? []).reduce((n, e) => n + e.subtasks.length, 0);
  const tree = (plan.epics ?? [])
    .map((e) => `<div class="epic"><div class="epic-head"><b>${esc(e.id)}</b> ${esc(e.title)} ${ownerChip(e.owner, true)}</div>${e.subtasks.map((st) => `<div class="small"><b>${esc(st.id)}</b> ${esc(st.title)} ${ownerChip(st.owner)}</div>`).join("")}</div>`)
    .join("");
  return `<div class="rv-item rv-plan">
    <div class="rv-head"><span class="owner lead">AG-01</span> <span class="qstate q-waiting_you">Duyệt kế hoạch</span></div>
    <div class="rv-title">${esc(plan.goal)}</div>
    <div class="rv-brief">${esc(plan.summary ?? "")} · ${plan.epics?.length ?? 0} epic, ${subs} subtask${plan.unresolvedReview ? " · " + ico("alert") + " Gemini còn ý kiến" : ""}</div>
    ${plan.unresolvedReview ? `<div class="feedback-box">${esc(plan.unresolvedReview)}</div>` : ""}
    ${planProjectBlock(plan, true)}
    <div class="qv"><div class="qv-body">${tree || `<div class="muted small">Chưa có cây việc.</div>`}</div></div>
    <div class="rv-decision"><textarea rows="1" data-keep="rv:plan" data-plan-feedback="${esc(plan.id)}" placeholder="Góp ý nếu từ chối (Sếp sẽ lập lại theo ý này)"></textarea>
    <div class="decision-row"><button class="btn btn-approve" data-action="plan-approve" data-plan="${esc(plan.id)}">Duyệt kế hoạch</button><button class="btn btn-reject" data-action="plan-reject" data-plan="${esc(plan.id)}">Từ chối & lập lại</button><button class="btn btn-ghost" data-action="goto-panel" data-target="plan-panel">Mở đầy đủ</button></div></div></div>`;
}

function renderInbox() {
  const panel = $("#inbox");
  if (!state.inbox.open) {
    panel.hidden = true;
    $("#inbox-backdrop").hidden = true;
    releaseFocus(panel);
    return;
  }
  trapFocus(panel);
  panel.hidden = false;
  $("#inbox-backdrop").hidden = false;
  const d = inboxData();
  const tab = state.inbox.tab;
  const sig = JSON.stringify([
    tab,
    d.waiting.map((x) => [x.t.id, x.t.stage]),
    d.snoozed.map((x) => x.t.id),
    d.reviewing.map((x) => [x.t.id, x.t.stage, x.t.queueState, x.t.activity?.state]),
    d.planWaiting,
    d.planReviewing,
    d.rbWaiting,
    state.inbox.sel,
    state.inbox.qv,
    state.plan?.status === "awaiting_approval" ? state.plan.id : null,
    [...state.inbox.detail.keys()].map((k) => k + (state.inbox.detail.get(k) === "loading" ? "…" : "")),
  ]);
  if (sig === state.inbox.sig) return;
  state.inbox.sig = sig;
  const keep = {};
  for (const el of $$("#inbox [data-keep]")) keep[el.dataset.keep] = el.value;
  const scrolls = ["#inbox .drawer-body", "#inbox .inbox-list", "#inbox .inbox-detail"].map((q) => $(q)?.scrollTop ?? 0);

  let html = "";
  if (tab === "waiting") {
    const waitingN = approveAllCount();
    const entries = waitingEntries(d);
    if (entries.length) {
      let idx = entries.findIndex((x) => x.key === state.inbox.sel);
      if (idx < 0) idx = Math.max(0, Math.min(state.inbox.cur ?? 0, entries.length - 1));
      state.inbox.cur = idx;
      state.inbox.sel = entries[idx].key;
      const cur = entries[idx];
      const list = entries
        .map((x) => `<button class="rv-li${x.key === cur.key ? " active" : ""}" data-action="inbox-select" data-key="${esc(x.key)}" aria-current="${x.key === cur.key}"><span class="rv-li-head">${ownerChip(x.owner)}<span class="qstate q-waiting_you">${esc(x.label)}</span></span><span class="rv-li-title">${esc(x.title)}</span></button>`)
        .join("");
      const detail = cur.key === "plan" ? inboxPlanDetail() : cur.key === "rb"
        ? `<div class="rv-item"><div class="rv-head"><span class="owner lead">AG-01</span> <span class="qstate q-waiting_you">Đề xuất cân tải</span></div><div class="rv-title">${esc(cur.title)}</div><div class="rv-brief">${esc(state.rebalance.summary)}</div><div class="decision-row"><button class="btn btn-small-inline" data-action="goto-panel" data-target="rebalance-box">Xem & chọn áp dụng</button></div></div>`
        : inboxWaitingItem(cur.x, false, true);
      html = `<div class="inbox-split"><nav class="inbox-list" aria-label="Các mục chờ duyệt">${waitingN >= 2 ? `<div class="inbox-bulk"><span class="muted small">${waitingN} mục đang chờ bạn</span><button class="btn btn-approve" data-action="approve-all" data-count="${waitingN}">${ico("check")}Duyệt tất cả (${waitingN})</button></div>` : ""}${list}</nav><section class="inbox-detail" aria-label="Chi tiết mục đang chọn">${detail}</section></div>`;
    }
    if (!html) html = `<div class="muted">Không có gì đang chờ bạn. </div>`;
  } else if (tab === "reviewing") {
    if (d.planReviewing) html += `<div class="rv-item"><div class="rv-head"><span class="owner lead">AG-01</span> <span class="qstate q-running">Gemini thẩm định kế hoạch</span></div><div class="rv-title">${esc(state.plan.goal)}</div><div class="muted small">${esc(state.plan.phase)}</div></div>`;
    html += d.reviewing
      .map(
        ({ slot, t }) => `<div class="rv-item" tabindex="0" role="button" data-action="open-drawer" data-task="${esc(t.id)}">
        <div class="rv-head">${ownerChip(slot.id)} <span class="qstate q-${t.queueState}">${t.stage === "architecture_review" ? "Gemini thẩm định thiết kế" : "Gemini review code"}</span>${t.activity ? `<span class="muted small">${t.activity.state === "waiting" ? `chờ slot ${ENGINE_LABEL[t.activity.engine]}` : ENGINE_LABEL[t.activity.engine]} <span class="elapsed" data-since="${esc(t.activity.since)}">${elapsed(t.activity.since)}</span></span>` : t.queueState === "queued" ? `<span class="muted small">trong hàng đợi</span>` : ""}</div>
        <div class="rv-title">${esc(t.title)}</div>
      </div>`,
      )
      .join("");
    if (!html) html = `<div class="muted">Gemini không thẩm định gì lúc này.</div>`;
    html = `<div class="muted small rv-note">Gemini thẩm định trước, rồi Claude chốt, rồi mới tới bạn. Mục ở đây sẽ chuyển sang "Chờ bạn duyệt" khi xong.</div>` + html;
  } else {
    html = d.snoozed.map((x) => inboxWaitingItem(x, true)).join("") || `<div class="muted">Không có mục nào đang để sau.</div>`;
  }

  panel.innerHTML = `
    <div class="drawer-head"><div><div class="drawer-title">Hộp duyệt</div><div class="muted small">Gemini thẩm định → Claude chốt → bạn duyệt</div></div><button class="btn btn-icon" data-action="inbox-close" title="Đóng (Esc)">${ico("x")}</button></div>
    <div class="drawer-tabs">
      <button class="tab${tab === "waiting" ? " active" : ""}" data-action="inbox-tab" data-tab="waiting">${ico("hand")}Chờ bạn duyệt (${d.waitingCount})</button>
      <button class="tab${tab === "reviewing" ? " active" : ""}" data-action="inbox-tab" data-tab="reviewing">${ico("search")}Đang thẩm định (${d.reviewingCount})</button>
      <button class="tab${tab === "snoozed" ? " active" : ""}" data-action="inbox-tab" data-tab="snoozed">Để sau (${d.snoozed.length})</button>
    </div>
    <div class="drawer-body">${html}</div>
    <div class="inbox-keys muted small">J / K chuyển mục · ⌘↵ duyệt · Esc đóng</div>`;
  for (const [k, v] of Object.entries(keep)) {
    const el = $(`#inbox [data-keep="${CSS.escape(k)}"]`);
    if (el) el.value = v;
  }
  ["#inbox .drawer-body", "#inbox .inbox-list", "#inbox .inbox-detail"].forEach((q, i) => {
    const el = $(q);
    if (el) el.scrollTop = scrolls[i];
  });
}

/** The selected inbox entry follows J/K and the list scrolls to it; after a decision the next entry takes its place (renderInbox clamps the index). */
function markCurrentInboxItem(scroll) {
  if (scroll) $("#inbox .rv-li.active")?.scrollIntoView({ block: "nearest" });
}
document.addEventListener("keydown", (e) => {
  if (!state.inbox.open || e.isComposing || !$("#modal").hidden) return;
  const typing = e.target.matches?.("input, textarea, select");
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && state.inbox.tab === "waiting") {
    const btn = $('#inbox .inbox-detail [data-action="approve"], #inbox .inbox-detail [data-action="plan-approve"]');
    if (btn) {
      e.preventDefault();
      btn.click();
    }
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.key === "j" || e.key === "k") && state.inbox.tab === "waiting") {
    const keys = $$("#inbox .rv-li").map((el) => el.dataset.key);
    if (!keys.length) return;
    const at = Math.max(0, keys.indexOf(state.inbox.sel));
    state.inbox.cur = Math.max(0, Math.min(keys.length - 1, at + (e.key === "j" ? 1 : -1)));
    state.inbox.sel = keys[state.inbox.cur];
    state.inbox.sig = "";
    renderInbox();
    markCurrentInboxItem(true);
  }
});
