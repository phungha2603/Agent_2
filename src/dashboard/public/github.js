/* The GitHub sources page: the repos the system uses (public/github-sources.json), filterable by tab and process. */
let DATA = { repos: [], rejected: [] };
const filter = { area: "", process: "", text: "" };

const uniq = (xs) => [...new Set(xs)];
const chip = (group, value, label) => `<button type="button" class="gh-chip${filter[group] === value ? " on" : ""}" data-group="${group}" data-value="${esc(value)}" aria-pressed="${filter[group] === value}">${esc(label)}</button>`;

function visible() {
  const q = filter.text.trim().toLowerCase();
  return DATA.repos.filter((r) => {
    if (filter.area && r.area !== filter.area) return false;
    if (filter.process && r.process !== filter.process) return false;
    return !q || [r.name, r.purpose, r.how, r.process, r.area, ...r.files, ...(r.ideas || [])].join(" ").toLowerCase().includes(q);
  });
}

function row(label, value) {
  return value ? `<div class="gh-row"><dt>${label}</dt><dd>${esc(value)}</dd></div>` : "";
}

function ideas(r) {
  return r.ideas?.length ? `<div class="gh-row"><dt>Ý đã lấy</dt><dd><ul class="gh-ideas">${r.ideas.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></dd></div>` : "";
}

function card(r) {
  const fork = r.fork ? `<a class="gh-fork" href="${esc(r.fork)}" target="_blank" rel="noopener">Bản fork của bạn</a>` : `<span class="muted small">Chưa fork</span>`;
  return `<article class="gh-card">
    <header class="gh-card-head">
      <a class="gh-name" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)}</a>
      <span class="badge gray">${esc(r.area)}</span><span class="badge blue">${esc(r.process)}</span>
    </header>
    <p class="gh-purpose">${esc(r.purpose)}</p>
    <dl class="gh-meta">
      ${ideas(r)}${row("Cách dùng", r.how)}${row("Mã gọi tới", r.files.join(", "))}${row("Giấy phép", r.license)}${row("Phiên bản", r.version)}${row("Trên máy", r.where)}
    </dl>
    <footer>${fork}</footer>
  </article>`;
}

function render() {
  const areas = uniq(DATA.repos.map((r) => r.area));
  $("#gh-areas").innerHTML = chip("area", "", "Tất cả tab") + areas.map((a) => chip("area", a, a)).join("");
  const inArea = DATA.repos.filter((r) => !filter.area || r.area === filter.area);
  $("#gh-process").innerHTML = chip("process", "", "Mọi tiến trình") + uniq(inArea.map((r) => r.process)).map((p) => chip("process", p, p)).join("");
  const list = visible();
  $("#gh-count").textContent = `${list.length} / ${DATA.repos.length} repo`;
  $("#gh-list").innerHTML = list.length ? list.map(card).join("") : `<p class="muted">Không có repo nào khớp.</p>`;
  $("#gh-rejected").innerHTML = DATA.rejected.map((x) => `<li><strong>${esc(x.name)}</strong>: ${esc(x.reason)}</li>`).join("");
}

$(".gh-filters").addEventListener("click", (e) => {
  const b = e.target.closest(".gh-chip");
  if (!b) return;
  filter[b.dataset.group] = b.dataset.value;
  // A process that does not exist in the chosen tab would leave an empty list.
  if (b.dataset.group === "area" && filter.process && !DATA.repos.some((r) => r.area === filter.area && r.process === filter.process)) filter.process = "";
  if (b.dataset.group === "area" && !filter.area) filter.process = "";
  render();
});
$("#gh-search").addEventListener("input", (e) => {
  filter.text = e.target.value;
  render();
});
$("#theme-btn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));

fetch("github-sources.json")
  .then((r) => r.json())
  .then((d) => {
    DATA = d;
    render();
  })
  .catch((err) => {
    $("#gh-list").innerHTML = `<p class="muted">Không đọc được github-sources.json: ${esc(err.message)}</p>`;
  });
