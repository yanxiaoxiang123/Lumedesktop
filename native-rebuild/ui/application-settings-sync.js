// A save can lose its final reply even after startup has settled. Query once,
// then wait for a newer settled revision or an explicit read-only retry. A
// duplicate snapshot (including a busy one) is not evidence of success/failure.
export function createSettingsSaveCheck({requestSnapshot,onChange,schedule=setTimeout,cancel=clearTimeout,
  saveDelayMs=5000,checkDelayMs=2000}) {
  let timer=null,phase='';
  const stop=()=>{if(timer!==null)cancel(timer);timer=null;phase='';};
  const change=value=>{phase=value;onChange();};
  function check() {
    timer=schedule(()=>{timer=null;change('unknown');},checkDelayMs);
    change('checking');
    // A synchronous response may already have stopped this check.
    if(!requestSnapshot() && phase==='checking') {stop();change('unknown');}
  }
  return {
    get phase(){return phase;},
    begin(){if(!phase){phase='saving';timer=schedule(check,saveDelayMs);}},
    retry(){if(phase==='unknown')check();},
    stop,
  };
}

// One bounded snapshot request lane per manager document. Normal startup
// receives app-settings-state in the native state batch; entering Settings
// waits briefly for that batch before asking for a fallback snapshot. Busy
// replies do not settle the page, so the lane retries a few times at a fixed
// interval. It never retries writes and never overlaps snapshot requests.
export function createApplicationSettingsRequester({bridge,store,schedule=setTimeout,cancel=clearTimeout,
  initialDelayMs=200,retryDelayMs=1500,maxRequests=4}={}) {
  let timer=null,attempts=0,disposed=false,waiting=false;
  const stop=()=>{if(timer!==null){cancel(timer);timer=null;}};
  const canRetry=()=>!disposed&&!store.hasConfirmed&&attempts<maxRequests;
  const arm=delay=>{
    stop();
    if(!canRetry())return;
    timer=schedule(()=>{
      timer=null;
      if(!canRetry()){waiting=false;return;}
      ++attempts;
      let sent=false;
      try{sent=bridge?.applicationSettings?.('snapshot',{})===true;}catch{sent=false;}
      waiting=sent;
      if(attempts<maxRequests&&!store.hasConfirmed)arm(retryDelayMs);
    },delay);
  };
  const ensure=()=>{
    if(disposed||store.hasConfirmed)return;
    if(waiting&&timer===null&&canRetry()){arm(retryDelayMs);return;}
    if(timer===null)arm(attempts===0?initialDelayMs:retryDelayMs);
  };
  const unsubscribe=store.subscribe(change=>{
    if(!change.accepted||change.stale)return;
    if(change.confirmed){stop();attempts=0;waiting=false;}
    else if(change.busy){
      waiting=true;
      if(timer===null&&attempts<maxRequests)arm(retryDelayMs);
    }
  });
  return {
    ensure,
    requestNow() {
      if(disposed)return false;
      stop();
      let sent=false;
      try{sent=bridge?.applicationSettings?.('snapshot',{})===true;}catch{sent=false;}
      if(sent){
        attempts=1;waiting=true;
        if(!store.hasConfirmed)arm(retryDelayMs);
      } else waiting=false;
      return sent;
    },
    dispose() { disposed=true;stop();waiting=false;unsubscribe(); },
  };
}
