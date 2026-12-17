import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { managementGroups, managementIcon, primaryShell } from "../management.js";
import { initialState } from "../state.js";
import { createBrowserHarness, createFixturePage } from "./component-settings-browser.mjs";

test("management catalog shares groups, icons and the primary navigation", () => {
  const desktop = managementGroups("desktopBeauty");
  assert.deepEqual(desktop.map(group => group.key), ["base", "enhancement"]);
  assert.deepEqual(desktop.flatMap(group => group.entries.map(item => item.id)),
    ["taskbar", "icons", "dock", "dynamicIsland"]);
  assert.equal(desktop.some(group => group.entries.some(item => item.id === "widgets")), false,
    "桌面组件 is a primary destination, not an extra desktop-style row");

  const widgets = managementGroups("widgets");
  assert.deepEqual(widgets.map(group => group.key), ["time", "content", "system"]);
  assert.equal(widgets.flatMap(group => group.entries).length, 12);
  assert.equal(widgets.flatMap(group => group.entries).some(item => item.id === "notes"), false,
    "hidden widget entries stay hidden");

  const shell = primaryShell(initialState(), "<section>page</section>");
  assert.equal((shell.match(/class="lume-sidebar"/g) || []).length, 1);
  for (const view of ["search", "wallpaperLocal", "desktopBeauty", "widgets", "applicationSettings"]) {
    assert.match(shell, new RegExp(`data-view="${view}"`), view);
  }
  assert.doesNotMatch(shell, /data-view="home"/);
  assert.doesNotMatch(shell, /data-view="wallpaperOfficial"/);
  assert.match(managementIcon("wallpaperLocal"), /<svg[^>]+stroke="currentColor"/);
  assert.match(managementIcon("widgets"), /<svg/);
});

test("bundled management fonts, licenses and final theme are wired into the page", () => {
  const ui = new URL("../", import.meta.url);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /rel="preload"[^>]+assets\/fonts\/lume\/inter-6\.woff2/);
  assert.match(html, /rel="stylesheet" href="design-system\.css"/);
  assert.doesNotMatch(html, /preferences\.css/);
  for (const relative of [
    "assets/fonts/lume/inter.css", "assets/fonts/lume/noto.css",
    "assets/fonts/lume/inter-6.woff2", "assets/fonts/lume/noto-sans-sc-0.woff2",
    "assets/fonts/lume/Inter-OFL.txt", "assets/fonts/lume/NotoSansSC-OFL.txt",
  ]) assert.equal(existsSync(fileURLToPath(new URL(relative, ui))), true, relative);
  const css = readFileSync(new URL("../design-system.css", import.meta.url), "utf8");
  for (const token of ["#151918", "#111514", "#1b2220", "#242c2a", "#303a37", "#f2f5f3", "#a4b0ac", "#58b9a6"]) {
    assert.ok(css.toLowerCase().includes(token), token);
  }
  assert.match(css, /font-family: "Inter", "Noto Sans SC"/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

const browserEnabled = process.env.LUME_UI_BROWSER_TESTS === "1";
test("management shell works across desktop, portrait and phone viewports", {
  skip: !browserEnabled, timeout: 180000,
}, async () => {
  const output = fileURLToPath(new URL(
    "../../../build-artifacts/native-rebuild/management-shell/", import.meta.url));
  const harness = await createBrowserHarness(output);
  try {
    for (const viewport of [
      { width: 1920, height: 1080 }, { width: 1440, height: 900 },
      { width: 1280, height: 720 }, { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      const fixture = await createFixturePage(harness, viewport);
      const { page, context, report } = fixture;
      try {
        await page.locator(".lume-workspace").waitFor();
        const sidebar = await page.locator(".lume-sidebar").boundingBox();
        const compact = viewport.width <= 900;
        assert.equal(Math.round(sidebar.width), compact ? 64 : 232, `${viewport.width}: sidebar width`);
        const labelsVisible = await page.locator(".lume-nav-link__label").first().isVisible();
        assert.equal(labelsVisible, !compact, `${viewport.width}: labels follow compact sidebar`);
        assert.equal(await page.locator(".lume-nav-link__icon").first().isVisible(), true);
        assert.ok(await page.locator('.lume-sidebar [data-view="desktopBeauty"]').getAttribute("aria-label"));
        assert.equal(await page.locator('.lume-sidebar [data-view="home"], .lume-sidebar [data-view="wallpaperOfficial"]').count(), 0);
        assert.equal(await page.locator(".lume-sidebar").count(), 1);

        const viewportFits = async name => {
          const width = await page.evaluate(() => ({
            html: document.documentElement.scrollWidth, body: document.body.scrollWidth,
            inner: innerWidth,
          }));
          assert.ok(width.html <= width.inner && width.body <= width.inner,
            `${viewport.width}/${name}: horizontal overflow ${JSON.stringify(width)}`);
        };
        await viewportFits("initial desktopBeauty");
        assert.equal(await page.locator(".lume-nav-link.is-active").getAttribute("data-view"), "desktopBeauty");

        await page.locator('.lume-sidebar [data-view="wallpaperLocal"]').click();
        await page.locator(".management-page-head h1").waitFor();
        assert.equal(await page.locator(".management-page-head h1").textContent(), "我的壁纸");
        await viewportFits("wallpapers");

        await page.locator('.lume-sidebar [data-view="desktopBeauty"]').click();
        await page.locator(".management-layout").waitFor();
        assert.deepEqual(await page.locator(".management-group > h2").allTextContents(), ["基础系统", "桌面增强"]);
        assert.deepEqual(await page.locator("[data-management-item]").evaluateAll(rows=>
          rows.map(row => row.dataset.managementItem)),
        ["taskbar", "icons", "dock", "dynamicIsland"]);
        await viewportFits("desktopBeauty");

        const iconToggle = page.locator('[data-management-item="icons"] [data-action="icons-toggle"]');
        await iconToggle.click();
        assert.equal(await page.evaluate(()=>window.componentFixture.commands.at(-1)), "v1|icons|enabled|true");
        assert.equal(await iconToggle.isDisabled(), true);
        await page.evaluate(()=>window.componentFixture.reply("icons"));
        assert.equal(await iconToggle.getAttribute("aria-checked"), "true");
        await iconToggle.click();
        await page.evaluate(()=>window.componentFixture.reply("icons", true));
        assert.equal(await iconToggle.getAttribute("aria-checked"), "true",
          "a failed save restores the host-confirmed switch value");

        await page.locator('[data-settings-entry="icons"]').click();
        await page.locator('[data-settings-scope="icons"]').waitFor();
        assert.equal(await page.locator(".lume-sidebar").count(), 0, "module settings replace the primary sidebar");
        assert.equal(await page.locator(".settings-side-nav").count(), 1);
        await viewportFits("icons-settings");
        await page.locator('[data-settings-scope="icons"] [data-action="back"]').click();
        await page.locator(".management-layout").waitFor();

        await page.locator('.lume-sidebar [data-view="widgets"]').click();
        await page.locator(".management-layout").waitFor();
        assert.deepEqual(await page.locator(".management-group > h2").allTextContents(),
          ["时间与日程", "桌面内容", "系统与整理"]);
        assert.equal(await page.locator("[data-management-item]").count(), 12);
        await viewportFits("widgets");

        await page.keyboard.press("Control+k");
        await page.locator(".search-page .SearchInput").waitFor();
        assert.equal(await page.locator(".search-page .SearchInput").isVisible(), true);
        await viewportFits("search");

        if (viewport.width === 1920 || viewport.width === 390) {
          await page.locator('.lume-sidebar [data-view="desktopBeauty"]').click();
          await page.locator(".management-layout").waitFor();
          await page.screenshot({ path: `${output}${viewport.width}-management.png`, animations: "disabled" });
        }
        assert.deepEqual(report.errors, []);
        assert.deepEqual(report.consoleErrors, []);
      } finally {
        await context.close();
      }
    }
  } finally {
    await harness.close();
  }
});
