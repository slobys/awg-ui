"use strict";

// Shared by the panel and personal page. Only awg-quick needs short lines:
// its Bash trimming is very slow on a ~200 KB AllowedIPs value.
const LINUX_ROUTE_BATCH = 16;

// AmneziaVPN 5.1.1.10 pastes into a Qt Quick TextField (maximumLength 32767).
// The file picker reads the entire vpn:// key and passes it to the same decoder.
const AMNEZIA_PASTE_LIMIT = 32767;

function profileImportHint(cfg, fallback) {
  return cfg.link.length > AMNEZIA_PASTE_LIMIT ? t("split.vpn_hint", {app: "AmneziaVPN"}) : t(fallback);
}

function profileDownloads(cfg, id, primary) {
  const separate = cfg.conf.match(/^AllowedIPs = (.*)$/m)?.[1].split(", ", LINUX_ROUTE_BATCH + 1).length > LINUX_ROUTE_BATCH;
  const long = cfg.link.length > AMNEZIA_PASTE_LIMIT;
  const copy = `<button class="btn" id="${id}-link">${esc(long ? t("split.long_link", {app: "AmneziaVPN"}) : t("cl.copy_link"))}</button>`;
  return `${long ? `<button class="btn primary" id="${id}-vpn">${esc(t("split.vpn", {app: "AmneziaVPN"}))}</button>` : ""}
    <button class="btn${primary && !long ? " primary" : ""}" id="${id}-dl">${esc(t(separate ? "split.download" : "cl.download"))}</button>
    ${separate ? `<button class="btn ghost" id="${id}-linux">${esc(t("split.linux"))}</button>` : ""}
    ${long ? "" : copy}
    <button class="btn ghost" id="${id}-copy">${esc(t("cl.copy_conf"))}</button>
    <details class="small"><summary>${esc(t("cl.show_conf"))}</summary>
      ${long ? copy : ""}<pre class="code" dir="ltr">${esc(cfg.conf)}</pre>
    </details>`;
}

function linuxProfile(conf) {
  return conf.replace(/^AllowedIPs = (.*)$/m, (_, value) => {
    const routes = value.split(", ");
    const lines = [];
    for (let i = 0; i < routes.length; i += LINUX_ROUTE_BATCH) {
      lines.push("AllowedIPs = " + routes.slice(i, i + LINUX_ROUTE_BATCH).join(", "));
    }
    return lines.join("\n");
  });
}

function bindProfileDownloads(cfg, id, box) {
  const vpn = box.querySelector("#" + id + "-vpn");
  if (vpn) vpn.onclick = () => download(cfg.filename.replace(/\.conf$/, ".vpn"), cfg.link);
  box.querySelector("#" + id + "-link").onclick = () => copyText(cfg.link);
  box.querySelector("#" + id + "-copy").onclick = () => copyText(cfg.conf);
  box.querySelector("#" + id + "-dl").onclick = () => download(cfg.filename, cfg.conf);
  const linux = box.querySelector("#" + id + "-linux");
  if (linux) linux.onclick = () => download(cfg.filename.replace(/\.conf$/, "-linux.conf"), linuxProfile(cfg.conf));
}
