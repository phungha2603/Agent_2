// Company page: role drawer (playbook, lessons) and the roles scoreboard.
// ---------- roles: playbook drawer & scoreboard ----------
const MODEL_TIER = { light: ["Nhẹ", "Kiến trúc dùng CLAUDE_MODEL_LIGHT nếu đã đặt"], standard: ["Chuẩn", "Dùng model mặc định"], strong: ["Mạnh", "Kiến trúc và review dùng CLAUDE_MODEL_STRONG nếu đã đặt"] };
const CHECK_LABEL = { secrets: "Quét secret", tests: "Bắt buộc có test", stubs: "Cấm code giả", ios_destination: "Build iOS đúng simulator", json_valid: "File JSON hợp lệ", floor: "Cấm hạ chuẩn" };

function renderLessonBadges() {
  const n = Object.values(state.lessons.pending ?? {}).reduce((a, b) => a + b, 0);
  const badge = $("#lessons-tab-badge");
  badge.hidden = !n;
  badge.textContent = String(n);
  badge.title = `${n} bài học chờ bạn duyệt`;
}

/** Just enough Markdown for a playbook: headings, quotes, bullets, inline code and bold. */
function miniMarkdown(md) {
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  const out = [];
  let list = false;
  for (const line of md.split("\n")) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    if (list) out.push("</ul>");
    list = false;
    if (/^#\s/.test(line)) out.push(`<h3>${inline(line.replace(/^#\s+/, ""))}</h3>`);
    else if (/^##\s/.test(line)) out.push(`<h4>${inline(line.replace(/^##\s+/, ""))}</h4>`);
    else if (/^>\s?/.test(line)) out.push(`<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("");
}

async function openRole(slotId, tab) {
  state.role = { slotId, tab: tab ?? (state.lessons.pending[slotId] ? "lessons" : "playbook"), detail: null };
  trapFocus($("#role-drawer"));
  $("#role-drawer").hidden = false;
  $("#role-backdrop").hidden = false;
  $("#role-drawer").innerHTML = `<div class="drawer-loading muted">Đang tải playbook…</div>`;
  await loadRole(slotId);
}
function closeRole() {
  state.role = { slotId: null, tab: "playbook", detail: null };
  $("#role-drawer").hidden = true;
  $("#role-backdrop").hidden = true;
  releaseFocus($("#role-drawer"));
}
async function loadRole(slotId) {
  const res = await fetch(`/api/roles/${encodeURIComponent(slotId)}`);
  if (!res.ok) return toast("Không tải được playbook.");
  if (state.role.slotId !== slotId) return;
  const detail = await res.json();
  // Someone is typing a lesson (Telex/VNI composition included): rendering now would replace the box under their hands.
  // The new data is kept and shown when they leave the box (see the focusout handler).
  const typing = document.activeElement?.closest?.("#role-drawer") && document.activeElement.matches("textarea");
  state.role.detail = detail;
  if (typing) state.role.stale = true;
  else renderRoleDrawer();
}
document.addEventListener("focusout", () => {
  if (state.role.stale) {
    state.role.stale = false;
    setTimeout(() => !document.activeElement?.matches?.("#role-drawer textarea") && renderRoleDrawer(), 0);
  }
});

function renderRoleDrawer() {
  const d = state.role.detail;
  if (!d) return;
  // Drafts and scroll survive a re-render: a lesson being edited is not thrown away when the list changes.
  const drafts = {};
  for (const t of $$("#role-drawer [data-lesson-text], #role-drawer #lesson-new")) drafts[t.dataset.lessonText ?? t.id] = t.value;
  const bodyScroll = $("#role-drawer .drawer-body")?.scrollTop ?? 0;
  const r = d.role;
  const pending = d.lessons.filter((l) => l.status === "pending");
  const accepted = d.lessons.filter((l) => l.status === "accepted");
  const [tierName, tierTip] = MODEL_TIER[r.modelTier] ?? MODEL_TIER.standard;
  const tab = (id, label) => `<button class="tab${state.role.tab === id ? " active" : ""}" data-action="role-tab" data-tab="${id}">${label}</button>`;
  const body =
    state.role.tab === "playbook"
      ? `<div class="pb-note muted small">Nội dung này được chèn vào prompt của mọi task thuộc ${esc(r.id)}: mỗi bước nhận đúng phần của mình. Sửa file <code>${esc(d.playbookPath)}</code> để thay đổi: áp dụng ngay từ bước kế tiếp.</div>
         <div class="playbook">${miniMarkdown(d.playbook || "Chưa có playbook.")}</div>`
      : `<div class="pb-note muted small">Khi một task của vị trí này được ship sau khi bị trả về, hệ thống đề xuất một bài học từ các phản hồi. Bạn sửa thành quy tắc chung rồi duyệt; bài học đã duyệt được chèn vào prompt cùng mục "Bài học" của playbook.</div>
         <div class="panel-sub">Chờ bạn duyệt (${pending.length})</div>
         ${pending.length ? pending.map((l) => `
           <div class="lesson pending">
             ${l.source ? `<div class="muted small">Từ task: ${esc(l.source.title)} · ${esc(fmtTime(l.createdAt))}</div>` : ""}
             <textarea rows="5" data-lesson-text="${esc(l.id)}">${esc(l.text)}</textarea>
             <div class="decision-row"><button class="btn btn-approve" data-action="lesson-accept" data-id="${esc(l.id)}">Duyệt bài học</button><button class="btn btn-ghost" data-action="lesson-dismiss" data-id="${esc(l.id)}">Bỏ qua</button></div>
           </div>`).join("") : `<div class="muted small">Không có đề xuất nào.</div>`}
         <div class="panel-sub">Đã áp dụng (${accepted.length})</div>
         ${accepted.length ? accepted.map((l) => `<div class="lesson"><div>${esc(l.text)}</div><button class="mini" data-action="lesson-remove" data-id="${esc(l.id)}" title="Xoá bài học này">Xoá</button></div>`).join("") : `<div class="muted small">Chưa có bài học nào ngoài playbook.</div>`}
         <div class="panel-sub">Thêm bài học</div>
         <textarea id="lesson-new" rows="3" placeholder="Ví dụ: Model dùng trong List/ForEach phải Identifiable với id ổn định."></textarea>
         <div class="row-inline"><button class="btn btn-small-inline" data-action="lesson-add" data-slot="${esc(r.id)}">Thêm</button></div>`;
  $("#role-drawer").innerHTML = `
    <div class="drawer-head">
      <span class="avatar tier-${r.tier}" style="--h:${(Number(r.id.replace(/\D/g, "")) * 47 + 190) % 360};--p:100">${esc(initials(r.name))}</span>
      <div>
        <div class="muted small">${esc(r.teamName)} · ${esc(r.tierLabel)} · ${esc(r.id)}</div>
        <div class="drawer-title">${esc(r.name.replace(/^AI /, ""))}</div>
        <div class="muted small">${esc(r.description || r.summary)}</div>
        <div class="role-chips">
          <span class="rv-chip" title="${esc(tierTip)}">Model: ${tierName}</span>
          ${r.checks.map((c) => `<span class="rv-chip gate" title="Chạy ở bước kiểm tra cho mọi task của vị trí này">${ico("check")} ${esc(CHECK_LABEL[c] ?? c)}</span>`).join("")}
          ${r.gated ? `<span class="rv-chip">${ico("lock")} Cổng duyệt</span>` : ""}
        </div>
      </div>
      <button class="btn btn-ghost btn-square" data-action="role-close" title="Đóng (Esc)">${ico("x")}</button>
    </div>
    <div class="drawer-tabs">${tab("playbook", "Playbook")}${tab("lessons", `Bài học${pending.length ? ` <span class="side-badge">${pending.length}</span>` : ""}`)}</div>
    <div class="drawer-body">${body}</div>`;
  for (const t of $$("#role-drawer [data-lesson-text], #role-drawer #lesson-new")) {
    const key = t.dataset.lessonText ?? t.id;
    if (key in drafts && drafts[key] !== t.value && drafts[key] !== "") t.value = drafts[key];
  }
  const nextBody = $("#role-drawer .drawer-body");
  if (nextBody) nextBody.scrollTop = bodyScroll;
}

async function loadScoreboard() {
  const res = await fetch("/api/scoreboard");
  if (!res.ok) return;
  state.scoreboard = await res.json();
  renderRolesView();
}

function renderRolesView() {
  const el = $("#view-roles");
  const sb = state.scoreboard;
  if (!sb) {
    el.innerHTML = `<div class="muted">Đang tải…</div>`;
    return;
  }
  const byId = new Map(sb.roles.map((r) => [r.slotId, r]));
  const teams = state.teamsDef.length ? state.teamsDef : [{ id: null, name: "Tất cả" }];
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  const rateCell = (row) => {
    const p = pct(row.firstPass, row.done);
    if (p === null) return `<span class="muted">—</span>`;
    const cls = row.done < 3 ? "few" : p >= 70 ? "good" : p >= 40 ? "mid" : "low";
    return `<div class="rate ${cls}" title="${row.firstPass}/${row.done} task xong mà không bị review từ chối, không lỗi kiểm tra, không bị CEO trả về${row.done < 3 ? ": còn ít dữ liệu" : ""}"><div class="rate-bar"><i style="width:${p}%"></i></div><b>${p}%</b></div>`;
  };
  const EMPTY = { tasks: 0, done: 0, rejected: 0, firstPass: 0, archRejects: 0, reviewRejects: 0, verifyFails: 0, ceoSendBacks: 0, roleCheckFails: 0, activeMs: 0 };
  const stat = (s) => ({ s, r: byId.get(s.id) ?? EMPTY, pend: state.lessons.pending[s.id] ?? 0, acc: state.lessons.accepted[s.id] ?? 0 });
  const sentBack = ({ r }) => r.archRejects + r.reviewRejects + r.verifyFails + r.ceoSendBacks;
  const SORTS = {
    done: ({ r }) => r.done,
    first: ({ r }) => (r.done ? r.firstPass / r.done : -1),
    back: sentBack,
    time: ({ r }) => r.activeMs,
  };
  const all = [...state.slots.values()].map(stat);
  const filters = [
    ["all", `Tất cả (${all.length})`, () => true],
    ["lessons", `Có bài học chờ duyệt (${all.filter((x) => x.pend).length})`, (x) => x.pend > 0],
    ["back", `Có task bị trả về (${all.filter((x) => sentBack(x) > 0).length})`, (x) => sentBack(x) > 0],
  ];
  const keep = (filters.find((f) => f[0] === state.sb.filter) ?? filters[0])[2];
  // Counts: only non-zero numbers are emphasised so the eye lands on the roles that are being sent back.
  const n = (v, tip) => `<span class="${v ? "n-hot" : "n-zero"}" title="${tip}">${v}</span>`;
  const row = ({ s, r, pend, acc }) => {
    const [tierName, tierTip] = MODEL_TIER[s.modelTier] ?? MODEL_TIER.standard;
    return `<tr>
          <td><div class="sb-role">${avatar(s)}<div><b>${esc(s.name.replace(/^AI /, ""))}</b><span class="muted small">${esc(s.id)} · ${esc(s.tierLabel)}</span></div></div></td>
          <td><span class="rv-chip model-${s.modelTier}" title="${esc(tierTip)}">${tierName}</span></td>
          <td class="sb-checks">${s.checks.length ? s.checks.map((c) => `<span class="rv-chip gate">${esc(CHECK_LABEL[c] ?? c)}</span>`).join("") : `<span class="muted small">—</span>`}</td>
          <td class="num">${r.done}<span class="muted">/${r.tasks}</span>${r.rejected ? ` <span class="q-error" title="Bị loại hẳn">· ${r.rejected} loại</span>` : ""}</td>
          <td>${rateCell(r)}</td>
          <td class="num sb-back">${n(r.archRejects, "Thiết kế bị Gemini phản biện")}${n(r.reviewRejects, "Review từ chối")}${n(r.verifyFails, "Lệnh kiểm tra thất bại")}${n(r.ceoSendBacks, "CEO trả về")}${r.roleCheckFails ? `<span class="q-error" title="Kiểm tra riêng của vị trí trượt">${r.roleCheckFails}</span>` : ""}</td>
          <td class="num">${fmtDur(r.activeMs)}</td>
          <td class="num">${acc}${pend ? ` <span class="side-badge" title="${pend} chờ duyệt">${pend}</span>` : ""}</td>
          <td><button class="btn btn-small-inline" data-action="role-open" data-slot="${esc(s.id)}"${pend ? ' data-tab="lessons"' : ""}>${ico("book")}Playbook</button></td>
        </tr>`;
  };
  const sorting = state.sb.sort && SORTS[state.sb.sort];
  const rows = (teamId) =>
    all
      .filter((x) => (teamId === null || x.s.team === teamId) && keep(x))
      .sort((a, b) => a.s.tier - b.s.tier)
      .map(row)
      .join("");
  const sortedRows = () =>
    all
      .filter(keep)
      .sort((a, b) => (SORTS[state.sb.sort](a) - SORTS[state.sb.sort](b)) * state.sb.dir)
      .map(row)
      .join("");
  const th = (key, label, extra = "") => `<th class="num sortable${state.sb.sort === key ? " sorted" : ""}"${extra}><button class="th-sort" data-action="sb-sort" data-key="${key}" aria-label="Sắp xếp theo ${esc(label)}">${label}${state.sb.sort === key ? ico(state.sb.dir < 0 ? "chev-down" : "chev-up") : ""}</button></th>`;
  const filterBar = `<div class="seg-group sb-filters" role="group" aria-label="Lọc vị trí">${filters.map(([k, label]) => `<button class="seg${state.sb.filter === k ? " active" : ""}" data-action="sb-filter" data-value="${k}">${label}</button>`).join("")}</div>`;
  el.innerHTML = `
    <div class="view-intro">Mỗi vị trí có một playbook riêng (năng lực, cách thiết kế, cách viết code, cách review, bài học) được chèn vào prompt của mọi task thuộc vị trí đó, cùng các bài kiểm tra riêng chạy ở bước kiểm tra.
      Số liệu lấy từ <b>${sb.taskCount}</b> task${sb.since ? ` kể từ ${esc(new Date(sb.since).toLocaleDateString("vi-VN"))}` : ""}, kể cả task cũ trước khi có playbook.</div>
    ${filterBar}
    <div class="sb-wrap"><table class="sb-table">
      <thead><tr><th>Vị trí</th><th>Model</th><th>Kiểm tra riêng</th>${th("done", "Xong / tổng")}${th("first", "Qua ngay lần đầu")}${th("back", "Bị trả về", ' title="Thiết kế bị phản biện · review từ chối · kiểm tra thất bại · CEO trả về"')}${th("time", "Thời gian làm")}<th class="num">Bài học</th><th></th></tr></thead>
      ${sorting ? `<tbody>${sortedRows()}</tbody>` : teams.map((t) => `<tbody><tr class="sb-team"><td colspan="9">${esc(t.name)}${t.description ? ` <span class="muted small">— ${esc(t.description)}</span>` : ""}</td></tr>${rows(t.id)}</tbody>`).join("")}
    </table></div>`;
}
