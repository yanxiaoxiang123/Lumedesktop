const exact = (value, keys) => value !== null && typeof value === "object" &&
  !Array.isArray(value) && keys.length === Object.keys(value).length &&
  keys.every((key) => Object.hasOwn(value, key));
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const text = (value, max) => typeof value === "string" && value.length <= max &&
  !/[\u0000-\u001f\u007f-\u009f]/u.test(value) &&
  ![...value].some((character) => /^[\ud800-\udfff]$/u.test(character));
const errorCode = (value) => typeof value === "string" && /^[a-z0-9-]{0,64}$/.test(value);
const performanceSettingsKeys = ["fullscreenBehavior", "focusBehavior", "batteryBehavior",
  "powerSaverBehavior", "remoteDesktopBehavior", "restartAfterLockScreen", "displayPausePolicy", "algorithm"];
const validPerformanceSettings = (value) => exact(value, performanceSettingsKeys) &&
  ["fullscreenBehavior", "focusBehavior", "batteryBehavior", "powerSaverBehavior", "remoteDesktopBehavior"]
    .every((key) => ["pause", "ignore"].includes(value[key])) &&
  typeof value.restartAfterLockScreen === "boolean" &&
  ["per-display", "all"].includes(value.displayPausePolicy) &&
  ["foreground", "all", "grid"].includes(value.algorithm);

export function validApplicationSettingsCommand(action, fields) {
  if (action === "performanceSettings")
    return exact(fields, ["value"]) && validPerformanceSettings(fields.value);
  if (action==="removeGame") return exact(fields,["value"]) && integer(fields.value) && fields.value<16;
  if (["interfaceScale","previewInterfaceScale"].includes(action))
    return exact(fields,["value"]) && Number.isInteger(fields.value) && fields.value>=50 && fields.value<=75;
  if (action === "language")
    return exact(fields, ["value"]) && ["zh-CN", "zh-TW", "en"].includes(fields.value);
  if (action === "uiTheme")
    return exact(fields, ["value"]) && ["dark-violet", "light-blue"].includes(fields.value);
  if (action === "autostart")
    return exact(fields, ["value"]) && typeof fields.value === "boolean";
  return ["snapshot", "chooseWallpaperDirectory", "chooseDataDirectory", "chooseGame"].includes(action) && exact(fields, []);
}

export function validApplicationSettingsState(message) {
  const base = ["version", "type", "revision", "language", "performanceSettings", "autostart", "busy",
    "error"];
  const hasTheme = Object.hasOwn(message || {}, "uiTheme");
  if (Object.hasOwn(message||{},"gamePrograms")) {
    if (!Array.isArray(message.gamePrograms)||message.gamePrograms.length>16||!message.gamePrograms.every(p=>text(p,2048)&&p.length>0))return false;
    base.push("gamePrograms");
  }
  const withPaths = [...base, "dataDirectory", "wallpaperDirectory"];
  for (const key of ["pendingDataDirectory", "dataDirectoryError"])
    if (Object.hasOwn(message||{},key)) withPaths.push(key);
  // Older states carry no paths; accept both shapes so a host upgrade cannot
  // lock the page out, but validate the paths whenever they are present.
  const withScale=Object.hasOwn(message||{},'interfaceScale');
  const keys=withScale?[...base,'interfaceScale']:base;
  const pathKeys=withScale?[...withPaths,'interfaceScale']:withPaths;
  const shapes=[base,withPaths,keys,pathKeys];
  const validShapes=hasTheme?shapes.map(shape=>[...shape,"uiTheme"]):shapes;
  if (!validShapes.some(shape=>exact(message,shape))) return false;
  if (withScale && (!Number.isInteger(message.interfaceScale)||message.interfaceScale<50||message.interfaceScale>75))return false;
  for (const key of ["dataDirectory","wallpaperDirectory","pendingDataDirectory"])
    if (Object.hasOwn(message,key) && !text(message[key],32767)) return false;
  if (Object.hasOwn(message,"dataDirectoryError") && !errorCode(message.dataDirectoryError)) return false;
  if (hasTheme && !["dark-violet","light-blue"].includes(message.uiTheme)) return false;
  if (message.version !== 1 || message.type !== "app-settings-state" || !integer(message.revision) ||
    !["zh-CN", "zh-TW", "en"].includes(message.language) ||
    !validPerformanceSettings(message.performanceSettings) ||
    !["autostart", "busy"].every((key) => typeof message[key] === "boolean") ||
    !errorCode(message.error)) return false;
  return true;
}
