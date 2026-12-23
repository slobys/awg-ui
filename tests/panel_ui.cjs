// Проверка в Chromium для локальной панели DRY_RUN с данными tools/screenshots/make.py.
// Запуск с Playwright для Node: node tests/panel_ui.cjs http://127.0.0.1:18736/p/
"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

// Пустой сервер и первое подключение без записи в демо-панель. Для окна клиента
// используем настоящую конфигурацию My phone, а состояние рукопожатия задаём явно.
async function firstRun(browser, url, smart = false) {
  const page = await browser.newPage({locale: "en-US", viewport: {width: 1280, height: 900}});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.goto(url.href);
  await page.waitForSelector("#login-pass");
  assert.equal(await page.title(), "AWG");
  assert.equal(await page.inputValue("#lang-login"), "zh");
  await page.selectOption("#lang-login", "en");
  await page.reload();
  assert.equal(await page.inputValue("#lang-login"), "en");
  await page.selectOption("#lang-login", "zh");
  await page.fill("#login-pass", "demo-password");
  await page.click("#login-form button");
  await page.waitForSelector("#metrics");
  assert.match(await page.title(), / · AWG$/);
  const base = await page.evaluate(() => S);
  assert.ok(base.demo);
  const phone = base.clients.find(c => c.name === "My phone");
  assert.ok(phone.has_config);
  const data = {...base, clients: [], upstreams: [], routing: {...base.routing, default: "direct", rules: [], balance: {}},
    global_effective: "direct", events: [], tag: null};
  if (smart) {
    data.panel.access = "public";
    phone.share_url = "https://example.test/s/demo";
  }
  let created = 0;
  await page.route("**/api/state", route => route.fulfill({json: data}));
  await page.route("**/api/users", route => {
    assert.equal(route.request().method(), "POST");
    created++;
    data.clients = [{...phone, enabled: true, awaiting_first: true, name: route.request().postDataJSON().name, live: {handshake: 0}}];
    return route.fulfill({json: {public_key: phone.public_key}});
  });
  const poll = () => page.evaluate(() => refresh(true));
  await poll();
  assert.equal(await page.textContent("#setup-title"), "连接第一台设备");
  assert.equal(await page.locator(".setup-steps [aria-current]").count(), 1);
  await page.click("#setup-toggle");
  await page.reload();
  await page.waitForSelector(".setup-show");
  await page.click("#setup-toggle");
  data.target.exists = false;
  await poll();
  assert.equal(await page.locator("#setup-start").count(), 0);
  assert.ok(await page.locator('.banner [data-goto="server"]').isVisible());
  data.target.exists = true;
  await poll();
  for (const lang of ["en", "fa", "ru", "zh"]) {
    await page.selectOption("#lang-top", lang);
    await page.click("#theme-btn");
    for (const size of [16, 20]) {
      await page.evaluate(n => { document.documentElement.style.fontSize = n + "px"; }, size);
      for (const width of [320, 390, 768, 900, 1120, 1440]) {
        await page.setViewportSize({width, height: 844});
        const fits = await page.evaluate(() => [...document.querySelectorAll("html, .setup, .setup-steps, .setup-option, .setup-actions, .setup-more")]
          .every(el => el.scrollWidth <= el.clientWidth + 1));
        assert.ok(fits, [lang, width, size].join(" "));
      }
    }
  }
  await page.setViewportSize({width: 390, height: 844});
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.click("#setup-start");
  await page.keyboard.press("Escape");
  await page.click("#setup-start");
  await page.fill("#n-name", "手机 <b>test</b>");
  await page.click("#n-save");
  await page.waitForSelector("#first-status");
  await page.waitForSelector("#modal .qr");
  assert.equal(await page.textContent("#first-status"), "等待设备连接");
  if (smart) {
    const image = page.locator("#modal .qr");
    assert.ok((await page.locator("#c-vpn.primary").boundingBox()).y < (await page.locator("#c-dl").boundingBox()).y);
    assert.ok(await page.locator("#c-link").isHidden());
    const shareCode = await image.getAttribute("src");
    assert.ok(await page.locator(".qr-play").isHidden());
    assert.equal(await page.textContent(".qr-heading strong"), "个人链接");
    await page.click(".qr-switch");
    assert.ok(await page.locator(".qr-play").isVisible());
    assert.ok(shareCode !== await image.getAttribute("src"));
    await page.click(".qr-play");
    await page.click(".qr-switch");
    assert.ok(shareCode === await image.getAttribute("src"));
    await page.waitForTimeout(520);
    assert.ok(shareCode === await image.getAttribute("src"));
    await page.click(".qr-switch");
    assert.equal(await page.textContent(".qr-play"), "开始轮播");
  } else {
    assert.equal(await page.locator(".profile-scan").count(), 0);
  }
  assert.ok((await page.locator("#c-dl").boundingBox()).y < (await page.locator("#modal .qr").boundingBox()).y);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.waitForSelector("#setup-start");
  assert.equal(await page.textContent("#setup-title"), "继续连接设备");
  assert.equal(await page.locator(".setup-intro p b").count(), 0);
  await page.click("#setup-start");
  await page.waitForSelector("#modal .qr");
  assert.equal(created, 1);
  await page.click(".first-apps summary");
  assert.equal(await page.locator(".first-apps a:visible").count(), 3);
  const qr = await page.locator("#modal .qr").elementHandle();
  data.clients[0].live.handshake = data.now;
  data.clients[0].awaiting_first = false;
  await poll();
  assert.equal(await page.textContent("#first-status"), "设备已连接");
  assert.ok(await qr.evaluate(el => el.isConnected));
  await page.keyboard.press("Escape");
  await page.click("#setup-done");
  await page.waitForSelector(".ov-grid");
  data.clients[0].live = null;
  await poll();
  assert.equal(await page.locator("#setup-start").count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("First connection, saved language and 48 guide layouts checked");
}

async function check(page, url) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.goto(url.href);
  await page.click("#theme-login");
  await page.fill("#login-pass", "demo-password");
  await page.click("#login-form button");
  await page.waitForSelector(".track");
  assert.ok(await page.evaluate(() => S.demo), "Нужна демо-панель");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.click("#theme-btn");
  await page.reload();
  await page.waitForSelector("#metrics");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  assert.equal(await page.locator(".metric").count(), 4);
  const docs = page.locator("#docs-link");
  assert.equal(await docs.getAttribute("href"), "https://slobys.github.io/awg-ui/");
  assert.equal(await docs.getAttribute("target"), "_blank");
  assert.equal(await docs.getAttribute("referrerpolicy"), "no-referrer");
  assert.ok(await docs.isVisible());

  const tab = (name) => page.locator('[data-tab="' + name + '"]');
  await tab("overview").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#client-search");
  await page.fill("#client-search", "my phone");
  assert.equal(await page.locator("tr[data-pk]:visible").count(), 1);
  await page.locator(".client-name:visible").press("Enter");
  await page.waitForSelector("#modal[open] .connect .qr");
  await page.click('#c-view [data-v="manage"]');
  await page.waitForSelector("#c-name");
  await page.keyboard.press("Escape");
  await page.click("#add-client");
  await page.waitForSelector("#n-name");
  await page.keyboard.press("Escape");
  await tab("overview").click();
  await page.click("[data-add]");
  await page.waitForSelector('#modal[open] .seg');
  await page.keyboard.press("Escape");
  await tab("routing").click();
  await page.locator("#g-rules [data-open]").first().click();
  await page.waitForSelector("#modal2[open]");
  await page.keyboard.press("Escape");

  // Высота боковой панели не должна сдвигать полосу сохранения за пределы окна.
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height: 800});
    await tab("server").click();
    const port = page.locator("#s-port");
    const original = await port.inputValue();
    await port.fill(original === "47990" ? "47991" : "47990");
    await page.waitForSelector("#s-bar");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const bar = await page.locator("#s-bar").boundingBox();
    const nav = await page.locator("#tabs").boundingBox();
    assert.ok(bar.y >= (width === 390 ? nav.y + nav.height : 0) && bar.y + bar.height < 800);
    await tab("clients").click();
    assert.equal(await tab("server").getAttribute("aria-selected"), "true");
    await page.click("#s-reset");
    assert.equal(await port.inputValue(), original);
  }

  // Проверяем не только корень страницы: ширина внутреннего блока могла вырасти за счёт подписи.
  let checked = 0;
  for (const lang of ["zh", "en", "ru", "fa"]) {
    await page.selectOption("#lang-top", lang);
    await page.waitForFunction(() => {
      const r = document.querySelector('[role=tab][aria-selected=true]').getBoundingClientRect();
      return r.left >= -1 && r.right <= innerWidth + 1;
    });
    await page.click("#theme-btn");
    for (const width of [320, 390, 768, 900, 1120, 1440]) {
      await page.setViewportSize({width, height: 844});
      for (const name of ["overview", "clients", "exits", "routing", "server", "system"]) {
        await tab(name).click();
        assert.equal(await tab(name).getAttribute("aria-selected"), "true");
        const overflow = await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(requestAnimationFrame);
          const nodes = document.querySelectorAll("html, #main, .sidebar, .brand, .tabs button, .panel, .metric, .section-head, .rule, .add-row, .track, .table, .page-heading");
          return [...nodes].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            .map(el => (el.id || el.className || el.tagName) + "+" + (el.scrollWidth - el.clientWidth));
        });
        if (overflow.length) errors.push([lang, width, name, overflow]);
        checked++;
      }
    }
  }
  const path = await page.evaluate(() => new URL(S.clients.find(c => c.name === "My phone").share_url).pathname);
  await page.goto(new URL(path, url).href);
  await page.waitForSelector("#share-status");
  assert.match(await page.title(), / · AWG$/);
  await page.locator(".connect-actions summary").click();
  for (const width of [390, 1280]) {
    await page.setViewportSize({width, height: 900});
    assert.ok(await page.locator("pre.code").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  console.log(checked, "layouts checked");
  assert.deepEqual(errors, []);
}

// Exercise real settings and downloads on the local demo only. Keep the
// original compact-profile QR checks as well, then restore both settings.
async function splitRouting(browser, url, withCompactProfile) {
  const page = await browser.newPage({ viewport: {width: 1280, height: 880} });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(url.href);
  await page.fill("#login-pass", "demo-password");
  await page.click("#login-form button");
  await page.waitForSelector("#metrics");
  const base = await page.evaluate(() => S);
  assert.ok(base.demo);
  const phone = base.clients.find(c => c.name === "My phone");
  const pk = phone.public_key;
  const save = async (mode, value) => {
    await page.check(`#modal2[open] input[value="${mode}"]`);
    if (value) await page.fill("#split-networks", value);
    await page.click("#split-save");
    await page.waitForSelector("#modal2[open]", {state: "detached"});
  };
  const trace = async (ip, expected) => {
    await page.fill("#t-ip", ip);
    await page.click("#trace-form button");
    await page.waitForFunction(s => document.querySelector("#trace-out").textContent.includes(s), ip);
    assert.match(await page.textContent("#trace-out"), expected);
  };
  const readDownload = async (p, selector) => {
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click(selector)]);
    const expected = selector.endsWith("-vpn") ? /^\d{8}\.vpn$/ : selector.endsWith("-linux") ? /^\d{8}-linux\.conf$/ : /^\d{8}\.conf$/;
    assert.match(dl.suggestedFilename(), expected);
    return require("node:fs").readFileSync(await dl.path(), "utf8");
  };
  const checkShortLink = async (p, id) => {
    assert.equal(await p.locator(`#${id}-vpn`).count(), 0);
    await p.evaluate(() => { window.copyText = text => { window.testCopied = text; }; });
    await p.click(`#${id}-link`);
    const key = await p.evaluate(() => window.testCopied);
    assert.ok(key.startsWith("vpn://") && key.length <= 32767);
    const doc = JSON.parse(require("node:zlib").inflateSync(Buffer.from(key.slice(6), "base64url").subarray(4)));
    assert.ok(JSON.parse(doc.containers[0].awg.last_config).config === await readDownload(p, `#${id}-dl`));
  };
  try {
    assert.deepEqual(base.client_split, {mode: "smart"});
    assert.equal(phone.split, null);
    await page.click('[data-tab="routing"]');
    await trace("223.5.5.5", /本地网络/);
    await trace("8.8.8.8", /AWG 隧道/);
    // The same name may have answers on both sides of the split.
    await page.route("**/api/trace", async route => {
      const ip = route.request().postDataJSON().ip;
      if (ip !== "mixed.example") return route.continue();
      await route.fulfill({json: {ip: "223.5.5.5", via_tunnel: false, device_routes: [
        {ip: "223.5.5.5", via_tunnel: false}, {ip: "8.8.8.8", via_tunnel: true}
      ]}});
    });
    await page.fill("#t-ip", "mixed.example");
    await page.click("#trace-form button");
    await page.waitForSelector("#trace-out div");
    assert.match(await page.textContent("#trace-out"), /223\.5\.5\.5.*本地网络.*8\.8\.8\.8.*AWG 隧道/);
    await page.selectOption("#t-client", pk);
    assert.equal(await page.textContent("#trace-out"), "");
    await page.selectOption("#t-client", "");
    await page.unroute("**/api/trace");
    for (const lang of ["en", "fa", "ru", "zh"]) {
      await page.setViewportSize({width: 360, height: 780});
      await page.selectOption("#lang-top", lang);
      await page.click("#split-global button");
      await page.check('#modal2 input[value="include"]');
      assert.ok(await page.evaluate(() => [...document.querySelectorAll("#split-global, #modal2, #modal2 .modal-body, .split-option")]
        .every(el => el.scrollWidth <= el.clientWidth + 1)));
      await page.keyboard.press("Escape");
    }
    await page.setViewportSize({width: 1280, height: 880});
    await page.click("#split-global button");
    await page.check('#modal2 input[value="include"]');
    await page.fill("#split-networks", "invalid");
    await page.click("#split-save");
    await page.waitForSelector('#split-networks[aria-invalid=true]');
    assert.match(await page.textContent("#split-error"), /IPv4/);
    await save("include", "8.8.8.8, 1.1.1.0/24");
    await page.reload();
    await page.waitForSelector("#split-global");
    assert.equal(await page.evaluate(() => S.client_split.mode), "include");
    await trace("9.9.9.9", /本地网络/);
    await page.click("#split-global button");
    await save("smart");
    await page.waitForFunction(() => S.client_split.mode === "smart");
    await page.click('[data-tab="clients"]');
    await page.fill("#client-search", "My phone");
    await page.locator(".client-name:visible").click();
    await page.waitForSelector("#c-conn .split-file");
    assert.ok(await page.locator("#c-pane-connect .split-mode").textContent().then(t => t.includes("跟随全局")));
    const profile = await readDownload(page, "#c-dl");
    // AmneziaVPN reads the last value for each key. Linux awg-quick needs short lines.
    const rows = conf => conf.split("\n").filter(line => line.startsWith("AllowedIPs = "));
    assert.equal(rows(profile).length, 1);
    const linux = await readDownload(page, "#c-linux");
    assert.ok(rows(linux).length > 1 && rows(linux).every(line => line.length < 512));
    const ips = rows(linux).flatMap(line => line.slice("AllowedIPs = ".length).split(", "));
    assert.ok(ips.length > 4000 && ips.join(", ") === rows(profile)[0].slice("AllowedIPs = ".length));
    const rest = conf => conf.split("\n").filter(line => !line.startsWith("AllowedIPs = ")).join("\n");
    assert.ok(rest(linux) === rest(profile));
    await page.evaluate(() => { window.copyText = text => { window.testCopied = text; }; });
    await page.click("#c-copy");
    assert.ok(await page.evaluate(text => window.testCopied === text, profile));
    // Qt Quick's TextField truncates longer pasted keys, including the vpn:// prefix in the limit.
    assert.deepEqual(await page.evaluate(() => [32766, 32767, 32768].map(n => {
      const el = document.createElement("div");
      el.innerHTML = profileDownloads({conf: "short", link: "vpn://" + "a".repeat(n - 6)}, "test", true);
      return [!!el.querySelector("#test-vpn.primary"), !!el.querySelector(":scope > #test-link")];
    })), [[false, true], [false, true], [true, false]]);
    assert.match(await page.textContent("#c-conn .first-local"), /截断.*包含连接配置的文件.*\.vpn/);
    const key = await readDownload(page, "#c-vpn");
    assert.ok(key.startsWith("vpn://") && key.length > 32767);
    assert.ok(await page.locator("#c-link").isHidden());
    await page.click("#c-conn summary");
    assert.match(await page.textContent("#c-link"), /无法粘贴/);
    await page.click("#c-link");
    assert.ok(await page.evaluate(text => window.testCopied === text, key));
    await page.click("#c-conn summary");
    const packed = Buffer.from(key.slice(6), "base64url");
    const doc = JSON.parse(require("node:zlib").inflateSync(packed.subarray(4)));
    const native = JSON.parse(doc.containers[0].awg.last_config);
    assert.ok(native.config === profile && native.allowed_ips.join(", ") === ips.join(", "));
    assert.ok(profile.length > 100000 && profile.includes("::/1") && profile.includes("8000::/1") && !profile.includes("0.0.0.0/0,"));
    // В SSH нет доступного телефону URL. Собираем полный пакет из QR-кадров как в AmneziaVPN.
    const qr = page.locator("#c-conn .profile-scan img.qr");
    assert.equal(await qr.count(), 1);
    if (base.panel.access !== "ssh") await page.click(".qr-switch");
    else assert.equal(await page.locator(".qr-switch:visible").count(), 0);
    assert.equal(await page.textContent(".qr-play"), "开始轮播");
    const frames = await page.evaluate(() => amneziaQrFrames(window.testCopied));
    assert.ok(frames.length > 1 && frames.length <= 255);
    const chunks = frames.map((text, index) => {
      const frame = Buffer.from(text, "base64url");
      assert.equal(frame.readUInt16BE(), 1984);
      assert.equal(frame[2], frames.length);
      assert.equal(frame[3], index);
      assert.equal(frame.readUInt32BE(4), frame.length - 8);
      assert.ok(frame.length <= 858);
      return frame.subarray(8);
    });
    assert.ok(Buffer.concat(chunks).equals(packed));
    assert.ok(await qr.evaluate(el => el.complete && el.naturalWidth > 0));
    const first = await qr.getAttribute("src");
    await page.click(".qr-next");
    assert.ok(first !== await qr.getAttribute("src"));
    await page.click(".qr-prev");
    assert.ok(first === await qr.getAttribute("src"));
    await page.click(".qr-prev");
    assert.equal(await page.textContent(".qr-position"), `${frames.length} / ${frames.length}`);
    await page.click(".qr-play");
    assert.equal(await page.textContent(".qr-play"), "暂停轮播");
    await page.waitForFunction(text => document.querySelector(".qr-position").textContent === text, `1 / ${frames.length}`);
    await page.click(".qr-play");
    const frozen = await qr.getAttribute("src");
    await page.waitForTimeout(520);
    assert.ok(frozen === await qr.getAttribute("src"));
    assert.ok(await page.evaluate(() => !amneziaQrFrames("vpn://?").length &&
      !amneziaQrFrames("vpn://" + btoa("a".repeat(850 * 255 + 1))).length));
    assert.ok((await readDownload(page, "#c-dl")) === profile);
    await firstRun(browser, url, true);
    await page.click(".qr-play");
    const share = await browser.newPage();
    const path = new URL(phone.share_url).pathname;
    await share.goto(new URL(path, url).href);
    const shared = await readDownload(share, "#s-dl");
    assert.ok(shared === profile);
    assert.ok(await readDownload(share, "#s-vpn") === key);
    assert.ok(await share.locator("#s-link").isHidden());
    assert.match(await share.textContent(".share-steps"), /截断.*包含连接配置的文件.*\.vpn/);
    assert.ok(await readDownload(share, "#s-linux") === linux);
    assert.equal(await share.locator(".qr").count(), 0);
    await share.setViewportSize({width: 320, height: 844});
    for (const lang of ["en", "ru", "fa", "zh"]) {
      await share.selectOption("#lang-top", lang);
      assert.match(await share.textContent("#s-vpn"), /AmneziaVPN.*\.vpn/);
      await share.click(".connect-actions summary");
      assert.ok(await share.evaluate(() => [...document.querySelectorAll("html, .connect-actions, .connect-actions .btn, .share-steps")]
        .every(el => el.scrollWidth <= el.clientWidth + 1)), lang);
    }
    await share.evaluate(() => load(false));
    assert.ok(await share.evaluate(() => !!D.config?.conf));
    await page.click('#c-view [data-v="route"]');
    assert.equal(await page.textContent(".qr-play"), "开始轮播");
    await page.click("#c-pane-route [data-edit-split]");
    await save("full");
    await share.evaluate(() => load(false));
    await share.waitForSelector(".connect .qr");
    assert.equal(await share.locator("#s-linux").count(), 0);
    assert.ok((await readDownload(share, "#s-dl")).includes("AllowedIPs = 0.0.0.0/0, ::/0"));
    await checkShortLink(share, "s");
    await share.close();
    await page.click('#c-view [data-v="connect"]');
    await page.waitForSelector("#c-conn .qr");
    assert.ok((await readDownload(page, "#c-dl")).includes("AllowedIPs = 0.0.0.0/0, ::/0"));
    assert.equal(await page.locator("#c-linux").count(), 0);
    await checkShortLink(page, "c");
    await page.click("#c-pane-connect [data-edit-split]");
    await save("inherit");
    await page.waitForSelector("#c-conn .split-file");
    assert.ok((await readDownload(page, "#c-dl")) === profile);
    assert.ok(await readDownload(page, "#c-vpn") === key);
    await page.click("#c-pane-connect [data-edit-split]");
    await save("full");
    await page.waitForSelector("#c-conn .qr");
    await page.keyboard.press("Escape");
    await page.click('[data-tab="routing"]');
    await page.selectOption("#t-client", pk);
    await trace("223.5.5.5", /AWG 隧道/);
    assert.deepEqual(errors, []);
    await withCompactProfile();
  } finally {
    await page.evaluate(async ({global, pk, own}) => {
      await api("PUT", "client-split", global);
      await api("PUT", "client-split/" + encodeURIComponent(pk), own || {mode: "inherit"});
    }, {global: base.client_split, pk, own: phone.split});
    await page.close();
  }
}

(async () => {
  const url = new URL(process.argv[2]);
  assert.equal(url.hostname, "127.0.0.1");
  const browser = await chromium.launch({channel: process.env.AWG_TEST_CHANNEL});
  try {
    await splitRouting(browser, url, async () => {
      await firstRun(browser, url);
      const page = await browser.newPage({viewport: {width: 1440, height: 900}, colorScheme: "light"});
      await check(page, url);
      const touch = await browser.newPage({ viewport: {width: 1440, height: 900}, colorScheme: "light", hasTouch: true, isMobile: true });
      await touch.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "20px"; });
      });
      await check(touch, url);
    });
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
