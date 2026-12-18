import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { managementGroups, managementIcon, primaryNavigation, managementSection, searchBox } from "../management.js";
import { catalog } from "../pages.js";
import { initialState, reduce } from "../state.js";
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

  const shell = primaryNavigation();
  assert.equal((shell.match(/class="lume-tabs"/g) || []).length, 1);
  for (const view of ["desktopBeauty", "wallpaperLocal", "widgets", "applicationSettings"]) {
    assert.match(shell, new RegExp(`data-view="${view}"`), view);
  }
  assert.doesNotMatch(shell, /data-view="home"/);
  assert.doesNotMatch(shell, /data-view="wallpaperOfficial"/);
  assert.deepEqual([...shell.matchAll(/data-view="([^"]+)"/g)].map(match => match[1]),
    ["desktopBeauty","wallpaperLocal","widgets","applicationSettings"]);
  assert.match(searchBox(), /class="SearchInput"/);
  for (const view of ["desktopBeauty", "wallpaperLocal", "widgets", "applicationSettings"]) {
    assert.match(shell, new RegExp(`data-view="${view}"[^>]*><span class="lume-nav-link__icon"[^>]*><svg`), view);
  }
  for (const entry of desktop.flatMap(group => group.entries)) {
    assert.equal(managementSection(entry.id), "desktopBeauty");
    assert.match(managementIcon(entry.id), /^<svg[^>]+stroke="currentColor"[^>]*>.*<\/svg>$/);
  }
  for (const entry of widgets.flatMap(group => group.entries)) {
    assert.equal(managementSection(entry.id), "widgets");
    assert.match(managementIcon(entry.id), /^<svg[^>]+stroke="currentColor"[^>]*>.*<\/svg>$/);
  }
  assert.equal(managementSection("musicDesktop"), "widgets");
  assert.equal(managementSection("wallpaperDetail"), "wallpaperLocal");
  assert.match(managementIcon("search"), /<svg[^>]+stroke="currentColor"/);
  assert.match(managementIcon("widgets"), /<svg/);
});

test("repeating a global search keeps the local filter and returns in one step", () => {
  let state = reduce(initialState(), {type:"navigate", view:"wallpaperLocal"});
  state = reduce(state, { type:"wallpaper-filter", query:"forest", kind:"image" });
  const first = reduce(state, {type:"navigate", view:"search", query:"时间"});
  const second = reduce(first, {type:"search", query:"日历"});
  assert.equal(second.query, "日历");
  const back = reduce(second, {type:"back"});
  assert.equal(back.view, "wallpaperLocal");
  assert.deepEqual(back.wallpaperBrowse, state.wallpaperBrowse);
  assert.equal(reduce(back, {type:"search", query:"ignored"}), back);
  const home = catalog(initialState(), false);
  assert.match(home, /banner-large/);
  assert.doesNotMatch(home, /manager-version/, "the version moved into the sidebar");
  assert.doesNotMatch(home, /manager-skyline/, "the Y2K decoration is retired");
  assert.match(home, /自定义桌面外观与系统交互体验/);
  assert.doesNotMatch(home, /SearchInput/);
  assert.equal((home.match(/role="switch"/g)||[]).length, 4);
  assert.match(catalog(initialState(), true), /banner-short/);
});

test("bundled management fonts, licenses and final theme are wired into the page", () => {
  const ui = new URL("../", import.meta.url);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /rel="preload"[^>]+assets\/fonts\/lume\//, "unused webfonts are no longer preloaded");
  assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]),
    ["assets/fonts/anthropic/fonts.css", "reference.css", "titlebar.css", "app.css", "settings-frame.css", "lume-icons.css",
      "interaction-motion.css", "settings-choice.css", "manager-settings.css",
      "manager-library.css", "manager-widgets.css", "design-system.css", "atelier.css"],
    "manager stylesheets load in parallel in their original cascade order");
  assert.doesNotMatch(html, /preferences\.css/);
  for (const relative of [
    "manager-settings.css", "manager-widgets.css", "manager-library.css",
    ...["controls","hero","skyline","widgets"].map(name => `assets/manager-y2k/${name}.webp`),
    "assets/fonts/lume/inter.css", "assets/fonts/lume/noto.css",
    "assets/fonts/lume/inter-6.woff2", "assets/fonts/lume/noto-sans-sc-0.woff2",
    "assets/fonts/lume/Inter-OFL.txt", "assets/fonts/lume/NotoSansSC-OFL.txt",
  ]) assert.equal(existsSync(fileURLToPath(new URL(relative, ui))), true, relative);
  const css = readFileSync(new URL("../design-system.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /@import/, "design-system.css no longer chains stylesheets or unused webfonts");
  for (const token of ["--blue-panel", "--red-panel", "--silver", "--carbon", "--chrome-edge", "--metal-key", "--lume-text"]) {
    assert.ok(css.toLowerCase().includes(token), token);
  }
  assert.match(html, /data-manager-skin="console"/);
  for (const name of ["control-center","todo-editor"]) {
    const other = readFileSync(new URL(`../${name}.html`, import.meta.url), "utf8");
    assert.doesNotMatch(other, /manager-(?:skin|y2k)|design-system\.css|titlebar\.css/);
  }
  assert.match(css, /font-family: "Anthropic Sans", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.equal(existsSync(fileURLToPath(new URL("assets/sources/management-icons.md", ui))), true,
    "the adapted Lucide icons keep their license notice");
});

const browserEnabled = process.env.LUME_UI_BROWSER_TESTS === "1";
test("management shell works across desktop, portrait and phone viewports", {
  skip: !browserEnabled, timeout: 180000,
}, async () => {
  const output = fileURLToPath(new URL(
    "../../../build-artifacts/native-rebuild/management-shell/", import.meta.url));
  const harness = await createBrowserHarness(output);
  try {
    const sizes = [
      { width: 1536, height: 864 }, { width: 1920, height: 1080 }, { width: 1440, height: 900 },
      { width: 1280, height: 720 }, { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ];
    const selected = process.env.LUME_UI_TEST_VIEWPORT;
    const viewports = selected ? [sizes.find(v => String(v.width) === selected)] : sizes;
    for (const viewport of viewports) {
      assert.ok(viewport, "choose a supported management test width");
      const fixture = await createFixturePage(harness, viewport);
      const { page, context, report } = fixture;
      try {
        const nav = page.locator("#titlebar .lume-tabs");
        await nav.waitFor();
        assert.equal(await nav.locator("button").count(), 4);
        assert.equal(await page.locator(".SearchInput").count(), 1);
        const boxes = await nav.locator("button").evaluateAll(buttons =>
          buttons.map(button => button.getBoundingClientRect().toJSON()));
        const narrow = viewport.width <= 760;
        assert.ok(boxes.every((box,i) => box.width > 0 && box.height > 0 &&
          Math.abs(box.x - boxes[0].x) < 1 && (!i || box.top >= boxes[i-1].bottom - 0.5)),
          "one vertical list of separate hit targets");
        assert.ok(boxes.every(box => box.right <= (narrow ? 64 : 232) + 1), "navigation stays inside the sidebar");
        const sidebarWidth = await page.locator(".lume-sidebar").evaluate(node => node.getBoundingClientRect().width);
        assert.equal(Math.round(sidebarWidth), narrow ? 64 : 232, "the sidebar folds to an icon rail on narrow windows");
        assert.equal(await nav.locator(".lume-nav-link__label").first().isVisible(), !narrow);
        assert.ok(await nav.locator('[data-view="desktopBeauty"]').getAttribute("aria-label"));
        assert.equal(await nav.locator('[data-view="home"],[data-view="wallpaperOfficial"]').count(), 0);
        assert.equal(await page.locator(".lume-tabs").count(), 1);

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

        await page.locator('.lume-tabs [data-view="wallpaperLocal"]').click();
        await page.locator(".management-page-head h1").waitFor();
        assert.equal(await page.locator(".management-page-head h1").textContent(), "我的壁纸");
        await viewportFits("wallpapers");

        await page.locator('.lume-tabs [data-view="desktopBeauty"]').click();
        await page.locator(".management-layout").waitFor();
        assert.deepEqual(await page.locator(".management-group > h2").allTextContents(), ["基础系统", "桌面增强"]);
        assert.deepEqual(await page.locator("[data-management-item]").evaluateAll(rows=>
          rows.map(row => row.dataset.managementItem)),
        ["taskbar", "icons", "dock", "dynamicIsland"]);
        await viewportFits("desktopBeauty");

        const iconToggle = page.locator('[data-management-item="icons"] [data-action="icons-toggle"]');
        const status = page.locator('[data-management-item="icons"] .management-row__status');
        await iconToggle.click();
        assert.equal(await status.getAttribute("data-state"), "pending");
        assert.equal(await page.evaluate(()=>window.componentFixture.commands.at(-1)), "v1|icons|enabled|true");
        assert.equal(await iconToggle.isDisabled(), true);
        await page.evaluate(()=>window.componentFixture.reply("icons"));
        assert.equal(await iconToggle.getAttribute("aria-checked"), "true");
        assert.equal(await status.textContent(), "已开启");
        await iconToggle.click();
        await page.evaluate(()=>window.componentFixture.reply("icons", true));
        assert.equal(await iconToggle.getAttribute("aria-checked"), "true",
          "a failed save restores the host-confirmed switch value");
        assert.equal(await status.getAttribute("data-state"), "on");

        await page.locator('[data-settings-entry="icons"]').click();
        await page.locator('[data-settings-scope="icons"]').waitFor();
        assert.equal(await nav.locator('[aria-current="page"]').getAttribute("data-view"), "desktopBeauty");
        assert.equal(await page.locator(".settings-side-nav").count(), 1);
        assert.equal(await page.locator(".settings-side-nav__title").textContent(), "设置分类");
        assert.equal(await page.locator(".settings-component-title").textContent(), "图标隐藏");
        await viewportFits("icons-settings");
        await page.locator('[data-settings-scope="icons"] [data-action="back"]').click();
        await page.locator(".management-layout").waitFor();

        await page.locator('.lume-tabs [data-view="widgets"]').click();
        await page.locator(".management-layout").waitFor();
        assert.deepEqual(await page.locator(".management-group > h2").allTextContents(),
          ["时间与日程", "桌面内容", "系统与整理"]);
        assert.equal(await page.locator("[data-management-item]").count(), 12);
        await viewportFits("widgets");

        await page.keyboard.press("Control+k");
        await page.locator(".search-page").waitFor();
        assert.equal(await page.locator("#titlebar .SearchInput").evaluate(node=>node === document.activeElement), true);
        const input = page.locator("#titlebar .SearchInput");
        await input.fill("桌面");
        await input.press("Enter");
        const result = page.locator(".search-module-group [data-management-item=music]");
        await result.waitFor();
        assert.ok(await result.evaluate(row => {
          const copy = row.querySelector(".management-row__copy").getBoundingClientRect();
          const controls = row.querySelector(".management-row__controls").getBoundingClientRect();
          return controls.left >= copy.right + 12 && copy.height <= row.clientHeight;
        }), "search text stays clear of the switch and status");
        await viewportFits("search");

        if (viewport.width === 1920 || viewport.width === 390) {
          await page.locator('.lume-tabs [data-view="desktopBeauty"]').click();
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
