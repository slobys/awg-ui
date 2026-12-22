// Проверка в Chromium для локальной панели DRY_RUN с данными tools/screenshots/make.py.
// Запуск с Playwright для Node: node tests/panel_ui.cjs http://127.0.0.1:18736/p/
"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

// Пустой сервер и первое подключение без записи в демо-панель. Для окна клиента
// используем настоящую конфигурацию My phone, а состояние рукопожатия задаём явно.
async function firstRun(browser, url) {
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

(async () => {
  const url = new URL(process.argv[2]);
  assert.equal(url.hostname, "127.0.0.1");
  const browser = await chromium.launch({channel: process.env.AWG_TEST_CHANNEL});
  try {
    await firstRun(browser, url);
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, colorScheme: "light"});
    await check(page, url);
    const touch = await browser.newPage({ viewport: {width: 1440, height: 900}, colorScheme: "light", hasTouch: true, isMobile: true });
    await touch.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "20px"; });
    });
    await check(touch, url);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
