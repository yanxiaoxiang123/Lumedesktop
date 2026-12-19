import {t} from './localization.js';
import {validScreenNames} from './settings-protocol.js';
import {expandedWidgets,validExpandedLayout} from './expanded-widgets-protocol.js';

// Catalog order of the widget styles toggled on the Dynamic Island page.
export const islandStyleWidgets=[0,1,4,5,3,6].map(id=>expandedWidgets[id][0]);

export function validIslandState(m) {
  const keys=['version','type','enabled','running','locked','expanded','focusing','finished','remaining',
    'hideFullscreen','topmost','hover','autoHide','size','material','loadStatus','error','result','saved'];
  const compact=Object.hasOwn(m||{},'leftWidget')&&Object.hasOwn(m||{},'rightWidget');
  const screens=Object.hasOwn(m||{},'screen')&&Array.isArray(m.screens);
  const hasScreenNames=Object.hasOwn(m||{},'screenNames');
  const animation=['hoverDelayMs','animationSpeed','bounce'].some(key=>Object.hasOwn(m||{},key));
  const hasAutoPopup=Object.hasOwn(m||{},'autoPopupEnabled');
  return !!m && typeof m==='object' && !Array.isArray(m) && Object.keys(m).length===keys.length+(Object.hasOwn(m,'expandedLayout')?1:0)+(Object.hasOwn(m,'clockStyle')?1:0)+(Object.hasOwn(m,'calendarStyle')?1:0)+(Object.hasOwn(m,'countdownStyle')?1:0)+['countdownDate','countdownTitle','countdownReminder'].filter(key=>Object.hasOwn(m,key)).length+(Object.hasOwn(m,'shape')?1:0)+(compact?2:0)+(screens?2:0)+(hasScreenNames?1:0)+(animation?3:0)+(hasAutoPopup?1:0) &&
    keys.every(key=>Object.hasOwn(m,key)) && m.version===1 && m.type==='dynamicIsland-state' &&
    ['enabled','running','locked','expanded','focusing','finished','saved','hideFullscreen','topmost','hover','autoHide'].every(key=>typeof m[key]==='boolean') &&
    (!hasAutoPopup||typeof m.autoPopupEnabled==='boolean') &&
    islandSizes.includes(m.size) && islandMaterials.includes(m.material) &&
    (!Object.hasOwn(m,'shape')||['standard','capsule'].includes(m.shape)) &&
    (!Object.hasOwn(m,'expandedLayout')||validExpandedLayout(m.expandedLayout)) &&
    (!Object.hasOwn(m,'clockStyle')||['simple','progress','digital','date','flip','pixel'].includes(m.clockStyle)) &&
    (!Object.hasOwn(m,'calendarStyle')||['default','chinese-almanac'].includes(m.calendarStyle)) &&
    (!Object.hasOwn(m,'countdownStyle')||['standard','violet'].includes(m.countdownStyle)) &&
    (!Object.hasOwn(m,'countdownDate')||Number.isInteger(m.countdownDate)&&m.countdownDate>=0&&m.countdownDate<=2932896) &&
    (!Object.hasOwn(m,'countdownTitle')||typeof m.countdownTitle==='string'&&m.countdownTitle.length<=2000) &&
    (!Object.hasOwn(m,'countdownReminder')||typeof m.countdownReminder==='boolean') &&
    (!compact||(Number.isInteger(m.leftWidget)&&m.leftWidget>=0&&m.leftWidget<=30&&Number.isInteger(m.rightWidget)&&m.rightWidget>=0&&m.rightWidget<=30))&&
    (!screens||(Number.isInteger(m.screen)&&m.screen>=0&&m.screen<=64&&m.screens.length>=1&&m.screens.length<=64&&m.screens.every((id,index)=>id===index+1)))&&
    (!hasScreenNames||screens&&validScreenNames(m.screenNames,m.screens.length))&&
    (!animation||(validIslandHoverDelay(m.hoverDelayMs)&&islandAnimationSpeeds.includes(m.animationSpeed)&&islandBounces.includes(m.bounce)))&&
    Number.isInteger(m.remaining) && m.remaining>=0 && m.remaining<=1500 &&
    ['fresh','loaded','recovered','failed'].includes(m.loadStatus) && ['','runtime','save','rollback','screen'].includes(m.error) &&
    ['snapshot','applied'].includes(m.result) && (!m.running || m.enabled) &&
    (!m.saved || (m.result==='applied' && !m.error && m.loadStatus==='loaded'));
}
export const islandSizes=['small','standard','large'];
export const islandMaterials=['none','liquid-glass','frosted-glass','acrylic'];
export const islandAnimationSpeeds=['slow','normal','fast'];
export const islandBounces=['subtle','normal','bouncy'];
export const validIslandHoverDelay=value=>Number.isInteger(value)&&value>=100&&value<=1000;

export function islandStatus(state) {
  const status=state.dynamicIslandStatus;
  if(status==='loading')return t('正在读取设置…','Loading settings…');
  if(status==='saving')return '';
  if(status==='unavailable')return t('桌面宿主未连接，设置未保存','Desktop host disconnected. Settings were not saved.');
  if(status==='error'&&state.dynamicIslandError==='screen')return t('所选屏幕已断开，请选择其他屏幕','The selected screen was disconnected. Choose another screen.');
  if(status==='error')return state.dynamicIslandError==='runtime'
    ? t('灵动岛启动失败，请重试','Could not start the island. Please try again.')
    : t('设置读取或保存失败，原有配置已保留','Could not load or save settings. Your previous settings were preserved.');
  if(status==='recovered')return t('已从备份读取配置，下一次修改后保存','Settings restored from backup; changes will save them.');
  return '';
}
