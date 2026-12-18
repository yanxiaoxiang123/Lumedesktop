import { createBridge } from "./bridge.js";
import { prepareInitialView, ensurePageStyles } from "./startup.js";
import {mountSettingsSelect} from './settings-frame.js';
import {mountSettingsChoice} from './settings-choice.js';
import {mountSettingsRanges} from './settings-range.js';
import {mountInteractionMotion} from './interaction-motion.js';
import {
  initialState,
  reduce,
  createClockPreviewTimer,
  createVisibilityCleanup,
} from "./state.js";
import { mountTitlebar } from "./titlebar.js";
import {
  catalog,
  syncMusicDesktopControls,
  syncManagementRows,
  renderWallpaperLibrary,
  search,
  wallpaperDetail,
  syncWallpaperControls,
  updateWallpaperPreviewButton,
  updateWallpaperDetailLayout,
  unavailablePage,
} from "./pages.js";
import {mountDockSummonShortcut,syncDockControls} from './dock.js';
import {islandStatus,validIslandHoverDelay} from './island-protocol.js';
import {createComponentSettingsCommands} from './component-settings-commands.js';
import {mountOrganizerTitleEditor} from './organizer.js';
import {islandStyleWidgets} from './island-styles.js';
import {mountExpandedWidgetPicker} from './expanded-widgets.js';
import {mountGlassSettings} from './glass-settings.js';
import {
  selectedWallpaper,
  wallpaperPreloadTargets,
  createWallpaperPreviewController,
  wallpaperNotice,
} from "./wallpapers.js";
import { modules, widgets, localizedItem } from "./catalog.js";
import { isWindowDragTarget } from "./window-interaction.js";
import {mountWallpaperImages} from "./wallpaper-images.js";
import {createWallpaperPreloader} from './wallpaper-preloader.js';
import { mountWallpaperDrop } from "./wallpaper-drop.js";
import {createMusicDesktop,musicDesktopPage,syncMusicDesktopSettings} from './music-desktop.js';
import {mountSearchGrid} from "./search-grid.js";
import { createWallpaperScrollMemory } from "./wallpaper-navigation.js";
import { createNoticeController } from "./notice.js";
import { getLanguage, setLanguage, languageReady, prepareLanguage, t } from "./localization.js";
import {DIAGNOSTICS_ENABLED} from "./management.js";
const bridge = createBridge();
const diagnostics = DIAGNOSTICS_ENABLED
  ? (await import("./diagnostic-controller.js")).createDiagnosticController(showNotice) : null;
let state = initialState(),
  musicDesktopState = {enabled:false,pending:false},
  unavailableTitle = "",
  tab = "settings",
  activeDropZone = "",
  applicationSettingsSection = "general",
  applicationSettings = null,
  applicationSettingsLoading = null,
  initialized = false;
const content = document.querySelector("#content"),
  app = document.querySelector("#app"),
  notice = document.querySelector("#notice");
const componentViews = new Set(["clock","calendar","performance","spectrum","todayTodo","almanac",
  "pomodoro","countdown","moments","weather","organizer","icons","taskbar","dock","dynamicIsland"]);
let componentSettings = null, componentSettingsLoading = null;
let editors, todoBoards, islandTools, unmountIslandNotifications, pendingTodoState, pendingToolsState;
let disposed=false;
const interactionMotion=mountInteractionMotion(app);
const notices = createNoticeController(notice);
let wallpaperPreviewLease=null,wallpaperPreviewIntent=null,wallpaperPendingRemove=null;
const wallpaperPreloader=createWallpaperPreloader();
const wallpaperScroll=createWallpaperScrollMemory();
let searchGrid;
const unmountWallpaperImages=mountWallpaperImages(content,{bridge});
const unmountWallpaperDrop=mountWallpaperDrop(document,{
  isEnabled:()=>state.view==="wallpaperLocal" && state.wallpaper.status!=="busy" &&
    ["idle","error"].includes(state.wallpaperStatus),
  onError:text=>showNotice(text==="一次最多导入 32 个壁纸文件"
    ? t("一次最多导入 32 个壁纸文件","You can import up to 32 wallpaper files at a time.") : text),
  onFiles:files=>{
    if (bridge.dropFiles(files)) {
      notices.dismiss();
      dispatch({type:"request",scope:"wallpaper",key:"import"});
    } else showNotice(t("无法接收拖入的文件，请使用添加壁纸或更新 WebView2 Runtime","Could not receive dropped files. Use Add wallpaper or update WebView2 Runtime."));
  },
});
const wallpaperPreview=createWallpaperPreviewController({
  getVideo:()=>content.querySelector(".wallpaper-preview-video"),
  getImage:()=>content.querySelector(".wallpaper-detail-poster"),
  onChange:playing=>updateWallpaperPreviewButton(content,playing),
  onError:failWallpaperPreview,
});
const visibilityCleanup=createVisibilityCleanup(
  releaseHiddenPageResources,
  generation=>bridge.lifecycle("cleanup",generation),
);
const chosenMaterial=component=>component==='music'?musicDesktopState.material||'liquid-glass':state[component]?.material;
const glass=mountGlassSettings(content,{send:(action,fields)=>bridge.glassSettings(action,fields),
  isLiquid:component=>chosenMaterial(component)==='liquid-glass',
  isFrosted:component=>chosenMaterial(component)==='frosted-glass',
  isAcrylic:component=>chosenMaterial(component)==='acrylic'});
const componentCommands=createComponentSettingsCommands({getState:()=>state,request,
  send:(...command)=>bridge.send(...command),showNotice,resetGlass:component=>glass.reset(component)});
const musicDesktopController=createMusicDesktop({
  send:(action,fields)=>bridge.musicDesktop(action,fields),
  onChange:value=>{
    musicDesktopState=value;
    syncMusicDesktopControls(content,value);
    syncMusicDesktopSettings(content,value);
    glass.sync();
  },
  onError:()=>showNotice(t('桌面音乐组件操作失败，请重试','Could not update the desktop music widget.')),
});
const unmountOrganizerTitleEditor=mountOrganizerTitleEditor(content,{getState:()=>state,
  save:(collectionId,title)=>request('organizer','rename',collectionId,title)});
const unmountSelect=mountSettingsSelect(content,(id,value)=>id==='music-desktop-material'
  ? musicDesktopController.setMaterial(value) : componentCommands.select(id,value));
const unmountChoice=mountSettingsChoice(content);
const dockSummonShortcut=mountDockSummonShortcut(content,{
  getState:()=>state,onShortcut:code=>request('dock','summonShortcut',code),
  onCaptureChange:active=>bridge.send('dock','summonCapture',active),
});
function ensureComponentSettings() {
  if (componentSettings) return Promise.resolve(componentSettings);
  if (!componentSettingsLoading) {
    componentSettingsLoading = Promise.all([
      import("./component-settings.js"), ensurePageStyles(document,"components"),
    ]).then(([bundle]) => {
      if (disposed) return;
      editors=bundle;
      todoBoards=editors.mountTodoBoards(content,{bridge});
      if (pendingTodoState) { todoBoards.receive(pendingTodoState); pendingTodoState=null; }
      unmountIslandNotifications=editors.mountIslandNotifications(content,{getState:()=>state,send:sendIslandNotificationCommand});
      islandTools=editors.mountIslandTools(content,{send:({version,scope,action,...fields})=>bridge.islandTools(action,fields)});
      if (pendingToolsState) { islandTools.receive(pendingToolsState); pendingToolsState=null; }
      componentSettings = editors.createComponentSettingsController({
        root: content,
        showNotice,
        afterSync: (scope, nextState) => {
          syncManagementRows(content, nextState, scope);
          if (scope === "dock" || scope === "all") dockSummonShortcut.sync();
          if (scope === "all") syncWallpaperControls(content, nextState, wallpaperPreview.playing);
          unmountChoice.refresh();
        },
      });
      return componentSettings;
    }).catch(error => {
      componentSettingsLoading = null;
      throw error;
    });
  }
  return componentSettingsLoading;
}
let pendingComponentRender;
function showComponentSettingsLoading() {
  content.innerHTML = `<div class="settings settings--sidebar"><div class="settings-card"><div class="settings-body"><p class="status">${t("正在打开设置…","Opening settings…")}</p></div></div></div>`;
  if (pendingComponentRender) return;
  pendingComponentRender=ensureComponentSettings().then(() => {
    if (!disposed && initialized && componentViews.has(state.view)) render();
  }).catch(() => {
    if (!disposed && componentViews.has(state.view))
      showNotice(t("组件设置暂时无法打开，请重试","Widget settings could not be opened. Please try again."));
  }).finally(()=>{pendingComponentRender=null;});
}
// A per-style key such as "pulse.barWidth" becomes v1|spectrum|pulse|barWidth|N.
const unmountRanges=mountSettingsRanges(content,(scope,key,value)=>request(scope,...key.split('.'),value));
let islandNotificationTimeout=null;
function sendIslandNotificationCommand(command){
  const {action,...fields}=command;
  delete fields.version;delete fields.scope;
  if(action!=='snapshot'&&['loading','saving','unavailable'].includes(state.islandNotificationsStatus))return false;
  if(action==='snapshot'&&state.islandNotificationsStatus==='saving')return false;
  clearTimeout(islandNotificationTimeout);
  dispatch({type:'request',scope:'island-notifications',key:action});
  const sent=bridge.islandNotifications(action,fields);
  if(!sent){dispatch({type:'unavailable',scope:'island-notifications'});return false;}
  if(['loading','saving'].includes(state.islandNotificationsStatus))islandNotificationTimeout=setTimeout(()=>{
    islandNotificationTimeout=null;dispatch({type:'unavailable',scope:'island-notifications'});
  },5000);
  return true;
}
const unmountExpandedWidgets=mountExpandedWidgetPicker(content,{
  getState:()=>state,
  onChange:code=>request('dynamicIsland','expandedLayout',code),
});
function notify(title) {
  showNotice(t(`${title}暂未接入`,`${title} is not yet available`));
}
function showNotice(text, options) {
  notices.show(text, options);
}
const titlebar = mountTitlebar(
  document.querySelector("#titlebar"),
  bridge,
  notify,
  {
    onSettings() {
      notices.dismiss();
      if (state.view !== "applicationSettings") showApplicationSettings();
    },
    onNavigate(view) {
      if (state.view === view) { ++settingsVisit; return; }
      notices.dismiss();
      tab = "settings";
      dispatch({ type: "navigate", view });
    },
    onSearch(query) {
      ++settingsVisit;
      notices.dismiss();
      if (state.view === "wallpaperLocal") dispatch({ type: "wallpaper-filter", query });
      else if (state.view === "search") dispatch({ type: "search", query });
      else dispatch({ type: "navigate", view: "search", query });
    },
  },
);
let languageRequest=0,settingsSnapshot,busySnapshot,languageFailure;
function applyLanguage(language) {
  const next = ["zh-CN", "zh-TW", "en"].includes(language) ? language : "zh-CN";
  const ticket=++languageRequest;
  if (!languageReady(next)) {
    prepareLanguage(next).then(() => {
      if (ticket===languageRequest) applyLanguage(next);
    }, () => {
      if (ticket===languageRequest) {
        languageFailure=t("语言资源加载失败，请重试","Could not load language resources. Try again.");
        showNotice(languageFailure);
      }
    });
    return;
  }
  if (languageFailure && notice.textContent===languageFailure) notices.dismiss();
  languageFailure=null;
  if (next===getLanguage() && document.documentElement.lang===next) return;
  setLanguage(next);
  document.documentElement.lang = next;
  titlebar.setLanguage(next);
  if (initialized && state.view !== "applicationSettings") render();
}
let settingsVisit=0;
async function showApplicationSettings(section="general") {
  const visit=++settingsVisit;
  applicationSettingsSection=["general","performance","diagnostics","support","about"].includes(section)?section:"general";
  if (!applicationSettings) {
    try {
      applicationSettingsLoading??=Promise.all([
        import("./application-settings.js"),ensurePageStyles(document,"application"),
      ]);
      const [{mountApplicationSettings}]=await applicationSettingsLoading;
      // Mounting replaces the page. Ignore an earlier load if the user has
      // already left or requested another section while styles were pending.
      if (disposed || visit!==settingsVisit) return;
      // The first mount replaces the page content itself. Remember the list
      // position before the grid leaves the document.
      wallpaperScroll.capture(content);
      applicationSettings = mountApplicationSettings(content, {
        bridge,
        diagnostics,
        getDiagnosticsContext: () => ({
          language: document.documentElement.lang || "zh-CN",
          view: state.view,
        }),
        onBack: () => dispatch({ type: "back" }),
        onLanguage: applyLanguage,
      });
      // Carry the last confirmed revision across the lazy mount. A delayed
      // earlier snapshot must not roll back the language or enable controls.
      // The mounted controller now owns any in-flight language request.
      ++languageRequest;
      if (settingsSnapshot) applicationSettings.handleMessage(settingsSnapshot);
      if (busySnapshot) applicationSettings.handleMessage(busySnapshot);
      settingsSnapshot=busySnapshot=null;
    } catch {
      applicationSettingsLoading=null;
      if (!disposed && visit===settingsVisit)
        showNotice(t("应用设置暂时无法打开，请重试","App settings could not be opened. Please try again."));
      return;
    }
  }
  if (state.view==="applicationSettings") applicationSettings.show(applicationSettingsSection);
  else dispatch({type:"navigate",view:"applicationSettings"});
}
function openMusicDesktopSettings() {
  tab='settings';
  if(state.view==='musicDesktop')render();
  else dispatch({type:'navigate',view:'musicDesktop'});
  if(!musicDesktopState.pending)musicDesktopController.load();
}
// Until an editor is needed, update only the switches backed by host data.
// A full snapshot is reduced in order, then reconciled once without replacing focus.
let catalogBatch=false;
function refreshCatalog(scope) {
  if (catalogBatch || (scope!=="all" && !componentViews.has(scope) && scope!=="music")) return;
  if (["desktopBeauty","widgets","search"].includes(state.view))
    syncManagementRows(content,{...state,musicDesktop:musicDesktopState},scope,true);
}
// Catalog switches work before any settings page has been opened. Reuse the
// page's translated feedback policy only when there is something to announce.
function catalogFeedback(scope,previous,next) {
  if (!componentViews.has(scope)) return;
  const key=scope==="clock"?"status":scope+"Status";
  const failure=["error","unavailable","recovered"].includes(next[key]);
  if (!failure && !(previous[key]==="saving" && ["applied","saved"].includes(next[key]))) return;
  const current=()=>!disposed && state[key]===next[key] && state[scope]===next[scope];
  import("./component-settings.js").then(({showCatalogNotice})=>{
    if (current()) showCatalogNotice(scope,content,showNotice,previous,next);
  },()=>{
    if (current() && failure) showNotice(t("操作失败，请重试","The operation failed. Please try again."));
  });
}
function withHostBatch(deliver) {
  interactionMotion.capture();
  catalogBatch=true;
  try { deliver(); }
  finally { catalogBatch=false; glass.sync(); refreshCatalog("all"); }
}
function dispatch(event) {
  if (event.type==="wallpaper-filter" || event.type==="wallpaper-page") wallpaperScroll.reset();
  const previousState=state;
  const previousWallpaper=state.wallpaper;
  state = reduce(state, event);
  if (state.view!==previousState.view || event.type==="navigate") ++settingsVisit;
  if (!catalogBatch) glass.sync();
  if((event.type==='host'&&event.message.type==='island-notifications-state')||
     (['request','unavailable'].includes(event.type)&&event.scope==='island-notifications')){
    if(event.type==='host'&&state.islandNotificationsStatus!=='saving'){clearTimeout(islandNotificationTimeout);islandNotificationTimeout=null;}
    editors?.syncIslandNotifications(content,state);unmountChoice.refresh();return;
  }
  if((event.type==='host'&&event.message.type==='dynamicIsland-state') ||
     (['request','unavailable'].includes(event.type)&&event.scope==='dynamicIsland')) {
    editors?.syncIslandControls(content,state);
    refreshCatalog("dynamicIsland");
    if(['error','unavailable','recovered'].includes(state.dynamicIslandStatus) &&
      !content.querySelector('[data-settings-scope="dynamicIsland"]'))showNotice(islandStatus(state));
    return;
  }
  if(event.type==='host' && event.message.type==='music-desktop-state') {
    musicDesktopController.receive(event.message);
    return;
  }
  if (event.type === "host" && event.message.type === "resource-snapshot") {
    return;
  }
  if (event.type==="host" && event.message.type==="wallpaper-state" && wallpaperPendingRemove &&
    state.wallpaper.revision>wallpaperPendingRemove.revision) {
    if (event.message.error) wallpaperPendingRemove=null;
    else if (Object.hasOwn(event.message,"library") &&
      !state.wallpaper.library.some(item=>item.id===wallpaperPendingRemove.id)) {
      const selection=wallpaperPendingRemove.selection;
      wallpaperPendingRemove=null;
      if (state.view==="wallpaperDetail" && state.wallpaperSelection?.id===selection.id &&
        state.wallpaperSelection?.source===selection.source) {
        state=reduce(state,{type:"back"});
        render();
      } else if (state.view==="search") render();
      else syncWallpaperControls(content,state,wallpaperPreview.playing);
      showNotice(t("壁纸已从我的壁纸移除","Wallpaper removed from My wallpapers."));
      return;
    }
  }
  if ((event.type==="host" && event.message.type==="wallpaper-state") ||
    (["request","unavailable"].includes(event.type) && event.scope==="wallpaper") ||
    ["wallpaper-display","wallpaper-panel","wallpaper-apply-target"].includes(event.type)) {
    if (state.view==="dynamicIsland") editors?.syncIslandControls(content,state);
    if (state.view==="search" && previousWallpaper.library!==state.wallpaper.library) render();
    else syncWallpaperControls(content,state,wallpaperPreview.playing);
    const feedback=wallpaperNotice(state);
    if (feedback && !["wallpaperLocal","wallpaperDetail"].includes(state.view)) showNotice(feedback);
    updateVisibility();
    if (event.type==="host" && event.message.type==="wallpaper-state") continueWallpaperPreview();
  } else if (componentSettings?.receive(event,previousState,state)) {
    return;
  } else if (event.type === "host" && event.message.type === "window") {
    app.classList.toggle("fullscreen", state.fullscreen);
    titlebar.update(state.fullscreen);
  } else if(state!==previousState) {
    if (["host","request","unavailable"].includes(event.type)) {
      const type=event.message?.type;
      const scope=event.scope || (type==="settings"?"clock":type==="calendar-settings"?"calendar":
        type?.endsWith("-state")?type.slice(0,-6):"all");
      refreshCatalog(scope);
      if (!componentSettings) catalogFeedback(scope,previousState,state);
    } else render();
  }
}
function render() {
  interactionMotion.capture();
  dockSummonShortcut.cancel();
  wallpaperScroll.capture(content);
  searchGrid?.dispose();
  searchGrid=null;
  if (state.view !== "applicationSettings") applicationSettings?.hide();
  stopWallpaperPreview();
  const previewItem=state.view==="wallpaperDetail" ? selectedWallpaper(state) : null;
  wallpaperPreviewIntent=previewItem && ["video","image"].includes(previewItem.kind)
    ? {selectionId:previewItem.id,wantsPlay:true,failed:false} : null;
  app.classList.toggle("fullscreen", state.fullscreen);
  titlebar.update(state.fullscreen);
  titlebar.setPage(state.view, state.view === "wallpaperLocal" ? state.wallpaperBrowse.local.query :
    state.view === "search" ? state.query : "");
  switch (state.view) {
    case "applicationSettings":
      if (applicationSettings) applicationSettings.show(applicationSettingsSection);
      else content.innerHTML = `<div class="management-layout"><p class="management-page-head">${t("正在打开应用设置…","Opening app settings…")}</p></div>`;
      break;
    case "desktopBeauty":
      content.innerHTML = catalog(state, false);
      break;
    case "widgets":
      content.innerHTML = catalog({...state,musicDesktop:musicDesktopState}, true);
      break;
    case "dynamicIsland":
      if (!componentSettings) { showComponentSettingsLoading(); break; }
      content.innerHTML = componentSettings.render(state.view,{...state,...islandTools.getState()},tab);
      break;
    case "musicDesktop":
      content.innerHTML = musicDesktopPage(musicDesktopState,tab);
      break;
    case "wallpaperLocal":
      renderWallpaperLibrary(content,state);
      break;
    case "search":
      content.innerHTML = search({...state,musicDesktop:musicDesktopState});
      searchGrid=mountSearchGrid(content,state);
      break;
    case "wallpaperDetail":
      content.innerHTML = wallpaperDetail(state);
      updateWallpaperDetailLayout(content);
      break;
    default: {
      if (componentViews.has(state.view) && !componentSettings) {
        showComponentSettingsLoading();
        break;
      }
      const page=componentSettings?.render(state.view,state,tab);
      if(page!==undefined){content.innerHTML=page;break;}
      const item = [...modules, ...widgets].find(item => item.title === unavailableTitle);
      content.innerHTML = unavailablePage(item ? localizedItem(item).title
        : unavailableTitle === "此功能" ? t("此功能","This feature") : unavailableTitle);
    }
  }
  wallpaperScroll.restore(content,state,searchGrid);
  componentSettings?.syncScopes(['dock','dynamicIsland',...(state.view==='weather'?['weather']:[])],state);
  glass.sync();
  unmountChoice.refresh();
  revealActiveSettingsTab();
  syncDropZone();
  updateVisibility();
}
function revealActiveSettingsTab() {
  const links=content.querySelector('.settings--sidebar .settings-side-nav__links');
  const active=links?.querySelector('[role="tab"][aria-selected="true"]');
  if(!links||!active||links.clientWidth<=0)return;
  const linkRect=links.getBoundingClientRect(),tabRect=active.getBoundingClientRect();
  if(tabRect.left<linkRect.left)links.scrollLeft-=linkRect.left-tabRect.left+8;
  else if(tabRect.right>linkRect.right)links.scrollLeft+=tabRect.right-linkRect.right+8;
}
function syncDropZone() {
  const next=state.view==="wallpaperLocal"?"local":"none";
  if (next === activeDropZone) return;
  const action=next==="local"?"dropzone-local":"dropzone-none";
  if (bridge.send("window",action)) activeDropZone=next;
}
function updateClock() {
  editors?.updateClockPreview(
    content.querySelector(".clock-preview"),
    state.clock.style,
    new Date(),
    state.clock,
  );
}
// Timers exist only while their surface is visible; no polling while minimized.
const clockTimer = createClockPreviewTimer(updateClock);
function preloadWallpaperAssets() {
  wallpaperPreloader.warm(wallpaperPreloadTargets(state));
}
function updateVisibility() {
  islandTools?.setVisible(state.view==='dynamicIsland'&&tab==='tools'&&state.visible&&!document.hidden);
  const visible = document.visibilityState === "visible" && state.visible;
  unmountWallpaperImages.setVisible(visible);
  wallpaperPreloader.setVisible(visible);
  const previewItem=selectedWallpaper(state);
  const canPreview=visible && state.view==="wallpaperDetail" && ["video","image"].includes(previewItem?.kind) &&
    !previewItem.missing && state.wallpaperStatus!=="unavailable";
  clockTimer.update({
    nativeVisible: state.visible,
    documentVisible: document.visibilityState === "visible",
    view: state.view,
    tab,
    previewOpen: !!content.querySelector(".clock-preview-disclosure")?.open,
  });
  app.classList.toggle("suspended", !visible);
  wallpaperPreview.update({
    nativeVisible:state.visible,documentVisible:document.visibilityState==="visible",
    view:state.view,id:previewItem && !previewItem.missing ? previewItem.id : "",
  });
  if (wallpaperPreviewLease && (!canPreview ||
    previewItem?.id!==wallpaperPreviewLease.selectionId)) stopWallpaperPreview();
  if (canPreview && wallpaperPreviewIntent?.wantsPlay && !wallpaperPreviewIntent.failed &&
    wallpaperPreviewIntent.selectionId===previewItem.id && !wallpaperPreviewLease) beginWallpaperPreview(previewItem);
  if (visible) preloadWallpaperAssets();
}
function releaseHiddenPageResources() {
  // Hidden manager pages do not need decoded cover images. Browser disk cache
  // keeps the next restore fast while releasing the JS-owned Image references.
  wallpaperPreloader.setVisible(false);
}
function stopWallpaperPreview() {
  const leased=wallpaperPreviewLease!==null;
  wallpaperPreviewLease=null;
  wallpaperPreview.stop();
  if (leased) bridge.wallpaper("endPreview");
}
function failWallpaperPreview(text) {
  if (wallpaperPreviewIntent) wallpaperPreviewIntent.failed=true;
  stopWallpaperPreview();
  showNotice(text);
}
function beginWallpaperPreview(item) {
  wallpaperPreviewLease={selectionId:item.id,revision:state.wallpaper.revision,mediaUrl:""};
  if (!bridge.wallpaper("preview",{id:item.libraryItem?.id || item.id}))
    failWallpaperPreview(t("宿主未连接，无法播放预览","Host disconnected. Preview playback is unavailable."));
}
function wallpaperPreviewSurface() {
  return {
    nativeVisible:state.visible,
    documentVisible:document.visibilityState==="visible",
    view:state.view,
    id:selectedWallpaper(state)?.id || "",
  };
}
function continueWallpaperPreview() {
  const lease=wallpaperPreviewLease;
  if (!lease || state.wallpaper.revision<=lease.revision) return;
  const item=selectedWallpaper(state);
  if (!item || item.missing) {stopWallpaperPreview();return;}
  if (lease.mediaUrl) {
    if (item.url && item.url!==lease.mediaUrl) {
      stopWallpaperPreview();
      beginWallpaperPreview(item);
    }
    return;
  }
  if (state.wallpaper.error) {
    failWallpaperPreview(wallpaperNotice(state) || t("壁纸预览暂时不可用，请重试","Wallpaper preview is temporarily unavailable. Please try again."));
    return;
  }
  if (!item.url) return;
  lease.mediaUrl=item.url;
  void wallpaperPreview.play(item,wallpaperPreviewSurface(),{reportError:false}).then(playing=>{
    if (!playing && wallpaperPreviewLease===lease)
      failWallpaperPreview(t("预览播放失败，请检查媒体文件","Preview playback failed. Check the media file."));
  });
}
function requestWallpaper(action,fields={}) {
  if (state.wallpaperStatus==="saving" && action!=="stopAll") return false;
  if (bridge.wallpaper(action,fields)) {
    dispatch({type:"request",scope:"wallpaper",key:action});
    return true;
  }
  dispatch({type:"unavailable",scope:"wallpaper"});
  return false;
}
function setWallpaperPanel(panel,{restoreFocus=false}={}) {
  const previous=state.wallpaperPanel;
  dispatch({type:"wallpaper-panel",panel});
  if (panel) {
    const overlay=content.querySelector(`[data-wallpaper-overlay="${panel}"]`);
    (panel==="targets" ? overlay?.querySelector("button:not(:disabled)") : overlay)?.focus({preventScroll:true});
  } else if (restoreFocus && previous) {
    content.querySelector(`[data-wallpaper-panel="${previous}"]`)?.focus({preventScroll:true});
  }
}
function closeWallpaperSelectMenus() {
  content.querySelectorAll(".wallpaper-select-menu:not([hidden])").forEach(menu => {
    menu.hidden = true;
    menu.closest(".wallpaper-select")?.querySelector(".wallpaper-select-trigger")?.setAttribute("aria-expanded","false");
  });
}
function wallpaperAction(button) {
  const action=button.dataset.wallpaperAction;
  if (action==="preview") {
    if (wallpaperPreview.playing || wallpaperPreviewLease) {
      if (wallpaperPreviewIntent) wallpaperPreviewIntent.wantsPlay=false;
      stopWallpaperPreview();
    }
    else {
      const item=selectedWallpaper(state);
      if (!item) return;
      wallpaperPreviewIntent={selectionId:item.id,wantsPlay:true,failed:false};
      updateVisibility();
    }
  } else if (action==="remove") {
    if (wallpaperPreviewIntent) wallpaperPreviewIntent.wantsPlay=false;
    stopWallpaperPreview();
    wallpaperPendingRemove={id:button.dataset.wallpaperId,revision:state.wallpaper.revision,
      selection:{...state.wallpaperSelection}};
    if (!requestWallpaper("remove",{id:button.dataset.wallpaperId})) wallpaperPendingRemove=null;
  } else if (action==="apply" || action==="applyAll") {
    state=reduce(state,{type:"wallpaper-apply-target",target:action==="applyAll"?"all":"display"});
    if (action==="apply") state=reduce(state,{type:"wallpaper-display",display:button.dataset.wallpaperDisplay});
    setWallpaperPanel(null,{restoreFocus:true});
    requestWallpaper(action,{id:button.dataset.wallpaperId,
      ...(action==="apply"?{display:state.wallpaperDisplay}:{})});
  }
  else if (["pause","resume","stop"].includes(action)) {
    setWallpaperPanel(null,{restoreFocus:true});
    requestWallpaper(action,{display:button.dataset.wallpaperDisplay || state.wallpaperDisplay});
  }
  else if (action==="pauseFullscreen") requestWallpaper(action,{value:!state.wallpaper.pauseFullscreen});
  else if (["import","stopAll"].includes(action)) requestWallpaper(action);
}
function request(scope, key, ...values) {
  if ((scope === 'clock' ? state.status : state[`${scope}Status`]) === 'saving') return;
  if (['taskbar','dock','dynamicIsland'].includes(scope) && state[`${scope}Status`]==='loading') return;
  if (bridge.send(scope, key, ...values))
    dispatch({ type: "request", scope, key, value:values[0] });
  else dispatch({ type: "unavailable", scope });
}
content.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || button.disabled || button.getAttribute('aria-disabled')==='true') return;
  notices.dismiss();
  if (button.dataset.wallpaperSelectTrigger) {
    const selectRoot=button.closest("[data-wallpaper-select]");
    const menu=selectRoot?.querySelector(".wallpaper-select-menu");
    const open=!!menu && !menu.hidden;
    closeWallpaperSelectMenus();
    if (menu) {
      menu.hidden=open;
      button.setAttribute("aria-expanded",String(!open));
    }
  } else if (button.dataset.wallpaperOption) {
    const selectRoot=button.closest("[data-wallpaper-select]");
    const select=selectRoot?.querySelector(".wallpaper-select-native");
    if (select && !select.disabled) {
      select.value=button.dataset.value;
      select.dispatchEvent(new Event("change",{bubbles:true}));
    }
    closeWallpaperSelectMenus();
  } else if (button.dataset.wallpaperPanel) {
    setWallpaperPanel(state.wallpaperPanel===button.dataset.wallpaperPanel?null:button.dataset.wallpaperPanel,
      {restoreFocus:true});
  } else if (button.dataset.wallpaperAction) {
    wallpaperAction(button);
  } else if (button.dataset.wallpaperPage !== undefined) {
    dispatch({type:"wallpaper-page",page:Number(button.dataset.wallpaperPage)});
  } else if (button.dataset.wallpaperId && button.dataset.wallpaperSource) {
    state=reduce(state,{type:"wallpaper-select",source:button.dataset.wallpaperSource,id:button.dataset.wallpaperId});
    dispatch({type:"navigate",view:"wallpaperDetail"});
  } else if (button.dataset.view === "applicationSettings") {
    showApplicationSettings();
  } else if (button.dataset.view) {
    tab = button.dataset.view === "todayTodo" ? "todo" : button.dataset.view === "dock" ? "dock" : "settings";
    dispatch({ type: "navigate", view: button.dataset.view });
  } else if (button.dataset.action === "back") {
    tab = "settings";
    dispatch({ type: "back" });
  } else if (button.dataset.open || button.dataset.settingsEntry) {
    const id = button.dataset.open || button.dataset.settingsEntry;
    if(id==="music")openMusicDesktopSettings();
    else if(id==="applicationSettings")showApplicationSettings();
    else if(id==="search")dispatch({type:"navigate",view:"search"});
    else if (["widgets", "clock", "calendar", "performance", "pomodoro", "countdown", "moments", "spectrum", "almanac", "todayTodo", "weather","organizer","icons","taskbar","dock","dynamicIsland"].includes(id)) {
      if(id==="dynamicIsland")tab="home";
      else if(id==="todayTodo")tab="todo";
      else if(id==="dock")tab="dock";
      else tab="settings";
      dispatch({ type: "navigate", view: id });
    }
    else {
      unavailableTitle =
        [...modules, ...widgets].find((i) => i.id === id)?.title || "此功能";
      dispatch({ type: "navigate", view: "unavailable" });
    }
  } else if(button.dataset.islandStyleWidget){
    if(islandStyleWidgets.includes(button.dataset.islandStyleWidget)){
      state={...state,islandStyleWidget:button.dataset.islandStyleWidget};editors?.syncIslandControls(content,state);
    }
  } else if(button.dataset.islandClockStyle){
    const style=button.dataset.islandClockStyle;
    if(['simple','progress','digital','date','flip','pixel'].includes(style)&&style!==(state.dynamicIsland.clockStyle??'simple'))request('dynamicIsland','clockStyle',style);
  } else if(button.dataset.islandCalendarStyle){
    const style=button.dataset.islandCalendarStyle;
    if(['default','chinese-almanac'].includes(style)&&style!==(state.dynamicIsland.calendarStyle??'default'))request('dynamicIsland','calendarStyle',style);
  } else if(button.dataset.islandCountdownStyle){
    const style=button.dataset.islandCountdownStyle;
    if(['standard','violet'].includes(style)&&style!==(state.dynamicIsland.countdownStyle??'standard'))request('dynamicIsland','countdownStyle',style);
  } else if (button.dataset.islandPreference) {
    const key=button.dataset.islandPreference;
    if(['material','size','animationSpeed','bounce'].includes(key)&&state.dynamicIsland[key]!==button.dataset.value)request('dynamicIsland',key,button.dataset.value);
  } else if (button.dataset.islandScreen!==undefined) {
    const screen=Number(button.dataset.islandScreen);
    if(Number.isInteger(screen)&&screen>=0&&screen<=64&&screen!==state.dynamicIsland.screen)request('dynamicIsland','screen',screen);
  } else if (button.dataset.islandExpansion) {
    const mode=button.dataset.islandExpansion;
    if(['click','hover'].includes(mode)&&state.dynamicIsland.hover!==(mode==='hover'))request('dynamicIsland','hover',mode==='hover');
  } else if (button.matches('button[data-island-shape]')) {
    if(button.dataset.islandShape!==state.dynamicIsland.shape)request('dynamicIsland','shape',button.dataset.islandShape);
  } else if (button.dataset.dockScreen!==undefined) {
    const screen=Number(button.dataset.dockScreen);
    if(Number.isInteger(screen)&&screen>=0&&screen<=state.dock.screenCount&&screen!==state.dock.screen)request('dock','screen',screen);
  } else if (button.dataset.dockRunningPreview!==undefined) {
    const preview=button.dataset.dockRunningPreview==='true';
    if(state.dock.showRunning&&preview!==state.dock.runningPreview)request('dock','runningPreview',preview);
  } else if (button.dataset.dockSummonMode) {
    const mode=button.dataset.dockSummonMode;
    if(state.dock.summonEnabled&&mode!==state.dock.summonMode)request('dock','summonMode',mode);
  } else if (button.dataset.dockMaterial) {
    if(button.dataset.dockMaterial!==state.dock.material)request('dock','material',button.dataset.dockMaterial);
  } else if (button.dataset.dockPosition) {
    if(button.dataset.dockPosition!==state.dock.positionMode)request('dock','positionMode',button.dataset.dockPosition);
  } else if (componentCommands.action(button.dataset.action)) return;
  else if (button.dataset.action === "music-toggle" || button.dataset.musicAction === "desktop-enabled")
    musicDesktopController.setEnabled(!musicDesktopState.enabled);
  else if (button.dataset.tab) {
    tab = button.dataset.tab;
    render();
    if(state.view==='dynamicIsland'&&tab==='notifications')sendIslandNotificationCommand({version:1,scope:'island-notifications',action:'snapshot'});
  }
});
content.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !isWindowDragTarget(event.target)) return;
  if (bridge.send("window", "drag")) event.preventDefault();
}, true);
document.addEventListener("click",event=>{
  if (!event.target.closest("[data-wallpaper-select]")) closeWallpaperSelectMenus();
});
document.addEventListener("click",event=>{
  const panel=state.wallpaperPanel;
  if (!panel || state.view!=="wallpaperDetail" ||
    event.target.closest("[data-wallpaper-panel], [data-wallpaper-overlay]")) return;
  setWallpaperPanel(null,{restoreFocus:true});
});
document.addEventListener("keydown",event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k") {
    event.preventDefault();
    if (state.view !== "search") dispatch({type:"navigate",view:"search"});
    titlebar.focusSearch();
    return;
  }
  if (state.view!=="wallpaperDetail" || !state.wallpaperPanel) return;
  if (event.key==="Escape") {
    event.preventDefault();
    setWallpaperPanel(null,{restoreFocus:true});
  } else if (state.wallpaperPanel==="targets" && ["ArrowDown","ArrowUp","Home","End"].includes(event.key)) {
    const buttons=[...content.querySelectorAll("#wallpaper-target-menu button:not(:disabled)")];
    if (!buttons.length) return;
    event.preventDefault();
    const current=buttons.indexOf(document.activeElement);
    const index=event.key==="Home"?0:event.key==="End"?buttons.length-1:
      (current+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length;
    buttons[index].focus();
  }
});
content.addEventListener("input", (event) => {
  if(event.target.matches('[data-island-hover-delay]')){
    if(event.target.disabled||event.target.getAttribute('aria-disabled')==='true')editors?.syncIslandControls(content,state);
    else editors?.previewIslandHoverDelay(event.target,event.target.valueAsNumber);
    return;
  }
  if(componentCommands.input(event.target))return;
});
content.addEventListener("change", (event) => {
  if(event.target.id==='dock-edge'){
    const edge=event.target.value;
    if(event.target.disabled||!['top','bottom','left','right'].includes(edge)){syncDockControls(content,state);return;}
    if(edge!==(state.dock.edge??'bottom'))request('dock','edge',edge);
    return;
  }
  if(event.target.matches('[data-island-hover-delay]')){
    const slider=event.target,value=slider.valueAsNumber;
    if(slider.disabled||slider.getAttribute('aria-disabled')==='true'||!validIslandHoverDelay(value)){editors?.syncIslandControls(content,state);return;}
    if(value!==(state.dynamicIsland.hoverDelayMs??300)){
      slider.dataset.submitted=String(value);request('dynamicIsland','hoverDelayMs',value);
    }
    return;
  }
  if(componentCommands.change(event.target))return;
  if (event.target.id === "wallpaper-kind") {
    dispatch({type:"wallpaper-filter",kind:event.target.value});
  }
  if (event.target.id==="wallpaper-page-jump") {
    const value=event.target.valueAsNumber;
    if (Number.isInteger(value)) dispatch({type:"wallpaper-page",page:Math.min(Number(event.target.max),Math.max(1,value))});
  }
});
content.addEventListener("error",event=>{
  if (event.target.matches?.(".wallpaper-preview-video")) {
    if (wallpaperPreviewLease?.mediaUrl && event.target.currentSrc===wallpaperPreviewLease.mediaUrl)
      failWallpaperPreview(t("预览播放失败，请检查媒体文件","Preview playback failed. Check the media file."));
  }
},true);
// Native <details> toggle events do not bubble; capture also covers new pages.
content.addEventListener(
  "toggle",
  (event) => {
    if (event.target.matches(".clock-preview-disclosure")) updateVisibility();
  },
  true,
);
document.addEventListener("visibilitychange", updateVisibility);
const unsubscribe = bridge.subscribe((message) => {
  if (!catalogBatch) interactionMotion.capture();
  if(message.type==='island-tools-state') {
    if (islandTools) islandTools.receive(message);
    else if (message.revision>=(pendingToolsState?.revision??-1)) pendingToolsState=message;
    return;
  }
  if(message.type==='glass-settings-state'){glass.receive(message);return;}
  if(message.type==='todo-board-state'){if(todoBoards)todoBoards.receive(message);else pendingTodoState=message;return;}
  diagnostics?.receive(message);
  if (!applicationSettings && message.type==="app-settings-state") {
    if (message.revision<=(busySnapshot?.revision??settingsSnapshot?.revision??-1)) return;
    if (message.busy) busySnapshot=message;
    else {
      busySnapshot=null;
      settingsSnapshot=message;
      applyLanguage(message.language);
    }
    return;
  }
  if (applicationSettings?.handleMessage(message)) return;
  if (message.type === "navigate") {
    if (message.page === "applicationSettings") {
      showApplicationSettings(message.section);
      return;
    }
    ++settingsVisit;
    if(message.page==="musicDesktop") {
      openMusicDesktopSettings();
      return;
    }
    const isIsland=message.page==='dynamicIsland';
    const showIslandNotifications=isIsland&&message.section==='notifications';
    const showIslandStyle=isIsland&&message.section&&!showIslandNotifications;
    tab = isIsland ? (showIslandNotifications ? 'notifications' : 'home') : message.page==="todayTodo" ? "todo" : message.page==="dock" ? "dock" : "settings";
    if(showIslandStyle)state={...state,islandStyleWidget:message.section};
    if (state.view !== message.page) {
      state = {...state, view:message.page, history:["icons","taskbar","dock","dynamicIsland"].includes(message.page)?["desktopBeauty"]:["desktopBeauty","widgets"]};
    }
    render();
    if(showIslandNotifications)sendIslandNotificationCommand({version:1,scope:'island-notifications',action:'snapshot'});
    if(showIslandStyle) {
      const reveal=()=>{
        if(!disposed && state.view==="dynamicIsland" && state.islandStyleWidget===message.section)
          content.querySelector('[data-island-styles]')?.scrollIntoView({block:'nearest'});
      };
      if(pendingComponentRender)pendingComponentRender.then(reveal);
      else reveal();
    }
  } else if (message.type === "visibility") {
    state = reduce(state, { type: "host", message });
    updateVisibility();
    if (!message.visible && state.visible === false &&
      state.visibilityGeneration === message.generation)
      visibilityCleanup.acknowledge(message.generation);
  } else dispatch({ type: "host", message });
},withHostBatch);
window.addEventListener("beforeunload", () => {
  ++languageRequest;
  disposed=true;
  islandTools?.dispose();glass.dispose();
  clearTimeout(islandNotificationTimeout);unmountIslandNotifications?.();
  interactionMotion.dispose();
  searchGrid?.dispose();
  wallpaperPreloader.dispose();
  unmountExpandedWidgets();
  todoBoards?.dispose();
  notices.dispose();
  wallpaperPreviewIntent=null;
  unmountWallpaperImages();
  unmountWallpaperDrop();
  musicDesktopController.dispose();
  unmountSelect();
  unmountOrganizerTitleEditor();
  unmountChoice();
  unmountRanges();
  clockTimer.dispose();
  stopWallpaperPreview();
  applicationSettings?.dispose();
  titlebar.dispose();
  unsubscribe();
});
render();
initialized = true;
prepareInitialView(content).then(() => {
  if (!bridge.send("ready")) dispatch({ type: "unavailable", scope:"all" });
  else {
    bridge.applicationSettings("snapshot", {});
  }
}).catch(() => {
  // Keep the native startup deadline active; its visible error path handles
  // missing local assets instead of declaring an incomplete first page ready.
  showNotice(t("界面资源加载失败，请检查安装包内的界面资源。","Could not load the interface resources. Check the UI resources in the installation package."));
});
