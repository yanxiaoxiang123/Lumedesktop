import test from 'node:test';
import assert from 'node:assert/strict';
import {createApplicationSettingsStore} from '../application-settings-state.js';
import {createApplicationSettingsRequester,createSettingsSaveCheck} from '../application-settings-sync.js';

const settings=(revision,fields={})=>({version:1,type:'app-settings-state',revision,language:'zh-CN',uiTheme:'dark-violet',
  performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',
    remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},
  autostart:false,busy:false,error:'',...fields});

function clock() {
  let next=1;
  const tasks=new Map();
  return {
    schedule(fn,delay){const id=next++;tasks.set(id,{fn,delay});return id;},
    cancel(id){tasks.delete(id);},
    pending(){return tasks.size;},
    flush(delay){for(const [id,task] of [...tasks])if(task.delay<=delay){tasks.delete(id);task.fn();}},
  };
}

test('普通保存超时后只读一次，仍未知时允许串行复查，确认或卸载后停止',()=>{
  const timers=clock(),phases=[];
  let reads=0,send=true;
  const check=createSettingsSaveCheck({schedule:timers.schedule,cancel:timers.cancel,
    requestSnapshot:()=>{++reads;return send;},onChange:()=>phases.push(check.phase)});
  check.begin();check.begin();assert.equal(check.phase,'saving');
  assert.equal(timers.pending(),1);
  timers.flush(4999);assert.equal(reads,0);
  timers.flush(5000);check.retry();assert.equal(reads,1);
  timers.flush(2000);timers.flush(5000);assert.equal(timers.pending(),0);
  assert.deepEqual(phases,['checking','unknown']);
  send=false;check.retry();assert.equal(check.phase,'unknown');assert.equal(reads,2);
  send=true;check.retry();check.retry();assert.equal(reads,3);
  check.stop();assert.equal(timers.pending(),0);assert.equal(check.phase,'');
  check.begin();check.stop();timers.flush(5000);assert.equal(reads,3);
});

test('设置快照状态只接受新的有效 revision，并单独保留 busy 回执',()=>{
  const store=createApplicationSettingsStore();
  assert.equal(store.hasConfirmed,false);
  assert.equal(store.receive({type:'app-settings-state'}).accepted,false);
  const confirmed=store.receive(settings(1));
  assert.equal(confirmed.confirmed,true);
  assert.equal(store.current.revision,1);
  const busy=store.receive(settings(2,{busy:true}));
  assert.equal(busy.busy,true);
  assert.equal(store.current.revision,2);
  assert.equal(store.confirmed.revision,1);
  assert.equal(store.receive(settings(1)).stale,true);
  assert.equal(store.receive(settings(2,{busy:false})).stale,true,'duplicate revision is stale even when busy changes');
  assert.equal(store.receive(settings(3)).confirmed,true);
  assert.equal(store.current.revision,3);
  assert.equal(store.confirmed.revision,3);
  assert.equal(store.receive(settings(4,{busy:true})).busy,true);
  assert.equal(store.receive(settings(5)).confirmed,true);
  assert.equal(store.current.revision,5);
});

test('正常批次到达后进入和反复进入设置不请求快照',()=>{
  const store=createApplicationSettingsStore(),timers=clock(),commands=[];
  const bridge={applicationSettings:(action)=>{commands.push(action);return true;}};
  const requester=createApplicationSettingsRequester({bridge,store,schedule:timers.schedule,cancel:timers.cancel});
  store.receive(settings(1));
  requester.ensure();requester.ensure();requester.ensure();
  assert.equal(timers.pending(),0);
  assert.deepEqual(commands,[]);
  requester.dispose();
});

test('批次丢失时延迟请求一次，收到确认后停止后续重试',()=>{
  const store=createApplicationSettingsStore(),timers=clock(),commands=[];
  const bridge={applicationSettings:(action)=>{commands.push(action);return true;}};
  const requester=createApplicationSettingsRequester({bridge,store,schedule:timers.schedule,cancel:timers.cancel,
    initialDelayMs:200,retryDelayMs:1500,maxRequests:3});
  requester.ensure();requester.ensure();
  assert.equal(timers.pending(),1);
  assert.deepEqual(commands,[]);
  timers.flush(200);
  assert.deepEqual(commands,['snapshot']);
  assert.equal(timers.pending(),1);
  store.receive(settings(1));
  assert.equal(timers.pending(),0);
  timers.flush(1500);
  assert.deepEqual(commands,['snapshot']);
  requester.dispose();
});

test('超时、busy 和发送失败共用有限重试预算，手动重试不会并发',()=>{
  const store=createApplicationSettingsStore(),timers=clock(),commands=[];
  let accept=true,calls=0;
  const bridge={applicationSettings:(action)=>{++calls;if(accept)commands.push(action);return accept;}};
  const requester=createApplicationSettingsRequester({bridge,store,schedule:timers.schedule,cancel:timers.cancel,
    initialDelayMs:200,retryDelayMs:100,maxRequests:3});
  requester.ensure();timers.flush(200); // accepted, no reply
  timers.flush(100); // accepted, busy arrives afterwards
  store.receive(settings(1,{busy:true})); // resets timer scheduling only if none
  timers.flush(100); // third attempt
  assert.equal(commands.length,3);
  accept=false;
  store.receive(settings(2)); // settled state ends the lane
  assert.equal(timers.pending(),0);
  requester.ensure();timers.flush(1000);
  assert.equal(commands.length,3,'settled state never triggers more automatic requests');
  assert.equal(requester.requestNow(),false);
  assert.equal(calls,4);
  assert.equal(timers.pending(),0);
  accept=true;
  store.receive(settings(3,{busy:true}));
  assert.equal(requester.requestNow(),true);
  assert.equal(commands.length,4);
  requester.dispose();
  assert.equal(timers.pending(),0);
});

test('挂载卸载后取消计时器，重开的新状态实例不继承旧状态',()=>{
  const first=createApplicationSettingsStore(),timers=clock();
  const one=createApplicationSettingsRequester({bridge:{applicationSettings:()=>true},store:first,
    schedule:timers.schedule,cancel:timers.cancel,initialDelayMs:200});
  one.ensure();assert.equal(timers.pending(),1);
  one.dispose();assert.equal(timers.pending(),0);
  const second=createApplicationSettingsStore();
  assert.equal(second.hasConfirmed,false);
  assert.equal(second.receive(settings(1)).confirmed,true);
  assert.equal(second.current.revision,1);
});
