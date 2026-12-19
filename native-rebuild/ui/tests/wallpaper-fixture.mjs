export function items(count,prefix="custom-1234-") {
  return Array.from({length:count},(_,index)=>({
    id:`${prefix}${index+1}`,title:`Forest ${index+1}`,kind:"image",
    thumbnail:"https://lume-wallpaper.local/thumbnails/forest.jpg",
    url:"https://lume-wallpaper.local/forest.webp",
    width:1920,height:1080,bytes:1024,missing:false,
  }));
}

export function installFixture({library,language="zh-CN",dataDirectory="C:/Data",reply=true}) {
  const listeners=new Set(),commands=[];
  const state={version:1,type:"wallpaper-state",revision:0,status:"idle",error:"",loadStatus:"loaded",
    playerAvailable:true,library,displays:[{id:"1",name:"主显示器",width:1920,height:1080,primary:true,wallpaperId:"",
      state:"stopped",autoPaused:false,fit:"cover",volume:0,error:""}],pauseFullscreen:false};
  const settings={version:1,type:"app-settings-state",revision:1,language,
    performanceSettings:{fullscreenBehavior:"pause",focusBehavior:"ignore",batteryBehavior:"ignore",
      powerSaverBehavior:"ignore",remoteDesktopBehavior:"pause",restartAfterLockScreen:false,
      displayPausePolicy:"per-display",algorithm:"grid"},
    autostart:false,busy:false,error:"",interfaceScale:75,
    dataDirectory,wallpaperDirectory:"C:/Data/media"};
  window.testCommands=commands;
  window.testSettings=settings;
  window.testState=state;
  window.replyToSnapshots=reply;
  window.testEmit=message=>listeners.forEach(listener=>listener({data:message}));
  window.testEmitWallpaper=fields=>{
    Object.assign(state,fields);state.revision++;
    const {library:current,...partial}=state;
    window.testEmit({...partial,...(Object.hasOwn(fields,"library")?{library:current}:{})});
  };
  window.testLibrary=()=>state.library;
  window.chrome={webview:{
    addEventListener(name,callback){if(name==="message")listeners.add(callback);},
    removeEventListener(name,callback){listeners.delete(callback);},
    postMessage(command){
      commands.push(command);
      if(command==="v1|ready")queueMicrotask(()=>{window.testEmit(state);window.testEmit(settings);});
      else if(window.replyToSnapshots&&command?.scope==="wallpaper"&&command.action==="snapshot")queueMicrotask(()=>window.testEmit(state));
      else if(command?.scope==="app-settings"&&command.action==="snapshot")queueMicrotask(()=>window.testEmit(settings));
      // Import and remove replies are emitted explicitly by each scenario.
    },
  }};
}
