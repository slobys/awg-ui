// Проверка в Chromium для локальной панели DRY_RUN с данными tools/screenshots/make.py.
// Запуск с Playwright для Node: node tests/panel_ui.cjs http://127.0.0.1:18736/p/
"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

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
  const browser = await chromium.launch();
  try {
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
