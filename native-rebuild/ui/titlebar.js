import { localizeChinese } from "./localization.js";
import { primaryNavigation, updateNavigation, searchBox, desktopVersion } from "./management.js";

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
// Soft gradient app icon shown at the top of the sidebar.
const brandMark = `<svg viewBox="0 0 36 36" aria-hidden="true"><defs><linearGradient id="lume-brand-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8E7CFF"/><stop offset=".55" stop-color="#E86BD8"/><stop offset="1" stop-color="#FF9A62"/></linearGradient></defs><rect width="36" height="36" rx="10" fill="url(#lume-brand-gradient)"/><path d="M17.5 8.5c.8 5.4 3.4 8 8.8 8.8-5.4.8-8 3.4-8.8 8.8-.8-5.4-3.4-8-8.8-8.8 5.4-.8 8-3.4 8.8-8.8Z" fill="#fff"/><circle cx="26" cy="10.5" r="1.5" fill="#fff" opacity=".92"/></svg>`;

export function mountTitlebar(host, bridge, unavailable = () => {}, callbacks = {}) {
  const doc = host.ownerDocument, win = doc.defaultView;
  host.innerHTML = `<div data-lume-shared-titlebar data-visible="true">
    <aside class="lume-sidebar">
      <div class="lume-sidebar__brand">
        <span class="lume-brand-mark" aria-hidden="true">${brandMark}</span>
        <span class="lume-wordmark">Lume</span>
      </div>
      <div class="lume-sidebar__search">${searchBox()}</div>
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
    for (const [button, label] of [[submit, translate("搜索", "Search")], [clear, translate("清除搜索", "Clear search")]]) {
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
  listen(form, "input", () => { clear.hidden = !input.value; });
  listen(form, "submit", event => {
    event.preventDefault();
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
      view = next;
      lastQuery = query;
      if (input.value !== query) input.value = query;
      clear.hidden = !query;
      sync();
    },
    focusSearch() { input.focus(); },
    setLanguage(value) {
      language = ["en", "zh-TW"].includes(value) ? value : "zh-CN";
      sync();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.forEach(remove => remove());
      root.remove();
    },
  };
}
