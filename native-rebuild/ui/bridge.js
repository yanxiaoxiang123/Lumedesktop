import {isGeoWeatherCity} from './weather-location-protocol.js';
import {validIslandToolsCommand,validIslandToolsState} from './island-tools-protocol.js';
import {validGlassSettingsCommand,validGlassSettingsState} from './glass-settings-protocol.js';
import {validTodoBoardCommand,validTodoBoardState,TODO_BOARD_MAX_SERIALIZED_LENGTH,todoBoardMessage} from "./todo-board-protocol.js";
import {
  validApplicationSettingsCommand, validApplicationSettingsState,
} from "./application-settings-protocol.js";
import {validMusicDesktopCommand,validMusicDesktopMessage} from './music-desktop-protocol.js';
import {validDockState,validDockSummonMode,validDockSummonShortcut} from './dock-protocol.js';
import {validIslandState,islandStyleWidgets} from './island-protocol.js';
import {validIslandNotificationCommand,validIslandNotificationState} from './island-notifications-protocol.js';
import {validExpandedLayout} from './expanded-widgets-protocol.js';
import {
  exactKeys,integerIn,snapshotTypes,validHostMessage,validWallpaperCommand,validWallpaperMediaUrl,
} from './host-message-protocol.js';
import {encodeLegacyCommand} from './legacy-command-protocol.js';
const cardFile = name => typeof name==="string" && name.length<=100 &&
  /^custom-[0-9]+-[0-9]+\.(?:jpeg|jpg|png|bmp)$/.test(name);
const cardToken = token => integerIn(token,1,0x7fffffff);
export function nativeCardFile(item,webview=globalThis.window?.chrome?.webview) {
  if (typeof webview?.releaseBuffer!=="function" || item.kind!=="image" || item.thumbnail ||
      item.missing || !item.bytes || item.bytes>32*1024*1024) return "";
  const prefix="https://lume-wallpaper.local/";
  const file=item.url?.startsWith(prefix) && item.url.slice(prefix.length);
  return cardFile(file) && file.startsWith(item.id+".") ? file : "";
}
// Generic scoped application messages use the host's small channel; to-do
// messages use the long-edit channel with its own bound.
export const APPLICATION_MAX_SERIALIZED_LENGTH=8192;
export function createBridge(webview = globalThis.window?.chrome?.webview) {
  const postScoped = (scope, action, fields, validate, limit=APPLICATION_MAX_SERIALIZED_LENGTH) => {
    if (!validate(action, fields) || typeof webview?.postMessage !== "function") return false;
    const message = { version: 1, scope, action, ...fields };
    let serialized;
    try {
      serialized = JSON.stringify(message);
    } catch {
      return false;
    }
    // Measure the encoded JSON before handing it to WebView2. Escaping quotes,
    // backslashes, newlines and control characters grows the host-side text.
    if (typeof serialized !== "string" || serialized.length > limit) return false;
    try {
      webview.postMessage(message);
      return true;
    } catch {
      return false;
    }
  };
  return {
    card(action,fields) {
      return postScoped("wallpaper-card",action,fields,(operation,values)=>
        cardToken(values?.token) && (operation==="cancel" ? exactKeys(values,["token"]) :
          operation==="load" && exactKeys(values,["token","width","height","file"]) &&
          cardFile(values.file) && integerIn(values.width,1,1536) && integerIn(values.height,1,1536)));
    },
    onCard(receive) {
      const fallback=({data})=>{
        if (data?.type==="card-fallback" && data.version===1 && cardToken(data.token) &&
            exactKeys(data,["version","type","token"])) receive(data.token,null);
      };
      const shared=event=>{
        const meta=event.additionalData;
        if (meta?.type!=="wallpaper-card")return;
        const buffer=event.getBuffer();
        try {
          if (!cardToken(meta.token))return;
          const {width,height}=meta;
          const valid=exactKeys(meta,["type","token","width","height"]) &&
            integerIn(width,1,1536) && integerIn(height,1,1536) && width*height<=1280*1024 &&
            buffer.byteLength===width*height*4;
          receive(meta.token,valid?{width,height,buffer}:null);
        } finally { webview.releaseBuffer(buffer); }
      };
      webview.addEventListener("sharedbufferreceived",shared);
      webview.addEventListener("message",fallback);
      return ()=>{
        webview.removeEventListener("sharedbufferreceived",shared);
        webview.removeEventListener("message",fallback);
      };
    },
    applicationSettings(action, fields = {}) {
      return postScoped("app-settings", action, fields, validApplicationSettingsCommand);
    },
    // Shared to-do store used by the island and to-do list board pages.
    todoBoard(action, fields = {}) {
      if (!validTodoBoardCommand(action, fields) || typeof webview?.postMessage !== "function") return false;
      const message = todoBoardMessage(action, fields);
      let serialized;
      try {
        serialized = JSON.stringify(message);
      } catch {
        return false;
      }
      if (typeof serialized !== "string" || serialized.length > TODO_BOARD_MAX_SERIALIZED_LENGTH) return false;
      try {
        webview.postMessage(message);
        return true;
      } catch {
        return false;
      }
    },
    islandNotifications(action,fields={}) {
      return postScoped('island-notifications',action,fields,validIslandNotificationCommand);
    },
    islandTools(action,fields={}) {
      return postScoped('island-tools',action,fields,validIslandToolsCommand);
    },
    // Every component's own liquid glass settings.
    glassSettings(action,fields={}) {
      return postScoped('glass-settings',action,fields,validGlassSettingsCommand);
    },
    diagnostics(action) {
      if (!["snapshot", "clear"].includes(action) || typeof webview?.postMessage !== "function") return false;
      try {
        webview.postMessage({version: 1, scope: "diagnostics", action});
        return true;
      } catch {
        return false;
      }
    },
    // Creates diagnostics or opens the log folder and official troubleshooting guide.
    diagnosticReport(action, note = "") {
      if (!["create", "open-logs", "copy", "self-check"].includes(action) || typeof note !== "string" || note.length > 1000 ||
          typeof webview?.postMessage !== "function") return false;
      try {
        webview.postMessage({version: 1, scope: "diagnostic-report", action, note});
        return true;
      } catch {
        return false;
      }
    },
    musicDesktop(action, fields = {}) {
      return postScoped('music-desktop',action,fields,validMusicDesktopCommand);
    },
    dropFiles(files) {
      if (!Array.isArray(files) || !files.length || files.length>32 ||
        typeof globalThis.File!=="function" || !files.every(file=>file instanceof File) ||
        typeof webview?.postMessageWithAdditionalObjects!=="function") return false;
      try {
        webview.postMessageWithAdditionalObjects("v1|wallpaper|dropFiles",files);
        return true;
      } catch {
        return false;
      }
    },
    wallpaper(action, fields = {}) {
      if (!validWallpaperCommand(action,fields) || typeof webview?.postMessage !== "function") return false;
      try {
        webview.postMessage({version:1,scope:"wallpaper",action,...fields});
        return true;
      } catch {
        return false;
      }
    },
    lifecycle(action, generation) {
      if (action !== "cleanup" || !integerIn(generation,1,0xffffffff) ||
        typeof webview?.postMessage !== "function") return false;
      try {
        webview.postMessage({ version: 1, scope: "lifecycle", action, generation });
        return true;
      } catch {
        return false;
      }
    },
    send(...parts) {
      const payload=encodeLegacyCommand(parts);
      if (payload===null || typeof webview?.postMessage !== "function") return false;
      try {
        webview.postMessage(payload);
        return true;
      } catch {
        return false;
      }
    },
    subscribe(callback, batch=deliver=>deliver()) {
      const listener = ({data}) => {
        if (data?.type==="state-batch") {
          if (!exactKeys(data,["type","version","items"]) || data.version!==1 ||
              !Array.isArray(data.items) || data.items.length<1 || data.items.length>32) return;
          // The envelope never bypasses the per-module validators. Keep valid
          // siblings even when a future host adds an unknown state.
          batch(()=>{
            for (const message of data.items)
              if (snapshotTypes.has(message?.type) && validHostMessage(message)) callback(message);
          });
        } else if (validHostMessage(data)) callback(data);
      };
      webview?.addEventListener?.("message", listener);
      return () => webview?.removeEventListener?.("message", listener);
    },
  };
}

export {validHostMessage,validWallpaperMediaUrl};
