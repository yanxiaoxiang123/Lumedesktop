import {settingsFrame,settingsSelect,syncSettingsControlBusy,syncSettingsSelect} from './settings-frame.js';
import {glassSettingsSection} from './glass-settings.js';
import {t} from './localization.js';

export const musicDesktopMaterials=()=>[
  ['liquid-glass',t('液态玻璃','Liquid glass')],['frosted-glass',t('磨砂玻璃','Frosted glass')],['acrylic',t('亚克力材质','Acrylic')],
];
const desktopTitle=()=>t('桌面音乐','Desktop music');
const desktopDescription=()=>t('在桌面显示 Windows 正在播放的媒体，支持播放、暂停与切歌。',
  'Show media playing in Windows and control playback from the desktop.');
const desktopStatus=controls=>controls.error?t('桌面音乐组件操作失败，请重试','Could not update the desktop music widget.'):
  !controls.pending&&controls.enabled&&!controls.running?t('桌面音乐组件未运行','The desktop music widget is not running.'): '';
export function musicDesktopPage(controls={pending:true},tab='settings') {
  const body=`<div class="setting-row"><label for="music-desktop-enabled">${t('启用组件','Enable widget')}</label>
    <button id="music-desktop-enabled" type="button" role="switch" aria-label="${desktopTitle()}" aria-checked="${!!controls.enabled}"
      class="switch${controls.enabled?' checked':''}" data-music-action="desktop-enabled" ${controls.pending?'disabled':''}><span></span></button></div>
    <div class="setting-row"><label for="music-desktop-material">${t('材质','Material')}</label>
      ${settingsSelect('music-desktop-material',t('材质','Material'),controls.material||'liquid-glass',musicDesktopMaterials(),!!controls.pending)}</div>
    ${glassSettingsSection('music')}`;
  return `<section class="MusicDesktopSettings" data-music-root data-screen="desktop">${settingsFrame({
    title:desktopTitle(),description:desktopDescription(),tab,
    body:tab==='settings'?body:`<div class="settings-details"><p>${desktopDescription()}</p></div>`,
    status:desktopStatus(controls),error:!!controls.error,scope:'music-desktop',
  })}</section>`;
}

export function syncMusicDesktopSettings(root,controls) {
  const settings=root.querySelector('[data-settings-scope="music-desktop"]');
  if(!settings)return;
  const enabled=settings.querySelector('#music-desktop-enabled');
  if(enabled) {
    enabled.classList.toggle('checked',!!controls.enabled);
    enabled.setAttribute('aria-checked',String(!!controls.enabled));
    syncSettingsControlBusy(enabled,!!controls.pending);
  }
  syncSettingsSelect(settings,'music-desktop-material',controls.material||'liquid-glass',
    musicDesktopMaterials(),!!controls.pending);
  const status=settings.querySelector('.settings-card > .status');
  if(status) {
    status.textContent=desktopStatus(controls);
    status.hidden=!status.textContent;
    status.classList.toggle('error',!!controls.error);
    status.setAttribute('role',controls.error?'alert':'status');
  }
}

import {validMusicDesktopCommand,validMusicDesktopMessage} from './music-desktop-protocol.js';
export {validMusicDesktopCommand,validMusicDesktopMessage} from './music-desktop-protocol.js';
import {createMusicDesktop} from './music-desktop-controller.js';
export {createMusicDesktop} from './music-desktop-controller.js';
