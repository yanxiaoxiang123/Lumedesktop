// Injected only into the isolated WebView2 resource probe, never staged as UI.
(() => {
  const native = window.chrome.webview;
  const listeners = new Set();
  const notify = value => native.postMessage(value);
  const emit = data => listeners.forEach(listener => listener({data}));
  const today = '2026-11-05';
  let tasks, wallpapers, paging = false;
  const todo = command => {
    tasks ??= Array.from({length:1000}, (_, i) => ({id:`task-${i}`,title:`Synthetic task ${String(i).padStart(4,'0')}`,
      notes:'',completed:false,repeat:false,color:'none',date:today,endDate:today,time:'',end:'',allDay:true,days:1,
      frequency:'none',reminder:-1,subtasks:[]}));
    const query = {filter:'all',search:'',day:today,todayLimit:200,laterLimit:200,doneLimit:40,agendaLimit:100,focusId:''};
    for (const field of Object.keys(query)) if (Object.hasOwn(command, field)) query[field] = command[field];
    const page = (rows, limit) => ({total:rows.length,shown:Math.min(limit,rows.length),hasMore:rows.length>limit,items:rows.slice(0,limit)});
    const columns = {today:page(tasks,query.todayLimit),later:page([],0),done:page([],0)};
    const agenda = {date:today,open:1000,completed:0,...page(tasks,query.agendaLimit)};
    emit({type:'todo-board-state',version:1,result:'snapshot',error:'',available:true,writable:true,today,
      tasks:columns.today.items,columns,query,agenda,days:{[today]:{total:1000,open:1000,completed:0,dots:[]}},
      counts:{total:1000,open:1000,completed:0,all:1000,today:1000,week:1000,overdue:0,matching:1000}});
  };
  const wallpaper = () => {
    wallpapers ??= Array.from({length:128}, (_, i) => ({id:`fixture-${i}`,title:`Synthetic wallpaper ${String(i).padStart(3,'0')}`,
      kind:'image',thumbnail:'',url:`https://lume-wallpaper.local/fixture-${i}.jpg`,width:1920,height:1080,bytes:1024,missing:false}));
    emit({type:'wallpaper-state',version:1,revision:1,status:'idle',error:'',loadStatus:'loaded',playerAvailable:false,library:wallpapers,
      displays:[{id:'1',name:'Fixture display',width:1920,height:1080,primary:true,wallpaperId:'',state:'stopped',autoPaused:false,
        fit:'cover',volume:0,error:''}],pauseFullscreen:false});
  };
  const mode = window.__resourceProbeMode;
  window.addEventListener('error', event => { if(event.error) notify(`error:${event.message}`); });
  window.chrome.webview = {
    addEventListener(type, listener) { if(type==='message') listeners.add(listener); },
    removeEventListener(type, listener) { if(type==='message') listeners.delete(listener); },
    postMessage(command) {
      if (command?.scope==='todo-board' && command.action==='snapshot') queueMicrotask(() => todo(command));
      if (mode==='wallpaper' && command?.scope==='wallpaper' && command.action==='snapshot') queueMicrotask(wallpaper);
      if (command!=='v1|ready') return;
      queueMicrotask(() => {
        const state = {version:1,type:'app-settings-state',revision:1,language:'en',autostart:false,busy:false,error:'',
          performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',
            remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'}};
        emit(state);
        if (mode==='about') emit({version:1,type:'navigate',page:'applicationSettings',section:'about'});
        if (mode==='todo') emit({version:1,type:'navigate',page:'todayTodo'});
        if (mode==='wallpaper') document.querySelector('.lume-tabs [data-view="wallpaperLocal"]')?.click();
        const timer = setInterval(() => {
          const count = document.querySelectorAll('[data-tb-column="today"] [data-tb-card]').length;
          if (mode==='todo' && count===200 && !paging) {
            paging=true;
            document.querySelector('[data-tb-more="today"]')?.click();
          }
          const ready = mode==='about' ? document.querySelector('[data-settings-panel="about"]:not([hidden]) .application-settings__version') :
            mode==='todo' ? count===400 && document.querySelector('[data-tb-count-label]')?.textContent.includes('1000') :
            mode==='wallpaper' ? document.querySelector('.wallpaper-card[data-wallpaper-id^="fixture-"]') :
            document.querySelector('.lume-tabs [data-view="desktopBeauty"]');
          if (ready) { clearInterval(timer); requestAnimationFrame(() => requestAnimationFrame(() => notify(`ready:${mode}`))); }
        }, 35);
      });
    }
  };
})();
