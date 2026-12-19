import {COLORS,FREQUENCIES,dateRe,timeRe} from './todo-common.js';

// Serialized to-do messages travel on their own long-edit channel in the
// native host instead of the generic 8 KiB application queue. The limit is in
// UTF-16 code units of JSON.stringify(message), matching the native count in
// core/ui/todo_board_page_protocol.h. The native side independently validates
// the same bound, so the page and host must be updated together.
export const TODO_BOARD_MAX_SERIALIZED_LENGTH=512*1024;
// Query page sizes and bounds mirror core/ui/todo_board_page_protocol.h.
export const TODO_BOARD_OPEN_PAGE_SIZE=200;
export const TODO_BOARD_DONE_PAGE_SIZE=40;
export const TODO_BOARD_AGENDA_PAGE_SIZE=100;
export const TODO_BOARD_MAX_LIMIT=2000;
export const TODO_BOARD_MAX_SEARCH_LENGTH=1000;
export const TODO_BOARD_MAX_STATE_TASKS=6000;
const BOARD_FILTERS=['all','today','week','overdue'];
const LIMIT_KEYS=['todayLimit','laterLimit','doneLimit','agendaLimit'];

export function todoBoardMessage(action,fields={}){
  return {version:1,scope:'todo-board',action,...fields};
}
export function todoBoardSerializedLength(action,fields={}){
  let text;
  try{text=JSON.stringify(todoBoardMessage(action,fields));}catch{return Infinity;}
  return typeof text==='string'?text.length:Infinity;
}

const ACTIONS=new Set(['snapshot','add','update','complete','restore','delete','open']);
const FIELDS=new Set(['id','title','notes','date','time','color','end','allDay','days','reminder','frequency','subtasks','subtaskId','subtaskCompleted']);
const validRequestId=value=>Number.isInteger(value)&&value>0&&value<=0xffffffff;
const validSteps=list=>Array.isArray(list)&&list.length<=100&&new Set(list.map(step=>step?.id)).size===list.length&&
  list.every(step=>step&&typeof step.id==='string'&&step.id&&step.id.length<=200&&typeof step.title==='string'&&
    step.title.trim()&&step.title.length<=500&&typeof step.completed==='boolean'&&Object.keys(step).length===3);
function validQueryCommand(fields){
  for(const [key,value] of Object.entries(fields)){
    if(key==='search'){if(typeof value!=='string'||value.length>TODO_BOARD_MAX_SEARCH_LENGTH)return false;}
    else if(key==='filter'){if(!BOARD_FILTERS.includes(value))return false;}
    else if(key==='day'){if(typeof value!=='string'||(value!==''&&!dateRe.test(value)))return false;}
    else if(LIMIT_KEYS.includes(key)){if(!Number.isInteger(value)||value<0||value>TODO_BOARD_MAX_LIMIT)return false;}
    else if(key==='focusId'){if(typeof value!=='string'||value.length>500)return false;}
    else return false;
  }
  return true;
}
export function validTodoBoardCommand(action,fields={}){
  if(!ACTIONS.has(action)||!fields||typeof fields!=='object'||Array.isArray(fields))return false;
  if(action==='snapshot')return validQueryCommand(fields);
  for(const [key,value] of Object.entries(fields)){
    if(key==='requestId'&&action!=='open'&&validRequestId(value))continue;
    if(!FIELDS.has(key))return false;
    if(key==='allDay'||key==='subtaskCompleted'){if(typeof value!=='boolean')return false;continue;}
    if(key==='days'){if(!Number.isInteger(value)||value<1||value>366)return false;continue;}
    if(key==='reminder'){if(!Number.isInteger(value)||value<-1||value>525600)return false;continue;}
    if(key==='subtasks'){if(!validSteps(value))return false;continue;}
    if(typeof value!=='string')return false;
    if(key==='end'&&!timeRe.test(value))return false;
    if(key==='frequency'&&!FREQUENCIES.includes(value))return false;
    if(key==='title'&&(value.trim()===''||value.length>500))return false;
    if(key==='notes'&&value.length>10000)return false;
    if(key==='date'&&!dateRe.test(value))return false;
    if(key==='time'&&value!==''&&!timeRe.test(value))return false;
    if(key==='color'&&!COLORS.includes(value))return false;
    if(key==='id'&&(value===''||value.length>500))return false;
    if(key==='subtaskId'&&(value===''||value.length>200))return false;
  }
  if(action==='add')return typeof fields.title==='string'&&typeof fields.date==='string'&&!('id' in fields);
  if('subtaskCompleted' in fields && !('subtaskId' in fields))return false;
  if('subtaskId' in fields && !('subtaskCompleted' in fields))return false;
  return typeof fields.id==='string';
}

const isCount=value=>Number.isSafeInteger(value)&&value>=0;
const validTask=task=>task&&typeof task.id==='string'&&task.id&&typeof task.title==='string'&&typeof task.notes==='string'&&
  typeof task.completed==='boolean'&&typeof task.repeat==='boolean'&&COLORS.includes(task.color)&&
  (task.date===''||dateRe.test(task.date))&&(task.time===''||timeRe.test(task.time))&&(task.end===''||timeRe.test(task.end))&&
  typeof task.allDay==='boolean'&&Number.isInteger(task.days)&&(task.endDate===''||dateRe.test(task.endDate))&&
  FREQUENCIES.includes(task.frequency)&&Number.isInteger(task.reminder)&&Array.isArray(task.subtasks)&&task.subtasks.length<=100&&
  task.subtasks.every(step=>step&&typeof step.id==='string'&&typeof step.title==='string'&&typeof step.completed==='boolean');
const exactObject=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const validQueryState=query=>exactObject(query,['filter','search','day','todayLimit','laterLimit','doneLimit','agendaLimit','focusId'])&&
  BOARD_FILTERS.includes(query.filter)&&typeof query.search==='string'&&query.search.length<=TODO_BOARD_MAX_SEARCH_LENGTH&&
  typeof query.day==='string'&&(query.day===''||dateRe.test(query.day))&&
  LIMIT_KEYS.every(key=>Number.isInteger(query[key])&&query[key]>=0&&query[key]<=TODO_BOARD_MAX_LIMIT)&&
  typeof query.focusId==='string'&&query.focusId.length<=500;
const validCounts=counts=>exactObject(counts,['total','open','completed','all','today','week','overdue','matching'])&&
  ['total','open','completed','all','today','week','overdue','matching'].every(key=>isCount(counts[key]))&&
  counts.total===counts.open+counts.completed&&counts.all===counts.open;
const validPage=page=>exactObject(page,['total','shown','hasMore','items'])&&isCount(page.total)&&isCount(page.shown)&&
  typeof page.hasMore==='boolean'&&Array.isArray(page.items)&&page.items.length<=TODO_BOARD_MAX_LIMIT+1&&
  page.shown===page.items.length&&page.total>=page.items.length&&page.items.every(validTask);
const validColumns=columns=>exactObject(columns,['today','later','done'])&&validPage(columns.today)&&validPage(columns.later)&&validPage(columns.done);
const validDays=days=>days&&typeof days==='object'&&!Array.isArray(days)&&
  Object.entries(days).every(([date,bucket])=>dateRe.test(date)&&exactObject(bucket,['total','open','completed','dots'])&&
    isCount(bucket.total)&&isCount(bucket.open)&&isCount(bucket.completed)&&bucket.total===bucket.open+bucket.completed&&
    Array.isArray(bucket.dots)&&bucket.dots.length<=3&&bucket.dots.every(color=>COLORS.includes(color)));
const validAgenda=agenda=>exactObject(agenda,['date','total','open','completed','shown','hasMore','items'])&&
  typeof agenda.date==='string'&&(agenda.date===''||dateRe.test(agenda.date))&&
  isCount(agenda.total)&&isCount(agenda.open)&&isCount(agenda.completed)&&isCount(agenda.shown)&&
  typeof agenda.hasMore==='boolean'&&Array.isArray(agenda.items)&&agenda.items.length<=TODO_BOARD_MAX_LIMIT+1&&
  agenda.shown===agenda.items.length&&agenda.total>=agenda.items.length&&
  agenda.total===agenda.open+agenda.completed&&agenda.items.every(validTask);
const validAdded=added=>exactObject(added,['id','visible','conflict','column'])&&
  typeof added.id==='string'&&added.id&&added.id.length<=500&&typeof added.visible==='boolean'&&
  ['','search','filter'].includes(added.conflict)&&['','today','later','done'].includes(added.column);

export function validTodoBoardState(m){
  if(!m||m.version!==1||m.type!=='todo-board-state')return false;
  const required=['version','type','result','error','available','writable','today','tasks'];
  const optional=['requestId','revision','query','counts','columns','days','agenda','addedId','added'];
  if(Object.keys(m).some(key=>!required.includes(key)&&!optional.includes(key))||required.some(key=>!(key in m)))return false;
  if('requestId' in m&&(m.result==='snapshot'||!validRequestId(m.requestId)))return false;
  if(!['snapshot','applied','error'].includes(m.result)||typeof m.error!=='string'||typeof m.available!=='boolean'||
     typeof m.writable!=='boolean'||(m.today!==''&&!dateRe.test(m.today))||!Array.isArray(m.tasks)||
     m.tasks.length>TODO_BOARD_MAX_STATE_TASKS||!m.tasks.every(validTask))return false;
  if('revision' in m&&!isCount(m.revision))return false;
  if('query' in m&&!validQueryState(m.query))return false;
  if('counts' in m&&!validCounts(m.counts))return false;
  if('columns' in m&&!validColumns(m.columns))return false;
  if('days' in m&&!validDays(m.days))return false;
  if('agenda' in m&&!validAgenda(m.agenda))return false;
  if('addedId' in m&&(typeof m.addedId!=='string'||!m.addedId||m.addedId.length>500))return false;
  if('added' in m&&!validAdded(m.added))return false;
  return true;
}
