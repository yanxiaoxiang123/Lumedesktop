import {syncSettingsSwitch} from './settings-switch.js';
import { escapeHTML as h, back, toggle } from "./dom.js";
import { modules, widgets, localizedItem } from "./catalog.js";
import { t } from "./localization.js";
import { taskbarDisplayedPreferences, organizerDisplayedEnabled } from "./state.js";
import { organizerStatus } from "./organizer-status.js";
import { managementGroups, managementIcon, pageBanner } from "./management.js";

export function catalog(state, isWidgets) {
  const kind = isWidgets ? "widgets" : "desktopBeauty";
  const title = isWidgets ? t("桌面组件","Desktop widgets") : t("桌面美化","Desktop styles");
  const subtitle = isWidgets
    ? t("在桌面放置时间、日历、天气等小组件","Place clocks, calendars, weather and more on your desktop")
    : t("自定义桌面外观与系统交互体验","Customize your desktop appearance and system interactions");
  return `<div class="ExperienceRoot management-page ${isWidgets ? "widget-catalog" : "desktop-catalog"}">
    <section class="management-layout" aria-label="${h(title)}" tabindex="0">
      ${pageBanner(title, { large: !isWidgets, subtitle })}
      <div class="management-groups">${managementGroups(kind).map(group => `
        <section class="management-group" aria-labelledby="management-${h(group.key)}">
          <h2 id="management-${h(group.key)}">${h(group.title)}</h2>
          <div class="management-list">${group.entries.map(item => card(item,state,isWidgets,rowError(item.id,state))).join("")}</div>
        </section>`).join("")}
      </div>
    </section>
  </div>`;
}

const featureStatus = (id, state) => id === "clock" ? state.status : state[id + "Status"];

function rowError(id, state) {
  const music = id === "music" ? state.musicDesktop : null;
  const failed = music ? !music.pending && !!music.error : featureStatus(id, state) === "error";
  if (!failed) return "";
  return (music?.loadStatus ?? state[id + "LoadStatus"]) === "failed"
    ? t("设置加载失败，请重试", "Could not load settings. Try again.")
    : t("操作失败，请重试", "Could not apply settings. Try again.");
}

function rowStatus(id, state, enabled) {
  const status = featureStatus(id, state);
  const loading = status === "loading" && ["taskbar","dock","dynamicIsland"].includes(id);
  const pending = id === "music" ? !!state.musicDesktop?.pending : loading || status === "saving";
  const unavailable = status === "unavailable";
  const key = pending ? "pending" : unavailable ? "unavailable" : enabled ? "on" : "off";
  const label = loading ? t("加载中…","Loading…") : pending ? t("保存中…","Saving…")
    : unavailable ? t("不可用","Unavailable") : enabled ? t("已开启","On") : t("已关闭","Off");
  return { key, label, pending, unavailable };
}

function rowEnabled(id,state) {
  const preferences = id === "music" ? state.musicDesktop : id === "taskbar" ? taskbarDisplayedPreferences(state) : state[id];
  return id === "organizer" ? organizerDisplayedEnabled(state) : !!preferences?.enabled;
}
export function card(item, state, isWidget = false, error = "") {
  const {id} = item, display = localizedItem(item);
  const enabled = rowEnabled(id,state);
  const {key,label,pending,unavailable} = rowStatus(id, state, enabled);
  const action = id === "clock" ? "toggle" : id + "-toggle";
  const control = toggle(enabled, display.title, action, pending);
  const busy = id === "organizer" && pending ? h(organizerStatus(state)) : "";
  const organizer = id === "organizer" ?
    `<span class="organizer-pending" data-organizer-pending role="status" ${pending ? "" : "hidden"}>${busy}</span>` +
    control.replace('<button ', `<button aria-busy="${pending}" title="${busy}" `) : control;
  const switches = isWidget || item.toggle ?
    `<span class="management-row__status" data-state="${key}" role="status" aria-live="polite">${h(label)}</span><div class="Toggle">${organizer}</div>` : "";
  const openLabel = id === "widgets" ? display.title : t(`打开${display.title}设置`, `Open ${display.title} settings`);
  return `<article class="Card management-row${enabled ? " is-enabled" : ""}${unavailable ? " is-unavailable" : ""}" data-management-item="${h(id)}">
    <button type="button" class="OpenButton management-row__open" data-open="${h(id)}" tabindex="-1" aria-label="${h(openLabel)}" title="${h(display.description || display.title)}">
      <span class="management-row__icon" data-icon="${h(id)}" aria-hidden="true">${managementIcon(id)}</span>
      <span class="management-row__copy"><span class="Title">${h(display.title)}</span><span class="Description">${h(display.description || "")}</span>${error ? `<span class="management-row__error" role="status">${h(error)}</span>` : ""}</span>
    </button>
    <div class="management-row__controls">${switches}
      <button type="button" class="management-row__settings" data-settings-entry="${h(id)}" aria-label="${h(openLabel)}" title="${h(openLabel)}">${managementIcon("settings")}</button>
    </div>
  </article>`;
}

// Controllers update switches in place after a host reply. Read the resulting
// value, including rollback, without replacing focused rows or their scroll area.
export function syncManagementRows(root, state, scope, fromSnapshot=false) {
  const rows = scope === "all" ? root.querySelectorAll("[data-management-item]")
    : root.querySelectorAll(`[data-management-item="${scope}"]`);
  for (const row of rows) {
    const badge = row.querySelector(".management-row__status");
    if (!badge) continue;
    const control=row.querySelector('[role="switch"]');
    const id=row.dataset.managementItem;
    const enabled=fromSnapshot ? rowEnabled(id,state) : control.getAttribute("aria-checked")==="true";
    const {key,label,pending,unavailable}=rowStatus(id,state,enabled);
    if(fromSnapshot) {
      syncSettingsSwitch(control,enabled,pending);
      if(id==="taskbar")control.setAttribute("aria-busy",String(state.taskbarStatus==="saving"));
      if(id==="organizer") {
        const busy=pending ? organizerStatus(state) : "";
        const status=row.querySelector("[data-organizer-pending]");
        status.hidden=!pending;
        if(status.textContent!==busy)status.textContent=busy;
        control.title=busy;
        control.setAttribute("aria-busy",String(pending));
      }
    }
    row.classList.toggle("is-enabled", enabled);
    row.classList.toggle("is-unavailable", unavailable);
    if (badge.dataset.state!==key) badge.dataset.state = key;
    if (badge.textContent !== label) badge.textContent = label;
    if (row.closest(".management-layout")) {
      const error = rowError(id, state);
      let detail = row.querySelector(".management-row__error");
      if (!error) detail?.remove();
      else {
        if (!detail) {
          detail = row.ownerDocument.createElement("span");
          detail.className = "management-row__error";
          detail.setAttribute("role", "status");
          row.querySelector(".management-row__copy").append(detail);
        }
        if (detail.textContent !== error) detail.textContent = error;
      }
    }
  }
}

export function syncMusicDesktopControls(root,state,action='music-toggle') {
  root.querySelectorAll(`[data-action="${action}"]`).forEach(button=>{
    syncSettingsSwitch(button,state.enabled,state.pending);
  });
  syncManagementRows(root, { musicDesktop: state }, "music");
}

export function unavailablePage(title) {
  return `<div class="settings"><div class="settings-head">${back()}<div><h3>${h(title)}</h3><p>${t("该功能暂未接入","This feature is not yet available")}</p></div></div><div class="settings-body"><p>${t(`此版本尚未接入${h(title)}，没有更改系统设置。`,`${h(title)} is not available in this version. System settings have not been changed.`)}</p></div></div>`;
}
