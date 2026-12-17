import {COLORS,FREQUENCIES,dateRe,timeRe} from './todo-common.js';

const ACTIONS=new Set(['snapshot','add','update','complete','restore','delete','open']);
const FIELDS=new Set(['id','title','notes','date','time','color','end','allDay','days','reminder','frequency','subtasks']);
const validRequestId=value=>Number.isInteger(value)&&value>0&&value<=0xffffffff;
const validSteps=list=>Array.isArray(list)&&list.length<=100&&new Set(list.map(step=>step?.id)).size===list.length&&
  list.every(step=>step&&typeof step.id==='string'&&step.id&&step.id.length<=200&&typeof step.title==='string'&&
    step.title.trim()&&step.title.length<=500&&typeof step.completed==='boolean'&&Object.keys(step).length===3);

export function validTodoBoardCommand(action,fields={}){
  if(!ACTIONS.has(action)||!fields||typeof fields!=='object')return false;
  for(const [key,value] of Object.entries(fields)){
    if(key==='requestId'&&action!=='snapshot'&&action!=='open'&&validRequestId(value))continue;
    if(!FIELDS.has(key))return false;
    if(key==='allDay'){if(typeof value!=='boolean')return false;continue;}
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
  }
  if(action==='add')return typeof fields.title==='string'&&typeof fields.date==='string'&&!('id' in fields);
  if(action==='snapshot')return Object.keys(fields).length===0;
  return typeof fields.id==='string';
}
export function validTodoBoardState(m){
  if(!m||m.version!==1||m.type!=='todo-board-state')return false;
  const keys=['version','type','result','error','available','writable','today','tasks'];
  if(Object.keys(m).some(key=>key!=='requestId'&&!keys.includes(key))||keys.some(key=>!(key in m)))return false;
  if('requestId' in m&&(m.result==='snapshot'||!validRequestId(m.requestId)))return false;
  if(!['snapshot','applied','error'].includes(m.result)||typeof m.error!=='string'||typeof m.available!=='boolean'||
     typeof m.writable!=='boolean'||(m.today!==''&&!dateRe.test(m.today))||!Array.isArray(m.tasks)||m.tasks.length>1000)return false;
  return m.tasks.every(task=>task&&typeof task.id==='string'&&task.id&&typeof task.title==='string'&&typeof task.notes==='string'&&
    typeof task.completed==='boolean'&&typeof task.repeat==='boolean'&&COLORS.includes(task.color)&&
    (task.date===''||dateRe.test(task.date))&&(task.time===''||timeRe.test(task.time))&&(task.end===''||timeRe.test(task.end))&&
    typeof task.allDay==='boolean'&&Number.isInteger(task.days)&&(task.endDate===''||dateRe.test(task.endDate))&&
    FREQUENCIES.includes(task.frequency)&&Number.isInteger(task.reminder)&&Array.isArray(task.subtasks)&&task.subtasks.length<=100&&
    task.subtasks.every(step=>step&&typeof step.id==='string'&&typeof step.title==='string'&&typeof step.completed==='boolean'));
}
