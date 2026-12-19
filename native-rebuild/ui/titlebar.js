import { localizeChinese } from "./localization.js";
import { primaryNavigation, updateNavigation, searchBox, managementIcon, desktopVersion } from "./management.js";

const windowGlyphs = {
  minimize: '<path d="M4 10h12"/>',
  maximize: '<rect x="4" y="4" width="12" height="12" rx="1.5"/>',
  restore: '<path d="M7 6V3.5h9.5V13H14"/><rect x="3.5" y="7" width="9.5" height="9.5" rx="1.5"/>',
  close: '<path d="m5 5 10 10M15 5 5 15"/>',
};
const windowLabel = {
  minimize: ["最小化", "Minimize"], maximize: ["全屏", "Fullscreen"],
  restore: ["还原", "Restore"], close: ["关闭", "Close"],
};
// Flat brand tile: one accent surface and a single spark glyph, no gradient.
const brandMark = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c.75 4.4 3.35 7 7.75 7.75-4.4.75-7 3.35-7.75 7.75-.75-4.4-3.35-7-7.75-7.75 4.4-.75 7-3.35 7.75-7.75Z" fill="currentColor"/></svg>`;

export function mountTitlebar(host, bridge, unavailable = () => {}, callbacks = {}) {
  const doc = host.ownerDocument, win = doc.defaultView;
  host.innerHTML = `<div data-lume-shared-titlebar data-visible="true">
    <aside class="lume-sidebar">
      <div class="lume-sidebar__brand">
        <span class="lume-brand-mark" aria-hidden="true">${brandMark}</span>
        <span class="lume-wordmark">Lume</span>
      </div>
      <div class="lume-sidebar__search">
        <button type="button" class="SearchToggle" aria-expanded="false" aria-controls="lume-search-panel">${managementIcon("search")}</button>
        <div class="lume-search-panel" id="lume-search-panel">
          ${searchBox()}
          <button type="button" class="SearchClose"></button>
        </div>
      </div>
      ${primaryNavigation()}
      <footer class="lume-sidebar__version">Lume Desktop <span>${desktopVersion}</span></footer>
    </aside>
    <div class="lume-titlebar__top">
      <div class="lume-titlebar__drag"></div>
      <div class="lume-titlebar__controls">${["minimize","maximize","close"].map(action =>
        `<button type="button" class="lume-titlebar__button lume-titlebar__${action}" data-window="${action}">
          <svg viewBox="0 0 20 20" aria-hidden="true">${windowGlyphs[action]}</svg>
        </button>`).join("")}
      </div>
    </div>
  </div>`;
  const root = host.firstElementChild, find = selector => root.querySelector(selector);
  const sidebar = find(".lume-sidebar"), topbar = find(".lume-titlebar__top");
  const nav = find(".lume-tabs"), form = find(".ModuleSearch"), input = find(".SearchInput");
  const clear = find(".SearchClear"), submit = find(".SearchSubmit");
  const searchToggle = find(".SearchToggle"), searchClose = find(".SearchClose");
  const panel = find(".lume-search-panel"), shell = doc.documentElement;
  let rail = false, composing = false, imeKey = false;
  const controls = [...root.querySelectorAll("[data-window]")];
  const settings = find("[data-titlebar-settings]");
  let fullscreen = false, hovered = false, disposed = false, language = "zh-CN";
  let view = "desktopBeauty", lastQuery = "";
  const translate = (zh, en) => language === "en" ? en : localizeChinese(zh, language);
  const listeners = [];
  function listen(target, name, handler) {
    target.addEventListener(name, handler);
    listeners.push(() => target.removeEventListener(name, handler));
  }
  function visible() {
    if (disposed) return;
    const keyboard = !!root.querySelector(":focus-visible");
    const show = !fullscreen || hovered || keyboard;
    root.dataset.visible = String(show);
    controls.forEach(button => { button.tabIndex = show ? 0 : -1; });
  }
  function sync() {
    if (disposed) return;
    root.lang = language;
    host.setAttribute("aria-label", translate("Lume 窗口栏", "Lume window bar"));
    updateNavigation(nav, view, translate);
    const local = view === "wallpaperLocal";
    input.placeholder = local ? translate("搜索我的壁纸", "Search my wallpapers")
      : translate("搜索壁纸和功能", "Search Lume");
    input.setAttribute("aria-label", input.placeholder);
    searchClose.textContent = translate("收起", "Close");
    searchClose.setAttribute("aria-label", translate("收起搜索", "Close search"));
    for (const [button, label] of [[searchToggle, input.placeholder], [submit, translate("搜索", "Search")], [clear, translate("清除搜索", "Clear search")]]) {
      button.title = label;
      button.setAttribute("aria-label", label);
    }
    for (const button of controls) {
      const command = button.dataset.window;
      const glyph = fullscreen && command === "maximize" ? "restore" : command;
      button.title = translate(...windowLabel[glyph]);
      button.setAttribute("aria-label", button.title);
      if (button.dataset.glyph !== glyph) {
        button.dataset.glyph = glyph;
        button.querySelector("svg").innerHTML = windowGlyphs[glyph];
      }
    }
    visible();
  }
  function startDrag() {
    if (!fullscreen) bridge?.send?.("window", "drag");
  }
  function focusSearch() {
    if (rail) searchToggle.setAttribute("aria-expanded", "true");
    input.focus({ preventScroll: true });
  }
  function closeSearch(restoreFocus) {
    if (searchToggle.getAttribute("aria-expanded") !== "true") return;
    searchToggle.setAttribute("aria-expanded", "false");
    if (restoreFocus) searchToggle.focus({ preventScroll: true });
  }
  function updateSidebar() {
    // Always measure the *expanded* layout, never the space freed by the rail.
    const style = win.getComputedStyle(shell);
    const sidebar = parseFloat(style.getPropertyValue("--lume-sidebar-expanded")) || 232;
    const gutter = parseFloat(style.getPropertyValue("--page-gutter")) || 0;
    const width = host.clientWidth || win.innerWidth;
    const next = width - sidebar - 2 * gutter < 560 + (rail ? 24 : 0);
    if (next === rail) return;
    const focused = panel.contains(doc.activeElement) || doc.activeElement === searchToggle;
    rail = next;
    shell.toggleAttribute("data-sidebar-rail", rail);
    searchToggle.setAttribute("aria-expanded", String(rail && focused));
    if (focused && doc.activeElement !== input) focusSearch();
  }
  updateSidebar();
  // The titlebar spans the full window, even during an in-app zoom preview.
  if (win.ResizeObserver) {
    const observer = new win.ResizeObserver(updateSidebar);
    observer.observe(host);
    listeners.push(() => observer.disconnect());
  } else listen(win, "resize", updateSidebar);
  listen(searchToggle, "click", () => {
    if (searchToggle.getAttribute("aria-expanded") === "true") closeSearch(true);
    else focusSearch();
  });
  listen(searchClose, "click", () => closeSearch(true));
  // Closing on blur would move a result out from under the pointer before click.
  listen(doc, "click", event => {
    if (rail && !event.target.closest(".lume-sidebar__search")) closeSearch(false);
  });
  listen(input, "compositionstart", () => { composing = true; });
  listen(input, "compositionend", () => { composing = false; });
  listen(input, "blur", () => { composing = imeKey = false; });
  listen(panel, "keydown", event => {
    // Some WebView2 IMEs end composition before the implicit form submit.
    // Let the IME consume Enter/Escape, but not the app's global shortcuts.
    imeKey = composing || event.isComposing || event.keyCode === 229;
    if (imeKey) {
      event.stopPropagation();
      return;
    }
    if (rail && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSearch(true);
    }
  });
  listen(panel, "keyup", () => { imeKey = false; });
  listen(form, "input", () => { clear.hidden = !input.value; });
  listen(form, "submit", event => {
    event.preventDefault();
    if (composing || imeKey) return;
    input.value = input.value.trim();
    clear.hidden = !input.value;
    callbacks.onSearch?.(input.value);
    input.focus();
  });
  listen(clear, "click", () => {
    input.value = "";
    clear.hidden = true;
    if (view === "wallpaperLocal" || view === "search") callbacks.onSearch?.("");
    input.focus();
  });
  listen(root, "click", event => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button) || button.closest("[hidden]") || button.disabled ||
        button.getAttribute("aria-disabled") === "true") return;
    if (button.hasAttribute("data-titlebar-settings")) {
      if (callbacks.onSettings) callbacks.onSettings("general");
      else unavailable(button.title);
    } else if (button.dataset.view) callbacks.onNavigate?.(button.dataset.view);
    else if (button.dataset.window) bridge?.send?.("window", button.dataset.window);
  });
  listen(find(".lume-titlebar__drag"), "pointerdown", event => {
    if (event.button === 0 && !fullscreen) {
      event.preventDefault();
      startDrag();
    }
  });
  // Empty sidebar surfaces (brand row, footer, free space) drag the window too.
  listen(sidebar, "pointerdown", event => {
    if (event.button !== 0 || fullscreen) return;
    if (event.target.closest("button, input, form, a, select, textarea, [data-no-drag]")) return;
    event.preventDefault();
    startDrag();
  });
  listen(host, "pointerenter", () => { hovered = true; visible(); });
  listen(host, "pointerleave", () => { hovered = false; visible(); });
  listen(root, "focusin", visible);
  listen(root, "focusout", () => queueMicrotask(visible));
  listen(doc, "keydown", event => {
    // The mouse can leave focus on the now-hidden maximize button.
    if (event.key === "F6" && fullscreen) {
      event.preventDefault();
      settings.focus({ preventScroll: true });
      visible();
    }
  });
  listen(doc, "mousemove", event => {
    if (!fullscreen) return;
    const rect = topbar.getBoundingClientRect();
    hovered = event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom;
    visible();
  });
  listen(win, "blur", () => { hovered = false; visible(); });
  sync();
  return {
    update(expanded) {
      if (disposed || fullscreen === !!expanded) return;
      fullscreen = !!expanded;
      sync();
    },
    setPage(next, query) {
      if (disposed || (view === next && lastQuery === query)) return;
      if (view !== next && next !== "search") closeSearch(false);
      view = next;
      lastQuery = query;
      if (input.value !== query) input.value = query;
      clear.hidden = !query;
      sync();
    },
    focusSearch,
    setLanguage(value) {
      language = ["en", "zh-TW"].includes(value) ? value : "zh-CN";
      sync();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.forEach(remove => remove());
      shell.removeAttribute("data-sidebar-rail");
      root.remove();
    },
  };
}
