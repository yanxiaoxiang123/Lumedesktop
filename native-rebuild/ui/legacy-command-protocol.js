import {validDockSummonMode,validDockSummonShortcut} from './dock-protocol.js';
import {validExpandedLayout} from './expanded-widgets-protocol.js';
import {
  calendarMaterials,clockMaterials,countdownPresets,countdownStyleCount,exactKeys,integerIn,materials,
  organizerCollectionId,organizerMaxCollections,organizerMaxTitleLength,pomodoroStyleCount,styleIn,styles,themes,
  validWeatherCity,
} from './host-message-protocol.js';

// Validates and encodes the legacy pipe-delimited page commands. The envelope
// remains in bridge.js; this module owns only the allowlist and text encoding.
export function encodeLegacyCommand(parts) {
  const [kind,action,value]=parts;
      if(kind==="organizer"&&action==="rename"&&parts.length===4) {
        const title=typeof parts[3]==="string"?parts[3].trim():"";
        if(!organizerCollectionId(value)||!title||title.length>2*organizerMaxTitleLength||
          [...title].length>organizerMaxTitleLength||/[\uD800-\uDFFF]/u.test(title)||
          false) return null;
        const hex=Array.from(new TextEncoder().encode(title),byte=>byte.toString(16).padStart(2,"0")).join("");
        return ["v1",kind,action,value,hex].join("|");
      }
      const allowed =
        (kind === 'dynamicIsland' && ((parts.length===2 && ['reset','resetAppearance','expand','collapse','focus','stopFocus'].includes(action)) ||
          (parts.length===3 && ((['enabled','locked','hideFullscreen','topmost','hover','autoHide','autoPopupEnabled'].includes(action) && typeof value==='boolean') ||
            (action==='size' && ['small','standard','large'].includes(value)) ||
            (action==='shape' && ['standard','capsule'].includes(value)) ||
            (['leftWidget','rightWidget'].includes(action) && Number.isInteger(value) && value>=0 && value<=30 && value!==18) ||
            (action==='screen' && integerIn(value,0,64)) ||
            (action==='hoverDelayMs' && integerIn(value,100,1000)) ||
            (action==='expandedLayout' && validExpandedLayout(value)) ||
            (action==='countdownDate' && integerIn(value,0,2932896)) ||
            (action==='clockStyle' && ['simple','progress','digital','date','flip','pixel'].includes(value)) ||
            (action==='calendarStyle' && ['default','chinese-almanac'].includes(value)) ||
            (action==='countdownStyle' && ['standard','violet'].includes(value)) ||
            (action==='animationSpeed' && ['slow','normal','fast'].includes(value)) ||
            (action==='bounce' && ['subtle','normal','bouncy'].includes(value)) ||
            (action==='material' && ['none','liquid-glass','frosted-glass','acrylic'].includes(value)))))) ||
        (kind === "ready" && parts.length === 1) ||
        (kind === 'dock' && ((parts.length===2 && action==='reset') ||
          (parts.length===3 && ((['enabled','reflection','showRunning','runningPreview','animation','animateRestore','animateLaunch','animateClose','showStartMenu','launchpadEnabled','systemTray','showNotificationArea','summonEnabled','summonCapture'].includes(action) && typeof value==='boolean') ||
            (action==='screen' && integerIn(value,0,64)) ||
            (action==='summonMode' && validDockSummonMode(value)) ||
            (action==='summonShortcut' && validDockSummonShortcut(value)) ||
            (['reflectionRatio','reflectionTransparency'].includes(action) && integerIn(value,0,100)) ||
            (action==='iconScale' && integerIn(value,50,120)) ||
            (action==='animationDuration' && integerIn(value,50,2000)) ||
            (action==='launchpadScale' && integerIn(value,60,140)) ||
            (action==='launchpadIconScale' && integerIn(value,50,120)) ||
            (action==='position' && integerIn(value,0,100)) ||
            (action==='positionMode' && ['center','left','right'].includes(value)) ||
            (action==='edge' && ['bottom','top','left','right'].includes(value)) ||
            (action==='positionOffset' && integerIn(value,0,50)) ||
            (action==='bottomOffset' && integerIn(value,0,160)) ||
            (action==='iconSpacing' && integerIn(value,4,24)) ||
            (action==='material' && [...materials,'none'].includes(value)))))) ||
        (kind === 'taskbar' && ((parts.length===2 && action==='reset') ||
          (parts.length===3 && ((['enabled','transparent','autoHide'].includes(action) && typeof value==='boolean') ||
            (action==='hideBehavior' && ['auto-hide','fully-hidden'].includes(value)))))) ||
        (kind === 'icons' && ((parts.length===2&&action==='reset') ||
          (parts.length===3 && ((['enabled','autoHide','restoreOnInput'].includes(action)&&typeof value==='boolean') ||
           (action==='delay'&&Number.isInteger(value)&&value>=3&&value<=60))))) ||
        (kind === "clock" && action === "reset" && parts.length === 2) ||
        (["performance","almanac","todayTodo","weather","organizer","pomodoro","countdown","moments"].includes(kind) && action === "reset" && parts.length === 2) ||
        (kind === "moments" && ((parts.length === 2 && ["add","clear"].includes(action)) || (parts.length === 3 &&
          ((action === "style" && ["1","2"].includes(value)) || (action === "interval" && integerIn(value,3,600)) ||
           (action === "remove" && integerIn(value,1,60)) || (["enabled","shuffle"].includes(action) && typeof value === "boolean") ||
           (action === "material" && materials.includes(value)))))) ||
        (kind === "pomodoro" && ((parts.length === 2 && ["toggle","skip","restart","color"].includes(action)) || (parts.length === 3 &&
          ((action === "style" && styleIn(value,pomodoroStyleCount)) || (action === "focus" && integerIn(value,1,120)) ||
           (["shortBreak","longBreak"].includes(action) && integerIn(value,1,60)) || (action === "rounds" && integerIn(value,2,8)) ||
           (["enabled","autoStart","sound"].includes(action) && typeof value === "boolean") || (action === "material" && materials.includes(value)))))) ||
        (kind === "countdown" && ((parts.length === 2 && ["edit","color","accent"].includes(action)) || (parts.length === 3 &&
          ((action === "style" && styleIn(value,countdownStyleCount)) || (action === "preset" && countdownPresets.includes(value)) ||
           (action === "mode" && ["down","up"].includes(value)) || (action === "date" && integerIn(value,0,2932896)) ||
           (["enabled","yearly"].includes(action) && typeof value === "boolean") || (action === "material" && materials.includes(value)))))) ||
        (kind === "performance" && action === "resource-snapshot" && parts.length === 2) ||
        (kind === "performance" && action === "style" && parts.length === 3 && ["1","2","3"].includes(value)) ||
        (["weather","performance","almanac","calendar","clock","spectrum","organizer","pomodoro","countdown","moments","todayTodo"].includes(kind) &&
          action === "instance" && parts.length === 3 && integerIn(value,1,kind==="organizer"?organizerMaxCollections:kind==="todayTodo"?32:16)) ||
        (["performance","spectrum","todayTodo","clock"].includes(kind) && action === "color" && parts.length === 2) ||
        (kind === "clock" && parts.length === 2 && ["position","center","centerHorizontal"].includes(action)) ||
        (kind === "clock" && action === "scale" && parts.length === 3 && integerIn(value,40,300)) ||
        (["weather","almanac","performance","todayTodo","calendar","moments","pomodoro","countdown"].includes(kind) &&
          action === "scale" && parts.length === 3 && integerIn(value,50,300)) ||
        (kind === "spectrum" && ((parts.length===2 && action==="reset") ||
          (parts.length===3 && ((action==="enabled" && typeof value==="boolean") ||
            (action==="style" && ["pulse","blocks","waves"].includes(value)) || (action==="size" && integerIn(value,50,300)))) ||
          (parts.length===4 && ["pulse","blocks","waves"].includes(action) && ((value==="barWidth" && integerIn(parts[3],2,24)) ||
            (value==="barGap" && integerIn(parts[3],0,12)))))) ||
        (kind === "weather" && action === "refresh" && parts.length === 2) ||
        (kind === "weather" && action === "location-settings" && parts.length === 2) ||
        (kind === "weather" && action === "city" && parts.length === 3 && validWeatherCity(value)) ||
        (kind === "weather" && action === "style" && parts.length === 3 && ["1","2","3","4"].includes(value)) ||
        (kind === "organizer" && action === "rename" && parts.length === 2) ||
        (kind === "organizer" && action === "iconScale" && parts.length === 3 && integerIn(value,50,120)) ||
        (kind === "organizer" && action === "iconSpacing" && parts.length === 3 && integerIn(value,0,24)) ||
        (["performance","almanac","todayTodo","weather","organizer"].includes(kind) && parts.length === 3 &&
          ((action === "enabled" && typeof value === "boolean") ||
           (kind === "organizer" && ["showNames","collectNew"].includes(action) && typeof value === "boolean") ||
           (action === "material" && (materials.includes(value)||(kind==="todayTodo"&&value==="solid"))))) ||
        (kind === "calendar" && parts.length === 2 && ["panelColor","textColor","highlightColor","reset"].includes(action)) ||
        (kind === "calendar" && parts.length === 3 &&
          ((action === "enabled" && typeof value === "boolean") ||
           (action === "theme" && themes.includes(value)) || (action === "material" && calendarMaterials.includes(value)))) ||
        (kind === "window" &&
          parts.length === 2 &&
          ["minimize", "maximize", "close", "drag", "dropzone-local", "dropzone-none"].includes(action)) ||
        (kind === "clock" &&
          parts.length === 3 &&
          ((action === "enabled" && typeof value === "boolean") ||
            (action === "style" && styles.includes(value)) ||
            (action === "material" && clockMaterials.includes(value))));
  if (!allowed) return null;
  return ["v1", ...parts].join("|");
}
