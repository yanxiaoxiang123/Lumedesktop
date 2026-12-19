import {isGeoWeatherCity} from './weather-location-protocol.js';
import {validIslandToolsState} from './island-tools-protocol.js';
import {validGlassSettingsState} from './glass-settings-protocol.js';
import {validTodoBoardState} from './todo-board-protocol.js';
import {validApplicationSettingsState} from './application-settings-protocol.js';
import {validMusicDesktopMessage} from './music-desktop-protocol.js';
import {validDockState} from './dock-protocol.js';
import {validIslandState,islandStyleWidgets} from './island-protocol.js';
import {validIslandNotificationState} from './island-notifications-protocol.js';
import {CLOCK_STYLES as clockStyles} from './clock-styles.js';

// "sevenSegment" and "pixel" are retired: the host shows "simple" for them.
const styles = clockStyles;
const themes = ["spacious", "split", "todo", "island", "tile", "grid", "countdown", "remaining"];
const materials = ["liquid-glass", "frosted-glass", "acrylic", "none"];
// The time widget can also sit bare on the desktop.
const clockMaterials = ["none", ...materials];
// The calendar also has an opaque "solid" panel.
const calendarMaterials = [...materials, "solid"];
const cities = ["auto","beijing","shanghai","guangzhou","shenzhen","hangzhou","chengdu","wuhan","nanjing","zhengzhou"];
const validWeatherCity = value => cities.includes(value) || isGeoWeatherCity(value);
const taskbarErrors = ["","load","save","busy","unsupported","missing-payload","payload-integrity","conflict",
  "discover","read-appearance","apply-appearance","read-auto-hide","apply-auto-hide","core-start",
  "core-exited","core-stop","cancelled","recovery","watch","system-effects-disabled","runtime","read-visibility","apply-visibility","framework-install","core-access-denied",
  "foreign-taskbar-service","core-restart-required","core-attach-timeout","core-effect-unconfirmed","core-failure"];
const integerIn = (value,min,max) => Number.isSafeInteger(value) && value>=min && value<=max;
const hexColor = value => typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
// Which widget of its kind a state describes, and how many are on the desktop.
// "1".."count": a widget's style as the page's select sends it.
const styleIn = (value,count) => typeof value==="string" && /^[1-9]d?$/.test(value) && Number(value)<=count;
const pomodoroStyleCount = 2, countdownStyleCount = 3;
const countdownPresets = ["custom","newYear","springFestival","labourDay","dragonBoat","midAutumn","nationalDay","christmas"];
const organizerMaxCollections = 64;
const organizerMaxTitleLength = 80;
const organizerCollectionId = value => typeof value === "string" &&
  (value === "default" || value.length === 36 && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value));
const validInstances = (m,max=16) => integerIn(m.instances,1,max) && integerIn(m.instance,1,m.instances);
const exactKeys = (value, required, optional = []) => value && typeof value === "object" && !Array.isArray(value) &&
  required.every(key => Object.hasOwn(value,key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const wallpaperId = value => {
  if (typeof value !== "string" || value.length < 1 || value.length > 96 ||
    value === "." || value === ".." || value.endsWith(".") ||
    !/^[A-Za-z0-9_.-]+$/.test(value)) return false;
  const base = value.slice(0, value.indexOf(".") === -1 ? value.length : value.indexOf(".")).toLowerCase();
  return !["con", "prn", "aux", "nul"].includes(base) && !/^(?:com|lpt)[1-9]$/.test(base);
};
const wallpaperDisplay = value => typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) &&
  BigInt(value) <= 18446744073709551615n;
function validWallpaperMediaUrl(value, allowEmpty = false) {
  if (typeof value !== "string") return false;
  if (value === "") return allowEmpty;
  const lease=value.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/[a-f0-9]{64}\/media\.(?:mp4|webm|mov|m4v|mkv|avi|jpg|jpeg|png|webp|gif|bmp|avif)$/);
  if (lease) return Number(lease[1])<=65535;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      url.origin === "https://lume-wallpaper.local" &&
      url.pathname !== "/" && !/[\u0000-\u0020\\]/.test(value);
  } catch {
    return false;
  }
}
function validWallpaperState(m) {
  if (!exactKeys(m,["version","type","revision","status","error","loadStatus","playerAvailable",
    "displays","pauseFullscreen"],["library","libraryRevision","libraryDelta"])) return false;
  const text = value => typeof value === "string";
  const count = value => integerIn(value,0,Number.MAX_SAFE_INTEGER);
  if (!count(m.revision) || !["idle","busy"].includes(m.status) ||
    !["fresh","loaded","recovered","failed"].includes(m.loadStatus) ||
    !text(m.error) || typeof m.playerAvailable !== "boolean" ||
    typeof m.pauseFullscreen !== "boolean") return false;
  if (Object.hasOwn(m,"libraryRevision") && !count(m.libraryRevision)) return false;
  const unique = (items, valid) => Array.isArray(items) && items.every(valid) &&
    new Set(items.map(item=>item.id)).size === items.length;
  const media = item => wallpaperId(item.id) && text(item.title) &&
    ["video","image"].includes(item.kind) && validWallpaperMediaUrl(item.thumbnail,true) && count(item.bytes);
  const validItem = item => exactKeys(item,["id","title","kind","thumbnail","url","bytes","missing"],["width","height"]) &&
    media(item) && typeof item.missing === "boolean" && validWallpaperMediaUrl(item.url,true) &&
    (!Object.hasOwn(item,"width") || count(item.width)) &&
    (!Object.hasOwn(item,"height") || count(item.height));
  if (Object.hasOwn(m,"library") && Object.hasOwn(m,"libraryDelta")) return false;
  if (Object.hasOwn(m,"library") && !unique(m.library,validItem)) return false;
  if (Object.hasOwn(m,"libraryDelta")) {
    const delta = m.libraryDelta;
    if (!delta || typeof delta !== "object" || Array.isArray(delta) ||
        !exactKeys(delta,["fromRevision","toRevision","upsert","remove"]) ||
        !count(delta.fromRevision) || !count(delta.toRevision) ||
        delta.toRevision <= delta.fromRevision ||
        m.libraryRevision !== delta.toRevision ||
        !Array.isArray(delta.upsert) || delta.upsert.length > 20000 ||
        !Array.isArray(delta.remove) || delta.remove.length > 20000) return false;
    const upserts = new Set();
    for (const item of delta.upsert) {
      if (!validItem(item) || upserts.has(item.id)) return false;
      upserts.add(item.id);
    }
    const removed = new Set();
    for (const id of delta.remove) {
      if (!wallpaperId(id) || removed.has(id) || upserts.has(id)) return false;
      removed.add(id);
    }
  }
  if (!unique(m.displays, display => exactKeys(display,["id","name","width","height","primary","wallpaperId",
    "state","autoPaused","fit","volume","error"]) && wallpaperDisplay(display.id) && text(display.name) &&
    count(display.width) && count(display.height) && typeof display.primary === "boolean" &&
    (display.wallpaperId === "" || wallpaperId(display.wallpaperId)) &&
    ["stopped","starting","playing","paused","failed"].includes(display.state) &&
    typeof display.autoPaused === "boolean" && ["cover","contain"].includes(display.fit) &&
    integerIn(display.volume,0,100) && text(display.error))) return false;
  return true;
}
function validWallpaperCommand(action, fields) {
  if (["snapshot","import","stopAll","endPreview"].includes(action)) return exactKeys(fields,[]);
  if (["remove","preview","applyAll"].includes(action)) return exactKeys(fields,["id"]) && wallpaperId(fields.id);
  if (action === "apply") return exactKeys(fields,["id","display"]) && wallpaperId(fields.id) && wallpaperDisplay(fields.display);
  if (["pause","resume","stop"].includes(action)) return exactKeys(fields,["display"]) && wallpaperDisplay(fields.display);
  if (action === "fit") return exactKeys(fields,["display","value"]) && wallpaperDisplay(fields.display) && ["cover","contain"].includes(fields.value);
  if (action === "volume") return exactKeys(fields,["display","value"]) && wallpaperDisplay(fields.display) && integerIn(fields.value,0,100);
  if (action === "pauseFullscreen") return exactKeys(fields,["value"]) && typeof fields.value === "boolean";
  return false;
}
const color = value => typeof value === "string" && /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value);
const widgetKeys=["version","type","enabled","running","locked","material","materialStatus","loadStatus","error","width","height","result","saved"];
function validWidgetState(m,minHeight,minWidth=320,errors=["","runtime","save","rollback","layer"],maxWidth=720,maxHeight=720) {
  return ["enabled","running","locked","saved"].every(key=>typeof m[key]==="boolean") &&
    (materials.includes(m.material)||(m.type==="todayTodo-state"&&m.material==="solid")) &&
    ["native-ready","native-starting","transparent-fallback","inactive"].includes(m.materialStatus) &&
    ["loaded","fresh","recovered","failed"].includes(m.loadStatus) &&
    errors.includes(m.error) &&
    ["snapshot","applied"].includes(m.result) &&
    Number.isInteger(m.width) && m.width>=minWidth && m.width<=maxWidth &&
    Number.isInteger(m.height) && m.height>=minHeight && m.height<=maxHeight &&
    (!m.saved || (m.result==="applied" && m.error==="" && m.loadStatus==="loaded"));
}
function validCalendarMessage(m) {
  if (!exactKeys(m,["version","type","calendar","saved","error","materialStatus"],["loadStatus","result","instance","instances"])) return false;
  // Several calendars: which one this is and how many are on the desktop.
  if ((m.instance !== undefined || m.instances !== undefined) && !validInstances(m)) return false;
  if (!exactKeys(m.calendar,["enabled","theme","material","textColor","highlightColor","locked","running"],["panelColor","width","height","rawTheme"])) return false;
  if (Object.hasOwn(m.calendar,"panelColor") && !color(m.calendar.panelColor)) return false;
  if (Object.hasOwn(m.calendar,"rawTheme") && !Number.isInteger(m.calendar.rawTheme)) return false;
  const squareThemes=["tile","grid","countdown","remaining"];
  const minWidth=squareThemes.includes(m.calendar.theme)?152:320;
  const minHeight=m.calendar.theme==="todo"?240:152;
  if ((Object.hasOwn(m.calendar,"width") !== Object.hasOwn(m.calendar,"height")) ||
      (Object.hasOwn(m.calendar,"width") && (!Number.isInteger(m.calendar.width)||m.calendar.width<minWidth||m.calendar.width>1440||
       !Number.isInteger(m.calendar.height)||m.calendar.height<minHeight||m.calendar.height>720))) return false;
  if (!["enabled","locked","running"].every(key=>typeof m.calendar[key] === "boolean")) return false;
  if (!themes.includes(m.calendar.theme) || !calendarMaterials.includes(m.calendar.material) || !color(m.calendar.textColor) || !color(m.calendar.highlightColor)) return false;
  if (typeof m.saved !== "boolean" || !["","invalid","runtime","save","rollback","load"].includes(m.error) || !["transparent-fallback","native-ready","native-starting","inactive"].includes(m.materialStatus)) return false;
  if (m.loadStatus !== undefined && !["loaded","fresh","recovered-backup","failed"].includes(m.loadStatus)) return false;
  if (m.result !== undefined && !["snapshot","applied","cancelled"].includes(m.result)) return false;
  if (m.saved && (m.error !== "" || (m.result !== undefined && m.result !== "applied") || m.loadStatus === "failed")) return false;
  return true;
}
const resourceRoles = ["Shell","WebViewBrowser","WebViewRenderer","WebViewGpu","WebViewUtility",
  "WebViewCrashpad","Wallpaper","Other"];
const resourceCoverages = ["unavailable","partial","complete"];
const diagnosticKinds = ["operation","error","effect-mismatch"];
const diagnosticStorage = ["","ready","unavailable","failed"];
const diagnosticText = value => typeof value === "string" && value.length <= 240 &&
  !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
const diagnosticCode = value => diagnosticText(value) && /^[A-Za-z0-9_.:-]{0,96}$/.test(value);
function validDiagnosticsEvent(value) {
  if (!exactKeys(value, ["at","kind"], ["firstAt","repeatCount","operationId","module","action","status","error","expected","actual"]) ||
      !integerIn(value.at, 0, Number.MAX_SAFE_INTEGER) || !diagnosticKinds.includes(value.kind)) return false;
  for (const key of ["operationId","module","action","status","error","expected","actual"]) {
    if (value[key] !== undefined && (!diagnosticText(value[key]) || value[key].length > 240)) return false;
  }
  return (value.firstAt === undefined || integerIn(value.firstAt, 0, Number.MAX_SAFE_INTEGER)) &&
    (value.repeatCount === undefined || integerIn(value.repeatCount, 1, 0xffffffff)) &&
    (value.status === undefined || /^[A-Za-z0-9_.:-]{0,96}$/.test(value.status));
}
function validDiagnosticsHealth(value) {
  const booleans=["enabled","running","visible","loaded","layersVisible","transparentTaskbar","autoHideTaskbar","applying","pendingRecovery",
    "playerAvailable","pauseFullscreen","loading","hasWeather"];
  const counts=["visibleItems","pinned","added","taskbars","desktops","autoHidden","pendingRestores","count","hosts","hooks","pendingCleanup"];
  if (!exactKeys(value, [], ["at","status","result","error","action","mode","loadStatus",
      "layout","weatherError","materialStatus",...booleans,...counts])) return false;
  if (value.at !== undefined && !integerIn(value.at, 0, Number.MAX_SAFE_INTEGER)) return false;
  for (const key of ["status","result","error","action","mode","layout","loadStatus","weatherError","materialStatus"])
    if (value[key] !== undefined && (!diagnosticText(value[key]) || value[key].length > 240)) return false;
  if (["status","result","error","action","mode","layout","loadStatus","weatherError","materialStatus"].some(key =>
      value[key] !== undefined && !/^[A-Za-z0-9_.:-]{0,96}$/.test(value[key]))) return false;
  return booleans.every(key => value[key] === undefined || typeof value[key] === "boolean") &&
    counts.every(key => value[key] === undefined || integerIn(value[key], 0, Number.MAX_SAFE_INTEGER));
}
function validDiagnosticsState(m) {
  if (!exactKeys(m, ["version","type","schemaVersion","revision","events","health"],
      ["available","storage","generatedAt","mismatches","faults"]) ||
      m.version !== 1 || m.type !== "diagnostics-state" || m.schemaVersion !== 1 ||
      !integerIn(m.revision, 0, Number.MAX_SAFE_INTEGER) ||
      !Array.isArray(m.events) || m.events.length > 80 || !m.events.every(validDiagnosticsEvent) ||
      !m.health || typeof m.health !== "object" || Array.isArray(m.health)) return false;
  const healthKeys = Object.keys(m.health);
  if (healthKeys.length > 64 || healthKeys.some(key => !/^[A-Za-z0-9_.:-]{1,64}$/.test(key) ||
      !validDiagnosticsHealth(m.health[key]))) return false;
  if (m.available !== undefined && typeof m.available !== "boolean") return false;
  if (m.storage !== undefined && !diagnosticStorage.includes(m.storage)) return false;
  if (m.generatedAt !== undefined && !integerIn(m.generatedAt, 0, Number.MAX_SAFE_INTEGER)) return false;
  if (m.mismatches !== undefined && (!Array.isArray(m.mismatches) || m.mismatches.length > 80 ||
      !m.mismatches.every(value => exactKeys(value, ["component","expected","actual","confidence"], ["reason"]) &&
        diagnosticText(value.component) && diagnosticText(value.expected) && diagnosticText(value.actual) &&
        ["confirmed","suspected","unknown"].includes(value.confidence) &&
        (value.reason === undefined || diagnosticText(value.reason))))) return false;
  if (m.faults !== undefined && (!Array.isArray(m.faults) || m.faults.length > 80 ||
      !m.faults.every(value => exactKeys(value, ["component","code","severity"], ["message","firstAt","lastAt","count"]) &&
        diagnosticText(value.component) && diagnosticText(value.code) &&
        ["info","warning","error"].includes(value.severity) &&
        (value.message === undefined || diagnosticText(value.message)) &&
        (value.firstAt === undefined || integerIn(value.firstAt, 0, Number.MAX_SAFE_INTEGER)) &&
        (value.lastAt === undefined || integerIn(value.lastAt, 0, Number.MAX_SAFE_INTEGER)) &&
        (value.count === undefined || integerIn(value.count, 0, 0xffffffff))))) return false;
  return true;
}
function validResourceNumber(value) {
  return value === null || integerIn(value, 0, Number.MAX_SAFE_INTEGER);
}
function validResourceProcess(value) {
  return exactKeys(value, ["pid","parentPid","name","role","workingSetBytes","privateBytes",
    "gpuDedicatedBytes","gpuSharedBytes"]) &&
    integerIn(value.pid, 0, 0xffffffff) && integerIn(value.parentPid, 0, 0xffffffff) &&
    typeof value.name === "string" && value.name.length > 0 && value.name.length <= 260 &&
    resourceRoles.includes(value.role) &&
    ["workingSetBytes","privateBytes","gpuDedicatedBytes","gpuSharedBytes"].every(key => validResourceNumber(value[key]));
}
function validResourceGroup(value) {
  return exactKeys(value, ["workingSetBytes","privateBytes","gpuDedicatedBytes","gpuSharedBytes",
    "processCount","coverage","processes"]) &&
    ["workingSetBytes","privateBytes","gpuDedicatedBytes","gpuSharedBytes"].every(key => validResourceNumber(value[key])) &&
    integerIn(value.processCount, 0, 4096) && resourceCoverages.includes(value.coverage) &&
    Array.isArray(value.processes) && value.processes.length <= 4096 && value.processes.every(validResourceProcess);
}
function validResourceSnapshot(m) {
  return exactKeys(m, ["version","type","schemaVersion","sampledAt","shell","webview",
    "gpu","wallpaper","nonWallpaper","processes"]) &&
    m.schemaVersion === 1 &&
    exactKeys(m.sampledAt, ["low","high"]) &&
    integerIn(m.sampledAt.low, 0, 0xffffffff) && integerIn(m.sampledAt.high, 0, 0xffffffff) &&
    ["shell","webview","gpu","wallpaper","nonWallpaper"].every(key => validResourceGroup(m[key])) &&
    Array.isArray(m.processes) && m.processes.length <= 4096 && m.processes.every(validResourceProcess);
}
function validHostMessage(m) {
  if(m?.type==='island-tools-state')return validIslandToolsState(m);
  if(m?.type==='glass-settings-state')return validGlassSettingsState(m);
  if(m?.type==='island-notifications-state')return validIslandNotificationState(m);
  if (!m || m.version !== 1) return false;
  if (m.type === "todo-board-state") return validTodoBoardState(m);
  if (m.type === 'dock-state') return validDockState(m);
  if (m.type === 'dynamicIsland-state') return validIslandState(m);
  if (m.type === "app-settings-state") return validApplicationSettingsState(m);
  if (m.type === "music-desktop-state") return validMusicDesktopMessage(m);
  if (m.type === "resource-snapshot") return validResourceSnapshot(m);
  if (m.type === "diagnostics-state") return validDiagnosticsState(m);
  if (m.type === "diagnostic-report-state") return exactKeys(m,["version","type","status"],["action","file","error","checks"]) &&
    ["working","done","failed"].includes(m.status) &&
    (!Object.hasOwn(m,"action") || ["create","copy","self-check"].includes(m.action)) &&
    (!Object.hasOwn(m,"checks") || (Array.isArray(m.checks) && m.checks.length <= 16 && m.checks.every(check =>
      exactKeys(check,["id","status","title","detail","fix"]) && ["ok","problem","unknown"].includes(check.status) &&
      ["id","title","detail","fix"].every(key => typeof check[key] === "string" && check[key].length <= 2000)))) &&
    (!Object.hasOwn(m,"file") || (typeof m.file === "string" && m.file.length <= 260)) &&
    (!Object.hasOwn(m,"error") || (typeof m.error === "string" && m.error.length <= 240));
  if (m.type === "wallpaper-state") return validWallpaperState(m);
  if (m.type === "visibility") return exactKeys(m,["version","type","visible"],["generation"]) &&
    typeof m.visible === "boolean" &&
    (!Object.hasOwn(m,"generation") || integerIn(m.generation,1,0xffffffff));
  if (m.type === "window") return typeof m.fullscreen === "boolean";
  if (m.type === "navigate") return m.page === "applicationSettings"
    ? exactKeys(m,["version","type","page","section"]) && ["general","performance","autostart","diagnostics","support","about"].includes(m.section)
    : m.page==='dynamicIsland'?exactKeys(m,['version','type','page'],['section'])&&
      (!Object.hasOwn(m,'section')||m.section==='notifications'||islandStyleWidgets.includes(m.section))
    : exactKeys(m,["version","type","page"]) && ["clock","calendar","performance","pomodoro","countdown","moments","spectrum","almanac","todayTodo","weather","organizer","icons","taskbar","musicDesktop","dock"].includes(m.page);
  if(m.type==='taskbar-state') {
    return exactKeys(m,['version','type','enabled','running','transparentTaskbar','autoHideTaskbar','hideBehavior',
      'applying','pendingRecovery','taskbars','mode','error','loadStatus','revision'],
      ['effectStatus','taskbarType','stage','hresult','registeredTaskbars','backgrounds','appliedTaskbars',
        'hideApplied','effectiveAutoHide','fullyHidden','autoHideDemand']) &&
      ['enabled','running','transparentTaskbar','autoHideTaskbar','applying','pendingRecovery'].every(key=>typeof m[key]==='boolean') &&
      ['hideApplied','effectiveAutoHide','fullyHidden','autoHideDemand'].every(key=>!Object.hasOwn(m,key)||typeof m[key]==='boolean') &&
      (!Object.hasOwn(m,'effectStatus')||['inactive','initializing','applied','pending','failed'].includes(m.effectStatus)) &&
      (!Object.hasOwn(m,'taskbarType')||['unknown','classic','mixed','xaml'].includes(m.taskbarType)) &&
      (!Object.hasOwn(m,'stage')||(typeof m.stage==='string'&&m.stage.length<=96)) &&
      (!Object.hasOwn(m,'hresult')||integerIn(m.hresult,-2147483648,2147483647)) &&
      ['registeredTaskbars','backgrounds','appliedTaskbars'].every(key=>!Object.hasOwn(m,key)||integerIn(m[key],0,32)) &&
      ['auto-hide','fully-hidden'].includes(m.hideBehavior) &&
      integerIn(m.taskbars,0,32) && integerIn(m.revision,0,Number.MAX_SAFE_INTEGER) &&
      ['unavailable','classic','windows11-x64','windows11-arm64'].includes(m.mode) &&
      ['fresh','loaded','failed'].includes(m.loadStatus) && taskbarErrors.includes(m.error);
  }
  if(m.type==='icons-state') {
    return exactKeys(m,['version','type','enabled','running','enableAutoHide','autoHideDelay','showIconsOnAnyInput',
      'manuallyHidden','desktops','autoHidden','pendingRestores','loadStatus','error','result','saved']) &&
      ['enabled','running','enableAutoHide','showIconsOnAnyInput','manuallyHidden','saved'].every(k=>typeof m[k]==='boolean') &&
      Number.isInteger(m.autoHideDelay)&&m.autoHideDelay>=3&&m.autoHideDelay<=60 &&
      ['desktops','autoHidden','pendingRestores'].every(k=>Number.isInteger(m[k])&&m[k]>=0&&m[k]<=8) &&
      m.autoHidden<=m.desktops && (!m.running||m.enabled) &&
      ['fresh','loaded','recovered','failed'].includes(m.loadStatus) &&
      ['','runtime','save','rollback','input-busy','visibility'].includes(m.error) &&
      ['snapshot','applied'].includes(m.result) &&
      // saved acknowledges persistence; the policy's visibility request can
      // still fail after that commit. Do not turn it into a save failure or
      // discard the reply and its saved preferences.
      (!m.saved||(m.result==='applied'&&m.loadStatus==='loaded'&&
        (m.error===''||(m.error==='visibility'&&m.enabled&&m.running))));
  }
  if (m.type === "organizer-state") {
    const required=[...widgetKeys,"title","count","mode","layout","collections"];
    const optional=["iconScale","iconSpacing","showNames","instance","instances","collectNew","selectedCollectionId"];
    if(!exactKeys(m,required,Object.keys(m).filter(key=>optional.includes(key))) ||
      ((m.instance !== undefined || m.instances !== undefined) && !validInstances(m,organizerMaxCollections)) ||
      (Object.hasOwn(m,"collectNew")&&typeof m.collectNew!=="boolean") ||
      (Object.hasOwn(m,"iconScale")&&!integerIn(m.iconScale,50,120)) ||
      (Object.hasOwn(m,"iconSpacing")&&!integerIn(m.iconSpacing,0,24)) ||
      (Object.hasOwn(m,"showNames")&&typeof m.showNames!=="boolean"))return false;
    const title=value=>typeof value==="string"&&value.length>0&&[...value].length<=organizerMaxTitleLength;
    const collapsed=m.mode==="collapsed";
    if(!validWidgetState(m,collapsed?44:216,120,["","runtime","save","rollback","editor","open","invalid","target","recycle","limit"],1200,720) ||
      (collapsed && (m.width!==260 || m.height!==44)) || !title(m.title) ||
      !integerIn(m.count,0,Number.MAX_SAFE_INTEGER) || !["expanded","collapsed"].includes(m.mode) || !["icons","list"].includes(m.layout) ||
      !Array.isArray(m.collections) || m.collections.length<1 || m.collections.length>organizerMaxCollections)return false;
    const ids=new Set();
    for(const collection of m.collections) {
      if(!exactKeys(collection,["id","title","enabled","running","count"]) ||
        !organizerCollectionId(collection.id) ||
        ids.has(collection.id) || !title(collection.title) || typeof collection.enabled!=="boolean" ||
        typeof collection.running!=="boolean" || !integerIn(collection.count,0,Number.MAX_SAFE_INTEGER))return false;
      ids.add(collection.id);
    }
    const main=m.collections.find(collection=>collection.id==="default");
    const selected=Object.hasOwn(m,"selectedCollectionId")
      ?m.collections.find(collection=>collection.id===m.selectedCollectionId):main;
    return !!main && main.enabled===m.enabled && !!selected && selected.title===m.title && selected.count===m.count;
  }
  if (m.type === "weather-state") {
    const required=[...widgetKeys,"city","loading","weatherError","cacheWriteFailed","hasWeather","systemLocation","instance","instances"];
    if(!validInstances(m))return false;
    const data=["source","fetchedAt","sourceUpdatedAt","validAt","remainingDay"];
    if(!exactKeys(m,required,["style",...(m.hasWeather?[...data,"approximateLocation"]:[])]))return false;
    if(m.style!==undefined&&!["1","2","3","4"].includes(m.style))return false;
    return validWidgetState(m,152) && validWeatherCity(m.city) &&
      ["loading","cacheWriteFailed","hasWeather"].every(key=>typeof m[key]==="boolean") &&
      ["","location","unavailable","retry-delayed","cancelled"].includes(m.weatherError) &&
      ["on","off","unknown"].includes(m.systemLocation) &&
      (!Object.hasOwn(m,"approximateLocation") || (m.city==="auto" && typeof m.approximateLocation==="boolean")) &&
      (!m.hasWeather || (data.every(key=>Object.hasOwn(m,key)) &&
        ["qweather","met-norway"].includes(m.source) && typeof m.remainingDay==="boolean" &&
        ["fetchedAt","sourceUpdatedAt","validAt"].every(key=>Number.isSafeInteger(m[key])&&m[key]>=0)));
  }
  if (m.type === "pomodoro-state") {
    // A strip or a square; the timer's own settings and what it is doing now.
    return exactKeys(m,[...widgetKeys,"style","color","focus","shortBreak","longBreak","rounds","autoStart","sound","phase","timing","round","completed","remaining","instance","instances"]) &&
      validInstances(m) && validWidgetState(m,152,152) && styleIn(m.style,pomodoroStyleCount) && hexColor(m.color) &&
      integerIn(m.focus,1,120) && integerIn(m.shortBreak,1,60) && integerIn(m.longBreak,1,60) && integerIn(m.rounds,2,8) &&
      typeof m.autoStart==="boolean" && typeof m.sound==="boolean" && typeof m.timing==="boolean" &&
      ["focus","shortBreak","longBreak"].includes(m.phase) && integerIn(m.round,1,8) && integerIn(m.completed,0,10000) && integerIn(m.remaining,0,7200);
  }
  if (m.type === "moments-state") {
    // The files are named, never given by path: the page only lists them.
    return exactKeys(m,[...widgetKeys,"style","interval","shuffle","items","instance","instances"]) &&
      validInstances(m) && validWidgetState(m,152,152) && ["1","2"].includes(m.style) && integerIn(m.interval,3,600) &&
      typeof m.shuffle==="boolean" && Array.isArray(m.items) && m.items.length<=60 &&
      m.items.every(item=>exactKeys(item,["name","video"]) && typeof item.name==="string" && item.name.length<=260 && typeof item.video==="boolean");
  }
  if (m.type === "countdown-state") {
    return exactKeys(m,[...widgetKeys,"style","color","accent","preset","title","date","yearly","mode","days","set","instance","instances"]) &&
      validInstances(m) && validWidgetState(m,152,152) && styleIn(m.style,countdownStyleCount) && hexColor(m.color) && hexColor(m.accent) &&
      countdownPresets.includes(m.preset) && typeof m.title==="string" && m.title.length<=200 && integerIn(m.date,0,2932896) &&
      typeof m.yearly==="boolean" && ["down","up"].includes(m.mode) && Number.isSafeInteger(m.days) && typeof m.set==="boolean";
  }
  if (["performance-state","almanac-state","todayTodo-state"].includes(m.type)) {
    // The performance widget also reports its style and gauge colour, the
    // to-do list its panel colour: both are set from their settings pages.
    const extra=m.type==="performance-state"?["style","color","instance","instances"]:m.type==="todayTodo-state"?["color"]:["instance","instances"];
    const optional=m.type==="todayTodo-state"?["instance","instances"]:[];
    if((extra.includes("instances")||m.instance!==undefined||m.instances!==undefined)&&
       !validInstances(m,m.type==="todayTodo-state"?32:16))return false;
    return exactKeys(m,[...widgetKeys,...extra],optional) && validWidgetState(m,152,m.type==="todayTodo-state"?220:m.type==="performance-state"?152:320) &&
      (!extra.includes("style") || ["1","2","3"].includes(m.style)) && (!extra.includes("color") || hexColor(m.color));
  }
  if (m.type === "spectrum-state") {
    // A bare widget over the wallpaper: no material, wide and short bounds.
    const window={...m,material:"liquid-glass"};
    const bar=value=>exactKeys(value,["barWidth","barGap"]) && integerIn(value.barWidth,2,24) && integerIn(value.barGap,0,12);
    return exactKeys(m,[...widgetKeys,"style","scale","pulse","blocks","waves","color","instance","instances"]) && validInstances(m) && hexColor(m.color) && m.material==="none" &&
      ["pulse","blocks","waves"].includes(m.style) && integerIn(m.scale,50,300) && bar(m.pulse) && bar(m.blocks) && bar(m.waves) &&
      validWidgetState(window,60,200,undefined,2640,600);
  }
  if (m.type === "calendar-settings") return validCalendarMessage(m);
  if (m.type === "reminder-status") return exactKeys(m,["version","type","available"]) && typeof m.available === "boolean";
  if (m.error !== undefined && !["", "save", "runtime", "rollback"].includes(m.error)) return false;
  if (m.clock?.running !== undefined && typeof m.clock.running !== "boolean") return false;
  if (m.clock?.scale !== undefined && (!Number.isInteger(m.clock.scale) || m.clock.scale < 40 || m.clock.scale > 300 || m.clock.scale % 10)) return false;
  if ((m.clock?.width !== undefined || m.clock?.height !== undefined) &&
      ![m.clock.width,m.clock.height].every(value=>integerIn(value,76,720))) return false;
  for (const key of ["x", "y"]) if (m.clock?.[key] !== undefined && (!Number.isInteger(m.clock[key]) || m.clock[key] < -32768 || m.clock[key] > 32767)) return false;
  for (const [key, max] of [["alpha",255],["color",0xffffff]]) if (m.clock?.[key] !== undefined && (!Number.isInteger(m.clock[key]) || m.clock[key] < 0 || m.clock[key] > max)) return false;
  for (const key of ["locked", "customColor"]) if (m.clock?.[key] !== undefined && typeof m.clock[key] !== "boolean") return false;
  if (m.clock?.material !== undefined && !clockMaterials.includes(m.clock.material)) return false;
  // Several time widgets: which one this is and how many are on the desktop.
  if (m.type === "settings" && (m.instance !== undefined || m.instances !== undefined) && !validInstances(m)) return false;
  return (
    m.type === "settings" &&
    typeof m.clock?.enabled === "boolean" &&
    styles.includes(m.clock.style) &&
    typeof m.saved === "boolean"
  );
}
// Mirrors DesktopApplication::PostCurrentState. Batched payloads cannot
// trigger window commands, navigation, visibility or preview side effects.
const snapshotTypes=new Set([
  "settings","calendar-settings","performance-state","spectrum-state","pomodoro-state",
  "countdown-state","moments-state","almanac-state","todayTodo-state","weather-state",
  "organizer-state","dock-state","dynamicIsland-state","island-notifications-state",
  "glass-settings-state","icons-state","taskbar-state","app-settings-state","music-desktop-state",
]);

export {
  styles,
  themes,
  materials,
  clockMaterials,
  calendarMaterials,
  cities,
  validWeatherCity,
  taskbarErrors,
  integerIn,
  hexColor,
  styleIn,
  pomodoroStyleCount,
  countdownStyleCount,
  countdownPresets,
  organizerMaxCollections,
  organizerMaxTitleLength,
  organizerCollectionId,
  validInstances,
  exactKeys,
  wallpaperId,
  wallpaperDisplay,
  validWallpaperMediaUrl,
  validWallpaperState,
  validWallpaperCommand,
  color,
  widgetKeys,
  validWidgetState,
  validCalendarMessage,
  validDiagnosticsState,
  validResourceSnapshot,
  validHostMessage,
  snapshotTypes
};
