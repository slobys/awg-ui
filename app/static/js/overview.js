// Вкладка «Обзор».
"use strict";

/* ================================================================ обзор */
// Показания приходят вместе с состоянием панели. Кольца — только для долей с известным максимумом.
function overviewMetrics(online) {
  const m = S.system || {}, traffic = S.server_traffic;
  const stat = (icon, label, value, hint, pct) => {
    const ring = pct == null ? "" : `<svg class="gauge" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="21" pathLength="100" stroke-dasharray="${Math.max(0, Math.min(100, pct))} 100"/></svg>`;
    return `<div class="metric ${icon}${pct >= 90 ? " hot" : ""}" title="${esc(hint)}">
      <div class="metric-icon">${ring}${symbol(icon, 22)}</div>
      <div><span>${esc(t(label))}</span><strong>${value}</strong></div></div>`;
  };
  const percent = (v) => `<bdi>${esc(fmtNum(Math.round(v)))}<small>%</small></bdi>`;
  const items = [];
  if (S.target) items.push(stat("clients", "ov.online",
    `${esc(fmtNum(online))}<small> / ${esc(fmtNum(S.clients.length))}</small>`,
    t("n.clients", { n: S.clients.length }) + sep("phrase") + t("status.online", { n: online })));
  if (traffic) items.push(stat("traffic", "cl.col_month",
    esc(fmtBytes((traffic.month_rx || 0) + (traffic.month_tx || 0))), arrowsText(traffic)));
  if (m.cpu != null) items.push(stat("cpu", "status.cpu", percent(m.cpu), cpuHint(m), m.cpu));
  if (m.mem?.[1]) {
    const used = 100 * m.mem[0] / m.mem[1];
    items.push(stat("ram", "status.ram", percent(used), ramHint(m), used));
  }
  return items.join("");
}

// Первый запуск: храним только свёрнутость подсказки. Наличие конфигурации и первое
// подключение определяет сервер, поэтому после перезагрузки не создаётся второй клиент.
const setupKey = "awgr.setup.hide:" + location.pathname;
let setupHidden = false, firstDevice = null;
try { setupHidden = localStorage.getItem(setupKey) === "1"; } catch { /* нет хранилища */ }

function connectionGuide(direct) {
  const c = S.clients[0];
  if (S.clients.length > 1 || (c && (!c.enabled || !c.has_config))) {
    firstDevice = null;
    return "";
  }
  if (headerState()[0] !== "ok") return ""; // при неполадке сначала разбираемся с сообщением о сервере
  if (c && clientOnline(c) && firstDevice === c.public_key) {
    return `<section class="panel setup-complete" role="status">
      <span class="setup-num">${symbol("check")}</span>
      <div><h2>${esc(t("setup.connected"))}</h2><p>${esc(t("setup.congrats", { name: c.name || c.ip }))}</p></div>
      <button class="btn" id="setup-done">${esc(t("setup.finish"))}</button></section>`;
  }
  if (c && (!c.awaiting_first || c.live?.handshake)) {
    firstDevice = null;
    return "";
  }
  if (setupHidden) return `<button class="btn ghost setup-show" id="setup-toggle">${symbol("devices")} ${esc(t("setup.show"))}</button>`;
  firstDevice = c?.public_key || null;
  const split = (c?.split || S.client_split || { mode: "smart" }).mode;
  const step = (n, title, hint) => {
    const current = c ? 2 : 1;
    return `<li${n === current ? ' aria-current="step"' : ""}>
      <span class="setup-num${n < current ? " done" : ""}" aria-hidden="true">${n < current ? symbol("check", 17) : esc(fmtNum(n))}</span>
      <div><strong>${esc(t(title))}</strong><p>${esc(t(hint))}</p></div></li>`;
  };
  return `<section class="panel setup" aria-labelledby="setup-title">
    <div class="setup-intro">
      <div class="setup-label">${symbol("devices", 23)} ${esc(t("setup.label"))}</div>
      <h2 id="setup-title">${esc(t(c ? "setup.resume" : "setup.start"))}</h2>
      <p>${esc(c ? t(split === "full" ? "setup.ready" : "split.ready", { name: c.name || c.ip })
        : t(split === "full" ? (direct ? "setup.direct" : "setup.custom") : "split." + split + "_hint"))}</p>
      <div class="setup-actions">
        <button class="btn primary" id="setup-start">${c ? "" : symbol("add", 18)}${esc(t(c ? (split === "full" ? "setup.open" : "split.open") : "setup.create"))}</button>
        <button class="btn ghost" id="setup-toggle">${esc(t("setup.hide"))}</button>
      </div>
    </div>
    <ol class="setup-steps">
      ${step(1, "setup.create", "setup.device")}
      ${step(2, "setup.import", split === "full" ? "setup.scan" : "split.import")}
      ${step(3, "setup.enable", "setup.check")}
    </ol>
  </section>`;
}

function setupOptions() {
  const option = (tab, hint) => `<button class="setup-option" data-goto="${tab}">
    ${symbol(tab, 23)}<span><strong>${esc(t("tab." + tab))}</strong><span>${esc(t(hint))}</span></span>${symbol("next", 17)}</button>`;
  return `<div><h2>${esc(t("setup.options"))}</h2>
    <div class="panel">${option("exits", "setup.exits")}${option("routing", "setup.routing")}</div></div>`;
}

function viewOverview() {
  const counts = {}, assigned = {};
  for (const c of S.clients) {
    const e = isDirect(c.effective) ? "direct" : c.effective;     // «Напрямую» с любого адреса — одна строка
    counts[e] = (counts[e] || 0) + 1;
    assigned[c.default] = (assigned[c.default] || 0) + 1;
  }
  const track = (cls, color, title, meta, side, icon = "exits") => `
    <div class="track ${cls}" style="--c:${color}">
      <span class="track-icon">${symbol(icon, 19)}</span>
      <div class="track-body"><div class="track-title">${title}</div><div class="track-meta">${meta}</div></div>
      <div class="track-side">${side}</div>
    </div>`;
  const countHtml = (k) => {
    const n = counts[k] || 0;
    return `<div class="track-count">${esc(fmtNum(n))}<small>${esc(t("ov.by_default", { n }))}</small></div>`;
  };
  const probeSide = (k) => {
    const p = probes[k];
    const label = !p ? "btn.check" : p === "…" ? null : p.ok ? "btn.refresh" : "btn.again";
    return `<span class="probe-res">${probeHtml(k)}</span>` +
      (label ? ` <button class="btn sm ${p ? "ghost" : ""}" data-probe="${esc(k)}">${esc(t(label))}</button>` : "");
  };

  let lines = "";
  for (const u of S.upstreams) {
    const h = u.health || {};
    const dead = !u.enabled || !h.healthy || quotaSwitched(u);
    const na = assigned["up:" + u.id] || 0;
    const meta = [
      `<span><bdi>${esc(u.endpoint || "")}</bdi></span>`,
      h.healthy ? `<span>${esc(u.kind === "socks5" ? t("ov.socks_ms", { ms: h.latency_ms ?? "?" }) : t("ov.handshake", { ago: fmtAge(h.handshake_age) }))}</span>` : "",
      acctOn() ? `<span>${esc(t("ex.month"))} ${arrows(u.traffic)}</span>`
        : h.rx != null && u.enabled ? `<span>↓ ${esc(fmtBytes(h.rx))} ↑ ${esc(fmtBytes(h.tx))}</span>` : "",
      acctOn() && !dead && (u.rate_down || u.rate_up || Math.max(...(u.speed || [0])) >= 12500) ? `<span>${speedHtml(u)}</span>` : "",
      balOn() && u.balance ? `<span>${symbol("balance", 15)} ${esc(t("ex.bal_clients", { n: u.bal_clients }))}</span>` : "",
      dead ? `<span>${esc(na ? t("ov.assigned_now", { n: na }) : t("ov.traffic_goes"))} ${effChip(u.effective)}</span>` : "",
    ].join("");
    lines += track(dead ? "dead" : "", lineVar(u), `<h3><bdi>${esc(u.name)}</bdi></h3>${stateBadge(u)}`, meta,
      countHtml(u.num) + (u.enabled ? probeSide("up:" + u.id) : ""));
  }
  lines += track("direct", "var(--direct)", `<h3>${esc(t("out.direct"))}</h3><span class="muted small">${esc(t("ov.direct_sub"))}</span>`,
    acctOn() ? `<span>${esc(t("ex.month"))} ${arrows(S.direct_traffic)}</span>` : "", countHtml("direct") + probeSide("direct"), "direct");
  if (counts.block) lines += track("dead", "var(--block)", `<h3>${esc(t("ov.blocked"))}</h3>`, "", countHtml("block"), "block");

  const evs = [];
  for (const e of S.events) {
    const msg = tm(e.msg);
    const last = evs[evs.length - 1];
    if (last && last.msg === msg) last.n++; else evs.push({ ...e, msg, n: 1 });
  }
  const ev = evs.length
    ? `<ul class="events">${evs.slice(0, 12).map((e) => `<li><time>${esc(fmtTime(e.t))}</time><span class="${e.level}">${esc(e.msg)}${e.n > 1 ? ` <span class="muted">×${esc(fmtNum(e.n))}</span>` : ""}</span></li>`).join("")}</ul>`
    : `<p class="muted small">${esc(t("ov.log_empty"))}</p>`;

  const direct = !S.routing.rules.length && isDirect(S.routing.default) && !balOn();
  const guide = connectionGuide(direct);
  const metrics = `<div class="metrics panel" id="metrics">${overviewMetrics(onlineCount())}</div>`;
  const log = `<div class="panel panel-pad ov-log">${ev}</div>`;
  if (!S.clients.length && (!S.target || serverMissing())) {
    return `${metrics}<div class="section-head"><h2>${esc(t("ov.log"))}</h2></div>${log}`;
  }
  if (guide && !setupHidden && !S.upstreams.length && direct) {
    return `${guide}${metrics}<div class="setup-more">${setupOptions()}
      <div><h2>${esc(t("ov.log"))}</h2>${log}</div></div>`;
  }
  return `${guide}${metrics}
  <div class="ov-grid">
    <div class="section-head ov-head ov-h1"><div><h2>${esc(t("ov.title"))}</h2><p class="muted small">${esc(t("ov.subtitle"))}</p></div>
      <button class="btn primary" data-goto="exits" data-add>${symbol("add", 17)}${esc(t("ov.add_exit"))}</button></div>
    <div class="section-head ov-head ov-h2"><div><h2>${esc(t("ov.policy"))}</h2><p class="muted small">${esc(t("ov.policy_sub"))}</p></div>
      <button class="btn" data-goto="routing">${esc(t("btn.edit"))}</button></div>
    <div class="map-lines panel ov-c1">${lines}</div>
    <div class="ov-c2">
      <div class="panel panel-pad ov-policy">
        ${rulesSummary(S.routing.rules)}
        ${countryButtons()}
        <div class="ov-default">${!balOn() ? th("ov.everything_else", { exit: effChip(S.global_effective, S.routing.default) })
          : balMembers().length ? th("ov.everything_bal", { exits: balMembers().map((id) => outChip("up:" + id)).join(" ") })
          : th("ov.everything_bal_down", { exit: effChip(S.global_effective, S.routing.default) })}</div>
      </div>
      <div class="section-head log-head"><h2>${esc(t("ov.log"))}</h2></div>
      ${log}
    </div>
  </div>`;
}
/* Готовые правила стран (решение владельца 2026-11-19): пока общих правил нет совсем — «Применить для …» во всех
   языках, первой страна языка интерфейса. Нажатие: список страны, список её доменов и два правила «Напрямую» (POST
   /api/country-preset), и DNS на сервере включается: без него свой DNS страны не работает. Вопроса нет и при выданных
   конфигах: включённый DNS на сервере перехватывает обычный DNS и прежних (П5, Л10.03). */
const COUNTRY_ORDER = { ru: ["ru", "cn", "ir"], zh: ["cn", "ru", "ir"], fa: ["ir", "ru", "cn"] };
function countryButtons() {
  if (S.routing.rules.length || !S.country_presets) return "";
  const order = (COUNTRY_ORDER[LANG] || COUNTRY_ORDER.ru).filter((cc) => S.country_presets[cc]);
  return `<div class="cp-box">
    <div class="cp-btns">${order.map((cc) => `<button class="btn sm" data-cp="${cc}">${esc(t("cp.apply_" + cc))}</button>`).join("")}</div></div>`;
}
async function applyCountry(cc, b) {
  const pseudo = Object.assign([{ dns: S.country_presets[cc].dns }], { _cc: true });
  $$("[data-cp]").forEach((x) => { x.disabled = true; });
  try {
    await api("POST", "country-preset", { cc, apply: true });
    toast(t("cp.applied", { country: countryName(cc) }));
    await panelDnsOn(pseudo);
    await refresh();
  } catch (e) {
    toast(e.message, true);
    $$("[data-cp]").forEach((x) => { x.disabled = false; });
  }
}

bind.overview = () => {
  const start = $("#setup-start"), toggle = $("#setup-toggle"), done = $("#setup-done");
  if (start) start.onclick = () => {
    if (firstDevice) editClient(firstDevice, "connect");
    else addClient();
  };
  if (toggle) toggle.onclick = () => {
    setupHidden = !setupHidden;
    try { localStorage.setItem(setupKey, setupHidden ? "1" : "0"); } catch { /* нет хранилища */ }
    render();
    ($("#setup-start") || $("#setup-toggle"))?.focus({ preventScroll: true });
  };
  if (done) done.onclick = () => { firstDevice = null; render(); };
  // общий переход: закрывает вопрос в полосе сверху и прокручивает наверх; «Добавить выход» сразу открывает окно (П64)
  $$("[data-goto]").forEach((b) => b.onclick = () => {
    goTab(b.dataset.goto);
    if (b.hasAttribute("data-add") && tab === "exits") editUpstream(null);
  });
  $$("[data-probe]").forEach((b) => b.onclick = () => runProbe(b.dataset.probe, render));
  $$("[data-cp]").forEach((b) => b.onclick = () => applyCountry(b.dataset.cp, b));
};
