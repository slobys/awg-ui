// Справка без сервера или с локальным HTTP. Запуск: node tests/docs_ui.cjs [URL]
"use strict";

const assert = require("node:assert/strict");
const { readdirSync } = require("node:fs");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const docs = resolve(__dirname, "../docs");
const root = new URL(process.argv[2] || pathToFileURL(docs + "/"));
const pages = readdirSync(resolve(docs, "guide")).map(name => name.replace(/\.md$/, ".html"));

async function checkPages(page) {
  const targets = new Map();
  const links = new Set();
  for (const name of pages) {
    await page.goto(new URL(name, root).href);
    const data = await page.evaluate(() => ({
      ids: [...document.querySelectorAll("[id]")].map(el => el.id),
      toc: [...document.querySelectorAll("aside nav a")].map(el => el.textContent),
      headings: [...document.querySelectorAll("article h2")].map(el => el.textContent),
      links: [...document.links].map(a => a.getAttribute("href")),
      active: document.querySelector("#chapters [aria-current]").getAttribute("href"),
      nav: [...document.querySelectorAll("#chapters > a")].map(el => el.getAttribute("href")),
      images: [...document.images].every(el => el.getAttribute("src") && el.complete && el.naturalWidth),
      descriptions: [...document.querySelectorAll("article img")].every(el => el.alt)
    }));
    assert.equal(data.active, name);
    assert.deepEqual(data.nav.sort(), [...pages].sort());
    assert.deepEqual(data.toc, data.headings);
    assert.equal(data.ids.length, new Set(data.ids).size, name);
    assert(data.images && data.descriptions, name);
    targets.set(name, data.ids);
    for (const link of data.links) {
      if (!link.startsWith("https://")) links.add(link.startsWith("#") ? name + link : link);
    }
    assert.equal(await page.locator("h1").count(), 1);
    for (const width of [1440, 821, 390, 320]) {
      await page.setViewportSize({width, height: 800});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + " " + width);
    }
  }
  const entries = await page.evaluate(() => window.awgDocs.map(entry => entry[0]));
  assert.equal(entries.length, new Set(entries).size);
  for (const link of [...links, ...entries]) {
    const [pageName, hash] = link.split("#");
    assert(targets.has(pageName), link);
    if (hash) assert(targets.get(pageName).includes(hash), link);
  }
  console.log(pages.length, "pages,", links.size, "targets,", entries.length, "search entries");
}

async function interactions(page) {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto(new URL("index.html", root).href);
  const buttons = page.locator("h1 + p + p a");
  assert.equal(await buttons.count(), 2);
  assert.equal(await buttons.first().evaluate(el => getComputedStyle(el.parentElement).display), "flex");
  await buttons.first().click();
  await page.waitForURL("**/installation.html");
  await page.locator(".copy").first().click();
  if (root.protocol === "http:") {
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),
      "curl -fsSL https://raw.githubusercontent.com/slobys/awg-ui/main/install.sh | bash");
  }
  await page.click("#theme");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.keyboard.press("Control+k");
  await page.fill("#search input", "unknown-keyword-12345");
  assert.equal(await page.locator("#matches a").count(), 0);
  await page.fill("#search input", "出口");
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.locator("#matches a").nth(1).getAttribute("aria-current"), "true");
  await page.fill("#search input", "跟随全局");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/split.html#*");
  assert(await page.locator(":target").isVisible());
  if (root.protocol === "http:") assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  for (const button of await page.locator(".zoom").all()) {
    await button.click();
    await page.waitForSelector("#viewer[open] img");
    assert.equal(await page.locator("#viewer img").count(), 1);
    assert.equal(await page.locator("#viewer img").getAttribute("src"), await button.locator("img").getAttribute("src"));
    await page.keyboard.press("Escape");
    await page.waitForSelector("#viewer img", {state: "detached"});
  }
  await page.setViewportSize({width: 390, height: 844});
  await page.click("#menu");
  assert(await page.isVisible("#chapters"));
  await page.keyboard.press("Escape");
  assert(!await page.isVisible("#chapters"));
  await page.click("#menu");
  await page.click('#chapters a[href="quick-start.html"]');
  await page.waitForURL("**/quick-start.html");
  assert.equal(await page.locator("table.wide td").first().evaluate(el => getComputedStyle(el).display), "block");
  await page.click(".zoom");
  assert(await page.locator("#viewer").evaluate(el => el.scrollWidth > el.clientWidth));
  await page.click("#viewer .close");
  await page.click("#find");
  await page.fill("#search input", "linux-headers");
  await page.locator("#matches a").first().click();
  await page.waitForURL("**/faq.html#*");
  assert(!await page.isVisible("#search"));
}

(async () => {
  const browser = await chromium.launch();
  try {
    const errors = [];
    const page = await browser.newPage({colorScheme: "light", permissions: ["clipboard-read", "clipboard-write"]});
    page.setDefaultTimeout(5000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("requestfailed", req => errors.push(req.url()));
    page.on("response", res => { if (res.status() >= 400) errors.push(res.url()); });
    await checkPages(page);
    await interactions(page);
    assert.deepEqual(errors, []);
    console.log(root.protocol, "OK");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
