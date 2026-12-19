import {initialIslandState,reduceIslandState,unavailableIslandState} from './island-state.js';
import {dockAnimationDurationDefault,dockReflectionDefaults,dockSummonModeDefault,dockSummonShortcutDefault} from './dock-protocol.js';
import {initialSystemFeatureState,reduceSystemFeatureState,unavailableSystemFeatureState} from './system-feature-state.js';
export {taskbarDisplayedPreferences} from './system-feature-state.js';

export const initialWallpaperRemoval = () => ({
  status:"idle",id:"",title:"",selection:null,requestedRevision:-1,
});
const wallpaperIdPattern = /^[A-Za-z0-9_.-]{1,96}$/;
const isRemovalError = error => {
  if (typeof error !== "string" || !error) return false;
  const code = error.split(":",1)[0];
  return ![
    "WALLPAPER_PLAYER_EXITED","WALLPAPER_RUNTIME_FAILED","WALLPAPER_DISPLAY_MISSING",
    "WALLPAPER_PLAYER_MISSING","WALLPAPER_MEDIA_CAPABILITY","WALLPAPER_NOT_PLAYING",
    "WALLPAPER_SYSTEM_EFFECTS_DISABLED","WALLPAPER_MEDIA_SERVER","WALLPAPER_CANCELLED",
  ].includes(code);
};
// Preserve item identity for unchanged entries and avoid a second O(n) map of
// the library for a one-item update. New records follow the host's order.
function applyWallpaperDelta(library,delta) {
  const removed=new Set(delta.remove);
  const changed=new Map(delta.upsert.map(item=>[item.id,{...item}]));
  const next=[];
  for(const item of library) {
    if(removed.has(item.id))continue;
    next.push(changed.get(item.id)??item);
    changed.delete(item.id);
  }
  for(const item of changed.values())next.push(item);
  return next;
}
const removalInFlight=removal=>['pending','checking','timeout'].includes(removal?.status);
export const initialState = () => ({
  view: "desktopBeauty",
  history: [],
  query: "",
  clock: { enabled: false, style: "welfare", material: "none" },
  calendar: { enabled:false,theme:"spacious",material:"frosted-glass",panelColor:"#2c2c2e",textColor:"#ffffff",highlightColor:"#0a84ff",locked:false,running:false },
  calendarStatus: "loading",
  calendarError: "",
  calendarLoadStatus: "loaded",
  reminderAvailable: null,
  calendarMaterialStatus: "inactive",
  performance: {enabled:false,running:false,locked:false,material:"frosted-glass",width:400,height:190,style:"1",color:"#ffffff"},
  pomodoro:{enabled:false,running:false,locked:false,material:"frosted-glass",width:400,height:190,style:"1",color:"#ffffff",
    focus:25,shortBreak:5,longBreak:15,rounds:4,autoStart:true,sound:true,phase:"focus",timing:false,round:1,completed:0,remaining:1500,instance:1,instances:1},
  pomodoroStatus:"loading",pomodoroError:"",pomodoroLoadStatus:"fresh",pomodoroMaterialStatus:"inactive",
  countdown:{enabled:false,running:false,locked:false,material:"frosted-glass",width:400,height:190,style:"1",color:"#ffffff",accent:"#ffffff",
    preset:"springFestival",title:"春节",date:0,yearly:false,mode:"down",days:0,set:false,instance:1,instances:1},
  countdownStatus:"loading",countdownError:"",countdownLoadStatus:"fresh",countdownMaterialStatus:"inactive",
  moments:{enabled:false,running:false,locked:false,material:"frosted-glass",width:400,height:190,style:"1",interval:8,shuffle:false,items:[],instance:1,instances:1},
  momentsStatus:"loading",momentsError:"",momentsLoadStatus:"fresh",momentsMaterialStatus:"inactive",
  performanceStatus:"loading",
  performanceError:"",
  performanceLoadStatus:"fresh",
  performanceMaterialStatus:"inactive",
  spectrum: {enabled:false,running:false,locked:false,width:880,height:120,style:"pulse",scale:100,
    pulse:{barWidth:9,barGap:1},blocks:{barWidth:4,barGap:1},waves:{barWidth:5,barGap:1}},
  spectrumStatus:"loading",
  spectrumError:"",
  spectrumLoadStatus:"fresh",
  resourceSnapshot:null,
  todayTodo:{enabled:false,running:false,locked:false,material:"frosted-glass",width:400,height:190,instance:1,instances:1},
  todayTodoStatus:"loading",todayTodoError:"",todayTodoLoadStatus:"fresh",todayTodoMaterialStatus:"inactive",
  almanac: {enabled:false,running:false,locked:false,material:"frosted-glass",width:400,height:190},
  almanacStatus:"loading",
  almanacError:"",
  almanacLoadStatus:"fresh",
  almanacMaterialStatus:"inactive",
  weather: {enabled:false,running:false,locked:false,material:"frosted-glass",city:"auto",style:"1",width:400,height:190},
  weatherStatus:"loading",
  weatherError:"",
  weatherLoadStatus:"fresh",
  weatherMaterialStatus:"inactive",
  weatherData:{loading:false,error:"",hasWeather:false,cacheWriteFailed:false,systemLocation:"unknown"},
  organizer:{enabled:false,running:false,locked:false,material:"frosted-glass",width:420,height:392,title:"桌面收纳",count:0,mode:"expanded",layout:"icons",iconScale:70,iconSpacing:8,showNames:true,
    instance:1,instances:1,collectNew:true,
    collections:[{id:"default",title:"桌面收纳",enabled:false,running:false,count:0}]},
  organizerStatus:"loading",
  organizerPending:null,
  organizerError:"",
  organizerLoadStatus:"fresh",
  organizerMaterialStatus:"inactive",
  ...initialSystemFeatureState(),
  dock:{enabled:false,running:false,material:"liquid-glass",reflection:false,...dockReflectionDefaults,screen:1,screenCount:1,showRunning:true,runningPreview:false,animation:false,animateRestore:true,animateLaunch:true,animateClose:true,animationDuration:dockAnimationDurationDefault,showStartMenu:true,launchpadEnabled:true,edge:'bottom',systemTray:false,showNotificationArea:true,summonEnabled:false,summonMode:dockSummonModeDefault,summonShortcutCode:dockSummonShortcutDefault,summonHotkeyRegistered:false,iconScale:100,position:50,positionMode:'center',positionOffset:0,bottomOffset:0,iconSpacing:10,launchpadScale:100,launchpadIconScale:100,pinned:0,added:0},
  dockStatus:"loading",dockError:"",dockLoadStatus:"fresh",dockMaterialStatus:"inactive",
  ...initialIslandState(),
  wallpaper:{revision:-1,libraryRevision:0,libraryLoaded:false,status:"idle",error:"",loadStatus:"fresh",playerAvailable:false,
    library:[],displays:[],pauseFullscreen:false},
  wallpaperStatus:"loading",wallpaperRequestRevision:null,
  wallpaperLibraryStatus:"unloaded",
  wallpaperRemoval:initialWallpaperRemoval(),
  wallpaperBrowse:{local:{kind:"all",query:"",page:1}},
  wallpaperSelection:null,wallpaperDisplay:"",wallpaperPanel:null,wallpaperApplyTarget:"display",
  status: "loading",
  visible: true,
  fullscreen: false,
  visibilityGeneration: 0,
});
export function organizerDisplayedEnabled(state) {
  return state.organizerStatus==='saving' && typeof state.organizerPending==='boolean'
    ? state.organizerPending : state.organizer.enabled;
}
const views = [
  "wallpaperLocal",
  "desktopBeauty",
  "widgets",
  "clock",
  "calendar",
  "performance",
  "pomodoro",
  "countdown",
  "moments",
  "spectrum",
  "almanac",
  "todayTodo",
  "weather",
  "organizer",
  "icons",
  "taskbar",
  "dock",
  "dynamicIsland",
  "search",
  "wallpaperDetail",
  "musicDesktop",
  "applicationSettings",
  "unavailable",
];
export function reduce(state, event) {
  const featureState=reduceIslandState(state,event) ?? reduceSystemFeatureState(state,event);
  if(featureState!==undefined)return featureState;
  switch (event.type) {
    case "wallpaper-library-request":
      return state.wallpaperLibraryStatus === "loading" ? state
        : {...state, wallpaperLibraryStatus:"loading"};
    case "wallpaper-library-timeout":
      return state.wallpaperLibraryStatus === "loading"
        ? {...state, wallpaperLibraryStatus:"error"} : state;
    case "wallpaper-remove-request": {
      if (typeof event.id !== "string" || !wallpaperIdPattern.test(event.id) ||
          (removalInFlight(state.wallpaperRemoval) || state.wallpaperRemoval?.status==='confirming')) return state;
      return {...state, wallpaperRemoval:{
        status:"confirming", id:event.id, title:typeof event.title === "string" ? event.title : "",
        selection:event.selection ? {...event.selection} : state.wallpaperSelection,
        requestedRevision:state.wallpaper.revision,
      }};
    }
    case "wallpaper-remove-cancel":
      return state.wallpaperRemoval?.status === "confirming"
        ? {...state, wallpaperRemoval:initialWallpaperRemoval()} : state;
    case "wallpaper-remove-confirm": {
      const removal=state.wallpaperRemoval;
      if (removal?.status!=='confirming' || state.wallpaper.status==='busy' ||
          !state.wallpaper.library.some(item=>item.id===removal.id))return state;
      return {...state, wallpaperRemoval:{...removal,status:"pending",
        requestedRevision:state.wallpaper.revision}};
    }
    case 'wallpaper-remove-check': {
      const removal=state.wallpaperRemoval;
      if(!['pending','timeout'].includes(removal?.status)||event.id!==removal.id)return state;
      return {...state,wallpaperRemoval:{...removal,status:'checking',checkRevision:state.wallpaper.revision}};
    }
    case "wallpaper-remove-timeout": {
      const removal=state.wallpaperRemoval;
      if (!removal || !['checking','pending'].includes(removal.status) ||
          (event.id !== undefined && event.id !== removal.id)) return state;
      return {...state, wallpaperRemoval:{...removal,status:"timeout"}};
    }
    case "wallpaper-remove-failure": {
      const removal=state.wallpaperRemoval;
      if (!removalInFlight(removal) ||
          (event.id !== undefined && event.id !== removal.id)) return state;
      return {...state, wallpaperRemoval:initialWallpaperRemoval()};
    }
    case "wallpaper-remove-clear":
      return state.wallpaperRemoval?.status === "idle" ? state
        : {...state, wallpaperRemoval:initialWallpaperRemoval()};
    case "wallpaper-select":
      return event.source === "local" && typeof event.id === "string"
        ? {...state,wallpaperSelection:{source:"local",id:event.id},wallpaperPanel:null} : state;
    case "wallpaper-panel":
      return [null,"settings","targets"].includes(event.panel) ? {...state,wallpaperPanel:event.panel} : state;
    case "wallpaper-apply-target":
      return ["display","all"].includes(event.target) ? {...state,wallpaperApplyTarget:event.target} : state;
    case "wallpaper-display":
      return state.wallpaper.displays.some(display=>display.id === event.display)
        ? {...state,wallpaperDisplay:event.display} : state;
    case "wallpaper-filter": {
      const current=state.wallpaperBrowse.local;
      const kind=["all","video","image"].includes(event.kind) ? event.kind : current.kind;
      const query=typeof event.query === "string" ? event.query : current.query;
      return {...state,wallpaperBrowse:{...state.wallpaperBrowse,local:{kind,query,page:1}}};
    }
    case "wallpaper-page": {
      if (!Number.isSafeInteger(event.page) || event.page < 1) return state;
      if (state.view === "search") return state;
      return {...state,wallpaperBrowse:{...state.wallpaperBrowse,local:{...state.wallpaperBrowse.local,page:event.page}}};
    }
    case "search":
      return state.view === "search" && typeof event.query === "string"
        ? { ...state, query: event.query } : state;
    case "navigate":
      if(event.view==="musicDesktop"&&state.view==="musicDesktop")return state;
      return views.includes(event.view)
        ? {
            ...state,
            view: event.view,
            wallpaperPanel:null,
            history: [...state.history, state.view],
            query: event.query ?? state.query,
          }
        : state;
    case "back":
      {
        const view=state.history.at(-1) || "desktopBeauty";
        return {
        ...state,
        view,
        history: state.history.slice(0, -1),
        wallpaperPanel:null,
      };
      }
    case "request":
      if(event.scope==="dock")return {...state,dockStatus:"saving"};
      if(event.scope==="wallpaper") {
        return {...state,wallpaperStatus:"saving",wallpaperRequestRevision:state.wallpaper.revision};
      }
      if (event.scope === "weather") return {...state,weatherStatus:"saving"};
      if (event.scope === "organizer") return {...state,organizerStatus:"saving",
        organizerPending:event.key==='enabled'&&typeof event.value==='boolean'?event.value:null};
      if (event.scope === "almanac") return {...state,almanacStatus:"saving"};
      if (event.scope === "todayTodo") return {...state,todayTodoStatus:"saving"};
      if (event.scope === "performance") return {...state,performanceStatus:"saving"};
      if (["pomodoro","countdown","moments"].includes(event.scope)) return {...state,[`${event.scope}Status`]:"saving"};
      if (event.scope === "spectrum") return {...state,spectrumStatus:"saving"};
      if (event.scope === "calendar") return { ...state, calendarStatus:"saving" };
      return { ...state, status: "saving" };
    case "unavailable":
      if(event.scope==="dock")return {...state,dockStatus:"unavailable"};
      if(event.scope==="wallpaper")return {...state,wallpaperStatus:"unavailable",wallpaperRequestRevision:null,
        wallpaperLibraryStatus:state.wallpaper.libraryLoaded?state.wallpaperLibraryStatus:"error",
        wallpaperRemoval:state.wallpaperRemoval};
      if (event.scope === "weather") return {...state,weatherStatus:"unavailable"};
      if (event.scope === "organizer") return {...state,organizerStatus:"unavailable",organizerPending:null};
      if (event.scope === "almanac") return {...state,almanacStatus:"unavailable"};
      if (event.scope === "todayTodo") return {...state,todayTodoStatus:"unavailable"};
      if (event.scope === "performance") return {...state,performanceStatus:"unavailable",resourceSnapshot:null};
      if (["pomodoro","countdown","moments"].includes(event.scope)) return {...state,[`${event.scope}Status`]:"unavailable"};
      if (event.scope === "spectrum") return {...state,spectrumStatus:"unavailable"};
      if (event.scope === "calendar") return { ...state, calendarStatus:"unavailable" };
      if (event.scope === "all") return { ...state, status:"unavailable",...unavailableIslandState(),...unavailableSystemFeatureState(),dockStatus:"unavailable",calendarStatus:"unavailable",performanceStatus:"unavailable",pomodoroStatus:"unavailable",countdownStatus:"unavailable",momentsStatus:"unavailable",resourceSnapshot:null,spectrumStatus:"unavailable",almanacStatus:"unavailable",todayTodoStatus:"unavailable",weatherStatus:"unavailable",organizerStatus:"unavailable",wallpaperStatus:"unavailable",wallpaperRequestRevision:null,
        organizerPending:null,
        wallpaperLibraryStatus:state.wallpaper.libraryLoaded?state.wallpaperLibraryStatus:"error",
        wallpaperRemoval:state.wallpaperRemoval };
      return { ...state, status: "unavailable" };
    case "host": {
      const m = event.message;
      if(m.type==="dock-state") {
        const failed=!!m.error||m.loadStatus==="failed";
        const pending=state.dockStatus==="saving"&&m.result==="snapshot"&&!failed;
        const {enabled,running,material,reflection,systemTray,iconScale,position,bottomOffset,iconSpacing,pinned,added}=m;
        return {...state,dock:{enabled,running,material,reflection,screen:m.screen??1,screenCount:m.screenCount??1,...(m.screenNames?{screenNames:m.screenNames}:{}),
          reflectionRatio:m.reflectionRatio??dockReflectionDefaults.reflectionRatio,
          reflectionTransparency:m.reflectionTransparency??dockReflectionDefaults.reflectionTransparency,
          showRunning:m.showRunning??true,runningPreview:m.runningPreview??false,animation:m.animation??false,animateRestore:m.animateRestore??true,animateLaunch:m.animateLaunch??true,animateClose:m.animateClose??true,animationDuration:m.animationDuration??dockAnimationDurationDefault,showStartMenu:m.showStartMenu??true,launchpadEnabled:m.launchpadEnabled??true,edge:m.edge??'bottom',systemTray,showNotificationArea:m.showNotificationArea??true,summonEnabled:m.summonEnabled??false,summonMode:m.summonMode??dockSummonModeDefault,summonShortcutCode:m.summonShortcutCode??dockSummonShortcutDefault,summonHotkeyRegistered:m.summonHotkeyRegistered??false,iconScale,position,positionMode:m.positionMode??'center',positionOffset:m.positionOffset??0,bottomOffset,iconSpacing,launchpadScale:m.launchpadScale??100,launchpadIconScale:m.launchpadIconScale??100,pinned,added},
          dockError:m.error,dockLoadStatus:m.loadStatus,dockMaterialStatus:m.materialStatus,
          dockStatus:pending?"saving":failed?"error":m.saved?"saved":m.loadStatus==="recovered"?"recovered":"idle"};
      }
      if(m.type==="wallpaper-state") {
        if(m.revision < state.wallpaper.revision)return state;
        const failed=!!m.error || m.loadStatus==="failed";
        const pending=m.status==="busy" || (state.wallpaperRequestRevision!==null &&
          m.revision<=state.wallpaperRequestRevision && !failed);
        const {version,type,library,libraryRevision,libraryDelta,...wallpaper}=m;
        let nextLibrary=state.wallpaper.library;
        let libraryLoaded=state.wallpaper.libraryLoaded===true;
        let nextLibraryRevision=state.wallpaper.libraryRevision??0;
        let libraryStatus=state.wallpaperLibraryStatus;
        let libraryEvidence=false,libraryInvalid=false;
        if(m.loadStatus==='failed') {
          libraryStatus='error';libraryInvalid=true;
        } else if(Array.isArray(library) && libraryRevision!==undefined && libraryRevision<nextLibraryRevision) {
          libraryInvalid=true;
        } else if(Array.isArray(library)) {
          nextLibrary=library.map(item=>({...item}));
          libraryLoaded=true;libraryEvidence=true;
          nextLibraryRevision=Number.isSafeInteger(libraryRevision)?libraryRevision:0;
          libraryStatus="loaded";
        } else if(libraryDelta && libraryRevision>nextLibraryRevision) {
          libraryEvidence=true;
          if(libraryLoaded && libraryStatus==='loaded' && libraryDelta.fromRevision===nextLibraryRevision &&
             libraryRevision===libraryDelta.toRevision && libraryDelta.toRevision>libraryDelta.fromRevision) {
            nextLibrary=applyWallpaperDelta(nextLibrary,libraryDelta);
            nextLibraryRevision=libraryDelta.toRevision;
            libraryStatus="loaded";
          } else {
            libraryInvalid=true;
            if(!['loading','error'].includes(libraryStatus))libraryStatus='stale';
          }
        }
        // A metadata-only update may be the first sign of a missed delta.
        if(!libraryEvidence && libraryLoaded && libraryRevision>nextLibraryRevision && libraryStatus==='loaded')libraryStatus='stale';
        let removal=state.wallpaperRemoval;
        if(removalInFlight(removal)) {
          const targetPresent=nextLibrary.some(item=>item.id===removal.id);
          if(m.revision>removal.requestedRevision && libraryEvidence && !libraryInvalid && !targetPresent) {
            removal={...removal,status:"removed"};
          } else if(!libraryInvalid && Array.isArray(library) && targetPresent && m.status==='idle' &&
              m.revision>removal.checkRevision && ['checking','timeout'].includes(removal.status)) {
            removal={...removal,status:'retry'};
          } else if(removal.status==='pending' && m.revision>removal.requestedRevision && isRemovalError(m.error)) {
            removal=initialWallpaperRemoval();
          }
        }
        const selected=m.displays.find(display=>display.id===state.wallpaperDisplay) ||
          m.displays.find(display=>display.primary) || m.displays[0];
        return {...state,wallpaper:{...wallpaper,libraryRevision:nextLibraryRevision,
          libraryLoaded,library:nextLibrary,displays:m.displays.map(display=>({...display}))},
          wallpaperStatus:failed?"error":pending?"saving":"idle",
          wallpaperRequestRevision:pending?state.wallpaperRequestRevision:null,
          wallpaperLibraryStatus:libraryStatus,wallpaperRemoval:removal,
          wallpaperDisplay:selected?.id || ""};
      }
      if(m.type==="organizer-state") {
        const pending=state.organizerStatus==="saving"&&m.result==="snapshot";
        return {...state,organizer:{enabled:m.enabled,running:m.running,locked:m.locked,material:m.material,width:m.width,height:m.height,title:m.title,count:m.count,mode:m.mode,layout:m.layout,iconScale:m.iconScale??100,iconSpacing:m.iconSpacing??8,showNames:m.showNames??true,instance:m.instance??1,instances:m.instances??1,collectNew:m.collectNew??true,selectedCollectionId:m.selectedCollectionId??'default',collections:m.collections.map(collection=>({...collection}))},
          organizerError:m.error,organizerLoadStatus:m.loadStatus,organizerMaterialStatus:m.materialStatus,
          organizerPending:pending?state.organizerPending:null,
          organizerStatus:pending?"saving":m.error||m.loadStatus==="failed"?"error":m.saved?"saved":m.loadStatus==="recovered"?"recovered":"idle"};
      }
      if(m.type==="weather-state") {
        const pending=state.weatherStatus==="saving"&&m.result==="snapshot";
        const {enabled,running,locked,material,width,height,city,style="1"}=m;
        return {...state,weather:{enabled,running,locked,material,width,height,city,style,instance:m.instance,instances:m.instances},
          weatherError:m.error,weatherLoadStatus:m.loadStatus,weatherMaterialStatus:m.materialStatus,
          weatherStatus:pending?"saving":m.error||m.loadStatus==="failed"?"error":m.saved?"saved":m.loadStatus==="recovered"?"recovered":"idle",
          weatherData:{loading:m.loading,error:m.weatherError,cacheWriteFailed:m.cacheWriteFailed,hasWeather:m.hasWeather,systemLocation:m.systemLocation,
            approximateLocation:m.approximateLocation??false,
            source:m.source,fetchedAt:m.fetchedAt,sourceUpdatedAt:m.sourceUpdatedAt,validAt:m.validAt,remainingDay:m.remainingDay}};
      }
      if(["pomodoro-state","countdown-state","moments-state"].includes(m.type)) {
        const scope=m.type.slice(0,-"-state".length);
        const pending=state[`${scope}Status`]==="saving" && m.result==="snapshot";
        const {version,type,materialStatus,loadStatus,error,result,saved,...values}=m;
        return {...state,[scope]:values,
          [`${scope}Error`]:error,[`${scope}LoadStatus`]:loadStatus,[`${scope}MaterialStatus`]:materialStatus,
          [`${scope}Status`]:pending?"saving":error||loadStatus==="failed"?"error":saved?"saved":loadStatus==="recovered"?"recovered":"idle"};
      }
      if(["performance-state","almanac-state","todayTodo-state"].includes(m.type)) {
        const scope=m.type==="todayTodo-state"?"todayTodo":m.type==="almanac-state"?"almanac":"performance";
        const pending=state[`${scope}Status`]==="saving" && m.result==="snapshot";
        const {enabled,running,locked,material,width,height}=m;
        const many={instance:m.instance??1,instances:m.instances??1};
        const look={...(scope==="performance"?{style:m.style,color:m.color}:scope==="todayTodo"?{color:m.color}:{}),...many};
        return {...state,[scope]:{enabled,running,locked,material,width,height,...look},
          [`${scope}Error`]:m.error,[`${scope}LoadStatus`]:m.loadStatus,[`${scope}MaterialStatus`]:m.materialStatus,
          [`${scope}Status`]:pending?"saving":m.error||m.loadStatus==="failed"?"error":m.saved?"saved":m.loadStatus==="recovered"?"recovered":"idle"};
      }
      if (m.type === "spectrum-state") {
        const pending=state.spectrumStatus==="saving" && m.result==="snapshot";
        const {enabled,running,locked,width,height,style,scale,pulse,blocks,waves,color}=m;
        return {...state,spectrum:{enabled,running,locked,width,height,style,scale,color,instance:m.instance,instances:m.instances,pulse:{...pulse},blocks:{...blocks},waves:{...waves}},
          spectrumError:m.error,spectrumLoadStatus:m.loadStatus,
          spectrumStatus:pending?"saving":m.error||m.loadStatus==="failed"?"error":m.saved?"saved":m.loadStatus==="recovered"?"recovered":"idle"};
      }
      if (m.type === "resource-snapshot") return {...state,resourceSnapshot:m};
      if (m.type === "reminder-status") return {...state,reminderAvailable:m.available};
      if (m.type === "calendar-settings") {
        const result=m.result ?? (m.saved ? "applied" : "snapshot");
        const loadStatus=m.loadStatus ?? "loaded";
        const error=m.error || (result === "cancelled" ? state.calendarError : "");
        const pending=state.calendarStatus==="saving" && m.result==="snapshot" && !error && loadStatus!=="failed";
        return { ...state, calendar:{panelColor:'#2c2c2e',...m.calendar,instance:m.instance??1,instances:m.instances??1},calendarError:error,calendarLoadStatus:loadStatus,calendarMaterialStatus:m.materialStatus,
          calendarStatus:pending ? "saving" : error ? "error" : m.saved ? "saved" : loadStatus === "failed" ? "error" : loadStatus === "recovered-backup" ? "recovered" : "idle" };
      }
      if (m.type === "settings")
        return {
          ...state,
          clock: { ...m.clock, instance: m.instance ?? 1, instances: m.instances ?? 1 },
          status: m.saved ? "saved" : "error",
          error: m.error || "",
        };
      if (m.type === "visibility") {
        if (Number.isSafeInteger(m.generation) && m.generation < state.visibilityGeneration) return state;
        return { ...state, visible: m.visible,
          visibilityGeneration: Number.isSafeInteger(m.generation) ? m.generation : state.visibilityGeneration };
      }
      if (m.type === "window") return { ...state, fullscreen: m.fullscreen };
      return state;
    }
    default:
      return state;
  }
}
export function searchCatalog(items, query) {
  const q = query.trim().toLocaleLowerCase();
  return items.filter((item) =>
    `${item.title} ${item.description || ""}`.toLocaleLowerCase().includes(q),
  );
}
export function createVisibilityTimer(callback, delay, clock = globalThis) {
  let handle = null;
  const stop = () => {
    if (handle !== null) {
      clock.clearInterval(handle);
      handle = null;
    }
  };
  return {
    update(nativeVisible, documentVisible) {
      if (nativeVisible && documentVisible) {
        if (handle === null) handle = clock.setInterval(callback, delay);
      } else stop();
    },
    dispose: stop,
  };
}

export function createVisibilityCleanup(cleanup, acknowledge) {
  let lastAcknowledged = 0;
  return {
    acknowledge(generation) {
      if (!Number.isSafeInteger(generation) || generation < 1 || generation <= lastAcknowledged) return false;
      cleanup(generation);
      const accepted = acknowledge(generation) === true;
      if (accepted) lastAcknowledged = generation;
      return accepted;
    },
  };
}

export function createClockPreviewTimer(callback, clock = globalThis) {
  let active = false;
  const timer = createVisibilityTimer(callback, 1000, clock);
  return {
    update({ nativeVisible, documentVisible, view, tab, previewOpen }) {
      const nextActive =
        nativeVisible &&
        documentVisible &&
        view === "clock" &&
        tab === "settings" &&
        previewOpen;
      if (nextActive && !active) callback();
      active = nextActive;
      timer.update(active, true);
    },
    dispose() {
      active = false;
      timer.dispose();
    },
  };
}

export function settingsNotice(
  status,
  { hasInlineStatus = false, previousStatus, error = "" } = {},
) {
  if (hasInlineStatus) return null;
  if (status === "error") return error === "runtime" ? "桌面时钟启动失败，请检查字体和安装文件" : error === "rollback" ? "时钟恢复失败，请重新启用组件" : "保存失败，已恢复此前设置，请重试";
  if (status === "unavailable") return "宿主未连接，设置未保存";
  if (status === "saved" && previousStatus === "saving")
    return "已应用并保存";
  return null;
}
