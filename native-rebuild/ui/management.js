import { modules, widgets, localizedItem } from "./catalog.js";
import { escapeHTML as h } from "./dom.js";
import { t } from "./localization.js";
import { GEAR_ICON_PATH } from "./icons.js";

export const desktopVersion = "1.1.7";
// Keep recording opt-in at build time. The support page and its native
// self-check are independent of the event recorder.
export const DIAGNOSTICS_ENABLED = false;

// Centres in the two transparent atlases. Reserve a square viewport per icon
// so decoding an image can never shift the row's hit targets.
const controls = {
  taskbar:[321,341], icons:[325,926], dock:[915,346], dynamicIsland:[900,931],
};
const widgetIcons = {
  clock:[205,209], calendar:[544,210], weather:[887,209], todayTodo:[1245,206],
  almanac:[199,557], pomodoro:[545,547], countdown:[892,545], moments:[1252,547],
  music:[187,881], spectrum:[543,880], performance:[891,876], organizer:[1251,883],
};

export function managementIcon(name) {
  if (name === "settings") return `<svg class="management-icon" viewBox="-8 -20 528 552" fill="currentColor" aria-hidden="true"><path d="${GEAR_ICON_PATH}"/></svg>`;
  const centre = controls[name] || widgetIcons[name];
  if (centre) {
    const [atlas, width, height, size] = controls[name]
      ? ["controls", 1254, 1254, 500] : ["widgets", 1448, 1086, 332];
    const percent = (value, span) => (100 * value / span).toFixed(2) + "%";
    return `<img src="assets/manager-y2k/${atlas}.webp" alt="" draggable="false"
      style="width:${percent(width, size)};transform:translate(-${percent(centre[0], width)},-${percent(centre[1], height)})">`;
  }
  const path = name === "search"
    ? '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>'
    : '<path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 3h6m-3-3v6"/>';
  return `<svg class="management-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

const moduleGroups = {
  desktopBeauty: [
    ["base", "基础系统", "Core system", ["taskbar", "icons"]],
    ["enhancement", "桌面增强", "Desktop enhancements", ["dock", "dynamicIsland"]],
  ],
  widgets: [
    ["time", "时间与日程", "Time and schedule", ["clock", "calendar", "weather", "todayTodo", "almanac", "pomodoro", "countdown", "moments"]],
    ["content", "桌面内容", "Desktop content", ["music", "spectrum"]],
    ["system", "系统与整理", "System and organization", ["performance", "organizer"]],
  ],
};

export function managementGroups(kind) {
  const source = kind === "widgets" ? widgets : modules;
  const known = new Set();
  if (kind === "desktopBeauty") known.add("widgets");
  const groups = (moduleGroups[kind] || []).map(([key, title, english, ids]) => {
    const entries = ids.flatMap((id) => {
      const item = source.find((candidate) => candidate.id === id);
      if (!item) return [];
      known.add(id);
      return [localizedItem(item)];
    });
    return { key, title: t(title, english), entries };
  }).filter((group) => group.entries.length);
  const remaining = source.filter((item) => !known.has(item.id))
    .map(localizedItem);
  if (remaining.length) {
    groups.push({ key: "other", title: t("其他", "Other"), entries: remaining });
  }
  return groups;
}

const destinations = [
  ["desktopBeauty", "桌面美化", "Desktop styles"],
  ["wallpaperLocal", "我的壁纸", "My wallpapers"],
  ["widgets", "桌面组件", "Desktop widgets"],
  ["applicationSettings", "应用设置", "App settings"],
];

export function managementSection(view) {
  if (view === "wallpaperDetail") return "wallpaperLocal";
  if (view === "musicDesktop" || widgets.some(item => item.id === view)) return "widgets";
  if (modules.some(item => item.id === view && item.toggle)) return "desktopBeauty";
  return view;
}

// Mounted once in the window bar. Host snapshots can replace the page while
// a user is composing a search, without detaching the input or losing focus.
export function primaryNavigation() {
  return `<nav class="lume-tabs" aria-label="${t("主导航", "Main navigation")}">
    ${destinations.map(([view, zh, en]) => `<button type="button" class="lume-nav-link" data-view="${view}"${view === "applicationSettings" ? " data-titlebar-settings" : ""}><span class="lume-nav-link__label">${h(t(zh, en))}</span></button>`).join("")}
  </nav>`;
}

export function updateNavigation(root, view, translate) {
  root.setAttribute("aria-label", translate("主导航", "Main navigation"));
  const section = managementSection(view);
  for (const [id, zh, en] of destinations) {
    const button = root.querySelector(`[data-view="${id}"]`);
    const label = translate(zh, en);
    const text = button.querySelector(".lume-nav-link__label");
    if (text.textContent !== label) text.textContent = label;
    button.classList.toggle("is-active", section === id);
    button.setAttribute("aria-current", section === id ? "page" : "false");
    button.setAttribute("aria-label", label);
    button.title = label;
  }
}

export function searchBox() {
  return `<form class="ModuleSearch" role="search">
    <button type="submit" class="SearchSubmit">${managementIcon("search")}</button>
    <input class="SearchInput" name="q" autocomplete="off" spellcheck="false">
    <button type="button" class="SearchClear" data-action="clear" hidden>×</button>
  </form>`;
}

export function pageBanner(title, { large = false, tools = "" } = {}) {
  return `<header class="management-page-head ${large ? "banner-large" : "banner-short"}">
    <div class="banner-frame"><div class="banner-face">
      <img class="banner-art" src="assets/manager-y2k/hero.webp" alt="" draggable="false" fetchpriority="high">
      <div class="banner-red" aria-hidden="true"></div>
      <h1>${h(title)}</h1>
    </div></div>${tools}
  </header>`;
}
