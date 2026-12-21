import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness} from './component-settings-browser.mjs';

function fixture({language,page}){
  const listeners=new Set();
  const tasks=[
    {id:'a',title:language==='en'?'Today task':'今天任务',notes:'',completed:false,repeat:false,color:'blue',date:'2026-11-05',endDate:'2026-11-05',time:'',end:'',allDay:true,days:1,frequency:'none',reminder:-1,subtasks:[]},
    {id:'b',title:language==='en'?'Later task':'之后任务',notes:'',completed:false,repeat:false,color:'green',date:'2026-11-08',endDate:'2026-11-08',time:'',end:'',allDay:true,days:1,frequency:'none',reminder:-1,subtasks:[]},
  ];
  const emit=value=>listeners.forEach(listener=>listener({data:value}));
  const state=(result='snapshot',error='',requestId)=>({version:1,type:'todo-board-state',result,error,available:true,writable:true,today:'2026-11-05',
    tasks:structuredClone(tasks),...(requestId===undefined?{}:{requestId})});
  window.chrome={webview:{
    addEventListener(name,listener){if(name==='message')listeners.add(listener);},
    removeEventListener(name,listener){if(name==='message')listeners.delete(listener);},
    postMessage(command){
      if(command==='v1|ready')queueMicrotask(()=>{
        emit({version:1,type:'app-settings-state',revision:1,language,performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},autostart:false,busy:false,error:''});
        emit({version:1,type:'navigate',page});
      });
      if(command?.scope!=='todo-board')return;
      const {action,requestId}=command;
      if(action==='complete'||action==='restore'){
        window.replyToTodoMutation=()=>{
          delete window.replyToTodoMutation;
          const task=tasks.find(item=>item.id===command.id);if(task)task.completed=action==='complete';
          emit(state('applied','',requestId));
        };
        return;
      }
      queueMicrotask(()=>emit(state(action==='snapshot'?'snapshot':'applied','',requestId)));
    },
  }};
}

const output=fileURLToPath(new URL('../../../build-artifacts/todo-board-responsive-browser',import.meta.url));

test('to-do board date entry remains reachable at medium widths and narrow columns switch explicitly',{
  skip:process.env.LUME_UI_BROWSER_TESTS!=='1',timeout:180000,
},async t=>{
  const harness=await createBrowserHarness(output);
  try{
    const open=async width=>{
      const tab=await harness.browser.newPage({viewport:{width,height:864},reducedMotion:'no-preference'});
      tab.setDefaultTimeout(10000);
      const errors=[];tab.on('pageerror',error=>errors.push(error.message));
      await tab.addInitScript(fixture,{language:'en',page:'todayTodo'});
      await tab.goto(harness.origin);
      const board=tab.locator('[data-todo-board]');await board.waitFor({state:'visible'});
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===2);
      return {tab,board,errors};
    };
    await t.test('date add button is hit-testable and opens the selected-date editor across widths',async()=>{
      for(const width of [900,901,960,1024,1152,1180,1181,1280,1440]){
        const {tab,board,errors}=await open(width);
        try{
          const toggle=board.locator('[data-tb-date-toggle]');
          const narrow=await toggle.isVisible();
          if(narrow){
            await toggle.click();
            await board.locator('.tb-side').waitFor({state:'visible'});
          }
          const add=board.locator('[data-tb-new-day="2026-11-05"]').first();
          assert.equal(await add.isVisible(),true,`${width}: date add button visible`);
          const hit=await add.evaluate(node=>{
            const rect=node.getBoundingClientRect();
            const center=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
            return {inside:center===node||node.contains(center),x:rect.left+rect.width/2,y:rect.top+rect.height/2,
              viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth};
          });
          assert.equal(hit.inside,true,`${width}: center hit ${JSON.stringify(hit)}`);
          assert.equal(hit.x>=0&&hit.x<=width&&hit.y>=0&&hit.y<=864,true,`${width}: center in viewport`);
          assert.equal(hit.overflow,false,`${width}: no horizontal overflow`);
          await add.click();
          const form=board.locator('[data-tb-form]');await form.waitFor({state:'visible'});
          assert.equal(await form.locator('[data-tb-field="date"]').inputValue(),'2026-11-05',`${width}: editor uses selected date`);
          await tab.keyboard.press('Escape');await form.waitFor({state:'hidden'});
          assert.deepEqual(errors,[]);
        }finally{await tab.close();}
      }
    });
    await t.test('narrow layout switches today/after/done with explicit counts and keyboard reschedule',async()=>{
      const {tab,board,errors}=await open(680);
      try{
        const tabs=board.locator('.tb-column-tabs');
        await tabs.waitFor({state:'visible'});
        assert.deepEqual(await tabs.locator('button').allTextContents(),['Today1','Upcoming1','Completed0']);
        assert.equal(await board.locator('[data-tb-column="today"]').isVisible(),true);
        assert.equal(await board.locator('[data-tb-column="later"]').isVisible(),false);
        await tabs.locator('[data-tb-mobile-column="later"]').click();
        assert.equal(await board.locator('[data-tb-column="later"]').isVisible(),true);
        assert.equal(await board.locator('[data-tb-column="today"]').isVisible(),false);
        // Keyboard reachable reschedule action focuses the date field.
        const card=board.locator('[data-tb-card="b"]');
        await card.locator('[data-tb-reschedule="b"]').focus();
        await tab.keyboard.press('Enter');
        const form=board.locator('[data-tb-form]');await form.waitFor({state:'visible'});
        assert.equal(await form.locator('[data-tb-field="date"]').evaluate(node=>node===document.activeElement),true);
        await tab.keyboard.press('Escape');await form.waitFor({state:'hidden'});
        // Hold each host reply until the keyboard interaction is complete.
        const toggle=board.locator('[data-tb-date-toggle]');await toggle.click();
        await board.locator('.tb-side').waitFor({state:'visible'});
        const checkbox=board.locator('.tb-agenda [data-tb-toggle="a"]');
        const title=board.locator('.tb-agenda [data-tb-edit="a"]');
        const hasFocus=locator=>locator.evaluate(node=>node===document.activeElement);
        const toggleAndWaitForReply=async({moveFocus,checked})=>{
          await checkbox.focus();
          const previous=await checkbox.elementHandle();
          await tab.keyboard.press('Space');
          await tab.waitForFunction(()=>typeof window.replyToTodoMutation==='function');
          assert.equal(await checkbox.getAttribute('aria-checked'),checked,'optimistic state while the reply is held');
          if(moveFocus)await tab.keyboard.press('Tab');
          const expectedFocus=moveFocus?title:checkbox;
          assert.equal(await hasFocus(expectedFocus),true,'focus before host reply');
          await tab.evaluate(()=>window.replyToTodoMutation());
          await tab.waitForFunction(node=>!node.isConnected,previous);
          assert.equal(await checkbox.getAttribute('aria-checked'),checked,'confirmed state after the agenda redraw');
          assert.equal(await hasFocus(expectedFocus),true,moveFocus?'focus stays on the title':'focus stays on the checkbox');
        };
        await toggleAndWaitForReply({moveFocus:false,checked:'true'});
        await toggleAndWaitForReply({moveFocus:true,checked:'false'});
        await tab.keyboard.press('Escape');
        await board.locator('.tb-side').waitFor({state:'hidden'});
        assert.equal(await tab.evaluate(()=>document.activeElement?.hasAttribute('data-tb-date-toggle')),true);
        assert.deepEqual(errors,[]);
      }finally{await tab.close();}
    });
  }finally{await harness.close();}
});
