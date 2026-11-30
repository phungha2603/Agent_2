/* Shared by the three pages (AI company, Auto Content SEO, Auto Video): helpers, theme, the top navigation, live updates. */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- utils ----------
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmtDur(ms) {
  if (ms == null || !isFinite(ms)) return "—";
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}
function elapsed(sinceIso) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(sinceIso).getTime()) / 1000));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
}
function fmtTok(n) {
  if (!n) return "0";
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
}
function fmtCost(n) {
  return n ? `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}` : "$0";
}
function fmtTime(iso) {
  return iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "";
}
function toast(msg) {
  const toastEl = $("#toast");
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (toastEl.hidden = true), 5000);
}
async function post(url, body) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    toast(data.error || `Lỗi ${res.status}`);
    return null;
  }
  return data;
}
function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}
function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
// ---------- theme ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("dash-theme", theme);
  const btn = $("#theme-btn");
  if (btn) btn.textContent = theme === "light" ? "☾" : "☀";
}

// ---------- navigation between the three pages ----------
const PAGES = [
  { href: "/", label: "Công ty AI", key: "company" },
  { href: "/seo", label: "Auto Content SEO", key: "seo" },
  { href: "/video", label: "Auto Video", key: "video" },
];
function renderAppNav() {
  const nav = $("#app-nav");
  if (!nav) return;
  const here = location.pathname.replace(/\.html$/, "").replace(/\/index$/, "/") || "/";
  nav.innerHTML = PAGES.map((p) => `<a class="app-nav-link${p.href === here ? " active" : ""}" href="${p.href}"${p.href === here ? ' aria-current="page"' : ""}>${esc(p.label)}<span class="app-nav-badge" data-badge="${p.key}" hidden></span></a>`).join("");
  loadNavBadges();
}

/** How many things wait for you on each page (reviews, failures), shown on the page switcher. */
async function loadNavBadges() {
  const counts = await fetch("/api/nav-badges").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!counts) return;
  for (const el of $$("[data-badge]")) {
    const n = counts[el.dataset.badge] ?? 0;
    el.hidden = !n;
    el.textContent = n > 99 ? "99+" : String(n);
    el.title = `${n} việc chờ bạn`;
  }
}
setInterval(loadNavBadges, 20_000);

/** Live updates for one page: only its own events; `onOpen` resyncs whatever was missed while disconnected. */
function liveEvents(topic, handlers, onOpen) {
  const es = new EventSource(`/api/events?topic=${topic}`);
  const conn = $("#conn");
  es.addEventListener("open", () => {
    if (conn) (conn.textContent = "● trực tiếp"), (conn.className = "conn ok");
    onOpen?.();
  });
  es.addEventListener("error", () => {
    if (conn) (conn.textContent = "● mất kết nối — đang thử lại"), (conn.className = "conn bad");
  });
  for (const [name, fn] of Object.entries(handlers)) es.addEventListener(name, (e) => fn(JSON.parse(e.data)));
  // This page's own changes can change its count right away.
  for (const name of Object.keys(handlers)) es.addEventListener(name, debounce(loadNavBadges, 1500));
  return es;
}

renderAppNav();
applyTheme(document.documentElement.dataset.theme || "dark");
