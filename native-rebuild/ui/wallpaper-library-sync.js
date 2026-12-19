import {reduce} from './state.js';

// A timeout is terminal until the user requests another read. Re-rendering an
// error, typing a new query or receiving another gap must not start a loop.
export function createWallpaperLibrarySync({bridge,getState,setState,render,onTimeout,isDisposed}) {
  let timer=null;
  const clear=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
  const update=type=>setState(reduce(getState(),{type}));
  const begin=(timeoutMs=12000)=>{
    if(isDisposed()||timer!==null||getState().wallpaperLibraryStatus==='loading')return false;
    update('wallpaper-library-request');
    timer=setTimeout(()=>{
      timer=null;
      if(isDisposed()||getState().wallpaperLibraryStatus!=='loading')return;
      update('wallpaper-library-timeout');
      if(getState().view==='search')render();
      else onTimeout();
    },timeoutMs);
    if(bridge.wallpaper('snapshot'))return true;
    clear();
    update('wallpaper-library-timeout');
    return false;
  };
  return {
    begin,
    ensure() {
      const {view,wallpaperLibraryStatus}=getState();
      return ['wallpaperLocal','search'].includes(view)&&['unloaded','stale'].includes(wallpaperLibraryStatus)&&begin();
    },
    clear,
    dispose:clear,
  };
}
