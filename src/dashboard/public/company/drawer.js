// Company page: task drawer, modal, focus trap.
// ---------- drawer ----------
async function openDrawer(taskId, tab) {
  state.drawer.taskId = taskId;
  if (tab) state.drawer.tab = tab;
  trapFocus($("#drawer"));
  $("#drawer").hidden = false;
  $("#drawer-backdrop").hidden = false;
  $("#drawer").innerHTML = `<div class="drawer-loading muted">Đang tải…</div>`;
  await loadDrawer();
}
function closeDrawer() {
  state.drawer.taskId = null;
  state.drawer.detail = null;
  $("#drawer").hidden = true;
  $("#drawer-backdrop").hidden = true;
  releaseFocus($("#drawer"));
}
async function loadDrawer() {
  const id = state.drawer.taskId;
  if (!id) return;
  const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/detail`);
  const data = await res.json();
  if (!res.ok) {
    $("#drawer").innerHTML = `<div class="feedback-box is-error">${esc(data.error)}</div>`;
    return;
  }
  if (state.drawer.taskId !== id) return;
  state.drawer.detail = data;
  state.drawer.sig = drawerSig(data.snapshot);
  renderDrawer();
}
const drawerSig = (s) => `${s.stage}|${s.queueState}|${s.logs.at(-1)?.text ?? ""}|${s.totals.runs}`;
const refreshDrawer = debounce(() => state.drawer.taskId && loadDrawer(), 800);

const DRAWER_TABS = [
  ["overview", "Tổng quan"],
  ["output", "Kết quả"],
  ["artifacts", "Tài liệu"],
  ["calls", "Prompt & lượt chạy"],
  ["history", "Lịch sử"],
];

function renderDrawer() {
  const d = state.drawer.detail;
  if (!d) return;
  const { task, snapshot: s } = d;
  const slotId = task.slotId;
  const tab = state.drawer.tab;
  const keepInputs = {};
  for (const el of $$("#drawer [data-keep]")) keepInputs[el.dataset.keep] = el.type === "checkbox" ? el.checked : el.value;
  const scrollEl = $("#drawer .drawer-body");
  const scroll = scrollEl?.scrollTop ?? 0;

  let body = "";
  if (tab === "overview") body = drawerOverview(d);
  if (tab === "output") body = drawerOutput(task);
  if (tab === "artifacts") body = drawerArtifacts(d);
  if (tab === "calls") body = drawerCalls(d);
  if (tab === "history") body = `<ul class="history">${task.history.map((h) => `<li><span class="muted">${esc(new Date(h.at).toLocaleString("vi-VN"))}</span> <span class="who who-${h.by}">${esc(h.by)}</span> <span class="stage-raw" title="${esc(h.stage)}">${esc(stageVi(h.stage))}</span><div>${esc(h.summary)}</div></li>`).reverse().join("")}</ul>`;

  $("#drawer").innerHTML = `
    <div class="drawer-head">
      <div>
        <div class="muted small">${esc(slotId)} · ${esc(slotName(slotId))}${s.gated ? " · " + ico("lock") + " cổng duyệt" : ""}</div>
        <div class="drawer-title">${esc(task.context.title)}${planTag(task.planRef)}</div>
        <div class="badges"><span class="badge ${s.colorClass}">${esc(s.label)}</span><span class="qstate q-${s.queueState}">${QUEUE_LABEL[s.queueState]}</span><span class="stage-raw" title="${esc(task.stage)}">${esc(stageVi(task.stage))}</span></div>
      </div>
      <button class="btn btn-icon" data-action="drawer-refresh" title="Làm mới">${ico("refresh")}</button>
      <button class="btn btn-icon" data-action="drawer-close" title="Đóng (Esc)">${ico("x")}</button>
    </div>
    <div class="drawer-tabs">${DRAWER_TABS.map(([k, label]) => `<button class="tab${tab === k ? " active" : ""}" data-action="drawer-tab" data-tab="${k}">${label}${k === "calls" ? ` (${d.calls.length})` : k === "artifacts" ? ` (${d.artifacts.length})` : ""}</button>`).join("")}</div>
    <div class="drawer-body">${body}</div>`;
  for (const [k, v] of Object.entries(keepInputs)) {
    const el = $(`#drawer [data-keep="${k}"]`);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = v;
    else el.value = v;
  }
  const nb = $("#drawer .drawer-body");
  if (nb) nb.scrollTop = scroll;
}

function drawerOverview(d) {
  const { task, snapshot: s } = d;
  const slots = [...state.slots.values()];
  const movable = MOVABLE.has(s.queueState);
  const decision = s.waitingForYou
    ? `<div class="drawer-section"><div class="panel-sub">Quyết định của bạn</div>
        ${s.checkpointBrief ? `<div class="checkpoint-box">${esc(s.checkpointBrief)}</div>` : ""}
        ${task.stage === "checkpoint_final" ? shipWarningNote(s) : ""}
        <textarea data-keep="decision-fb" data-feedback-for="${esc(task.id)}" rows="2" placeholder="Yêu cầu sửa / lý do từ chối (tuỳ chọn)"></textarea>
        <div class="decision-row"><button class="btn btn-approve" data-action="approve" data-task="${esc(task.id)}">Duyệt</button>${task.stage === "checkpoint_final" ? `<button class="btn btn-revise" data-action="revise" data-task="${esc(task.id)}">Yêu cầu sửa</button>` : ""}<button class="btn btn-reject" data-action="reject" data-task="${esc(task.id)}">Từ chối</button></div></div>`
    : "";
  const trace = (task.trace ?? []).slice().reverse();
  return `
    ${decision}
    ${s.lastError ? `<div class="feedback-box is-error">${ico("alert")} ${esc(s.lastError)}</div><button class="btn btn-small btn-retry" data-action="retry" data-task="${esc(task.id)}">${ico("refresh")} Thử lại</button>` : ""}
    ${alertsBlock(s)}
    ${s.queueState === "rejected" ? `<button class="btn btn-small btn-retry" data-action="retry" data-task="${esc(task.id)}">${ico("refresh")} Thử lại với ngân sách mới</button>` : ""}
    <div class="drawer-section kpis">
      <div><b>${s.totals.runs}</b><span>lượt chạy</span></div>
      <div><b>${fmtDur(s.totals.activeMs)}</b><span>thời gian làm</span></div>
    </div>
    <div class="drawer-section"><div class="panel-sub">Truy vết quyết định</div>
      ${trace.length ? `<ul class="trace">${trace.map((t) => `<li><span class="trace-kind k-${t.kind}">${TRACE_LABEL[t.kind] ?? t.kind}</span> <span class="muted small">${esc(t.by)} · ${esc(new Date(t.at).toLocaleString("vi-VN"))}</span><div>${esc(t.text)}</div></li>`).join("")}</ul>` : `<div class="muted small">Chưa có quyết định nào được ghi lại.</div>`}
    </div>
    <div class="drawer-section"><div class="panel-sub">Phối hợp</div>
      <div class="small">Nhận đầu vào từ: ${s.inputsFrom.length ? s.inputsFrom.map((i) => `${ownerChip(i.slotId)} ${esc(i.title)} ${i.handedOff ? ico("check") : "<span class='muted'>(đang chờ)</span>"}`).join("<br>") : "<span class='muted'>không có</span>"}</div>
      <div class="small">Bàn giao cho: ${s.outputsTo.length ? s.outputsTo.map((o) => `${ownerChip(o.slotId)} ${esc(o.title)}`).join("<br>") : "<span class='muted'>không có</span>"}</div>
    </div>
    ${s.acceptanceCriteria.length ? `<div class="drawer-section"><div class="panel-sub">Tiêu chí nghiệm thu</div><ul class="ac">${s.acceptanceCriteria.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>` : ""}
    <div class="drawer-section"><div class="panel-sub">Điều phối</div>
      <div class="row-inline">
        <select data-keep="move-to" id="drawer-move-to" ${movable ? "" : "disabled"}>${slots.map((x) => `<option value="${x.id}"${x.id === task.slotId ? " selected" : ""}>${x.id} ${esc(x.name.replace(/^AI /, ""))}</option>`).join("")}</select>
        <button class="btn btn-small-inline" data-action="move" data-task="${esc(task.id)}" ${movable ? "" : "disabled"}>Gán lại</button>
        <button class="btn btn-small-inline" data-action="prioritize" data-task="${esc(task.id)}" data-slot="${esc(task.slotId)}" ${movable ? "" : "disabled"}>${ico("up")}Ưu tiên lên đầu</button>
      </div>
      ${movable ? "" : `<div class="muted small">${s.queueState === "running" ? "Đang chạy: bấm Tạm dừng hoặc chờ xong bước hiện tại để gán lại." : "Task đã xong."}</div>`}
      <div class="panel-sub">Chỉ thị cho ${esc(task.slotId)}</div>
      <textarea data-keep="steer-text" id="drawer-steer" rows="2" placeholder="Ví dụ: tập trung thêm đối thủ tại thị trường VN"></textarea>
      <label class="check"><input type="checkbox" data-keep="steer-redo" id="drawer-redo" /> làm lại phần đã thiết kế theo chỉ thị này</label>
      <button class="btn btn-small-inline" data-action="steer-drawer" data-slot="${esc(task.slotId)}">Gửi chỉ thị</button>
      ${d.slotDirectives.length || d.companyDirectives.length ? `<div class="directive-chips">${[...d.companyDirectives, ...d.slotDirectives].map((x) => `<span class="directive${x.stale ? " stale" : ""}"${x.stale ? ' title="Chỉ thị của kế hoạch khác: không áp dụng cho task này."' : ""}>${ico("pin")} ${x.stale ? "(kế hoạch cũ) " : ""}${x.slotId ? "" : "(cả đội) "}${esc(x.text)} <button class="x" data-action="directive-remove" data-id="${esc(x.id)}" title="Gỡ chỉ thị" aria-label="Gỡ chỉ thị">${ico("x")}</button></span>`).join("")}</div>` : ""}
    </div>`;
}

/** The text behind an output block, by its key `out:<task>:<id>`, taken from the drawer's loaded detail. */
function drawerBlockText(key) {
  const c = state.drawer.detail?.task?.context;
  if (!c) return "";
  const id = key.split(":").pop();
  const map = { feedback: (c.reviewFeedback ?? []).join("\n\n"), brief: c.ideaBrief, shared: c.sharedBrief, spec: c.architectureSpec, impl: c.implementationDiff, verify: c.verificationLog };
  return map[id] ?? "";
}
function drawerOutput(task) {
  const c = task.context;
  const markdownBlocks = new Set(["brief", "shared", "spec"]);
  const block = (id, title, text, open = false) => {
    // "Open by default" holds only the first time: after the CEO folds it, a re-render must not open it again.
    const key = `out:${task.id}:${id}`;
    const firstTime = open && !state.outSeen.has(key);
    if (open && text) state.outSeen.add(key);
    const md = markdownBlocks.has(id);
    const rendered = md && !state.outRaw.has(key);
    const tools = `<button class="btn btn-small-inline out-tool" data-action="out-copy" data-key="${key}" title="Sao chép nội dung khối này">${ico("copy")}Sao chép</button>${md ? `<button class="btn btn-small-inline out-tool" data-action="out-raw" data-key="${key}">${rendered ? "Văn bản gốc" : "Định dạng"}</button>` : ""}`;
    return text ? `<details class="out-block" data-open-id="${key}"${state.open.has(key) || firstTime ? " open" : ""}><summary>${title} <span class="muted small">${fmtTok(text.length)} ký tự</span> <span class="out-tools">${tools}</span></summary>${rendered ? `<div class="md out-md">${miniMarkdown(text)}</div>` : `<pre class="out-pre">${esc(text)}</pre>`}</details>` : "";
  };
  const out = [
    block("feedback", "Phản hồi gần nhất", (c.reviewFeedback ?? []).join("\n\n"), true),
    block("brief", "Bản ý tưởng", c.ideaBrief),
    block("shared", "Bối cảnh chung của kế hoạch", c.sharedBrief),
    block("spec", "Thiết kế kỹ thuật (Claude)", c.architectureSpec),
    block("impl", "Bài làm của Muse (nguyên văn)", c.implementationDiff),
    block("verify", "Nhật ký kiểm tra", c.verificationLog),
    block("upstream", "Đầu vào từ bàn giao", (c.upstream ?? []).map((u) => `[${u.slotId}] ${u.title}\nFiles: ${u.files.join(", ")}\n${u.specExcerpt}`).join("\n\n---\n\n")),
    block("attach", "Tài liệu CEO chuyển tới", (c.attachments ?? []).map((a) => `[${a.title}: ${a.from}]\n${a.content}`).join("\n\n---\n\n")),
  ].join("");
  return out || `<div class="muted">Chưa có output nào.</div>`;
}

function drawerArtifacts(d) {
  if (!d.artifacts.length) return `<div class="muted">Task này chưa tạo ra sản phẩm nào.</div>`;
  return `<div class="art-mini">${d.artifacts.map((x) => `<button class="art-item${state.artifacts.selected?.id === x.id ? " selected" : ""}" data-action="artifact-preview" data-id="${esc(x.id)}">${KIND_ICON[x.kind]} ${esc(x.title)}</button>`).join("")}</div><div id="drawer-art-preview" class="art-preview">${state.artifacts.selected && d.artifacts.some((x) => x.id === state.artifacts.selected.id) ? artifactPreview() : `<div class="muted">Chọn một sản phẩm để xem.</div>`}</div>`;
}

function drawerCalls(d) {
  if (!d.calls.length) return `<div class="muted">Chưa có lượt gọi agent nào.</div>`;
  const runs = d.task.runs ?? [];
  const stageAt = (iso) => runs.filter((r) => r.startedAt <= iso).at(-1)?.stage ?? "";
  return d.calls
    .map((c, i) => {
      const dur = new Date(c.endedAt).getTime() - new Date(c.startedAt).getTime();
      const id = `call:${d.task.id}:${i}`;
      return `<div class="call${c.error ? " call-err" : ""}">
        <div class="call-head"><span class="owner">${ENGINE_LABEL[c.engine] ?? c.engine}</span> <span class="stage-raw">${esc(stageAt(c.startedAt))}</span> <span class="muted small">${esc(new Date(c.startedAt).toLocaleTimeString("vi-VN"))} · ${fmtDur(dur)}${c.waitMs > 1000 ? ` (chờ ${fmtDur(c.waitMs)})` : ""}</span>${c.verdict ? ` <span class="qstate ${c.verdict === "approve" ? "q-done" : "q-error"}">${c.verdict}</span>` : ""}</div>
        ${c.error ? `<div class="feedback-box is-error">${esc(c.error)}</div>` : ""}
        ${details(`${id}:p`, `Prompt (${fmtTok(c.prompt.length)} ký tự)`, `<pre class="out-pre">${esc(c.prompt)}</pre>`)}
        ${details(`${id}:o`, `Output (${fmtTok(c.output.length)} ký tự)`, `<pre class="out-pre">${esc(c.output)}</pre>`)}
      </div>`;
    })
    .reverse()
    .join("");
}

// ---------- modal ----------
// ---------- focus trap: Tab stays inside an open dialog, and focus goes back to what opened it ----------
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const trapped = new Map();
function trapFocus(el, returnTo = document.activeElement) {
  if (trapped.has(el)) return; // already open: a re-render must not move focus or forget who opened it
  const focusables = () => [...el.querySelectorAll(FOCUSABLE)].filter((n) => !n.closest("[hidden]") && n.offsetParent !== null);
  const onKey = (e) => {
    if (e.key !== "Tab") return;
    const f = focusables();
    if (!f.length) return void e.preventDefault();
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  el.addEventListener("keydown", onKey);
  trapped.set(el, { onKey, returnTo });
  requestAnimationFrame(() => (el.contains(document.activeElement) ? null : (focusables()[0] ?? el).focus()));
}
function releaseFocus(el) {
  const t = trapped.get(el);
  if (!t) return;
  el.removeEventListener("keydown", t.onKey);
  trapped.delete(el);
  if (t.returnTo?.isConnected && !trapped.size) t.returnTo.focus?.();
  else if (t.returnTo?.isConnected) t.returnTo.focus?.();
}

let modalResolve = null;
function openModal(html) {
  const modal = $("#modal");
  modal.innerHTML = html;
  modal.hidden = false;
  $("#modal-backdrop").hidden = false;
  const title = $(".modal-title", modal);
  if (title) title.id = "modal-title-live";
  trapFocus(modal);
  $("#modal textarea, #modal input")?.focus();
}
function closeModal() {
  state.engineModal = null;
  $("#modal").hidden = true;
  $("#modal-backdrop").hidden = true;
  releaseFocus($("#modal"));
  if (modalResolve) {
    const done = modalResolve;
    modalResolve = null;
    done(false);
  }
}
/** The page's own yes/no box instead of window.confirm(): same look as every other modal, focus kept inside, and it can say what the answer will affect. */
function confirmDialog({ title, body, confirmLabel, danger = false }) {
  return new Promise((resolve) => {
    if (modalResolve) modalResolve(false);
    openModal(`
      <div class="modal-title">${ico("alert")}${esc(title)}</div>
      <div class="confirm-body">${body}</div>
      <div class="decision-row"><button class="btn ${danger ? "btn-reject" : "btn-primary"}" data-action="confirm-yes">${esc(confirmLabel)}</button><button class="btn btn-ghost" data-action="modal-close">Huỷ</button></div>`);
    modalResolve = resolve;
  });
}
/** What a click on Dừng / Đặt lại / Duyệt tất cả will touch, counted from what the page already knows. */
function impactSummary() {
  const tasks = [...state.slots.values()].flatMap((s) => s.tasks ?? []);
  const running = tasks.filter((t) => t.queueState === "running").length;
  const redTasks = tasks.filter((t) => redAlerts(t).length).length;
  const lines = [];
  lines.push(`<li>${running} task đang chạy.</li>`);
  if (redTasks) lines.push(`<li>${redTasks} task đang chờ duyệt có cảnh báo đỏ.</li>`);
  return `<ul class="ship-warn-list">${lines.join("")}</ul>`;
}
function steerModal(slotId) {
  const slot = state.slots.get(slotId);
  openModal(`
    <div class="modal-title">${ico("pencil")}Chỉ thị cho ${esc(slotId)} · ${esc(slot?.name ?? "")}</div>
    <div class="muted small">Áp dụng cho mọi task chưa xong của nhân sự này, từ bước kế tiếp (lượt đang chạy làm nốt). Gỡ được bất cứ lúc nào.</div>
    <textarea id="modal-steer" rows="3" placeholder="Ví dụ: Tập trung thêm vào đối thủ tại thị trường Việt Nam"></textarea>
    <label class="check"><input type="checkbox" id="modal-redo" /> Làm lại phần đã thiết kế (quay về bước architecture với chỉ thị này)</label>
    <div class="decision-row"><button class="btn btn-primary" data-action="steer-submit" data-slot="${esc(slotId)}">Gửi chỉ thị</button><button class="btn btn-ghost" data-action="modal-close">Huỷ</button></div>`);
}
function sendModal(ds) {
  const opts = [...state.slots.values()].map((s) => `<option value="${s.id}">${s.id} ${esc(s.name.replace(/^AI /, ""))}</option>`).join("");
  openModal(`
    <div class="modal-title">${ico("forward")}Gửi "${esc(ds.title)}" cho nhân sự khác</div>
    <div class="muted small">Sản phẩm được đính kèm làm tài liệu đầu vào cho task chưa xong đầu tiên của người nhận (hoặc tạo task mới nếu họ đang rảnh).</div>
    <select id="modal-to">${opts}</select>
    <textarea id="modal-note" rows="2" placeholder="Ghi chú cho người nhận (tuỳ chọn), ví dụ: dùng bảng này làm dữ liệu mẫu"></textarea>
    <div class="decision-row"><button class="btn btn-primary" data-action="send-submit" data-task="${esc(ds.task)}" data-kind="${esc(ds.kind)}" data-path="${esc(ds.path ?? "")}">Gửi</button><button class="btn btn-ghost" data-action="modal-close">Huỷ</button></div>`);
}
