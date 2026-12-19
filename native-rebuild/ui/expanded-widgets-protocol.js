// Pure expanded-layout codec shared by the bridge, state validators and pages.
// Preserve existing base-6 and Clock base-7 layouts. Five-widget layouts use
// a compact permutation rank shared with core/dynamic_island/expanded_widgets.h.
export const maximumExpandedWidgets=5;
const clockLayoutOffset=1296,fiveLayoutOffset=3697,countdownLayoutOffset=4417,countdownFiveOffset=8513,expandedLayoutMaximum=11032;
export const expandedWidgets=[
  ['music','音乐','Music','♫','歌曲、封面与播放控制','Track, artwork and playback controls'],
  ['calendar-weather','日历','Calendar','▦','月历、农历节气与今日天气','Month calendar, holidays and today’s weather'],
  ['focus','番茄钟','Focus timer','◴','开始一段 25 分钟的专注','Start a 25 minute focus session'],
  ['system','性能','Performance','▥','CPU、GPU、内存，以及笔记本电量','CPU, GPU and memory, with battery on laptops'],
  ['todos','待办事项','To-dos','✓','查看和完成今天的待办','View and complete today’s to-dos'],
  ['clock','时间','Clock','◷','当前日期、星期与24小时制时间','Current local date, weekday and 24-hour time'],
  ['countdown','倒数日','Countdown','◷','距离目标日期还有多少天','Days remaining until a target date'],
];
export function decodeExpandedLayout(code){
  if(!Number.isInteger(code)||code<0||code>expandedLayoutMaximum)return null;
  if(code>=countdownFiveOffset){
    let rank=code-countdownFiveOffset;const digits=Array(5),available=[0,1,2,3,4,5,6];
    for(let index=4;index>=0;--index){const radix=7-index;digits[index]=rank%radix;rank=Math.floor(rank/radix);}
    const ids=digits.map(digit=>available.splice(digit,1)[0]);return ids.includes(6)?ids:null;
  }
  if(code>=countdownLayoutOffset){
    let value=code-countdownLayoutOffset;const ids=[];
    while(value){const digit=value%8;value=Math.floor(value/8);
      if(!digit||ids.includes(digit-1)||ids.length===4)return null;ids.unshift(digit-1);}
    return ids.includes(6)?ids:null;
  }
  if(code>=fiveLayoutOffset){
    let rank=code-fiveLayoutOffset;
    const digits=Array(5),available=[0,1,2,3,4,5];
    for(let index=4;index>=0;--index){const radix=6-index;digits[index]=rank%radix;rank=Math.floor(rank/radix);}
    return digits.map(digit=>available.splice(digit,1)[0]);
  }
  const clockLayout=code>=clockLayoutOffset,base=clockLayout?7:6;
  if(clockLayout)code-=clockLayoutOffset;
  const ids=[];
  while(code){const digit=code%base;code=Math.floor(code/base);
    if(!digit||ids.includes(digit-1)||ids.length===4)return null;
    ids.unshift(digit-1);
  }
  if(clockLayout&&!ids.includes(5))return null;
  return ids;
}
export const validExpandedLayout=code=>decodeExpandedLayout(code)!==null;
export function encodeExpandedLayout(ids){
  if(!Array.isArray(ids)||ids.length>maximumExpandedWidgets||new Set(ids).size!==ids.length||ids.some(id=>!Number.isInteger(id)||id<0||id>=expandedWidgets.length))return null;
  if(ids.length===maximumExpandedWidgets){
    const countdown=ids.includes(6),available=countdown?[0,1,2,3,4,5,6]:[0,1,2,3,4,5];let rank=0;
    ids.forEach((id,index)=>{const digit=available.indexOf(id);rank=rank*((countdown?7:6)-index)+digit;available.splice(digit,1);});
    return (countdown?countdownFiveOffset:fiveLayoutOffset)+rank;
  }
  const countdown=ids.includes(6),clockLayout=ids.includes(5),base=countdown?8:clockLayout?7:6;
  const offset=countdown?countdownLayoutOffset:clockLayout?clockLayoutOffset:0;
  return offset+ids.reduce((code,id)=>code*base+id+1,0);
}
