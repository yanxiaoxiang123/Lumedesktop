import { createBridge } from "./bridge.js";
import { escapeHTML as h } from "./dom.js";
import { prepareInitialView, ensurePageStyles } from "./startup.js";
import {createPageAssets} from "./page-assets.js";
import {mountInteractionMotion} from './interaction-motion.js';
import {
  initialState,
  reduce,
  createClockPreviewTimer,
  createVisibilityCleanup,
} from "./state.js";
import { mountTitlebar } from "./titlebar.js";
import { catalog, syncMusicDesktopControls, syncManagementRows, unavailablePage } from "./catalog-pages.js";
import {islandStatus,validIslandHoverDelay,islandStyleWidgets} from './island-protocol.js';
import {createComponentSettingsCommands} from './component-settings-commands.js';
import {createMusicDesktop} from './music-desktop-controller.js';
import { modules, widgets, localizedItem } from "./catalog.js";
import { isWindowDragTarget } from "./window-interaction.js";
import { createNoticeController } from "./notice.js";
import { getLanguage, setLanguage, languageReady, prepareLanguage, t } from "./localization.js";
import {DIAGNOSTICS_ENABLED} from "./management.js";
import {createApplicationSettingsStore} from './application-settings-state.js';
import {createApplicationSettingsRequester} from './application-settings-sync.js';
import {createPageRouter,retryableImport} from './page-router.js';
import {createWallpaperLibrarySync} from './wallpaper-library-sync.js';
import {releaseWallpaperSearchIndexes} from './wallpapers.js';
const bridge = createBridge();
const settingsStore=createApplicationSettingsStore();
const settingsRequester=createApplicationSettingsRequester({bridge,store:settingsStore});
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
  catalogReturn = null,
  initialized = false;
const content = document.querySelector("#content"),
  app = document.querySelector("#app"),
  notice = document.querySelector("#notice");
const pageAssets=createPageAssets();
const componentViews = new Set(["clock","calendar","performance","spectrum","todayTodo","almanac",
  "pomodoro","countdown","moments","weather","organizer","icons","taskbar","dock","dynamicIsland"]);
let componentSettings = null, componentSettingsLoading = null;
let editors, todoBoards, islandTools, unmountIslandNotifications, pendingTodoState, pendingToolsState;
let disposed=false;
const interactionMotion=mountInteractionMotion(app);
const notices = createNoticeController(notice);
const router=createPageRouter(content,{back:()=>dispatch({type:"back"})});
let wallpaperIndexReleaseTimer=null;
function scheduleWallpaperIndexRelease() {
  if(wallpaperIndexReleaseTimer!==null){clearTimeout(wallpaperIndexReleaseTimer);wallpaperIndexReleaseTimer=null;}
  if(['wallpaperLocal','search'].includes(state.view))return;
  wallpaperIndexReleaseTimer=setTimeout(()=>{
    wallpaperIndexReleaseTimer=null;
    if(!['wallpaperLocal','search'].includes(state.view))releaseWallpaperSearchIndexes();
  },60000);
}
let searchGrid,wallpaperActions;
const librarySync=createWallpaperLibrarySync({bridge,getState:()=>state,setState:next=>{state=next;},render,
  onTimeout:()=>syncWallpaperControls(content,state,wallpaperActions?.playing),isDisposed:()=>disposed});
function mountWallpaperActions(){
  wallpaperActions??=pageAssets.actions.createWallpaperActions({
    content,bridge,dispatch,getState:()=>state,isDisposed:()=>disposed,showNotice,dismissNotice:()=>notices.dismiss(),
    select:(id,source)=>{state=reduce(state,{type:'wallpaper-select',id,source});},
    checkSnapshot:()=>state.wallpaperLibraryStatus==='loading'||librarySync.begin(6000),
    reload:()=>{librarySync.begin();render();},focusSearch:()=>titlebar.focusSearch(),updateVisibility,
    layout:()=>pageAssets.module?.updateWallpaperDetailLayout(content),
    updateWallpaperPreviewButton:(...args)=>pageAssets.updateWallpaperPreviewButton(...args),
    syncWallpaperControls:(...args)=>pageAssets.syncWallpaperControls(...args),
  });
}
const visibilityCleanup=createVisibilityCleanup(
  releaseHiddenPageResources,
  generation=>bridge.lifecycle("cleanup",generation),
);
const chosenMaterial=component=>component==='music'?musicDesktopState.material||'liquid-glass':state[component]?.material;
let glassImpl=null,pendingGlassState=null;
const glass={
  sync(){glassImpl?.sync();},
  reset(component){return glassImpl?.reset(component)??false;},
  receive(message){if(glassImpl)glassImpl.receive(message);else pendingGlassState=message;},
  dispose(){glassImpl?.dispose();glassImpl=null;},
};
const componentCommands=createComponentSettingsCommands({getState:()=>state,request,
  send:(...command)=>bridge.send(...command),showNotice,resetGlass:component=>glass.reset(component)});
let musicDesktopModule=null,musicDesktopModuleLoading=null;
const musicDesktopController=createMusicDesktop({
  send:(action,fields)=>bridge.musicDesktop(action,fields),
  onChange:value=>{
    musicDesktopState=value;
    syncMusicDesktopControls(content,value);
    musicDesktopModule?.syncMusicDesktopSettings(content,value);
    glass.sync();
  },
  onError:()=>showNotice(t('桌面音乐组件操作失败，请重试','Could not update the desktop music widget.')),
});
let unmountSelect=()=>{},unmountChoice=Object.assign(()=>{},{refresh(){}}),unmountRanges=()=>{};
let settingsControlsLoaded=false,settingsControlsLoading=null;
function ensureSettingsControls(){
  if(settingsControlsLoaded)return Promise.resolve();
  if(!settingsControlsLoading){
    settingsControlsLoading=Promise.all([
      import('./settings-frame.js'),import('./settings-choice.js'),import('./settings-range.js'),
    ]).then(([frame,choice,range])=>{
      if(disposed)return;
      unmountSelect=frame.mountSettingsSelect(content,(id,value)=>id==='music-desktop-material'
        ? musicDesktopController.setMaterial(value) : componentCommands.select(id,value));
      unmountChoice=choice.mountSettingsChoice(content);
      unmountRanges=range.mountSettingsRanges(content,(scope,key,value)=>request(scope,...key.split('.'),value));
      settingsControlsLoaded=true;
    }).catch(error=>{settingsControlsLoading=null;throw error;});
  }
  return settingsControlsLoading;
}
let componentRuntimeReady=false,componentRuntimeLoading=null;
let dockSummonShortcut=null,componentDockModule=null;
let unmountOrganizerTitleEditor=()=>{},unmountExpandedWidgets=()=>{};
function ensureComponentRuntime(){
  if(componentRuntimeReady)return Promise.resolve();
  if(!componentRuntimeLoading){
    componentRuntimeLoading=Promise.all([
      ensureSettingsControls(),
      import('./dock.js'),import('./organizer.js'),import('./expanded-widgets.js'),import('./glass-settings.js'),
      ensurePageStyles(document,'components'),ensurePageStyles(document,'settings-frame'),
    ]).then(([,dock,organizer,expanded,glassModule])=>{
      if(disposed)return;
      componentDockModule=dock;
      if(!glassImpl)glassImpl=glassModule.mountGlassSettings(content,{
        send:(action,fields)=>bridge.glassSettings(action,fields),
        isLiquid:component=>chosenMaterial(component)==='liquid-glass',
        isFrosted:component=>chosenMaterial(component)==='frosted-glass',
        isAcrylic:component=>chosenMaterial(component)==='acrylic',
      });
      if(pendingGlassState){glassImpl.receive(pendingGlassState);pendingGlassState=null;}
      if(!dockSummonShortcut)dockSummonShortcut=dock.mountDockSummonShortcut(content,{
        getState:()=>state,onShortcut:code=>request('dock','summonShortcut',code),
        onCaptureChange:active=>bridge.send('dock','summonCapture',active),
      });
      unmountOrganizerTitleEditor=organizer.mountOrganizerTitleEditor(content,{getState:()=>state,
        save:(collectionId,title)=>request('organizer','rename',collectionId,title)});
      unmountExpandedWidgets=expanded.mountExpandedWidgetPicker(content,{getState:()=>state,
        onChange:code=>request('dynamicIsland','expandedLayout',code)});
      componentRuntimeReady=true;
    }).catch(error=>{componentRuntimeLoading=null;throw error;});
  }
  return componentRuntimeLoading;
}
function ensureMusicDesktopModule(){
  if(musicDesktopModule)return Promise.resolve(musicDesktopModule);
  if(!musicDesktopModuleLoading){
    musicDesktopModuleLoading=Promise.all([
      loadMusic(),ensureComponentRuntime(),
    ]).then(([module])=>{
      if(disposed)return null;
      musicDesktopModule=module;
      return module;
    }).catch(error=>{musicDesktopModuleLoading=null;throw error;});
  }
  return musicDesktopModuleLoading;
}
function showMusicDesktopLoading(){
  const current=router.begin();
  content.innerHTML=`<div class="settings settings--sidebar"><div class="settings-card"><div class="settings-body"><p class="status">${t("正在打开桌面音乐设置…","Opening desktop music settings…")}</p></div></div></div>`;
  ensureMusicDesktopModule().then(module=>{
    if(current()&&module)render();
  }).catch(()=>{
    if(current())router.failed(t('桌面音乐设置','Desktop music settings'),render);
  });
}
function ensureComponentSettings() {
  if (componentSettings) return Promise.resolve(componentSettings);
  if (!componentSettingsLoading) {
    componentSettingsLoading = Promise.all([
      loadComponents(), ensureComponentRuntime(),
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
          if (scope === "dock" || scope === "all") dockSummonShortcut?.sync();
          if (scope === "all") syncWallpaperControls(content, nextState, wallpaperActions?.playing);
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
  const current=router.begin();
  pendingComponentRender=ensureComponentSettings().then(() => {
    if (current())render();
  }).catch(() => {
    if(current()){
      const entry=[...modules,...widgets].find(item=>item.id===state.view);
      router.failed(entry?localizedItem(entry).title:t('组件设置','Widget settings'),render);
    }
  }).finally(()=>{pendingComponentRender=null;});
}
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
      if (state.view !== "applicationSettings" || !applicationSettings) showApplicationSettings();
    },
    onNavigate(view) {
      if (state.view === view) return;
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
let languageRequest=0,languageFailure;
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
const loadApplication=retryableImport(()=>import('./application-settings.js'),n=>import(`./application-settings.js?retry=${n}`));
const loadMusic=retryableImport(()=>import('./music-desktop.js'),n=>import(`./music-desktop.js?retry=${n}`));
const loadComponents=retryableImport(()=>import('./component-settings.js'),n=>import(`./component-settings.js?retry=${n}`));
async function showApplicationSettings(section="general") {
  applicationSettingsSection=["general","performance","diagnostics","support","about"].includes(section)?section:"general";
  if(state.view!=='applicationSettings'){
    dispatch({type:'navigate',view:'applicationSettings'});
    return;
  }
  const visit=++settingsVisit;
  settingsRequester.ensure();
  if (!applicationSettings) {
    try {
      applicationSettingsLoading??=Promise.all([
        loadApplication(),ensurePageStyles(document,"application"),
        ensurePageStyles(document,"settings-frame"),ensureSettingsControls(),
      ]);
      const [{mountApplicationSettings}]=await applicationSettingsLoading;
      // Mounting replaces the page. Ignore an earlier load if the user has
      // already left or requested another section while styles were pending.
      if (disposed || visit!==settingsVisit) return;
      applicationSettings = mountApplicationSettings(content, {
        bridge,
        diagnostics,
        store: settingsStore,
        snapshotRequester: settingsRequester,
        getDiagnosticsContext: () => ({
          language: document.documentElement.lang || "zh-CN",
          view: state.view,
        }),
        onBack: () => dispatch({ type: "back" }),
        onLanguage: applyLanguage,
      });
      // The mounted controller now owns any in-flight language request and
      // reads the shared confirmed/busy revisions directly.
      ++languageRequest;
    } catch {
      applicationSettingsLoading=null;
      if (!disposed && visit===settingsVisit){
        router.failed(t('应用设置','App settings'),()=>showApplicationSettings(applicationSettingsSection));
      }
      return;
    }
  }
  applicationSettings.show(applicationSettingsSection);
}
function openMusicDesktopSettings() {
  tab='settings';
  if(state.view==='musicDesktop')render();
  else dispatch({type:'navigate',view:'musicDesktop'});
  ensureMusicDesktopModule().catch(()=>{});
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
  const current=()=>!disposed && state.view===next.view && state[key]===next[key] && state[scope]===next[scope];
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
  if (event.type==="wallpaper-filter" || event.type==="wallpaper-page") wallpaperActions?.scroll.reset();
  const previousState=state;
  const previousWallpaper=state.wallpaper;
  state = reduce(state, event);
  if(event.type==='request'&&event.scope==='wallpaper'&&event.key==='import'){
    state={...state,wallpaperImport:{files:event.files,library:previousWallpaper.library},wallpaperImportNotice:''};
  }
  if(event.type==='host'&&event.message.type==='wallpaper-state'&&state.wallpaperImport&&
     state.wallpaper.status==='idle'&&state.wallpaperStatus!=='saving'&&state.wallpaper.revision>previousWallpaper.revision){
    state={...state,wallpaperImportNotice:pageAssets.actions.wallpaperImportFeedback(state),wallpaperImport:null};
  }
  if (state.view!==previousState.view || event.type==="navigate") ++settingsVisit;
  if (!catalogBatch) glass.sync();
  wallpaperActions?.removalController.leavePending(previousState,state);
  if (typeof event.type==="string" && event.type.startsWith("wallpaper-remove")) {
    wallpaperActions?.removalController.reconcile(state);
    return;
  }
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
  if (event.type==='host' && event.message.type==='wallpaper-state') {
    if(state.wallpaperLibraryStatus==='stale' && ['search','wallpaperLocal','wallpaperDetail'].includes(state.view))librarySync.begin();
    else if(['error','loaded'].includes(state.wallpaperLibraryStatus))librarySync.clear();
    if(pageAssets.actions && previousWallpaper.library!==state.wallpaper.library && state.wallpaperBrowse.local.page>1){
      const {page}=pageAssets.actions.wallpaperCollection(state);
      if(page!==state.wallpaperBrowse.local.page){
        state={...state,wallpaperBrowse:{local:{...state.wallpaperBrowse.local,page}}};
        wallpaperActions?.scroll.previousPage(page);
      }
    }
  }
  if (event.type==="host" && event.message.type==="wallpaper-state" && state.wallpaperRemoval?.status==="removed") {
    const removal=state.wallpaperRemoval;
    wallpaperActions?.removalController.clearTimer();
    wallpaperActions?.removalController.close();
    state=reduce(state,{type:"wallpaper-remove-clear"});
    const selection=removal.selection;
    if (state.view==="wallpaperDetail" && state.wallpaperSelection?.id===selection?.id &&
      state.wallpaperSelection?.source===selection?.source) {
      state=reduce(state,{type:"back"});
      render();
    } else if (state.view==="search") render();
    else { syncWallpaperControls(content,state,wallpaperActions?.playing); updateVisibility(); }
    if(['wallpaperLocal','search'].includes(state.view))showNotice(t("壁纸已从我的壁纸移除","Wallpaper removed from My wallpapers."),{autoDismiss:true});
    return;
  }
  if ((event.type==="host" && event.message.type==="wallpaper-state") ||
    (["request","unavailable"].includes(event.type) && event.scope==="wallpaper") ||
    ["wallpaper-display","wallpaper-panel","wallpaper-apply-target"].includes(event.type)) {
    if (state.view==="dynamicIsland") editors?.syncIslandControls(content,state);
    if (state.view==='search' && (previousWallpaper.library!==state.wallpaper.library ||
        previousState.wallpaperLibraryStatus!==state.wallpaperLibraryStatus))render();
    else syncWallpaperControls(content,state,wallpaperActions?.playing);
    const feedback=pageAssets.actions?.wallpaperNotice(state);
    if(feedback && state.view==='search' && state.wallpaperLibraryStatus==='loaded' && previousWallpaper.error!==state.wallpaper.error)showNotice(feedback);
    updateVisibility();
    if (event.type==="host" && event.message.type==="wallpaper-state") wallpaperActions?.continueWallpaperPreview();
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
const syncWallpaperControls=(root,state,playing)=>pageAssets.syncWallpaperControls(root,state,playing);
function showWallpaperLoadingView(){
  const title=h(t("我的壁纸","My wallpapers"));
  const status=h(t("正在读取壁纸库…","Loading your wallpaper library…"));
  content.innerHTML=`<div class="ExperienceRoot wallpaper-loading" aria-busy="true"><div class="MarketShell">
    <section class="WallpaperLibraryLayout"><header class="management-page-head banner-large">
    <div class="management-page-head__copy"><h1>${title}</h1></div></header>
    <div class="wallpaper-grid"><div class="empty" role="status">${status}</div></div>
    </section></div></div>`;
}
async function render() {
  const current=router.begin();
  const view=state.view;
  if(initialized && ['wallpaperLocal','search','wallpaperDetail'].includes(view) &&
     (!pageAssets.stylesReady || !pageAssets.actions || (view!=='search'&&!pageAssets.module))){
    wallpaperActions?.scroll.capture(content);
    wallpaperActions?.scroll.detach();
    searchGrid?.dispose();searchGrid=null;
    applicationSettings?.hide();
    wallpaperActions?.reset();
    titlebar.setPage(view,view==='wallpaperLocal'?state.wallpaperBrowse.local.query:state.query);
    const title=view==='search'?t('搜索结果','Search results'):view==='wallpaperDetail'?t('壁纸详情','Wallpaper details'):t('我的壁纸','My wallpapers');
    if(view==='wallpaperLocal')showWallpaperLoadingView();
    else content.innerHTML=`<div class="management-layout" aria-busy="true"><h1>${h(title)}</h1></div>`;
    syncDropZone();
    librarySync.ensure();
    try {await pageAssets.prepare(view);}
    catch {if(current())router.failed(title,render);return;}
    if(!current())return;
  }
  if(pageAssets.actions&&!wallpaperActions)mountWallpaperActions();
  interactionMotion.capture();
  dockSummonShortcut?.cancel();
  wallpaperActions?.scroll.capture(content);
  searchGrid?.dispose();
  searchGrid=null;
  if (state.view !== "applicationSettings") applicationSettings?.hide();
  wallpaperActions?.reset();
  app.classList.toggle("fullscreen", state.fullscreen);
  titlebar.update(state.fullscreen);
  titlebar.setPage(state.view, state.view === "wallpaperLocal" ? state.wallpaperBrowse.local.query :
    state.view === "search" ? state.query : "");
  librarySync.ensure();
  switch (state.view) {
    case "applicationSettings":
      if (applicationSettings) applicationSettings.show(applicationSettingsSection);
      else {
        content.innerHTML = `<div class="management-layout" aria-busy="true"><p class="management-page-head">${t("正在打开应用设置…","Opening app settings…")}</p></div>`;
        void showApplicationSettings(applicationSettingsSection);
      }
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
      if (!musicDesktopModule) { showMusicDesktopLoading(); break; }
      content.innerHTML = musicDesktopModule.musicDesktopPage(musicDesktopState,tab);
      break;
    case "wallpaperLocal":
      pageAssets.module.renderWallpaperLibrary(content,state);
      searchGrid=pageAssets.actions.mountSearchGrid(content,state);
      break;
    case "search":
      content.innerHTML = pageAssets.actions.search({...state,musicDesktop:musicDesktopState});
      searchGrid=pageAssets.actions.mountSearchGrid(content,state);
      break;
    case "wallpaperDetail":
      content.innerHTML = pageAssets.module.wallpaperDetail(state);
      pageAssets.module.updateWallpaperDetailLayout(content);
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
  wallpaperActions?.scroll.restore(content,state,searchGrid);
  scheduleWallpaperIndexRelease();
  if(catalogReturn) {
    if((state.view==='desktopBeauty'||state.view==='widgets')&&catalogReturn.view===state.view) {
      const row=[...content.querySelectorAll('[data-management-item]')].find(node=>node.dataset.managementItem===catalogReturn.id);
      if(row) {
        const target=row.querySelector('[data-settings-entry]')||row.querySelector('[data-open]');
        target?.focus({preventScroll:true});
        row.scrollIntoView?.({block:'nearest'});
      }
      catalogReturn=null;
    } else if((state.view==='desktopBeauty'||state.view==='widgets')&&catalogReturn.view!==state.view) {
      catalogReturn=null;
    }
  }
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
  const next=state.view==='wallpaperLocal'&&content.querySelector('[data-wallpaper-library]')?'local':'none';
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
function updateVisibility() {
  islandTools?.setVisible(state.view==='dynamicIsland'&&tab==='tools'&&state.visible&&!document.hidden);
  const visible = document.visibilityState === "visible" && state.visible;
  clockTimer.update({
    nativeVisible: state.visible,
    documentVisible: document.visibilityState === "visible",
    view: state.view,
    tab,
    previewOpen: !!content.querySelector(".clock-preview-disclosure")?.open,
  });
  app.classList.toggle("suspended", !visible);
  wallpaperActions?.update(visible);
}
function releaseHiddenPageResources() {
  // Hidden manager pages do not need decoded cover images. Browser disk cache
  // keeps the next restore fast while releasing the JS-owned Image references.
  wallpaperActions?.release();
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
  if (wallpaperActions?.click(button))return;
  if (button.dataset.view === "applicationSettings") {
    catalogReturn=null;
    showApplicationSettings();
  } else if (button.dataset.view) {
    catalogReturn=null;
    tab = button.dataset.view === "todayTodo" ? "todo" : button.dataset.view === "dock" ? "dock" : "settings";
    dispatch({ type: "navigate", view: button.dataset.view });
  } else if (button.dataset.action === "back") {
    tab = "settings";
    dispatch({ type: "back" });
  } else if (button.dataset.open || button.dataset.settingsEntry) {
    const id = button.dataset.open || button.dataset.settingsEntry;
    if(state.view==='desktopBeauty'||state.view==='widgets')catalogReturn={view:state.view,id};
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
document.addEventListener("keydown",event=>{
  if(event.isComposing||event.keyCode===229||state.wallpaperRemoval?.status==='confirming')return;
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k") {
    event.preventDefault();
    if (state.view !== "search") dispatch({type:"navigate",view:"search"});
    titlebar.focusSearch();
    return;
  }
  if(event.key==='Escape'&&!event.defaultPrevented&&!state.wallpaperPanel&&['wallpaperDetail','search'].includes(state.view)){
    event.preventDefault();dispatch({type:'back'});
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
    if(event.target.disabled||!['top','bottom','left','right'].includes(edge)){componentDockModule?.syncDockControls(content,state);return;}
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
    content.querySelector(".wallpaper-select-trigger")?.focus();
  }
  if (event.target.id==="wallpaper-page-jump") {
    const value=event.target.valueAsNumber;
    if (!Number.isInteger(value)) {event.target.value=event.target.defaultValue;return;}
    const page=Math.min(Number(event.target.max),Math.max(1,value));
    if(page!==state.wallpaperBrowse.local.page){
      dispatch({type:'wallpaper-page',page});
      const compact=content.querySelector('.wallpaper-page-compact');
      (compact?.offsetWidth?compact:content.querySelector('[aria-current=page]'))?.focus({preventScroll:true});
    }else event.target.value=String(page);
  }
});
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
    const result=settingsStore.receive(message);
    if(result.accepted && result.confirmed) applyLanguage(message.language);
    return;
  }
  if (applicationSettings?.handleMessage(message)) return;
  if (message.type === "navigate") {
    if(state.wallpaperRemoval?.status==='confirming')return;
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
  if(wallpaperIndexReleaseTimer!==null){clearTimeout(wallpaperIndexReleaseTimer);wallpaperIndexReleaseTimer=null;}
  settingsRequester.dispose();
  islandTools?.dispose();glass.dispose();
  clearTimeout(islandNotificationTimeout);unmountIslandNotifications?.();
  interactionMotion.dispose();
  searchGrid?.dispose();
  unmountExpandedWidgets();
  todoBoards?.dispose();
  notices.dispose();
  wallpaperActions?.dispose();librarySync.dispose();router.dispose();
  musicDesktopController.dispose();
  unmountSelect?.();
  unmountOrganizerTitleEditor?.();
  unmountChoice?.();
  unmountRanges?.();
  clockTimer.dispose();
  applicationSettings?.dispose();
  titlebar.dispose();
  unsubscribe();
});
render();
initialized = true;
prepareInitialView(content).then(() => {
  if (!bridge.send("ready")) dispatch({ type: "unavailable", scope:"all" });
}).catch(() => {
  // Keep the native startup deadline active; its visible error path handles
  // missing local assets instead of declaring an incomplete first page ready.
  showNotice(t("界面资源加载失败，请检查安装包内的界面资源。","Could not load the interface resources. Check the UI resources in the installation package."));
});
