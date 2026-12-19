// Dock wire protocol and shortcut normalization. Kept apart from the settings
// controller so the bridge can validate state without loading UI modules.
import {validScreenNames} from './settings-protocol.js';
export const dockAnimationDurationDefault=400;
export const dockReflectionDefaults={reflectionRatio:50,reflectionTransparency:50};
export const dockSummonShortcutDefault=2093;
export const dockSummonModeDefault='shortcut';
export const validDockSummonMode=mode=>mode==='shortcut'||mode==='edge';
const count=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000;
const inRange=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;

export function validDockState(message) {
  const keys=['version','type','enabled','running','material','reflection','systemTray',
    'iconScale','position','bottomOffset','iconSpacing','pinned','added',
    'materialStatus','loadStatus','error','result','saved'];
  const optional=['screen','screenCount','screenNames','reflectionRatio','reflectionTransparency','showRunning','runningPreview','animation','animateRestore','animateLaunch','animateClose','animationDuration','showStartMenu','launchpadEnabled','edge','showNotificationArea','summonEnabled','summonMode','summonShortcutCode','summonHotkeyRegistered','visibleItems','layersVisible','missingIcons','iconCachePaths','launchpadScale','launchpadIconScale','launchpadMaximized','launchpadRemoved','positionMode','positionOffset'];
  return !!message&&typeof message==='object'&&!Array.isArray(message)&&
    keys.every(key=>Object.hasOwn(message,key))&&Object.keys(message).every(key=>keys.includes(key)||optional.includes(key))&&
    message.version===1&&message.type==='dock-state'&&
    ['enabled','running','saved','reflection','systemTray'].every(key=>typeof message[key]==='boolean')&&
    (!Object.hasOwn(message,'showNotificationArea')||typeof message.showNotificationArea==='boolean')&&
    (message.screen===undefined||inRange(message.screen,0,64))&&
    (message.screenCount===undefined||inRange(message.screenCount,0,64))&&
    (!Object.hasOwn(message,'screenNames')||validScreenNames(message.screenNames,message.screenCount))&&
    ['reflectionRatio','reflectionTransparency'].every(key=>!Object.hasOwn(message,key)||inRange(message[key],0,100))&&
    (!Object.hasOwn(message,'summonEnabled')||typeof message.summonEnabled==='boolean')&&
    (!Object.hasOwn(message,'summonMode')||validDockSummonMode(message.summonMode))&&
    (!Object.hasOwn(message,'summonHotkeyRegistered')||typeof message.summonHotkeyRegistered==='boolean')&&
    (message.summonShortcutCode===undefined||validDockSummonShortcut(message.summonShortcutCode))&&
    (message.positionMode===undefined||['center','left','right'].includes(message.positionMode))&&
    (message.positionOffset===undefined||inRange(message.positionOffset,0,50))&&
    (!Object.hasOwn(message,'showRunning')||typeof message.showRunning==='boolean')&&
    ['animation','animateRestore','animateLaunch','animateClose'].every(key=>!Object.hasOwn(message,key)||typeof message[key]==='boolean')&&
    (!Object.hasOwn(message,'animationDuration')||inRange(message.animationDuration,50,2000))&&
    (!Object.hasOwn(message,'runningPreview')||typeof message.runningPreview==='boolean')&&
    (!Object.hasOwn(message,'launchpadEnabled')||typeof message.launchpadEnabled==='boolean')&&
    (!Object.hasOwn(message,'showStartMenu')||typeof message.showStartMenu==='boolean')&&
    (!Object.hasOwn(message,'edge')||['top','bottom','left','right'].includes(message.edge))&&
    ['liquid-glass','frosted-glass','acrylic','none'].includes(message.material)&&inRange(message.iconScale,50,120)&&
    (message.launchpadScale===undefined||inRange(message.launchpadScale,60,140))&&
    (message.launchpadIconScale===undefined||inRange(message.launchpadIconScale,50,120))&&
    (message.launchpadMaximized===undefined||typeof message.launchpadMaximized==='boolean')&&
    (message.launchpadRemoved===undefined||count(message.launchpadRemoved))&&
    inRange(message.position,0,100)&&inRange(message.bottomOffset,0,160)&&inRange(message.iconSpacing,4,24)&&
    count(message.pinned)&&count(message.added)&&
    (message.visibleItems===undefined||count(message.visibleItems)) &&
    (message.layersVisible===undefined||typeof message.layersVisible==='boolean') &&
    (message.missingIcons===undefined||count(message.missingIcons)) &&
    (message.iconCachePaths===undefined||inRange(message.iconCachePaths,0,256)) &&
    ['inactive','native-ready','native-starting','transparent-fallback'].includes(message.materialStatus)&&
    ['fresh','loaded','recovered','failed'].includes(message.loadStatus)&&
    ['','screen','runtime','save','rollback','launchpad','collection-popup','limit'].includes(message.error)&&['snapshot','applied'].includes(message.result)&&
    (!message.saved||(message.result==='applied'&&message.error===''&&message.loadStatus==='loaded'));
}

export function validDockSummonShortcut(code) {
  if(code===0)return true;
  if(!Number.isSafeInteger(code)||code<1||code>4095)return false;
  const vk=code%256,mods=Math.floor(code/256);
  const allowed=[8,9,13,19,20,32,44,45,46,144,145,226].includes(vk)||
    (vk>=33&&vk<=40)||(vk>=48&&vk<=57)||(vk>=65&&vk<=90)||
    (vk>=96&&vk<=135)||(vk>=186&&vk<=192)||(vk>=219&&vk<=222);
  if(!allowed||((vk===9&&(mods&9))||(vk===46&&(mods&3)===3)||(vk===76&&(mods&8))))return false;
  const control=!!(mods&2),alt=!!(mods&1),win=!!(mods&8);
  return (control||alt||win)&&vk!==123&&!(win&&[68,69,76,82].includes(vk))&&
    !(win&&vk===9)&&!(alt&&vk===115)&&!(control&&!!(mods&4)&&vk===27);
}

const stableKeyCodes={Backspace:8,Tab:9,Enter:13,NumpadEnter:13,Pause:19,CapsLock:20,Space:32,
  PageUp:33,PageDown:34,End:35,Home:36,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,
  PrintScreen:44,Insert:45,Delete:46,NumLock:144,ScrollLock:145,
  NumpadMultiply:106,NumpadAdd:107,NumpadComma:108,NumpadSubtract:109,NumpadDecimal:110,NumpadDivide:111};
const asciiKeyCodes={' ':32,';':186,':':186,'=':187,'+':187,',':188,'<':188,'-':189,'_':189,
  '.':190,'>':190,'/':191,'?':191,'`':192,'~':192,'[':219,'{':219,'\\':220,'|':220,
  ']':221,'}':221,"'":222,'"':222};

function virtualKey(event) {
  // WebView keyCode carries the layout-resolved Windows VK; code is a physical position.
  if(Number.isInteger(event.keyCode)&&event.keyCode>0&&event.keyCode<=255)return event.keyCode;
  if(typeof event.key==='string'&&/^[a-z0-9]$/i.test(event.key))return event.key.toUpperCase().charCodeAt(0);
  if(Object.hasOwn(asciiKeyCodes,event.key))return asciiKeyCodes[event.key];
  if(Object.hasOwn(stableKeyCodes,event.key))return stableKeyCodes[event.key];
  if(Object.hasOwn(stableKeyCodes,event.code))return stableKeyCodes[event.code];
  if(/^Numpad[0-9]$/.test(event.code))return 96+Number(event.code.at(-1));
  if(/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(event.code))return 111+Number(event.code.slice(1));
  return null;
}

const invalidKeyEvent=event=>event.isComposing||[229,231].includes(event.keyCode)||
  ['Escape','Process','Unidentified','Dead'].includes(event.key);
export function dockSummonShortcutFromEvent(event) {
  if(invalidKeyEvent(event)||event.repeat)return null;
  const vk=virtualKey(event);
  if(vk===null)return null;
  const mods=(event.altKey?1:0)+(event.ctrlKey?2:0)+(event.shiftKey?4:0)+(event.metaKey?8:0);
  const code=vk+mods*256;
  return validDockSummonShortcut(code)?code:null;
}
