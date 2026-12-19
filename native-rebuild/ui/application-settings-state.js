import {validApplicationSettingsState} from './application-settings-protocol.js';

export const defaultPerformanceSettings={fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',
  powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,
  displayPausePolicy:'per-display',algorithm:'grid'};

const emptySnapshot=Object.freeze({
  version:1,type:'app-settings-state',revision:-1,language:'zh-CN',
  performanceSettings:{...defaultPerformanceSettings},autostart:true,busy:false,error:'',
});

// Shared by the management shell and the lazily mounted settings page. A
// revision belongs to one WebView document, so opening a new window starts a
// new store. Busy snapshots are kept separately until the settled revision.
export function createApplicationSettingsStore() {
  let confirmed=null,busy=null;
  const listeners=new Set();
  const latestRevision=()=>Math.max(confirmed?.revision??-1,busy?.revision??-1);
  const notify=change=>{for(const listener of listeners)listener(change);return change;};
  return {
    get current() { return busy && busy.revision>=(confirmed?.revision??-1) ? busy : confirmed ?? emptySnapshot; },
    get confirmed() { return confirmed; },
    get hasConfirmed() { return confirmed!==null; },
    get hasAny() { return confirmed!==null || busy!==null; },
    receive(message) {
      if(!validApplicationSettingsState(message))return {accepted:false,stale:false,busy:false,confirmed:false};
      if(message.revision<=latestRevision())return {accepted:true,stale:true,busy:false,confirmed:false};
      if(message.busy) {
        busy=message;
        return notify({accepted:true,stale:false,busy:true,confirmed:false,message});
      }
      confirmed=message;busy=null;
      return notify({accepted:true,stale:false,busy:false,confirmed:true,message});
    },
    subscribe(listener) {
      listeners.add(listener);
      return ()=>listeners.delete(listener);
    },
  };
}
