import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness} from './component-settings-browser.mjs';

// Host-side query model for the board: full-store search, totals and stable
// pages. The native TodoBoard implements the same rules in todo_board.cpp.
function host({language,page,seed}){
  const listeners=new Set(),commands=[];
  const pad=v=>String(v).padStart(2,'0');
  const key=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const today=key(new Date(2026,10,5,22,0));
  const base={notes:'',completed:false,repeat:false,color:'none',time:'',end:'',allDay:true,days:1,frequency:'none',reminder:-1,subtasks:[]};
  const tasks=seed.map((item,index)=>({...base,id:item.id,title:item.title,notes:item.notes||'',completed:!!item.completed,
    date:item.date||today,endDate:item.date||today,color:item.color||'none',updatedAt:item.updatedAt??index}));
  let next=seed.length+1,view={filter:'all',search:'',day:today,todayLimit:200,laterLimit:200,doneLimit:40,agendaLimit:100,focusId:''};
  const emit=value=>listeners.forEach(listener=>listener({data:value}));
  const weekRange=now=>{const d=new Date(now+'T00:00:00'),offset=(d.getDay()+6)%7;const s=new Date(d);s.setDate(d.getDate()-offset);
    const e=new Date(s);e.setDate(s.getDate()+6);return [key(s),key(e)];};
  const matchesSearch=(task,q)=>!q||task.title.toLowerCase().includes(q)||task.notes.toLowerCase().includes(q);
  const matchesFilter=(task,[start,end])=>{
    if(view.filter==='today')return task.date===today||(!task.completed&&task.date&&task.date<today);
    if(view.filter==='week')return task.date>=start&&task.date<=end;
    if(view.filter==='overdue')return !task.completed&&task.date&&task.date<today;
    return true;
  };
  const openSort=(a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||(a.time||'99').localeCompare(b.time||'99')||a.title.localeCompare(b.title)||a.id.localeCompare(b.id);
  const doneSort=(a,b)=>(b.updatedAt-a.updatedAt)||a.id.localeCompare(b.id);
  const makePage=(list,limit,focus)=>{
    const total=list.length,prefix=Math.min(limit,total),items=list.slice(0,prefix);
    if(focus&&prefix<total){const pinned=list.slice(prefix).find(task=>task.id===focus);if(pinned)items.push(pinned);}
    return {total,shown:items.length,hasMore:total>prefix,items:items.map(task=>({...task,updatedAt:undefined}))};
  };
  const state=(result='snapshot',error='',requestId,addedId='')=>{
    const [start,end]=weekRange(today),q=view.search.trim().toLowerCase();
    const counts={total:tasks.length,open:0,completed:0,all:0,today:0,week:0,overdue:0,matching:0};
    const days={};
    for(const task of tasks){
      if(task.completed)counts.completed++;
      else{counts.open++;counts.all++;if(task.date&&task.date<=today)counts.today++;if(task.date>=start&&task.date<=end)counts.week++;if(task.date&&task.date<today)counts.overdue++;}
      if(task.date){const bucket=(days[task.date]??={total:0,open:0,completed:0,dots:[]});bucket.total++;
        if(task.completed)bucket.completed++;else{bucket.open++;if(bucket.dots.length<3)bucket.dots.push(task.color);}}
    }
    const matched=tasks.filter(task=>matchesSearch(task,q)&&matchesFilter(task,[start,end]));
    counts.matching=matched.length;
    const todayRows=[],laterRows=[],doneRows=[];
    for(const task of matched){if(task.completed)doneRows.push(task);else if(!task.date||task.date<=today)todayRows.push(task);else laterRows.push(task);}
    todayRows.sort(openSort);laterRows.sort(openSort);doneRows.sort(doneSort);
    const focus=addedId;
    const columns={today:makePage(todayRows,view.todayLimit,focus),later:makePage(laterRows,view.laterLimit,focus),done:makePage(doneRows,view.doneLimit,focus)};
    const agendaRows=tasks.filter(task=>task.date===view.day).slice().sort((a,b)=>Number(a.completed)-Number(b.completed)||(a.time||'99').localeCompare(b.time||'99')||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
    const agendaOpen=agendaRows.filter(task=>!task.completed).length;
    const agenda={date:view.day,...makePage(agendaRows,view.agendaLimit,focus),open:agendaOpen,completed:agendaRows.length-agendaOpen};
    const message={version:1,type:'todo-board-state',result,error,available:true,writable:true,today,revision:1,
      query:{...view,focusId:focus},counts,columns,days,agenda,
      tasks:[...columns.today.items,...columns.later.items,...columns.done.items]};
    if(requestId)message.requestId=requestId;
    if(addedId){const added=tasks.find(task=>task.id===addedId);const searchOk=matchesSearch(added,q),filterOk=matchesFilter(added,[start,end]);
      message.addedId=addedId;message.added={id:addedId,visible:searchOk&&filterOk,conflict:searchOk&&filterOk?'':searchOk?'filter':'search',
        column:!added.completed?(added.date&&added.date>today?'later':'today'):'done'};}
    return message;
  };
  const fixture=window.todoPages={commands};
  window.chrome={webview:{
    addEventListener(name,listener){if(name==='message')listeners.add(listener);},
    removeEventListener(name,listener){if(name==='message')listeners.delete(listener);},
    postMessage(command){
      commands.push(command);
      if(command==='v1|ready')queueMicrotask(()=>{
        emit({version:1,type:'app-settings-state',revision:1,language,performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},autostart:false,busy:false,error:''});
        emit({version:1,type:'navigate',page});
      });
      if(command?.scope!=='todo-board')return;
      const {version,scope,action,id,requestId,...fields}=command;
      queueMicrotask(()=>{
        if(action==='snapshot'){view={...view,...fields};return emit(state());}
        if(action==='add'){
          const task={...base,id:'n'+(next++),title:fields.title,notes:fields.notes||'',date:fields.date,endDate:fields.date,updatedAt:1e9};
          tasks.push(task);return emit(state('applied','',requestId,task.id));
        }
        const task=tasks.find(item=>item.id===id);
        if(!task)return emit(state('error','not-found',requestId));
        if(action==='complete')task.completed=true;
        else if(action==='restore')task.completed=false;
        else if(action==='delete')tasks.splice(tasks.indexOf(task),1);
        else if(action==='update'){
          if(fields.title!==undefined)task.title=fields.title;
          if(fields.notes!==undefined)task.notes=fields.notes;
          if(fields.date!==undefined){task.date=fields.date;task.endDate=fields.date;}
        }
        task.updatedAt=++fixture.clock;
        emit(state('applied','',requestId));
      });
    },
  }};
  fixture.clock=100;
}

const makeSeed=(count,{completed=false,day='2026-11-05',notesFor=()=>''}={})=>Array.from({length:count},(_,index)=>({
  id:(completed?'d':'o')+String(index).padStart(4,'0'),title:`Task ${String(index).padStart(4,'0')}`,completed,date:day,
  notes:notesFor(index),updatedAt:index,
}));

test('host-side pages keep totals, load more, search across pages and locate new tasks',{
  skip:process.env.LUME_UI_BROWSER_TESTS!=='1',timeout:180000,
},async t=>{
  const output=fileURLToPath(new URL('../../../build-artifacts/todo-board-pages-browser',import.meta.url));
  const harness=await createBrowserHarness(output);
  try{
    const open=async seed=>{
      const tab=await harness.browser.newPage({viewport:{width:1400,height:900},reducedMotion:'no-preference'});
      tab.setDefaultTimeout(15000);
      const errors=[];tab.on('pageerror',error=>errors.push(error.message));
      await tab.addInitScript(host,{language:'zh-CN',page:'todayTodo',seed});
      await tab.goto(harness.origin);
      const board=tab.locator('[data-todo-board]');await board.waitFor({state:'visible'});
      return {tab,board,errors};
    };
    await t.test('39/40/41 completed tasks: explicit count and load more',async()=>{
      for(const count of [39,40,41]){
        const {tab,board,errors}=await open(makeSeed(count,{completed:true}));
        await tab.waitForFunction(n=>document.querySelectorAll('[data-tb-column="done"] [data-tb-card]').length===Math.min(n,40),count);
        const done=board.locator('[data-tb-column="done"]');
        assert.match(await done.locator('[data-tb-count-label]').textContent(),new RegExp(`显示 ${Math.min(count,40)} / 共 ${count}`));
        assert.equal(await done.locator('.tb-badge').textContent(),String(count));
        assert.equal(await done.locator('[data-tb-more]').count(),count>40?1:0);
        if(count===41){
          await done.locator('[data-tb-more]').click();
          await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-column="done"] [data-tb-card]').length===41);
          assert.match(await done.locator('[data-tb-count-label]').textContent(),/显示 41 \/ 共 41/);
          assert.equal(await done.locator('[data-tb-more]').count(),0);
        }
        assert.deepEqual(errors,[]);await tab.close();
      }
    });
    await t.test('999/1000/1001 open tasks: stable pages by id, no duplicates or omissions',async()=>{
      const counts=(process.env.TODO_TEST_COUNTS||'999,1000,1001').split(',').map(Number);
      for(const count of counts){
        const {tab,board,errors}=await open(makeSeed(count));
        await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===200);
        for(;;){
          const more=board.locator('[data-tb-column="today"] [data-tb-more]');
          if(!(await more.count()))break;
          const before=await board.locator('[data-tb-column="today"] [data-tb-count-label]').textContent();
          await more.click();
          await tab.waitForFunction(old=>document.querySelector('[data-tb-column="today"] [data-tb-count-label]')?.textContent!==old,before);
        }
        const ids=await tab.evaluate(()=>[...document.querySelectorAll('[data-tb-card]')].map(node=>node.dataset.tbCard));
        assert.equal(ids.length,count);
        assert.equal(new Set(ids).size,count,'no duplicate IDs');
        assert.deepEqual([...ids].sort(),makeSeed(count).map(item=>item.id).sort(),'every task appears once');
        assert.deepEqual(errors,[]);await tab.close();
      }
    });
    await t.test('search covers title and notes beyond the first page',async()=>{
      const seed=makeSeed(1001);
      seed[1000]={...seed[1000],title:'Unique tail title',notes:'藏在末页的备注'};
      const {tab,board,errors}=await open(seed);
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===200);
      const search=board.locator('[data-tb-search]');
      await search.fill('tail title');
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===1);
      assert.equal(await board.locator('[data-tb-card]').first().getAttribute('data-tb-card'),'o1000');
      await search.fill('末页的备注');
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===1);
      assert.equal(await board.locator('[data-tb-card]').first().getAttribute('data-tb-card'),'o1000');
      await search.fill('');
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===200);
      assert.deepEqual(errors,[]);await tab.close();
    });
    await t.test('adding after 1,000 open tasks returns and locates the new ID; search conflict offers view-new',async()=>{
      const {tab,board,errors}=await open(makeSeed(1001));
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===200);
      await board.locator('[data-tb-new]').click();
      const form=board.locator('[data-tb-form]');await form.waitFor({state:'visible'});
      await form.locator('[data-tb-field="title"]').fill('Unique added tail');
      await form.locator('[data-tb-save]').click();
      await form.waitFor({state:'hidden'});
      await tab.waitForFunction(()=>[...document.querySelectorAll('[data-tb-card]')].some(node=>
        node.textContent.includes('Unique added tail')&&node.dataset.tbCard.startsWith('n')));
      const added=await tab.evaluate(()=>window.todoPages.commands.filter(command=>command?.action==='add').length);
      assert.equal(added,1);
      assert.match(await board.locator('[data-tb-column="today"] [data-tb-count-label]').textContent(),/显示 201 \/ 共 1002/);
      // With a conflicting search, saving shows 查看新增任务 and clicking it locates the task.
      const search=board.locator('[data-tb-search]');await search.fill('no-such-task');
      await tab.waitForFunction(()=>document.querySelectorAll('[data-tb-card]').length===0);
      await board.locator('[data-tb-new]').click();
      const conflictForm=board.locator('[data-tb-form]');await conflictForm.waitFor({state:'visible'});
      await conflictForm.locator('[data-tb-field="title"]').fill('Hidden by search');
      await conflictForm.locator('[data-tb-save]').click();
      await conflictForm.waitFor({state:'hidden'});
      const hint=board.locator('[data-tb-new-hint]');
      await hint.waitFor({state:'visible'});
      assert.match(await hint.textContent(),/查看新增任务/);
      await hint.locator('[data-tb-view-new]').click();
      await tab.waitForFunction(()=>[...document.querySelectorAll('[data-tb-card]')].some(node=>node.textContent.includes('Hidden by search')));
      assert.equal(await board.locator('[data-tb-search]').inputValue(),'');
      assert.equal(await hint.isVisible(),false);
      assert.deepEqual(errors,[]);await tab.close();
    });
  }finally{await harness.close();}
});
