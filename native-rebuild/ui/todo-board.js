// Shared to-do board for the Dynamic Island "待办" page and the desktop to-do
// list page. Every board reads and writes the one native to-do store (the same
// tasks as the calendar, the desktop list and the island), so all views agree.
import {escapeHTML as h} from './dom.js';
import {t} from './localization.js';

import {COLOR_RGB,toKey,fromKey,addDays,weekdays,weekdayName,dayLabel,weekRange,icon} from './todo-common.js';
import {openTodoSheet,draftOf} from './todo-sheet.js';
import {
  validTodoBoardCommand,todoBoardSerializedLength,TODO_BOARD_MAX_SERIALIZED_LENGTH,
  TODO_BOARD_OPEN_PAGE_SIZE,TODO_BOARD_DONE_PAGE_SIZE,TODO_BOARD_AGENDA_PAGE_SIZE,TODO_BOARD_MAX_LIMIT,
} from './todo-board-protocol.js';
export {validTodoBoardCommand,validTodoBoardState} from './todo-board-protocol.js';

const columns=()=>[
  {key:'today',label:t('今天','Today'),hint:t('今天与已逾期','Today and overdue'),dot:'#5b7bea'},
  {key:'later',label:t('计划中','Upcoming'),hint:t('之后的安排','Later this month and beyond'),dot:'#b48cff'},
  {key:'done',label:t('已完成','Completed'),hint:t('最近完成','Recently finished'),dot:'#3fcf8e'},
];
const filters=()=>[['all',t('全部','All')],['today',t('今天','Today')],['week',t('本周','This week')],['overdue',t('已逾期','Overdue')]];
const pageSizes={today:TODO_BOARD_OPEN_PAGE_SIZE,later:TODO_BOARD_OPEN_PAGE_SIZE,done:TODO_BOARD_DONE_PAGE_SIZE,agenda:TODO_BOARD_AGENDA_PAGE_SIZE};

export function todoBoardMarkup(variant='page'){
  return `<section class="todo-board todo-board--${h(variant)}" data-todo-board aria-label="${t('待办','To-dos')}"></section>`;
}

function errorText(code){
  return {'read-only':t('待办当前为只读，暂时无法修改','To-dos are read-only right now'),'invalid-time':t('日期或时间无效','That date or time is not valid'),
    'not-found':t('这条待办已被删除或修改','This task was changed or removed elsewhere'),limit:t('待办数据已达存储上限，未保存更改；请减少内容或从本地数据目录的备份恢复','The to-do store reached its storage limit; changes were not saved. Reduce content or restore a backup from the local data folder.'),
    'too-large':t('任务内容过长，请减少备注或子任务后再保存','This task is too long to save. Shorten its notes or sub-steps.'),
    busy:t('待办正在处理其他保存，请稍后重试','The to-do list is busy saving. Try again shortly.'),
    unavailable:t('桌面宿主未连接，修改没有保存','Desktop host disconnected; changes were not saved'),stale:t('时区已变化，请重试','The time zone changed; try again'),
    unconfirmed:t('暂未收到保存确认，请先检查待办列表','Save is unconfirmed. Check the task list first.') }[code]||
    (code?t('保存失败，请重试','Could not save; please try again'):'');
}

// One controller per content root; boards are re-rendered from shared data.
export function mountTodoBoards(root,{bridge,notify=()=>{}}={}){
  const doc=root.ownerDocument,view=doc.defaultView;
  let data={available:false,writable:false,today:toKey(new Date()),tasks:[],loaded:false,server:false,
    counts:null,columns:null,days:null,agenda:null,query:null,revision:-1,taskMap:new Map()};
  // Seeded per page load so a reloaded page does not reuse a request id the
  // host may still remember as applied.
  let requestId=Math.floor(Math.random()*0x7ffffffe)+1,lastError='',refreshFrame=null,disposed=false;
  const nextRequestId=()=>{requestId=requestId>=0xffffffff?1:requestId+1;return requestId;};
  const pending=new Map();
  const refreshPending=new Map();
  const ui=new WeakMap();
  const send=(action,fields={},onResult,assignedRequestId)=>{
    const mutation=action!=='snapshot'&&action!=='open';
    let id=0;
    if(mutation){id=assignedRequestId??nextRequestId();fields={...fields,requestId:id};}
    if(!validTodoBoardCommand(action,fields)){onResult?.('invalid');return false;}
    if(mutation){
      // Check the encoded JSON length, including escapes, before handing the
      // message to WebView2. The host independently enforces the same bound.
      if(todoBoardSerializedLength(action,fields)>TODO_BOARD_MAX_SERIALIZED_LENGTH){
        const prior=pending.get(id);if(prior){view.clearTimeout(prior.timer);pending.delete(id);}
        lastError='too-large';onResult?.(lastError);boards().forEach(refresh);return false;
      }
      const prior=pending.get(id);
      if(prior)view.clearTimeout(prior.timer);
      const timer=view.setTimeout(()=>{
        const request=pending.get(id);if(!request)return;
        // Keep the entry so a delayed acknowledgement can still settle the
        // draft, and so a retry reuses the same request id.
        request.timedOut=true;lastError='unconfirmed';
        request.onResult?.(lastError);
        boards().forEach(refresh);send('snapshot');
      },10000);
      pending.set(id,{onResult,timer,timedOut:false,action});
    }
    let sent=false;try{sent=bridge?.todoBoard?.(action,fields)===true;}catch{sent=false;}
    if(!sent&&action!=='snapshot'){
      if(mutation){const request=pending.get(id);if(request){view.clearTimeout(request.timer);pending.delete(id);}}
      lastError='unavailable';onResult?.(lastError);boards().forEach(refresh);
    }else if(mutation&&pending.size){boards().forEach(board=>board.setAttribute('aria-busy','true'));}
    return sent;
  };
  const boards=()=>[...root.querySelectorAll('[data-todo-board]')];
  const stateOf=board=>{
    let s=ui.get(board);
    if(!s){const today=data.today;s={filter:'all',search:'',expanded:new Set(),selected:today,month:today.slice(0,7),adding:null,sheet:null,drag:null,built:false,dateOpen:false,mobileColumn:'today',
      limits:{...pageSizes},focusId:'',locateId:null,newTask:null};ui.set(board,s);}
    return s;
  };
  // --- derived data --------------------------------------------------------
  const today=()=>data.today||toKey(new Date());
  const snapshotFields=s=>({filter:s.filter,search:s.search,day:s.selected,
    todayLimit:s.limits.today,laterLimit:s.limits.later,doneLimit:s.limits.done,agendaLimit:s.limits.agenda,
    focusId:s.focusId||''});
  const requestView=board=>{
    const s=stateOf(board);
    if(data.server||!data.loaded){
      const fields=snapshotFields(s);
      s.focusId='';
      return send('snapshot',fields);
    }
    refresh(board);
    return true;
  };
  const columnOf=task=>task.completed?'done':!task.date||task.date<=today()?'today':'later';
  const matchesSearch=(task,query)=>!query||task.title.toLowerCase().includes(query)||(task.notes||'').toLowerCase().includes(query);
  const matchesFilter=(task,filter,now,[weekStart,weekEnd])=>{
    if(filter==='today')return task.date===now||(!task.completed&&task.date&&task.date<now);
    if(filter==='week')return task.date>=weekStart&&task.date<=weekEnd;
    if(filter==='overdue')return !task.completed&&task.date&&task.date<now;
    return true;
  };
  const sortOpen=(a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||(a.time||'99').localeCompare(b.time||'99')||
    a.title.localeCompare(b.title)||String(a.id).localeCompare(String(b.id));
  function makePage(list,limit,focusId){
    const total=list.length,prefix=Math.min(Math.max(0,limit),total);
    const items=list.slice(0,prefix);
    if(focusId&&prefix<total){
      const pinned=list.slice(prefix).find(task=>task.id===focusId);
      if(pinned)items.push(pinned);
    }
    return {total,shown:items.length,hasMore:total>prefix,items};
  }
  // Fallback projection for hosts/fixtures that only send the legacy tasks
  // list. Real hosts answer the query themselves with totals and pages.
  function legacyView(s){
    const now=today(),range=weekRange(now),query=s.search.trim().toLowerCase();
    const counts={total:data.tasks.length,open:0,completed:0,all:0,today:0,week:0,overdue:0,matching:0};
    const dayMap=new Map();
    const original=new Map();
    data.tasks.forEach((task,index)=>{
      original.set(task,index);
      if(task.completed)counts.completed++;
      else{
        counts.open++;counts.all++;
        if(task.date&&task.date<=now)counts.today++;
        if(task.date>=range[0]&&task.date<=range[1])counts.week++;
        if(task.date&&task.date<now)counts.overdue++;
      }
      if(task.date){
        let bucket=dayMap.get(task.date);
        if(!bucket){bucket={total:0,open:0,completed:0,dots:[]};dayMap.set(task.date,bucket);}
        bucket.total++;
        if(task.completed)bucket.completed++;
        else{bucket.open++;if(bucket.dots.length<3)bucket.dots.push(task.color);}
      }
    });
    const matched=data.tasks.filter(task=>matchesSearch(task,query)&&matchesFilter(task,s.filter,now,range));
    counts.matching=matched.length;
    const focusId=s.locateId||s.focusId||'';
    const byColumn={today:[],later:[],done:[]};
    for(const task of matched)byColumn[columnOf(task)].push(task);
    byColumn.today.sort(sortOpen);byColumn.later.sort(sortOpen);
    byColumn.done.sort((a,b)=>(Number(b.updatedAt||0)-Number(a.updatedAt||0))||
      ((original.get(a)??0)-(original.get(b)??0))||String(a.id).localeCompare(String(b.id)));
    const page=(key,focusHere)=>makePage(byColumn[key],s.limits[key],focusHere?focusId:'');
    const agendaList=data.tasks.filter(task=>task.date===s.selected).slice().sort((a,b)=>
      Number(a.completed)-Number(b.completed)||(a.time||'99').localeCompare(b.time||'99')||
      a.title.localeCompare(b.title)||String(a.id).localeCompare(String(b.id)));
    const agendaOpen=agendaList.filter(task=>!task.completed).length;
    return {
      counts,
      columns:{today:page('today',true),later:page('later',true),done:page('done',true)},
      days:Object.fromEntries(dayMap),
      agenda:{date:s.selected,...makePage(agendaList,s.limits.agenda,focusId),open:agendaOpen,completed:agendaList.length-agendaOpen},
    };
  }
  const viewOf=board=>{
    if(data.server&&data.counts&&data.columns&&data.days&&data.agenda)
      return {counts:data.counts,columns:data.columns,days:data.days,agenda:data.agenda};
    return legacyView(stateOf(board));
  };
  // --- rendering -----------------------------------------------------------
  function shell(board){
    const s=stateOf(board);
    board.innerHTML=`
      <header class="tb-head">
        <div class="tb-head__title"><h2>${t('待办','To-dos')}</h2><p data-tb-summary></p></div>
        <div class="tb-head__tools">
          <label class="tb-search">${icon.search}<input type="search" data-tb-search placeholder="${t('搜索任务','Search tasks')}" value="${h(s.search)}" autocomplete="off" spellcheck="false"></label>
          <button type="button" class="tb-primary" data-tb-new>${icon.plus}<span>${t('新建待办','New task')}</span></button>
        </div>
      </header>
      <div class="tb-toolbar">
        <div class="tb-filters" role="tablist" aria-label="${t('筛选','Filter')}">${filters().map(([key,label])=>
          `<button type="button" role="tab" data-tb-filter="${key}" aria-selected="${s.filter===key}">${label}<span data-tb-count="${key}"></span></button>`).join('')}<i class="tb-filters__thumb" aria-hidden="true"></i></div>
        <div class="tb-column-tabs" role="tablist" aria-label="${t('任务列','Task columns')}">${columns().map(column=>`<button type="button" role="tab" data-tb-mobile-column="${column.key}" aria-selected="false">${h(column.label)}<span data-tb-mobile-count="${column.key}"></span></button>`).join('')}</div>
        <button type="button" class="tb-soft tb-date-toggle" data-tb-date-toggle aria-expanded="false">${icon.clock}<span>${t('日期','Date')}</span><span data-tb-date-label></span></button>
        <div class="tb-new-hint" data-tb-new-hint hidden><span data-tb-new-hint-text></span><button type="button" class="tb-link" data-tb-view-new>${t('查看新增任务','View new task')}</button></div>
        <p class="tb-banner" data-tb-banner role="status" hidden></p>
        <button type="button" class="tb-link" data-tb-check hidden>${t('重新检查','Check again')}</button>
      </div>
      <div class="tb-main">
        <div class="tb-columns" data-tb-columns></div>
        <aside class="tb-side" data-tb-side aria-label="${t('日历','Calendar')}"></aside>
      </div>
      <div class="tb-sheet" data-tb-sheet hidden></div>`;
    s.built=true;
  }
  // Progress chip that expands the task's sub-steps in place.
  function stepsRow(task,s){
    const steps=task.subtasks||[];if(!steps.length)return '';
    const done=steps.filter(step=>step.completed).length,open=s.expanded.has(task.id);
    return `<div class="tb-sub${open?' is-open':''}">
      <button type="button" class="tb-sub__chip${done===steps.length?' is-complete':''}" data-tb-steps-toggle="${h(task.id)}" aria-expanded="${open}" aria-label="${h(t(`子任务 ${done}/${steps.length}`,`Sub-steps ${done} of ${steps.length}`))}">
        ${icon.steps}<span>${done}/${steps.length}</span><i style="--p:${done/steps.length}"></i>${icon.chevron}</button>
      <div class="tb-collapse${open?' is-open':''}"><div class="tb-collapse__inner"><ul class="tb-sub__list">${open?steps.map(step=>`<li class="${step.completed?'is-done':''}">
        <button type="button" class="tb-step-check" data-tb-step-check="${h(task.id)}" data-step="${h(step.id)}" role="checkbox" aria-checked="${step.completed}" aria-label="${h(step.title)}" ${data.writable?'':'disabled'}>${icon.check}</button>
        <span>${h(step.title)}</span></li>`).join(''):''}</ul></div></div>
    </div>`;
  }
  function card(task,s){
    const overdue=!task.completed&&task.date&&task.date<today();
    const span=task.days>1&&task.endDate?`${dayLabel(task.date,today())} – ${dayLabel(task.endDate,today())}`:dayLabel(task.date,today());
    const when=[span,task.allDay?t('全天','All day'):task.time].filter(Boolean).join(' ');
    return `<article class="tb-card${task.completed?' is-done':''}${overdue?' is-overdue':''}" data-tb-card="${h(task.id)}" draggable="${data.writable}" style="--tc:${COLOR_RGB[task.color]||'rgba(255,255,255,.34)'}">
      <button type="button" class="tb-check" data-tb-toggle="${h(task.id)}" role="checkbox" aria-checked="${task.completed}" aria-label="${h(task.completed?t('标记为未完成','Mark as not done'):t('完成','Complete'))} ${h(task.title)}" ${data.writable?'':'disabled'}>${icon.check}</button>
      <button type="button" class="tb-card__body" data-tb-edit="${h(task.id)}">
        <span class="tb-card__title">${h(task.title)}</span>
        <span class="tb-card__meta"><span class="tb-chip${overdue?' is-overdue':''}">${icon.clock}${h(overdue?t('逾期 · ','Overdue · ')+when:when)}</span>${task.repeat?`<span class="tb-meta-icon" title="${t('重复','Repeats')}">${icon.repeat}</span>`:''}${task.notes?`<span class="tb-meta-icon" title="${t('有备注','Has notes')}">${icon.note}</span>`:''}${task.reminder>=0?`<span class="tb-meta-icon" title="${t('有提醒','Reminder set')}">${icon.bell}</span>`:''}${task.color!=='none'?`<i class="tb-dot" aria-hidden="true"></i>`:''}</span>
      </button>
      <span class="tb-card__actions">
        <button type="button" data-tb-reschedule="${h(task.id)}" aria-label="${t('改期','Reschedule')}" title="${t('改期','Reschedule')}" ${data.writable?'':'disabled'}>${icon.clock}</button>
        <button type="button" data-tb-delete="${h(task.id)}" aria-label="${t('删除','Delete')}" title="${t('删除','Delete')}" ${data.writable?'':'disabled'}>${icon.trash}</button>
      </span>
      ${stepsRow(task,s)}
    </article>`;
  }
  function renderColumns(board,s,projection){
    const host=board.querySelector('[data-tb-columns]');
    const markup=columns().map(column=>{
      const page=projection.columns[column.key]||{items:[],total:0,shown:0,hasMore:false};
      const items=page.items||[];
      const total=page.total??items.length,shown=page.shown??items.length;
      const adding=s.adding===column.key;
      return `<section class="tb-column" data-tb-column="${column.key}" style="--dot:${column.dot}" aria-label="${h(column.label)}">
        <header class="tb-column__head"><i aria-hidden="true"></i><h3>${h(column.label)}</h3><span class="tb-badge">${total}</span><span class="tb-column__count" data-tb-count-label>${h(t(`显示 ${shown} / 共 ${total}`,`Showing ${shown} of ${total}`))}</span>
          ${column.key!=='done'&&data.writable?`<button type="button" class="tb-icon" data-tb-add="${column.key}" aria-label="${t('添加任务','Add task')}">${icon.plus}</button>`:''}</header>
        <div class="tb-column__list" data-tb-drop="${column.key}">
          ${adding?`<form class="tb-quick" data-tb-quick="${column.key}"><input data-tb-quick-input maxlength="500" placeholder="${column.key==='today'?t('今天要做什么？','What needs doing today?'):t('明天要做什么？','What’s next for tomorrow?')}" value="${h(s.addingText||'')}" autocomplete="off" ${s.quickPending?'readonly':''}><span>${s.quickPending?t('正在保存…','Saving…'):t('回车添加','Enter to add')}</span></form>`:
            column.key!=='done'&&data.writable?`<button type="button" class="tb-ghost" data-tb-add="${column.key}">${icon.plus}${t('添加任务','Add task')}</button>`:''}
          ${items.map(task=>card(task,s)).join('')}
          ${page.hasMore?`<button type="button" class="tb-ghost tb-more" data-tb-more="${column.key}" aria-label="${h(t(`加载更多${column.label}任务`,`Load more ${column.label} tasks`))}">${icon.chevron}${t('加载更多','Load more')}</button>`:''}
          ${items.length?'':`<p class="tb-column__empty">${column.key==='done'?t('完成的任务会出现在这里','Finished tasks appear here'):t('拖动任务到这里','Drop tasks here')}</p>`}
        </div>
      </section>`;
    }).join('');
    if(markup===s.columnsMarkup)return;
    // Capture per-column scroll anchors and keyboard focus before replacing
    // the column DOM so a host update keeps the user in the same place.
    const scrollAnchors=new Map();
    for(const column of host.querySelectorAll('[data-tb-column]')){
      const list=column.querySelector('.tb-column__list');if(!list)continue;
      const listRect=list.getBoundingClientRect();let anchor='',offset=0,best=Infinity;
      for(const node of list.querySelectorAll('[data-tb-card]')){
        const rect=node.getBoundingClientRect();
        if(rect.bottom<=listRect.top)continue;
        const top=rect.top-listRect.top;
        if(top<best){best=top;anchor=node.dataset.tbCard;offset=top;}
      }
      scrollAnchors.set(column.dataset.tbColumn,{scrollTop:list.scrollTop,anchor,offset});
    }
    const active=doc.activeElement;
    let focusSpec=null,beforeOrder=[];
    for(const node of host.querySelectorAll('[data-tb-card]'))beforeOrder.push(node.dataset.tbCard);
    if(active&&active!==doc.body&&board.contains(active)){
      const button=active.closest?.('button'),card=button?.closest?.('[data-tb-card]');
      if(button&&card&&button.dataset){
        const key=['tbToggle','tbEdit','tbDelete','tbStepsToggle','tbStepCheck'].find(name=>button.dataset[name]!==undefined);
        if(key)focusSpec={key,value:button.dataset[key],card:card.dataset.tbCard,step:button.dataset.step||''};
      }
    }
    s.columnsMarkup=markup;
    const animate=host.querySelectorAll('[data-tb-card]').length<=200&&!view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const measured=animate?new Map([...host.querySelectorAll('[data-tb-card]')].map(node=>[node.dataset.tbCard,node.getBoundingClientRect()])):null;
    host.innerHTML=markup;
    if(s.adding){
      const input=host.querySelector('[data-tb-quick-input]');
      if(input){input.focus({preventScroll:true});input.setSelectionRange(input.value.length,input.value.length);}
    }
    for(const [key,saved] of scrollAnchors){
      const list=host.querySelector('[data-tb-column="'+key+'"] .tb-column__list');if(!list)continue;
      list.scrollTop=saved.scrollTop;
      if(saved.anchor){
        const card=[...list.querySelectorAll('[data-tb-card]')].find(node=>node.dataset.tbCard===saved.anchor);
        if(card){const listRect=list.getBoundingClientRect();list.scrollTop+=card.getBoundingClientRect().top-listRect.top-saved.offset;}
      }
    }
    // Restore focus by ID. A toggle with a recorded neighbor order moves to
    // the adjacent operable card when its own card moved or disappeared.
    let restored=false;
    const focusBySpec=spec=>{
      if(!spec)return false;
      const cardNode=[...host.querySelectorAll('[data-tb-card]')].find(node=>node.dataset.tbCard===spec.card);
      let selector=null;
      if(spec.key==='tbStepCheck')selector=cardNode?.querySelector('[data-tb-step-check][data-step="'+spec.step+'"]');
      else if(spec.key==='tbStepsToggle')selector=cardNode?.querySelector('[data-tb-steps-toggle]');
      else if(spec.key==='tbToggle')selector=cardNode?.querySelector('[data-tb-toggle]');
      else if(spec.key==='tbEdit')selector=cardNode?.querySelector('[data-tb-edit]');
      else if(spec.key==='tbDelete')selector=cardNode?.querySelector('[data-tb-delete]');
      if(selector){selector.focus?.({preventScroll:true});restored=true;}
      return restored;
    };
    if(s.focusAfter){
      const pendingOrder=s.focusAfter.order||[];
      let target=null;
      for(const id of pendingOrder){
        const cardNode=[...host.querySelectorAll('[data-tb-card]')].find(node=>node.dataset.tbCard===id);
        const control=cardNode?.querySelector('[data-tb-toggle],[data-tb-edit]');
        if(control){target=control;break;}
      }
      s.focusAfter=null;
      if(target){target.focus?.({preventScroll:true});restored=true;}
    }
    if(!restored&&focusSpec){restored=focusBySpec(focusSpec);}
    if(!restored&&focusSpec&&beforeOrder.length>1){
      const index=beforeOrder.indexOf(focusSpec.card);
      const order=[...beforeOrder.slice(index+1),...beforeOrder.slice(0,index).reverse()].filter(id=>id!==focusSpec.card);
      for(const id of order){
        const cardNode=[...host.querySelectorAll('[data-tb-card]')].find(node=>node.dataset.tbCard===id);
        const control=cardNode?.querySelector('[data-tb-toggle],[data-tb-edit]');
        if(control){control.focus?.({preventScroll:true});break;}
      }
    }
    if(!animate)return;
    // Read every destination position first, then play all animations.
    const moves=[];
    for(const node of host.querySelectorAll('[data-tb-card]')){
      const from=measured.get(node.dataset.tbCard);
      if(!from){moves.push({node,enter:true});continue;}
      const to=node.getBoundingClientRect(),x=from.left-to.left,y=from.top-to.top;
      if(Math.abs(x)+Math.abs(y)>.5)moves.push({node,enter:false,x,y});
    }
    for(const move of moves){
      if(move.enter)move.node.animate?.([{opacity:0,transform:'translateY(6px) scale(.98)'},{opacity:1,transform:'none'}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'});
      else move.node.animate?.([{transform:`translate(${move.x}px,${move.y}px)`},{transform:'none'}],{duration:320,easing:'cubic-bezier(.2,.9,.25,1.05)'});
    }
  }
  function renderSide(board,s,projection){
    const side=board.querySelector('[data-tb-side]');
    const [year,month]=s.month.split('-').map(Number);
    const first=new Date(year,month-1,1),offset=(first.getDay()+6)%7,days=new Date(year,month,0).getDate();
    const dayMap=projection.days||{};
    const names=weekdays();const header=[1,2,3,4,5,6,0].map(index=>`<span>${names[index]}</span>`).join('');
    let cells='';
    for(let index=0;index<42;index++){
      const dayOfMonth=index-offset+1,key=toKey(new Date(year,month-1,dayOfMonth)),outside=dayOfMonth<1||dayOfMonth>days;
      const bucket=dayMap[key],total=bucket?.total||0;
      const dots=bucket?.dots?.length?bucket.dots.map(color=>`<i style="--c:${COLOR_RGB[color]||'#8e9bff'}"></i>`).join(''):(total?'<i style="--c:rgba(255,255,255,.3)"></i>':'');
      cells+=`<button type="button" class="tb-day${outside?' is-outside':''}${key===today()?' is-today':''}${key===s.selected?' is-selected':''}" data-tb-day="${key}" data-tb-drop-day="${key}" aria-label="${h(dayLabel(key,today()))}${total?` · ${total}`:''}" aria-pressed="${key===s.selected}"><span>${new Date(year,month-1,dayOfMonth).getDate()}</span><span class="tb-day__dots">${dots}</span></button>`;
    }
    const agenda=projection.agenda||{date:s.selected,total:0,open:0,completed:0,shown:0,hasMore:false,items:[]};
    const list=agenda.items||[];
    const open=agenda.open||0,completed=agenda.completed??Math.max(0,(agenda.total||0)-open);
    const monthName=t(`${year} 年 ${month} 月`,new Date(year,month-1,1).toLocaleDateString('en-US',{year:'numeric',month:'long'}));
    const selected=fromKey(s.selected);
    const markup=`
      <div class="tb-cal">
        <header class="tb-cal__head"><button type="button" class="tb-icon tb-date-close" data-tb-date-close aria-label="${t('关闭日期面板','Close date panel')}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button><button type="button" class="tb-icon" data-tb-month="-1" aria-label="${t('上个月','Previous month')}">${icon.left}</button>
          <h3>${h(monthName)}</h3><button type="button" class="tb-icon" data-tb-month="1" aria-label="${t('下个月','Next month')}">${icon.right}</button>
          <button type="button" class="tb-today" data-tb-today ${s.selected===today()&&s.month===today().slice(0,7)?'disabled':''}>${t('今天','Today')}</button></header>
        <div class="tb-cal__week">${header}</div>
        <div class="tb-cal__grid">${cells}</div>
      </div>
      <div class="tb-agenda">
        <header><div><h3>${h(t(`${selected.getMonth()+1}月${selected.getDate()}日 ${weekdayName(s.selected)}`,`${weekdayName(s.selected)}, ${selected.toLocaleDateString('en-US',{month:'long',day:'numeric'})}`))}</h3>
          <p>${h(t(`${open} 项待办 · ${completed} 项已完成`,`${open} open · ${completed} done`))}</p></div>
          ${data.writable?`<button type="button" class="tb-icon" data-tb-new-day="${s.selected}" aria-label="${t('在这一天添加任务','Add a task on this day')}">${icon.plus}</button>`:''}</header>
        ${list.length?`<ul class="tb-agenda__list">${list.map(task=>`<li class="${task.completed?'is-done':''}" style="--tc:${COLOR_RGB[task.color]||'rgba(255,255,255,.34)'}">
            <button type="button" class="tb-check tb-check--small" data-tb-toggle="${h(task.id)}" role="checkbox" aria-checked="${task.completed}" aria-label="${h(task.title)}" ${data.writable?'':'disabled'}>${icon.check}</button>
            <button type="button" class="tb-agenda__title" data-tb-edit="${h(task.id)}">${h(task.title)}</button><time>${h(task.allDay?t('全天','All day'):task.time)}</time>${stepsRow(task,s)}</li>`).join('')}</ul>${agenda.hasMore?`<button type="button" class="tb-ghost tb-more" data-tb-agenda-more>${t('加载更多','Load more')}</button>`:''}`:
          `<div class="tb-agenda__empty">${icon.empty}<p>${t('这一天还没有安排','Nothing planned for this day')}</p>${data.writable?`<button type="button" class="tb-soft" data-tb-new-day="${s.selected}">${t('添加任务','Add task')}</button>`:''}</div>`}
      </div>`;
    if(markup===s.sideMarkup)return;
    // Restore the agenda control focused at redraw time, not the checkbox
    // that sent the command: focus may have moved while the host replied.
    const active=doc.activeElement;
    const focusAttribute=side.contains(active)&&active.closest('.tb-agenda')&&
      ['data-tb-toggle','data-tb-edit'].find(name=>active.hasAttribute(name));
    s.sideMarkup=markup;side.innerHTML=markup;
    if(focusAttribute){
      const id=active.getAttribute(focusAttribute);
      const control=[...side.querySelectorAll(`[${focusAttribute}]`)].find(node=>node.getAttribute(focusAttribute)===id&&!node.disabled);
      const target=control||(focusAttribute==='data-tb-toggle'?side.querySelector(`[data-tb-day="${s.selected}"]`):null);
      target?.focus({preventScroll:true});
    }
  }
  function renderHead(board,s,projection){
    const counts=projection.counts||{open:0,completed:0,all:0,today:0,week:0,overdue:0};
    const summary=board.querySelector('[data-tb-summary]');
    summary.textContent=!data.loaded?t('正在读取待办…','Loading tasks…'):!data.available?t('待办存储暂不可用','The to-do store is unavailable'):
      t(`${counts.open} 项待办 · ${counts.completed} 项已完成`,`${counts.open} open · ${counts.completed} completed`)+(data.writable?'':t(' · 只读',' · read-only'));
    board.querySelectorAll('[data-tb-count]').forEach(node=>{const value=counts[node.dataset.tbCount];node.textContent=value?String(value):'';});
    board.querySelectorAll('[data-tb-filter]').forEach(node=>node.setAttribute('aria-selected',String(node.dataset.tbFilter===s.filter)));
    board.dataset.tbMobileColumn=s.mobileColumn||'today';
    board.classList.toggle('is-date-open',!!s.dateOpen);
    const dateToggle=board.querySelector('[data-tb-date-toggle]');
    if(dateToggle){dateToggle.setAttribute('aria-expanded',String(!!s.dateOpen));const dateLabel=dateToggle.querySelector('[data-tb-date-label]');if(dateLabel)dateLabel.textContent=dayLabel(s.selected,today());}
    const columnTotals={today:projection.columns?.today?.total??counts.today??0,later:projection.columns?.later?.total??0,done:projection.columns?.done?.total??counts.completed??0};
    board.querySelectorAll('[data-tb-mobile-column]').forEach(node=>{const key=node.dataset.tbMobileColumn;node.setAttribute('aria-selected',String(key===(s.mobileColumn||'today')));const count=node.querySelector('[data-tb-mobile-count]');if(count)count.textContent=String(columnTotals[key]??0);});
    const active=board.querySelector('[data-tb-filter][aria-selected="true"]'),thumb=board.querySelector('.tb-filters__thumb');
    if(active&&thumb){thumb.style.width=`${active.offsetWidth}px`;thumb.style.transform=`translateX(${active.offsetLeft-4}px)`;}
    board.querySelector('[data-tb-new]').disabled=!data.writable;
    const hint=board.querySelector('[data-tb-new-hint]');
    if(hint){
      hint.hidden=!s.newTask;
      if(s.newTask){
        hint.dataset.tbConflict=s.newTask.conflict||'filter';
        const text=board.querySelector('[data-tb-new-hint-text]');
        if(text)text.textContent=s.newTask.conflict==='search'
          ? t('新任务不在当前搜索结果中','The new task is outside the current search')
          : t('新任务不在当前筛选范围内','The new task is outside the current filter');
      }
    }
    const banner=board.querySelector('[data-tb-banner]');
    const message=errorText(lastError);
    banner.textContent=message;banner.hidden=!message;
    const check=board.querySelector('[data-tb-check]');if(check)check.hidden=lastError!=='unconfirmed';
    board.toggleAttribute('data-tb-readonly',!data.writable);
    if([...pending.values()].some(request=>!request.timedOut))board.setAttribute('aria-busy','true');else board.removeAttribute('aria-busy');
  }
  function locateCard(board,s){
    const id=s.locateId;if(!id)return;
    s.locateId=null;
    const found=[...board.querySelectorAll('[data-tb-card]')].find(node=>node.dataset.tbCard===id);
    if(!found)return;
    found.classList.add('is-located');
    found.scrollIntoView?.({block:'nearest'});
    view.setTimeout(()=>found.classList.remove('is-located'),1600);
  }
  function refresh(board){
    const s=stateOf(board);
    if(!s.built)shell(board);
    const current=viewOf(board);
    renderHead(board,s,current);renderColumns(board,s,current);renderSide(board,s,current);locateCard(board,s);
  }
  function scheduleRefresh(board,columnsOnly=false){
    if(disposed)return;
    refreshPending.set(board,refreshPending.has(board)?refreshPending.get(board)&&columnsOnly:columnsOnly);
    if(refreshFrame!==null)return;
    refreshFrame=view.requestAnimationFrame(()=>{
      refreshFrame=null;
      for(const [item,onlyColumns] of refreshPending)if(root.contains(item)){
        if(onlyColumns)renderColumns(item,stateOf(item),viewOf(item));else refresh(item);
      }
      refreshPending.clear();
    });
  }
  // Step edits are sent as task+step+expected-value intents. Only one update
  // per task is in flight; clicks made meanwhile coalesce by step ID and are
  // sent in order, so later intents can never be overwritten by earlier ones.
  const stepStates=new Map();
  function dispatchStepIntent(taskId,stepId,desired,callback){
    const task=taskOf(taskId);
    const fields={id:taskId,subtaskId:stepId,subtaskCompleted:desired};
    // Also carry the merged list for older hosts/fixtures; the native parser
    // prefers the step intent and merges it by ID onto the live task.
    if(task&&Array.isArray(task.subtasks))fields.subtasks=task.subtasks.map(step=>({id:step.id,title:step.title,completed:step.id===stepId?desired:step.completed}));
    send('update',fields,callback);
  }
  function sendStepIntent(taskId,stepId,desired){
    const callback=(error)=>{
      const state=stepStates.get(taskId);if(!state)return;
      state.inFlight=null;
      if(error){lastError=error;boards().forEach(refresh);}
      if(state.queue.size){
        const [nextStep,nextDesired]=state.queue.entries().next().value;
        state.queue.delete(nextStep);
        state.inFlight={stepId:nextStep,desired:nextDesired};
        dispatchStepIntent(taskId,nextStep,nextDesired,callback);
      }else stepStates.delete(taskId);
    };
    dispatchStepIntent(taskId,stepId,desired,callback);
  }
  function queueStepIntent(taskId,stepId,desired){
    let state=stepStates.get(taskId);
    if(!state){state={inFlight:null,queue:new Map()};stepStates.set(taskId,state);}
    if(!state.inFlight&&state.queue.size===0){
      state.inFlight={stepId,desired};
      sendStepIntent(taskId,stepId,desired);
      return;
    }
    if(state.queue.has(stepId))state.queue.delete(stepId);
    state.queue.set(stepId,desired);
  }
  function conflictFor(task,s){
    if(!task)return '';
    const query=s.search.trim().toLowerCase();
    if(query&&!task.title.toLowerCase().includes(query)&&!(task.notes||'').toLowerCase().includes(query))return 'search';
    const now=today(),range=weekRange(now);
    return matchesFilter(task,s.filter,now,range)?'':'filter';
  }
  function handleAdded(board,s,info){
    if(!info?.id)return;
    const meta=info.meta||null;
    let conflict=meta?meta.conflict||'':'';
    if(meta&&meta.visible===false&&!conflict)conflict='filter';
    if(!meta)conflict=conflictFor(info.task,s);
    if(conflict){s.newTask={id:info.id,conflict};s.locateId=null;}
    else{s.newTask=null;s.locateId=info.id;}
  }
  // --- editor sheet -------------------------------------------------------
  function openSheet(board,draft,{focusField='title'}={}){
    const s=stateOf(board);if(s.sheet)return;
    const original=draft.id?taskOf(draft.id):null;
    // A retry of the same unconfirmed draft reuses its request ids so the
    // host can acknowledge the original write instead of adding it twice.
    let run=null;
    const sendStep=(state,index)=>{
      const {action,fields}=state.commands[index];
      const finish=(error,reply,addedInfo)=>{
        if(disposed||sheet.closed||!root.contains(board))return;
        if(run!==state)return;
        if(error){sheet.setBusy(false);sheet.showError(errorText(error));return;}
        // A status change can fail after the field update already committed.
        // Use the saved fields when the user edits the draft and retries.
        if(action==='update')sheet.setOriginal(taskOf(draft.id)||{...original,...state.next,completed:original.completed});
        if(action==='add'&&addedInfo)handleAdded(board,s,addedInfo);
        state.index=index+1;
        if(state.index>=state.commands.length){
          let dayChanged=false;
          if(state.next){dayChanged=s.selected!==state.next.date;s.selected=state.next.date;s.month=state.next.date.slice(0,7);}
          run=null;sheet.close();
          if(data.server&&dayChanged)requestView(board);else scheduleRefresh(board);
        }else sendStep(state,state.index);
      };
      sheet.setBusy(true);sheet.showError('');
      send(action,fields,finish,state.ids[index]);
    };
    const submit=(commands,next)=>{
      const signatures=commands.map(({action,fields})=>JSON.stringify([action,fields]));
      const same=run&&run.signatures.length===signatures.length&&run.signatures.every((signature,index)=>signature===signatures[index]);
      if(!same)run={commands,next:next,ids:commands.map(()=>nextRequestId()),signatures,index:0};
      else run.next=next;
      sendStep(run,run.index);
    };
    const sheet=s.sheet=openTodoSheet(board.querySelector('[data-tb-sheet]'),{draft,today:today(),original,focusField,
      onSave:submit,onDelete:id=>submit([{action:'delete',fields:{id}}]),
      onClose:()=>{s.sheet=null;run=null;}});
  }
  // --- interaction ---------------------------------------------------------
  const boardOf=node=>node.closest('[data-todo-board]');
  const taskOf=id=>data.taskMap?.get(id)||data.tasks.find(task=>task.id===id);
  function quickAdd(board,column,text){
    const s=stateOf(board),title=text.trim();
    if(s.quickPending)return;
    if(!title){s.adding=null;s.addingText='';refresh(board);return;}
    s.quickPending=true;
    send('add',{title,date:column==='later'?addDays(today(),1):today()},(error,reply,addedInfo)=>{
      s.quickPending=false;
      if(!error){s.adding=null;s.addingText='';if(addedInfo)handleAdded(board,s,addedInfo);}
      scheduleRefresh(board);
    });
    renderColumns(board,s,viewOf(board));
  }
  function moveTo(id,target,day){
    const task=taskOf(id);if(!task||!data.writable)return;
    if(target==='done'){if(!task.completed)send('complete',{id});return;}
    const date=day||(target==='later'?(task.date>today()?task.date:addDays(today(),1)):today());
    if(task.completed)send('restore',{id});
    if(task.date!==date)send('update',{id,date});
  }
  const onClick=event=>{
    const target=event.target.closest('button,[data-tb-close]');const board=target&&boardOf(target);if(!board||target.closest('[data-tb-sheet]'))return;
    const s=stateOf(board),d=target.dataset;
    if(d.tbFilter){s.filter=d.tbFilter;s.newTask=null;if(data.server)requestView(board);else refresh(board);}
    else if(d.tbMobileColumn){s.mobileColumn=d.tbMobileColumn;renderHead(board,s,viewOf(board));}
    else if(d.tbDateToggle!==undefined){s.dateOpen=!s.dateOpen;renderHead(board,s,viewOf(board));if(!s.dateOpen)board.querySelector('[data-tb-date-toggle]')?.focus({preventScroll:true});}
    else if(d.tbDateClose!==undefined){s.dateOpen=false;renderHead(board,s,viewOf(board));board.querySelector('[data-tb-date-toggle]')?.focus({preventScroll:true});}
    else if(d.tbCheck!==undefined){send('snapshot');}
    else if(d.tbToggle){const task=taskOf(d.tbToggle);if(task){s.columnsMarkup=s.sideMarkup=null;
      if(target.closest('.tb-agenda'))s.focusAfter=null;
      else{const all=[...board.querySelectorAll('[data-tb-card]')].map(node=>node.dataset.tbCard),at=all.indexOf(task.id);s.focusAfter={id:task.id,order:[...all.slice(at+1),...all.slice(0,Math.max(0,at)).reverse()]};}
      target.setAttribute('aria-checked',String(!task.completed));target.closest('.tb-card,li')?.classList.toggle('is-done',!task.completed);
      setTimeout(()=>send(task.completed?'restore':'complete',{id:task.id}),180);}}
    else if(d.tbEdit){const task=taskOf(d.tbEdit);if(task)openSheet(board,draftOf(task,today()));}
    else if(d.tbReschedule){const task=taskOf(d.tbReschedule);if(task)openSheet(board,draftOf(task,today()),{focusField:'date'});}
    else if(d.tbDelete){send('delete',{id:d.tbDelete});}
    else if(d.tbAdd){if(!s.quickPending){s.adding=d.tbAdd;s.addingText='';refresh(board);}}
    else if(d.tbNew!==undefined||d.tbNewDay){openSheet(board,draftOf(null,d.tbNewDay||s.selected||today()));}
    else if(d.tbMore){const key=d.tbMore;if(s.limits[key]!==undefined){s.limits[key]=Math.min(TODO_BOARD_MAX_LIMIT,s.limits[key]+pageSizes[key]);if(data.server)requestView(board);else refresh(board);}}
    else if(d.tbAgendaMore){s.limits.agenda=Math.min(TODO_BOARD_MAX_LIMIT,s.limits.agenda+pageSizes.agenda);if(data.server)requestView(board);else refresh(board);}
    else if(d.tbViewNew!==undefined){if(s.newTask){const id=s.newTask.id;s.newTask=null;s.filter='all';s.search='';s.locateId=id;const input=board.querySelector('[data-tb-search]');if(input)input.value='';if(data.server)s.focusId=id;requestView(board);}}
    else if(d.tbMonth){const [y,m]=s.month.split('-').map(Number);s.month=toKey(new Date(y,m-1+Number(d.tbMonth),1)).slice(0,7);renderSide(board,s,viewOf(board));
      board.querySelector('.tb-cal__grid')?.animate?.([{opacity:.2,transform:`translateX(${Number(d.tbMonth)*14}px)`},{opacity:1,transform:'none'}],{duration:280,easing:'cubic-bezier(.2,.8,.2,1)'});}
    else if(d.tbDay){s.selected=d.tbDay;if(d.tbDay.slice(0,7)!==s.month)s.month=d.tbDay.slice(0,7);if(data.server)requestView(board);else renderSide(board,s,viewOf(board));
      board.querySelector('.tb-agenda')?.animate?.([{opacity:0,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:220,easing:'ease-out'});}
    else if(d.tbToday!==undefined){s.selected=today();s.month=today().slice(0,7);if(data.server)requestView(board);else renderSide(board,s,viewOf(board));}
    else if(d.tbStepsToggle){const id=d.tbStepsToggle,open=!s.expanded.has(id);open?s.expanded.add(id):s.expanded.delete(id);
      const task=taskOf(id),template=doc.createElement('template');
      if(open&&task)template.innerHTML=stepsRow(task,s);
      board.querySelectorAll('[data-tb-steps-toggle]').forEach(node=>{if(node.dataset.tbStepsToggle!==id)return;
        node.setAttribute('aria-expanded',String(open));const row=node.closest('.tb-sub');
        const list=row.querySelector('.tb-sub__list');
        if(open&&task)list.innerHTML=template.content.querySelector('.tb-sub__list').innerHTML;
        row.classList.toggle('is-open',open);row.querySelector('.tb-collapse').classList.toggle('is-open',open);
      });}
    else if(d.tbStepCheck){const task=taskOf(d.tbStepCheck);if(task&&data.writable){
      const desired=target.getAttribute('aria-checked')!=='true';
      target.setAttribute('aria-checked',String(desired));target.closest('li')?.classList.toggle('is-done',desired);
      queueStepIntent(task.id,d.step,desired);}}
  };
  const onSubmit=event=>{
    const board=boardOf(event.target);if(!board)return;event.preventDefault();
    if(event.target.matches('[data-tb-form]'))return;
    else if(event.target.matches('[data-tb-quick]'))quickAdd(board,event.target.dataset.tbQuick,event.target.querySelector('input').value);
  };
  const onInput=event=>{
    const board=boardOf(event.target);if(!board)return;const s=stateOf(board);
    if(event.target.matches('[data-tb-search]')){
      s.search=event.target.value;s.newTask=null;
      if(data.server)requestView(board);else scheduleRefresh(board,true);
    }
    else if(event.target.matches('[data-tb-quick-input]'))s.addingText=event.target.value;
  };
  const onKey=event=>{
    const board=boardOf(event.target);if(!board)return;const s=stateOf(board);
    if(event.key!=='Escape')return;
    if(s.sheet||event.target.closest?.('[data-tb-sheet]'))return;
    if(s.dateOpen){s.dateOpen=false;refresh(board);board.querySelector('[data-tb-date-toggle]')?.focus({preventScroll:true});event.stopPropagation();}
    else if(s.adding&&!s.quickPending){s.adding=null;refresh(board);event.stopPropagation();}
  };
  const onFocusOut=event=>{
    const board=boardOf(event.target);if(!board||!event.target.matches('[data-tb-quick-input]'))return;
    const s=stateOf(board),form=event.target.closest('[data-tb-quick]');
    setTimeout(()=>{if(s.adding&&root.contains(form)&&!form.contains(doc.activeElement))quickAdd(board,form.dataset.tbQuick,event.target.value);},0);
  };
  // Drag a card onto a column or a calendar day to reschedule or complete it.
  const onDragStart=event=>{
    const node=event.target.closest?.('[data-tb-card]');const board=node&&boardOf(node);if(!board)return;
    stateOf(board).drag=node.dataset.tbCard;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',node.dataset.tbCard);
    requestAnimationFrame(()=>node.classList.add('is-dragging'));board.classList.add('is-dragging');
  };
  const dropTarget=event=>event.target.closest?.('[data-tb-drop],[data-tb-drop-day]');
  const onDragOver=event=>{
    const zone=dropTarget(event);const board=zone&&boardOf(zone);if(!board||!stateOf(board).drag)return;
    event.preventDefault();event.dataTransfer.dropEffect='move';
    board.querySelectorAll('.is-drop').forEach(node=>{if(node!==zone)node.classList.remove('is-drop');});zone.classList.add('is-drop');
  };
  const endDrag=board=>{const s=stateOf(board);s.drag=null;board.classList.remove('is-dragging');
    board.querySelectorAll('.is-drop,.is-dragging').forEach(node=>node.classList.remove('is-drop','is-dragging'));};
  const onDrop=event=>{
    const zone=dropTarget(event);const board=zone&&boardOf(zone);if(!board)return;const id=stateOf(board).drag;
    event.preventDefault();endDrag(board);if(!id)return;
    if(zone.dataset.tbDropDay)moveTo(id,zone.dataset.tbDropDay>today()?'later':'today',zone.dataset.tbDropDay);
    else moveTo(id,zone.dataset.tbDrop);
  };
  const onDragEnd=event=>{const board=boardOf(event.target);if(board)endDrag(board);};
  const onTransitionEnd=event=>{
    const collapse=event.target;
    if(event.propertyName!=='grid-template-rows'||!collapse.matches('.tb-sub .tb-collapse')||collapse.classList.contains('is-open'))return;
    collapse.querySelector('.tb-sub__list')?.replaceChildren();
  };
  root.addEventListener('click',onClick);root.addEventListener('submit',onSubmit);root.addEventListener('input',onInput);
  root.addEventListener('keydown',onKey,true);root.addEventListener('focusout',onFocusOut);
  root.addEventListener('dragstart',onDragStart);root.addEventListener('dragover',onDragOver);root.addEventListener('drop',onDrop);root.addEventListener('dragend',onDragEnd);
  root.addEventListener('transitionend',onTransitionEnd);
  // Boards appear whenever the page re-renders; build and request fresh data.
  const observer=new view.MutationObserver(()=>{
    const fresh=boards().filter(board=>!stateOf(board).built);
    if(!fresh.length)return;
    fresh.forEach(refresh);requestView(fresh[0]);
  });
  observer.observe(root,{childList:true,subtree:true});
  if(boards().length){boards().forEach(refresh);requestView(boards()[0]);}
  return {
    receive(message){
      if(message?.type!=='todo-board-state')return false;
      const incomingRevision=typeof message.revision==='number'?message.revision:-1;
      if(message.result==='snapshot'&&data.loaded&&incomingRevision>=0&&data.revision>=0&&incomingRevision<data.revision)return true;
      const previousIds=new Set(data.taskMap.keys());
      const wasToday=data.today;
      const nextTasks=Array.isArray(message.tasks)?message.tasks:[];
      const server=!!(message.columns&&message.counts&&message.days&&message.agenda);
      const taskMap=new Map();
      if(server){
        for(const key of ['today','later','done'])
          for(const task of message.columns[key].items)if(!taskMap.has(task.id))taskMap.set(task.id,task);
        for(const task of message.agenda.items)if(!taskMap.has(task.id))taskMap.set(task.id,task);
        for(const task of nextTasks)if(!taskMap.has(task.id))taskMap.set(task.id,task);
      }else for(const task of nextTasks)taskMap.set(task.id,task);
      data={available:message.available,writable:message.writable,today:message.today||toKey(new Date()),tasks:nextTasks,loaded:true,
        server,counts:server?message.counts:null,columns:server?message.columns:null,days:server?message.days:null,
        agenda:server?message.agenda:null,query:message.query||null,
        revision:typeof message.revision==='number'?message.revision:-1,taskMap};
      if(message.result==='error'){lastError=message.error||'save';notify(lastError);}
      else if(message.result==='applied')lastError='';
      const request=pending.get(message.requestId);
      let addedInfo=null;
      if(request&&message.result!=='snapshot'){
        view.clearTimeout(request.timer);pending.delete(message.requestId);
        const error=message.result==='applied'?'':lastError;
        let addedId=typeof message.addedId==='string'?message.addedId:'';
        if(!addedId&&request.action==='add'&&message.result==='applied'){
          for(const id of taskMap.keys())if(!previousIds.has(id)){addedId=id;break;}
        }
        if(addedId)addedInfo={id:addedId,meta:message.added||null,task:taskMap.get(addedId)||null};
        request.onResult?.(error,message,addedInfo);
      }
      let rolloverBoard=null;
      for(const board of boards()){
        const s=stateOf(board);
        if(wasToday!==data.today&&s.selected===wasToday){s.selected=data.today;s.month=data.today.slice(0,7);rolloverBoard=board;}
        if(!pending.size)board.removeAttribute('aria-busy');
        scheduleRefresh(board);
      }
      if(server&&rolloverBoard)requestView(rolloverBoard);
      return true;
    },
    dispose(){
      disposed=true;if(refreshFrame!==null)view.cancelAnimationFrame(refreshFrame);refreshPending.clear();
      for(const request of pending.values()){view.clearTimeout(request.timer);request.onResult?.('unavailable');}
      pending.clear();
      observer.disconnect();
      root.removeEventListener('click',onClick);root.removeEventListener('submit',onSubmit);root.removeEventListener('input',onInput);
      root.removeEventListener('keydown',onKey,true);root.removeEventListener('focusout',onFocusOut);
      root.removeEventListener('dragstart',onDragStart);root.removeEventListener('dragover',onDragOver);root.removeEventListener('drop',onDrop);root.removeEventListener('dragend',onDragEnd);
      root.removeEventListener('transitionend',onTransitionEnd);
    },
  };
}
