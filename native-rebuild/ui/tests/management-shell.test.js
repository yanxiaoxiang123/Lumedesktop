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

test("the catalog explains a failed row without repeating an old error on retry", () => {
  const state = initialState();
  const widgets = pending => catalog({...state, musicDesktop:{error:"save", pending}}, true);
  assert.match(widgets(false), /management-row__error" role="status">操作失败，请重试/);
  assert.doesNotMatch(widgets(true), /management-row__error/);
  assert.match(catalog({...state, dockStatus:"error", dockLoadStatus:"failed"}, false), /设置加载失败，请重试/);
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
      "interaction-motion.css", "settings-choice.css", "design-system.css", "atelier.css"],
    "the first screen only loads shared shell and home styles in their original cascade order");
  assert.deepEqual([...html.matchAll(/data-bundle="([^"]+)" data-url="([^"]+)"/g)].map(match => `${match[1]}:${match[2]}`),
    ["components:clock.css", "components:calendar.css", "components:dynamic-island.css",
      "components:island-notifications.css", "components:island-tools.css", "components:todo-board.css",
      "application:application-settings.css", "settings-frame:manager-settings.css",
      "library:manager-library.css", "components:manager-widgets.css",
      "components:atelier-components.css", "application:atelier-settings.css", "library:atelier-library.css"],
    "page styles activate lazily in their original cascade position");
  assert.doesNotMatch(html, /preferences\.css/);
  for (const relative of [
    "manager-settings.css", "manager-widgets.css", "manager-library.css",
    "atelier-components.css", "atelier-settings.css", "atelier-library.css",
    "assets/fonts/anthropic/NotoSansSC-OFL.txt",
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
const audit = fileURLToPath(new URL("../../../build-artifacts/frontend-audit/shell/", import.meta.url));

async function checkBackColumn(header) {
  assert.ok(await header.evaluate(head => {
    const back = head.querySelector("[data-settings-back], .NavigationBackButton").getBoundingClientRect();
    const title = head.querySelector("h1").getBoundingClientRect();
    return back.width === 36 && back.height === 36 && title.left - back.right === 8 &&
      back.left >= document.querySelector(".lume-sidebar").getBoundingClientRect().right;
  }), "the shared back button stays clear of the rail and 8px from its title");
}

async function checkCatalog({page, report}, name) {
  const layout = await page.locator(".management-layout").evaluate(async root => {
    await document.fonts.ready;
    const rect = node => node.getBoundingClientRect();
    const box = selector => rect(root.querySelector(selector));
    const groups = box(".management-groups");
    const rows = [...root.querySelectorAll(".management-row")];
    const sections = [...root.querySelectorAll(".management-group")].map(rect);
    const first = rect(rows[0]);
    return {
      gutter: parseFloat(getComputedStyle(root).paddingLeft),
      width: groups.width, column: first.width, height: first.height,
      start: groups.left - rect(root).left, end: rect(root).right - groups.right,
      titleOffset: box("h1").left - groups.left, titleHeight: box("h1").height,
      gap: sections[1].top === sections[0].top ? sections[1].left - sections[0].right : null,
      scrollOverflow: root.scrollWidth - root.clientWidth,
      rowsFit: rows.every(row => {
        const bounds = rect(row);
        const [icon, title, status, toggle, settings] = [".management-row__icon", ".Title", ".management-row__status", "[role=switch]", ".management-row__settings"]
          .map(selector => rect(row.querySelector(selector)));
        return icon.width >= 40 && icon.width <= 44 && icon.width === icon.height &&
          title.right <= status.left && status.width > 0 && status.right <= toggle.left - 8 &&
          toggle.width === 44 && toggle.height === 24 && toggle.right <= settings.left - 8 &&
          settings.width >= 32 && settings.height >= 32 &&
          [icon, title, status, toggle, settings].every(r => r.top >= bounds.top && r.bottom <= bounds.bottom &&
            r.left >= bounds.left && r.right <= bounds.right);
      }),
    };
  });
  report.layouts.push({name, ...layout});
  const {width, height} = page.viewportSize();
  const details = `${width}/${name}: ${JSON.stringify(layout)}`;
  assert.equal(layout.gutter, width <= 760 ? 16 : width <= 1020 ? 24 : width < 1440 ? 32 : 48);
  assert.equal(layout.titleHeight, width <= 1020 || height <= 600 ? 32 : 40, details);
  assert.ok(layout.width <= 960 && Math.abs(layout.start - layout.end) <= 2 && Math.abs(layout.titleOffset) <= 2, details);
  assert.ok(layout.rowsFit && layout.scrollOverflow <= 1, details);
  if (name === "desktop") {
    assert.ok(layout.height >= 72 && layout.height <= 80, details);
    assert.equal(layout.gap, layout.width >= 880 ? 16 : null, details);
    assert.equal(layout.column, layout.width >= 880 ? (layout.width - 16) / 2 : layout.width, details);
  } else {
    assert.equal(layout.column, layout.width >= 640 ? layout.width / 2 : layout.width, details);
  }
}

test("management shell works across desktop, portrait and phone viewports", {
  skip: !browserEnabled, timeout: 180000,
}, async () => {
  const output = `${audit}after/`;
  const harness = await createBrowserHarness(output);
  try {
    const sizes = [
      { width: 1536, height: 864 }, { width: 1920, height: 1080 }, { width: 1440, height: 900 },
      { width: 1280, height: 720 }, { width: 1024, height: 680 }, { width: 960, height: 540 },
      { width: 800, height: 600 }, { width: 768, height: 1024 }, { width: 680, height: 560 },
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
        const narrow = viewport.width < 840;
        assert.ok(boxes.every((box,i) => box.width > 0 && box.height > 0 &&
          Math.abs(box.x - boxes[0].x) < 1 && (!i || box.top >= boxes[i-1].bottom - 0.5)),
          "one vertical list of separate hit targets");
        assert.ok(boxes.every(box => box.right <= (narrow ? 64 : 232) + 1), "navigation stays inside the sidebar");
        const sidebarWidth = await page.locator(".lume-sidebar").evaluate(node => node.getBoundingClientRect().width);
        assert.equal(Math.round(sidebarWidth), narrow ? 64 : 232, "the sidebar folds to an icon rail on narrow windows");
        assert.equal(await nav.locator(".lume-nav-link__label").first().isVisible(), !narrow);
        assert.ok(await nav.locator("button").evaluateAll(buttons => buttons.every(button =>
          button.title && button.getAttribute("aria-label") === button.title)), "icon navigation retains labels and tooltips");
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
        const capture = name => page.screenshot({path:`${output}${viewport.width}-${name}.png`, animations:"disabled"});
        await checkCatalog(fixture, "desktop");
        await capture("desktop");
        await viewportFits("initial desktopBeauty");
        assert.equal(await page.locator(".lume-nav-link.is-active").getAttribute("data-view"), "desktopBeauty");

        if ([680,1280].includes(viewport.width)) {
          await page.locator("[data-titlebar-settings]").click();
          const settings = page.locator(".application-settings > .management-page-head");
          await checkBackColumn(settings);
          await settings.locator("[data-settings-back]").click();
          await page.locator(".desktop-catalog").waitFor();
        }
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
        const actionColumns = () => page.locator('[data-management-item="icons"] .management-row__controls button')
          .evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().x));
        const originalColumns = await actionColumns();
        await iconToggle.click();
        assert.equal(await status.getAttribute("data-state"), "pending");
        assert.deepEqual(await actionColumns(), originalColumns);
        assert.equal(await page.locator(".desktop-catalog").count(), 1, "a switch must not enter settings");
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
        assert.deepEqual(await actionColumns(), originalColumns);
        const error = page.locator('[data-management-item="icons"] .management-row__error');
        assert.ok(await error.isVisible(), "only the failed row displays an explanation");
        await page.evaluate(()=>window.componentFixture.prepare("icons", true));
        assert.equal(await error.count(), 0);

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
        await checkCatalog(fixture, "widgets");
        await capture("widgets");
        if (narrow) {
          const trigger = page.locator(".SearchToggle");
          const initial = await page.locator(".management-layout").boundingBox();
          await trigger.click();
          assert.equal(await trigger.getAttribute("aria-expanded"), "true");
          assert.ok(await page.locator(".SearchInput").evaluate(node => node === document.activeElement));
          assert.ok(await page.evaluate(() => {
            const box = selector => document.querySelector(selector).getBoundingClientRect();
            const panel = box(".lume-search-panel");
            return panel.top >= Math.max(box(".lume-titlebar__controls").bottom, box(".lume-titlebar__drag").bottom) &&
              panel.left >= box(".lume-sidebar").right && panel.right <= innerWidth && panel.bottom <= box(".management-layout").top;
          }), "expanded search clears both native controls and the page");
          await capture("search");
          await page.keyboard.press("Escape");
          assert.ok(await trigger.evaluate(node => node === document.activeElement));
          await page.keyboard.press("Enter");
          await page.locator(".SearchClose").click();
          assert.ok(await trigger.evaluate(node => node === document.activeElement));
          assert.deepEqual(await page.locator(".management-layout").boundingBox(), initial);
        }
        if (viewport.height <= 600) {
          await page.locator('[data-management-item="organizer"] [role="switch"]').focus();
          await page.locator(".management-layout").evaluate(node => { node.scrollTop = 0; });
          await page.keyboard.press("Tab");
          assert.ok(await page.locator('[data-settings-entry="organizer"]').evaluate(button => {
            const row = button.closest(".management-row").getBoundingClientRect();
            const layout = button.closest(".management-layout");
            return button.matches(":focus-visible") && row.bottom <= innerHeight && row.top >= layout.getBoundingClientRect().top &&
              layout.scrollTop > 0 && layout.scrollHeight - layout.scrollTop - row.bottom + layout.getBoundingClientRect().top >= 20;
          }), "Tab reveals the last row with bottom padding inside the only scrolling panel");
        }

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

        await checkBackColumn(page.locator(".SearchResultsHead"));
        assert.deepEqual(report.remoteRequests, []);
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

test("sidebar hysteresis, content breakpoints and localized headings survive resize", {
  skip: !browserEnabled, timeout: 60000,
}, async () => {
  const harness = await createBrowserHarness(`${audit}resize/`);
  try {
    const fixture = await createFixturePage(harness, {width: 1280, height: 560});
    const {page, context, report} = fixture;
    try {
      await page.clock.resume();
      // The fixture's virtual animation frames can precede a native resize event.
      await page.evaluate(() => {
        new ResizeObserver(() => { window.lastResize = innerWidth; }).observe(document.querySelector("#titlebar"));
      });
      const resize = async (width, sidebar) => {
        await page.setViewportSize({width, height: 560});
        await page.waitForFunction(width => window.lastResize === width, width);
        assert.equal((await page.locator(".lume-sidebar").boundingBox()).width, sidebar, `sidebar at ${width}`);
        assert.equal((await page.locator("#content").boundingBox()).x, sidebar);
      };
      // 232 sidebar + 2 × 32 gutter + 880 content.
      for (const width of [1175,1176,1177]) {
        await resize(width,232);
        await checkCatalog(fixture,"desktop");
      }
      const input = page.locator(".SearchInput");
      await input.fill("桌面");
      // 232 sidebar + 2 × 24 gutter + 560 minimum; 24 extra to expand again.
      for (const [width,sidebar] of [[841,232],[840,232],[839,64],[840,64],[841,64],[863,64],[864,232],[865,232]]) {
        await resize(width,sidebar);
        assert.ok(await input.evaluate(node => node === document.activeElement));
        assert.equal(await input.inputValue(),"桌面");
      }
      await page.locator('.lume-tabs [data-view="widgets"]').click();
      await page.locator(".widget-catalog").waitFor();
      // 232 sidebar + 2 × 24 gutter + 2 × 320 minimum row width.
      for (const width of [919,920,921]) {
        await resize(width,232);
        await checkCatalog(fixture,"widgets");
      }
      for (const [width, language] of [[800,"zh-TW"],[680,"en"]]) {
        await resize(width,64);
        await page.evaluate(language => {
          const fixture = window.componentFixture;
          const settings = fixture.received.find(message => message.type === "app-settings-state");
          fixture.receive({...settings,language,revision:fixture.received.length + 1});
        }, language);
        await page.waitForFunction(language => document.documentElement.lang === language, language);
        await checkCatalog(fixture,"widgets");
        await page.screenshot({path:`${audit}resize/${width}-${language}.png`, animations:"disabled"});
        assert.ok(await page.locator(".lume-tabs button").evaluateAll(buttons => buttons.every(button =>
          button.title === button.textContent && button.title === button.getAttribute("aria-label"))));
      }
      // A CSS zoom preview changes the logical shell width without a window resize.
      for (const [zoom, sidebar] of [[50 / 75, 232], [1, 64]]) {
        await page.evaluate(zoom => { document.documentElement.style.zoom = zoom; }, zoom);
        await page.waitForFunction(width => document.querySelector(".lume-sidebar").offsetWidth === width, sidebar);
        assert.equal(await page.locator("#content").evaluate(node => node.offsetLeft), sidebar);
      }
      assert.deepEqual(report.errors, []);
      assert.deepEqual(report.consoleErrors, []);
      assert.deepEqual(report.remoteRequests, []);
    } finally {
      await context.close();
    }
  } finally {
    await harness.close();
  }
});
