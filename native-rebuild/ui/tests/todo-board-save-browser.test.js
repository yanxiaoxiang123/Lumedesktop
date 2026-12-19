import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness} from './component-settings-browser.mjs';

// In-memory host for the shared to-do board: long edits, busy/too-large
// replies, held acknowledgements and delivery failures.
function fixture({language,page}){
  // Speed up only the board's 10-second unconfirmed deadline.
  const originalSetTimeout=window.setTimeout.bind(window);
  window.setTimeout=(callback,delay,...args)=>originalSetTimeout(callback,delay===10000?180:delay,...args);
  const listeners=new Set(),commands=[];
  const tasks=[];
  let nextTask=1,appliedAdds=0;
  const appliedRequestIds=new Set();
  const held=[];
  const base={notes:'',completed:false,repeat:false,color:'none',time:'',end:'',allDay:true,days:1,
    endDate:'2026-11-12',frequency:'none',reminder:-1,subtasks:[]};
  const emit=value=>listeners.forEach(listener=>listener({data:value}));
  const state=(result='snapshot',error='',requestId)=>({version:1,type:'todo-board-state',result,error,
    available:true,writable:true,today:'2026-11-12',tasks:structuredClone(tasks),
    ...(requestId===undefined?{}:{requestId})});
  const host=window.todoReliability={commands,appliedAdds:()=>appliedAdds,appliedRequestIds,
    busyNext:false,tooLargeNext:false,hold:false,throwNext:false,held:()=>held.length,
    flushHeld(){const pending=held.splice(0);for(const complete of pending)complete();}};
  const apply=(action,fields,requestId)=>{
    if(appliedRequestIds.has(requestId))return emit(state('applied','',requestId));
    if(action==='add'){
      const task={...base,...structuredClone(fields),id:'t'+(nextTask++),repeat:!!fields.frequency&&fields.frequency!=='none'};
      tasks.unshift(task);++appliedAdds;appliedRequestIds.add(requestId);
    }else if(action==='update'){
      const task=tasks.find(item=>item.id===fields.id);if(!task)return emit(state('error','not-found',requestId));
      const {id,...changes}=structuredClone(fields);Object.assign(task,changes);appliedRequestIds.add(requestId);
    }else if(action==='complete'||action==='restore'){
      const task=tasks.find(item=>item.id===fields.id);if(!task)return emit(state('error','not-found',requestId));
      task.completed=action==='complete';appliedRequestIds.add(requestId);
    }else if(action==='delete'){
      const index=tasks.findIndex(item=>item.id===fields.id);if(index<0)return emit(state('error','not-found',requestId));
      tasks.splice(index,1);appliedRequestIds.add(requestId);
    }
    emit(state('applied','',requestId));
  };
  window.chrome={webview:{
    addEventListener(name,listener){if(name==='message')listeners.add(listener);},
    removeEventListener(name,listener){if(name==='message')listeners.delete(listener);},
    postMessage(command){
      if(host.throwNext){host.throwNext=false;throw new Error('delivery failed');}
      commands.push(command);
      if(command==='v1|ready')queueMicrotask(()=>{
        emit({version:1,type:'app-settings-state',revision:1,language,performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},autostart:false,busy:false,error:''});
        emit({version:1,type:'navigate',page});
      });
      if(command?.scope!=='todo-board')return;
      const {version,scope,action,id,requestId,...fields}=command;
      queueMicrotask(()=>{
        if(action==='snapshot')return emit(state());
        if(host.busyNext){host.busyNext=false;return emit(state('error','busy',requestId));}
        if(host.tooLargeNext){host.tooLargeNext=false;return emit(state('error','too-large',requestId));}
        const complete=()=>apply(action,fields,requestId);
        if(host.hold){held.push(complete);return;}
        complete();
      });
    },
  }};
}

test('to-do saves confirm long edits, surface busy/delivery failures and retry without duplicates',{
  skip:process.env.LUME_UI_BROWSER_TESTS!=='1',timeout:120000,
},async()=>{
  const output=fileURLToPath(new URL('../../../build-artifacts/todo-board-save-browser',import.meta.url));
  const harness=await createBrowserHarness(output);
  try{
    const tab=await harness.browser.newPage({viewport:{width:1100,height:864},reducedMotion:'no-preference'});
    tab.setDefaultTimeout(10000);
    const errors=[];tab.on('pageerror',error=>errors.push(error.message));
    await tab.addInitScript(fixture,{language:'zh-CN',page:'todayTodo'});
    await tab.goto(harness.origin);
    const board=tab.locator('[data-todo-board]');await board.waitFor({state:'visible'});
    await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===0);
    const openSheet=async title=>{
      await board.locator('[data-tb-new]').click();
      const form=board.locator('[data-tb-form]');await form.waitFor({state:'visible'});
      await form.locator('[data-tb-field="title"]').fill(title);
      return form;
    };
    const sendCommands=async()=>tab.evaluate(()=>window.todoReliability.commands.filter(command=>command?.scope==='todo-board'));

    // 9,000 ASCII letters: JSON.stringify is ~9,146 UTF-16 units, past the old
    // 8,192-unit application limit.
    let form=await openSheet('长备注九千');
    await form.locator('[data-tb-more]').click();
    await form.locator('[data-tb-field="notes"]').fill('a'.repeat(9000));
    await form.locator('[data-tb-save]').click();
    await form.waitFor({state:'hidden'});
    let adds=(await sendCommands()).filter(command=>command.action==='add');
    assert.equal(adds.length,1);
    assert.equal(adds[0].notes.length,9000);
    assert.ok(JSON.stringify(adds[0]).length>9140,`serialized edit ${JSON.stringify(adds[0]).length}`);
    assert.equal(await board.locator('[data-tb-card]').count(),1);

    // 4,500 double quotes escape to >9,000 units in the real page object.
    form=await openSheet('转义备注');
    await form.locator('[data-tb-more]').click();
    await form.locator('[data-tb-field="notes"]').fill('"'.repeat(4500));
    await form.locator('[data-tb-save]').click();
    await form.waitFor({state:'hidden'});
    adds=(await sendCommands()).filter(command=>command.action==='add');
    assert.equal(adds.length,2);
    assert.equal(adds[1].notes,'"'.repeat(4500));
    assert.ok(JSON.stringify(adds[1]).length>9150,`escaped edit ${JSON.stringify(adds[1]).length}`);

    // Busy reply: explicit reason, draft kept, retry saves once.
    await tab.evaluate(()=>{window.todoReliability.busyNext=true;});
    form=await openSheet('忙碌重试');
    await form.locator('[data-tb-save]').click();
    await form.locator('[data-tb-sheet-error]').waitFor({state:'visible'});
    assert.match(await form.locator('[data-tb-sheet-error]').textContent(),/稍后重试|busy/i);
    assert.equal(await form.locator('[data-tb-field="title"]').inputValue(),'忙碌重试');
    const beforeBusyRetry=await tab.evaluate(()=>window.todoReliability.appliedAdds());
    await form.locator('[data-tb-save]').click();
    await form.waitFor({state:'hidden'});
    assert.equal(await tab.evaluate(()=>window.todoReliability.appliedAdds()),beforeBusyRetry+1);

    // Too-large reply: explicit reason and draft kept.
    await tab.evaluate(()=>{window.todoReliability.tooLargeNext=true;});
    form=await openSheet('过长拒绝');
    await form.locator('[data-tb-save]').click();
    await form.locator('[data-tb-sheet-error]').waitFor({state:'visible'});
    assert.match(await form.locator('[data-tb-sheet-error]').textContent(),/过长|too long/i);
    assert.equal(await form.locator('[data-tb-field="title"]').inputValue(),'过长拒绝');
    await form.locator('[data-tb-save]').click();
    await form.waitFor({state:'hidden'});

    // Delayed acknowledgement: timeout shows unconfirmed, retry reuses the
    // request id, and the late reply closes the sheet without a duplicate.
    await tab.evaluate(()=>{window.todoReliability.hold=true;});
    form=await openSheet('延迟回执');
    await form.locator('[data-tb-save]').click();
    await tab.waitForFunction(()=>document.querySelector('[data-tb-form]')?.getAttribute('aria-busy')==='true');
    assert.match(await form.locator('[data-tb-save-label]').textContent(),/保存中|Saving/i,'pending save is stated in place');
    await tab.waitForFunction(()=>document.querySelector('[data-tb-sheet-error]')?.textContent.length>0);
    assert.match(await form.locator('[data-tb-sheet-error]').textContent(),/暂未收到保存确认|unconfirmed/i);
    assert.equal(await board.locator('[data-tb-check]').isVisible(),true,'unconfirmed save offers an explicit check entry');
    const beforeRetry=(await sendCommands()).filter(command=>command.action==='add').at(-1);
    await form.locator('[data-tb-save]').click();
    await tab.waitForFunction(()=>window.todoReliability.held()===2);
    const retried=(await sendCommands()).filter(command=>command.action==='add');
    assert.equal(retried.at(-1).requestId,beforeRetry.requestId,'retry reuses the original request id');
    await tab.evaluate(()=>{window.todoReliability.hold=false;window.todoReliability.flushHeld();});
    await form.waitFor({state:'hidden'});
    assert.equal(await tab.evaluate(()=>window.todoReliability.appliedAdds()),await tab.locator('[data-tb-card]').count());
    assert.equal(await board.locator('[data-tb-card]').filter({hasText:'延迟回执'}).count(),1,'retry did not add twice');

    // Delivery failure: bridge returns false, error is immediate and the draft stays.
    await tab.evaluate(()=>{window.todoReliability.throwNext=true;});
    form=await openSheet('投递失败');
    await form.locator('[data-tb-save]').click();
    await form.locator('[data-tb-sheet-error]').waitFor({state:'visible'});
    assert.match(await form.locator('[data-tb-sheet-error]').textContent(),/桌面宿主未连接|disconnected/i);
    assert.equal(await form.locator('[data-tb-field="title"]').inputValue(),'投递失败');
    await form.locator('[data-tb-save]').click();
    await form.waitFor({state:'hidden'});
    assert.equal(await board.locator('[data-tb-card]').filter({hasText:'投递失败'}).count(),1);
    assert.deepEqual(errors,[]);
    await tab.close();
  }finally{await harness.close();}
});
