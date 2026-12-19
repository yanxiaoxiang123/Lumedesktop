// Desktop-music wire protocol without any page rendering or controller code.
const exact=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const materials=['liquid-glass','frosted-glass','acrylic'];
export function validMusicDesktopCommand(action,fields) {
  return action==='snapshot'&&exact(fields,[]) ||
    action==='setEnabled'&&exact(fields,['value'])&&typeof fields.value==='boolean' ||
    action==='setMaterial'&&exact(fields,['value'])&&materials.includes(fields.value);
}
export function validMusicDesktopMessage(message) {
  return exact(message,['version','type','enabled','running','stopped','locked','material','width','height',
    'loadStatus','error','result','saved'])&&message.version===1&&message.type==='music-desktop-state'&&
    ['enabled','running','stopped','locked','saved'].every(key=>typeof message[key]==='boolean')&&
    materials.includes(message.material)&&
    Number.isInteger(message.width)&&message.width>=320&&message.width<=720&&
    Number.isInteger(message.height)&&message.height>=152&&message.height<=720&&
    ['not-restored','fresh','loaded','recovered','failed'].includes(message.loadStatus)&&
    ['','path','load','runtime','rollback','save','settings','not-restored'].includes(message.error)&&
    ['snapshot','applied'].includes(message.result);
}
