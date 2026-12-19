import { modules, widgets, localizedItem } from "./catalog.js";
import { escapeHTML as h } from "./dom.js";
import { t } from "./localization.js";

export const desktopVersion = "1.1.7";
// Keep recording opt-in at build time. The support page and its native
// self-check are independent of the event recorder.
export const DIAGNOSTICS_ENABLED = false;

// Line icons adapted from the Lucide icon set (ISC License, Lucide 1.37.0).
// The license notice ships in assets/sources/management-icons.md.
const iconShapes = {
  desktopBeauty:
    '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>',
  wallpaperLocal:
    '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  widgets:
    '<rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/>',
  taskbar:
    '<rect width="18" height="18" x="3" y="3" rx="3"/><path d="M3 15h18"/>',
  icons:
    '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  dock:
    '<rect width="18" height="18" x="3" y="3" rx="3"/><path d="M3 14h18"/><path d="M7 17.5h2"/><path d="M11 17.5h2"/><path d="M15 17.5h2"/>',
  dynamicIsland:
    '<rect x="2" y="7" width="20" height="10" rx="5"/><circle cx="8" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M12.5 12h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar:
    '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
  weather:
    '<path d="M12 2v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="M20 12h2"/><path d="m19.07 4.93-1.41 1.41"/><path d="M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>',
  todayTodo:
    '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  almanac:
    '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  performance: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  music:
    '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  spectrum:
    '<path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/>',
  pomodoro:
    '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
  moments:
    '<path d="M18 22H4a2 2 0 0 1-2-2V6"/><path d="m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18"/><circle cx="12" cy="8" r="2"/><rect width="16" height="16" x="6" y="2" rx="2"/>',
  countdown:
    '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>',
  organizer:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
};

export function managementIcon(name) {
  const shape = iconShapes[name] || iconShapes.settings;
  return `<svg class="management-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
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

// Mounted once in the left sidebar. Host snapshots can replace the page while
// a user is composing a search, without detaching the input or losing focus.
export function primaryNavigation() {
  return `<nav class="lume-tabs" aria-label="${t("主导航", "Main navigation")}">
    ${destinations.map(([view, zh, en]) => `<button type="button" class="lume-nav-link" data-view="${view}"${view === "applicationSettings" ? " data-titlebar-settings" : ""}><span class="lume-nav-link__icon" aria-hidden="true">${managementIcon(view === "applicationSettings" ? "settings" : view)}</span><span class="lume-nav-link__label">${h(t(zh, en))}</span></button>`).join("")}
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
    button.dataset.label = label;
    button.title = label;
  }
}

export function searchBox() {
  return `<form class="ModuleSearch" role="search">
    <button type="submit" class="SearchSubmit" tabindex="-1">${managementIcon("search")}</button>
    <input class="SearchInput" name="q" autocomplete="off" spellcheck="false">
    <button type="button" class="SearchClear" data-action="clear" hidden>×</button>
  </form>`;
}

export function pageBanner(title, { large = false, tools = "", subtitle = "" } = {}) {
  return `<header class="management-page-head ${large ? "banner-large" : "banner-short"}">
    <div class="management-page-head__copy">
      <h1>${h(title)}</h1>${subtitle ? `<p class="management-page-subtitle">${h(subtitle)}</p>` : ""}
    </div>${tools ? `<div class="management-page-head__tools">${tools}</div>` : ""}
  </header>`;
}
