"use strict";

// Shared by the panel and personal page. Only awg-quick needs short lines:
// its Bash trimming is very slow on a ~200 KB AllowedIPs value.
const LINUX_ROUTE_BATCH = 16;

function profileDownloads(cfg, id, primary) {
  const separate = cfg.conf.match(/^AllowedIPs = (.*)$/m)?.[1].split(", ", LINUX_ROUTE_BATCH + 1).length > LINUX_ROUTE_BATCH;
  return `<button class="btn${primary ? " primary" : ""}" id="${id}-dl">${esc(t(separate ? "split.download" : "cl.download"))}</button>
    ${separate ? `<button class="btn ghost" id="${id}-linux">${esc(t("split.linux"))}</button>` : ""}`;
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
  box.querySelector("#" + id + "-dl").onclick = () => download(cfg.filename, cfg.conf);
  const linux = box.querySelector("#" + id + "-linux");
  if (linux) linux.onclick = () => download(cfg.filename.replace(/\.conf$/, "-linux.conf"), linuxProfile(cfg.conf));
}
