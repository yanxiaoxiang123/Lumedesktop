import { LUME_LOGO } from "./account.js";
import { modules, widgets, localizedItem } from "./catalog.js";
import { escapeHTML as h } from "./dom.js";
import { t } from "./localization.js";

const iconPaths = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10M9.5 20v-6h5v6"/>',
  wallpaperOfficial: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 2-2 5 5"/>',
  wallpaperLocal: '<path d="M4 7.5h6l2-2h8v13H4z"/><path d="M8 11.5h8M12 11.5v5m-2-2 2 2 2-2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  desktopBeauty: '<path d="M4 5h16v11H4zM8 20h8m-4-4v4"/><path d="m8.5 11 2.2-2.2 2 2 2.8-3"/>',
  widgets: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><path d="M14 17h6m-3-3v6"/>',
  applicationSettings: '<path d="M4 7h10m4 0h2M4 17h2m4 0h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  taskbar: '<path d="M3 5h18v14H3zM3 15h18"/><path d="M7 17.5h.01m3 0h.01m3 0h.01"/>',
  icons: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="m17 13 3 3m0-3-3 3"/>',
  dock: '<rect x="3" y="5" width="18" height="5" rx="2"/><path d="M4 17h16m-13-3v3m5-3v3m5-3v3"/>',
  dynamicIsland: '<rect x="4" y="7" width="16" height="10" rx="5"/><circle cx="16" cy="12" r="1.5"/><path d="M8 12h3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/><path d="M8 14h2m4 0h2m-8 3h2m4 0h2"/>',
  weather: '<path d="M8 18h9a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 8 18Z"/>',
  todayTodo: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="m8 10 1.5 1.5L12 9m-4 7 1.5 1.5L12 15"/>',
  almanac: '<path d="M5 4h14v17H5z"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  pomodoro: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 3h6"/>',
  moments: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m5 16 4.5-4.5 3.5 3 2.5-2.5 3.5 3.5"/><circle cx="8" cy="9" r="1.2"/>',
  countdown: '<path d="M6 3h12M6 21h12M8 3c0 4 2 6 4 9-2 3-4 5-4 9m8-18c0 4-2 6-4 9 2 3 4 5 4 9"/>',
  performance: '<path d="M4 17a9 9 0 1 1 16 0"/><path d="m12 13 4-4"/><circle cx="12" cy="13" r="1.5"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  spectrum: '<path d="M4 14v-4m4 7V7m4 10V5m4 11V8m4 6v-4"/>',
  organizer: '<path d="M4 7h16v13H4zM3 7l2-3h6l2 3"/><path d="M9 12h6m-6 3h4"/>',
  notes: '<path d="M5 4h14v16H5z"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/>',
};

const moduleGroups = {
  desktopBeauty: [
    ["base", "基础系统", "Core system", ["taskbar", "icons", "minimize", "radial"]],
    ["enhancement", "桌面增强", "Desktop enhancements", ["dock", "dynamicIsland"]],
  ],
  widgets: [
    ["time", "时间与日程", "Time and schedule", ["clock", "calendar", "weather", "todayTodo", "almanac", "pomodoro", "countdown", "moments"]],
    ["content", "桌面内容", "Desktop content", ["music", "spectrum", "notes"]],
    ["system", "系统与整理", "System and organization", ["performance", "organizer"]],
  ],
};

const navGroups = [
  ["browse", "浏览", "Browse", [
    ["home", "首页", "Home"],
    ["wallpaperOfficial", "官方壁纸", "Official wallpapers"],
    ["wallpaperLocal", "我的壁纸", "My wallpapers"],
  ]],
  ["desktop", "桌面", "Desktop", [
    ["desktopBeauty", "桌面美化", "Desktop styles"],
    ["widgets", "桌面组件", "Desktop widgets"],
  ]],
];

export function managementIcon(name, { size = 20, className = "" } = {}) {
  const paths = iconPaths[name] || iconPaths.applicationSettings;
  return `<svg class="management-icon${className ? ` ${h(className)}` : ""}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export function managementPresentation(id) {
  return { id, icon: iconPaths[id] ? id : "applicationSettings" };
}

export function managementGroups(kind) {
  const source = kind === "widgets" ? widgets : modules;
  const known = new Set();
  if (kind === "desktopBeauty") known.add("widgets");
  const groups = (moduleGroups[kind] || []).map(([key, title, english, ids]) => {
    const entries = ids.flatMap((id) => {
      const item = source.find((candidate) => candidate.id === id && !candidate.hidden);
      if (!item) return [];
      known.add(id);
      return [{ ...localizedItem(item), presentation: managementPresentation(id) }];
    });
    return { key, title: t(title, english), entries };
  }).filter((group) => group.entries.length);
  const remaining = source.filter((item) => !item.hidden && !known.has(item.id))
    .map((item) => ({ ...localizedItem(item), presentation: managementPresentation(item.id) }));
  if (remaining.length) {
    groups.push({ key: "other", title: t("其他", "Other"), entries: remaining });
  }
  return groups;
}

function navButton(view, label, { active = false, compact = false } = {}) {
  return `<button type="button" class="lume-nav-link${active ? " is-active" : ""}" data-view="${h(view)}" aria-current="${active ? "page" : "false"}" title="${h(label)}" aria-label="${h(label)}"><span class="lume-nav-link__icon">${managementIcon(view, { size: 20 })}</span><span class="lume-nav-link__label">${h(label)}</span>${compact ? "" : ""}</button>`;
}

export function primaryShell(state, pageMarkup) {
  const active = state.view;
  return `<div class="lume-workspace" data-lume-primary-shell>
    <aside class="lume-sidebar" aria-label="${h(t("主导航", "Main navigation"))}">
      <div class="lume-sidebar__brand" aria-label="Lume">
        <span class="lume-sidebar__mark">${LUME_LOGO}</span><span class="lume-sidebar__brand-name">Lume</span>
      </div>
      ${navButton("search", t("搜索", "Search"), { active: active === "search" })}
      <nav class="lume-sidebar__nav" aria-label="${h(t("浏览与桌面", "Browse and desktop"))}">
        ${navGroups.map(([, title, english, items]) => `<section class="lume-nav-group" aria-label="${h(t(title, english))}">
          <h2 class="lume-nav-group__title">${h(t(title, english))}</h2>
          ${items.map(([view, label, labelEnglish]) => navButton(view, t(label, labelEnglish), { active: active === view })).join("")}
        </section>`).join("")}
      </nav>
      <div class="lume-sidebar__footer">
        ${navButton("applicationSettings", t("应用设置", "App settings"), { active: active === "applicationSettings" })}
      </div>
    </aside>
    <div class="lume-stage" aria-label="${h(t("Lume 管理界面", "Lume management"))}">${pageMarkup}</div>
  </div>`;
}

