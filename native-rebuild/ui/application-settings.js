import {titlebarBackIcon} from './dom.js';
import {syncSettingsControlBusy,syncSettingsPending} from './settings-frame.js';
import {desktopVersion,pageBanner,DIAGNOSTICS_ENABLED} from './management.js';
import {LUME_LOGO} from './lume-brand.js';
import {validApplicationSettingsState} from './application-settings-protocol.js';
import {settingsRange} from './settings-range.js';
import {mountInterfaceScaleControl} from './interface-scale-control.js';
import {localizeChinese,languageReady,prepareLanguage} from './localization.js';

export {validApplicationSettingsState as isApplicationSettingsSnapshot};

const sections=['general','performance',...(DIAGNOSTICS_ENABLED?['diagnostics']:[]),'support','about'];
const defaultPerformanceSettings={fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',
  powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,
  displayPausePolicy:'per-display',algorithm:'grid'};
const text={
  'zh-CN':{
    appSettings:'应用设置',settings:'设置',categories:'设置分类',back:'返回',general:'通用',performance:'性能设置',autostart:'开机启动',diagnostics:'诊断与维护',support:'本地诊断报告',about:'关于',agreement:'用户协议',
    appSettingsSubtitle:'语言、性能与维护设置',
    supportDescription:'查看启动自检结果和运行日志，或将诊断报告保存到桌面。',
    supportPrivacy:'报告包含系统、显卡、组件状态、运行日志和崩溃记录。报告仅保存在本机，分享前请检查内容。',
    supportCreate:'生成诊断报告',supportLogs:'打开日志文件夹',supportWorking:'正在生成诊断报告…',
    supportCopy:'复制诊断信息',supportCopying:'正在收集诊断信息…',supportCopied:'诊断信息已复制。',
    supportChecks:'启动自检',supportChecking:'正在检查…',supportCheckOk:'正常',supportCheckProblem:'异常',supportCheckUnknown:'未知',supportFix:'建议：',
    supportDone:'报告已保存到桌面，文件名为 {file}。',supportFailed:'生成失败：{error}',supportUnavailable:'当前无法生成诊断报告。',
    language:'语言',languageLoadError:'繁体中文资源加载失败，请重新选择繁体中文。',languageDescription:'选择 Lume 的显示语言。',
    interfaceScale:'界面缩放',interfaceScaleRatio:'缩放比例',
    interfaceScaleDescription:'等比例调整管理界面的窗口、文字和控件大小，默认 75%。',
    pauseWhenFullscreen:'其他应用全屏时',pauseWhenFocused:'其他应用获得焦点时',pauseOnBattery:'使用电池供电时',
    pauseInPowerSaver:'Windows 节能模式开启时',pauseInRemoteDesktop:'使用远程桌面时',resumeAfterLock:'从锁屏返回后恢复壁纸',
    displayPausePolicy:'暂停范围',pauseAlgorithm:'暂停算法',pause:'暂停壁纸',ignore:'继续播放',
    perDisplay:'每个屏幕分别判断',allDisplays:'任一屏幕触发时暂停全部屏幕',
    algorithmForeground:'前台应用',algorithmAll:'所有应用',algorithmGrid:'Grid 网格',
    performanceDescription:'设置动态壁纸在全屏应用、系统电源状态和不同屏幕下的播放策略。',
    autostartLabel:'开机时自动启动 Lume',
    dataFolder:'用户数据目录',dataFolderDescription:'更改后，完全退出 Lume 再启动即可迁移设置、待办等数据。',
    dataFolderPending:'完全退出 Lume 再启动后，设置、待办等数据将迁移到：{path}',
    dataFolderCancel:'重新选择当前目录可取消迁移。',
    'data-directory-invalid':'请选择有效文件夹，不能选择磁盘根目录或与当前目录互相包含的文件夹。',
    'data-directory-unwritable':'无法写入所选目录，请选择有写入权限的文件夹。',
    'data-directory-unavailable':'原数据目录暂时不可用，本次使用备用目录。请检查原目录所在的磁盘，完全退出 Lume 后再启动。',
    'data-directory-conflict':'目标目录已有同名数据，请选择空文件夹。',
    'data-directory-save':'无法保存目录更改，请重试。',
    'data-move':'数据迁移失败，仍在使用原目录。请重新选择文件夹。',
    wallpaperFolder:'壁纸保存目录',wallpaperFolderDescription:'下次启动 Lume 后，新导入的壁纸会保存到这里，已有壁纸不会移动。',
    changeFolder:'更改…',
    autostartDescription:'登录 Windows 后自动启动 Lume。',version:'版本',
    loading:'正在读取设置...',saving:'正在保存...',
    save:'保存失败，已恢复此前设置，请重试。',network:'网络连接失败，请稍后重试。',startupError:'开机启动设置保存失败，请重试。',
    unavailable:'宿主未连接，设置未保存。',unsupported:'此操作暂不可用。',failure:'操作失败，请重试。',
    readError:'设置读取失败，请重试。',balancedError:'壁纸播放策略应用失败，请重试。',balancedRollback:'壁纸播放策略恢复失败，请重试。',
    performanceError:'性能设置应用失败，请重试。',performanceRollback:'性能设置恢复失败，请重试。',
    startupRollback:'开机启动设置恢复失败，请重试。',
    startupConflict:'检测到其他安装目录或未知启动项，未作更改。',
    diagnosticDescription:'Lume 会自动记录各模块的错误状态；你只需在需要时补充现象，再复制或导出诊断摘要。',
    diagnosticPrivacy:'运行摘要自动保存在本机，复制或导出后由你决定是否分享，不会自动上传。窗口和运行状态不能证明每个像素都已正确显示。',
    diagnosticSummary:'问题描述（可选）',diagnosticSummaryPlaceholder:'如果愿意，可以补充你看到的现象',
    diagnosticCopy:'复制诊断摘要',diagnosticExport:'导出诊断包',
    diagnosticClear:'清除本地记录',diagnosticEvents:'已记录 {count} 条运行事件',diagnosticNative:'原生诊断：{status}',
    diagnosticMismatch:'检测到 {count} 个效果不一致',diagnosticFault:'检测到 {count} 个原生故障',
    diagnosticNativeReady:'正常记录中',diagnosticNativeMemory:'仅保存在当前进程',diagnosticNativeUnavailable:'暂不可用',diagnosticNativeFailed:'本地记录失败',
    diagnosticMismatchDetail:'{component}：预期 {expected}，当前 {actual}{reason}',
    diagnosticFaultDetail:'{component}：{code}{message}{count}',diagnosticReason:'（{reason}）',diagnosticFaultMessage:'（{message}）',diagnosticRepeat:'，重复 {count} 次',
    diagnosticCopied:'诊断摘要已复制，可直接发给 AI 或开发者。',
    diagnosticExported:'诊断包已导出。',diagnosticCleared:'本地诊断记录已清除。',diagnosticClearFailed:'原生记录暂不可清除，请稍后重试。',
    diagnosticClearConfirm:'确定清除问题记录和运行事件吗？',
  },
  en:{
    appSettings:'App settings',settings:'Settings',categories:'Settings categories',back:'Back',general:'General',performance:'Performance',autostart:'Startup',diagnostics:'Diagnostics & maintenance',support:'Local reports',about:'About',agreement:'User agreement',
    appSettingsSubtitle:'Language, performance and maintenance',
    supportDescription:'Review startup checks and runtime logs or save a diagnostic report to your desktop.',
    supportPrivacy:'Reports include system and graphics information, component states, runtime logs and crash records. Review the local file before sharing it.',
    supportCreate:'Create diagnostic report',supportLogs:'Open log folder',supportWorking:'Creating the diagnostic report…',
    supportCopy:'Copy diagnostic info',supportCopying:'Collecting diagnostic info…',supportCopied:'Diagnostic info copied.',
    supportChecks:'Startup self-check',supportChecking:'Checking…',supportCheckOk:'OK',supportCheckProblem:'Problem',supportCheckUnknown:'Unknown',supportFix:'Suggestion: ',
    supportDone:'Saved {file} to your desktop.',supportFailed:'Could not create the report: {error}',supportUnavailable:'The diagnostic report is not available right now.',
    language:'Language',languageLoadError:'Could not load Traditional Chinese. Select it again to retry.',languageDescription:'Choose the display language for Lume.',
    interfaceScale:'Interface scale',interfaceScaleRatio:'Scale',
    interfaceScaleDescription:'Scale the manager window, text and controls together. Default: 75%.',
    pauseWhenFullscreen:'When another app is fullscreen',pauseWhenFocused:'When another app is in focus',pauseOnBattery:'When running on battery',
    pauseInPowerSaver:'When Windows Energy Saver is on',pauseInRemoteDesktop:'When using Remote Desktop',resumeAfterLock:'Resume wallpaper after unlocking',
    displayPausePolicy:'Pause scope',pauseAlgorithm:'Pause algorithm',pause:'Pause wallpaper',ignore:'Keep playing',
    perDisplay:'Handle each display separately',allDisplays:'Pause all displays when any display triggers',
    algorithmForeground:'Foreground app',algorithmAll:'All apps',algorithmGrid:'Grid',
    performanceDescription:'Choose how dynamic wallpapers respond to fullscreen apps, system power state and multiple displays.',
    autostartLabel:'Start Lume with Windows',
    dataFolder:'User data folder',dataFolderDescription:'After changing the folder, fully quit and restart Lume to move your settings, tasks and related data.',
    dataFolderPending:'Once you fully quit and restart Lume, your settings, tasks and related data will move to: {path}',
    dataFolderCancel:'Select the current folder again to cancel the move.',
    'data-directory-invalid':'Choose a valid folder other than a drive root, a parent of the current folder or a folder inside it.',
    'data-directory-unwritable':'Lume cannot write to this folder. Choose a folder with write access.',
    'data-directory-unavailable':'Your configured data folder is temporarily unavailable. Lume is using a fallback folder for this session. Check the original drive, then fully quit and restart Lume.',
    'data-directory-conflict':'The destination already contains data with the same name. Choose an empty folder.',
    'data-directory-save':'Could not save the folder change. Please try again.',
    'data-move':'The move failed. Lume is still using the original folder. Please choose a folder again.',
    wallpaperFolder:'Wallpaper folder',wallpaperFolderDescription:'After you restart Lume, new imports will be saved here. Existing wallpapers will stay where they are.',
    changeFolder:'Change…',
    autostartDescription:'Start Lume automatically when you sign in to Windows.',version:'Version',
    loading:'Loading settings...',saving:'Saving...',
    save:'Could not save. Your previous settings have been restored.',network:'Network connection failed. Please try again.',
    startupError:'Could not save the startup setting. Please try again.',unavailable:'The host is disconnected. Settings were not saved.',
    unsupported:'This operation is currently unavailable.',failure:'The operation failed. Please try again.',
    readError:'Could not read the settings. Please try again.',balancedError:'Could not apply the wallpaper playback policy.',
    balancedRollback:'Could not restore the wallpaper playback policy.',performanceError:'Could not apply the performance settings.',
    performanceRollback:'Could not restore the performance settings.',startupRollback:'Could not restore the startup setting.',
    startupConflict:'A startup entry belongs to another installation or is unrecognized. It has not been changed.',
    diagnosticDescription:'Lume records module health and error states automatically. Add a note only if you want, then copy or export the redacted summary.',
    diagnosticPrivacy:'Runtime summaries are stored locally. You choose whether to share an export; nothing is uploaded automatically. Window and runtime state cannot prove every pixel is rendered correctly.',
    diagnosticSummary:'Additional description (optional)',diagnosticSummaryPlaceholder:'Add what you saw if you want to provide more context',
    diagnosticCopy:'Copy diagnostic summary',diagnosticExport:'Export diagnostic package',
    diagnosticClear:'Clear local records',diagnosticEvents:'{count} runtime events recorded',diagnosticNative:'Native diagnostics: {status}',
    diagnosticMismatch:'{count} effect mismatches detected',diagnosticFault:'{count} native faults detected',
    diagnosticNativeReady:'Recording normally',diagnosticNativeMemory:'Current process only',diagnosticNativeUnavailable:'Unavailable',diagnosticNativeFailed:'Local recording failed',
    diagnosticMismatchDetail:'{component}: expected {expected}, observed {actual}{reason}',
    diagnosticFaultDetail:'{component}: {code}{message}{count}',diagnosticReason:' ({reason})',diagnosticFaultMessage:' ({message})',diagnosticRepeat:'; repeated {count} times',
    diagnosticCopied:'Diagnostic summary copied. You can send it to the developer or AI.',
    diagnosticExported:'Diagnostic package exported.',diagnosticCleared:'Local diagnostic records cleared.',
    diagnosticClearFailed:'Native records could not be cleared. Try again later.',diagnosticClearConfirm:'Clear the issue note and runtime events?',
  },
};
Object.assign(text['zh-CN'],{preferences:'启动与偏好',storage:'存储位置',scaleHint:'调整 Lume 窗口、文字和控件的大小。'});
Object.assign(text.en,{preferences:'Startup and preferences',storage:'Storage locations',scaleHint:'Resize the Lume window, text and controls.'});
// The settings copy remains untouched in Simplified Chinese and English.
function traditionalCopy() {
  if (!text['zh-TW']) text['zh-TW']=Object.fromEntries(Object.entries(text['zh-CN']).map(([key,value])=>[
    key,typeof value==='string'?localizeChinese(value,'zh-TW'):value,
  ]));
}
const errorKeys={
  save:'save',storage:'save',language:'save','balanced-mode':'save','preferences-save':'save',
  'preferences-read':'readError','preferences-load':'readError','preferences-invalid':'readError','preferences-version':'readError','not-restored':'readError',
  autostart:'startupError',startup:'startupError','autostart-read':'startupError','autostart-write':'startupError',
  'autostart-command':'startupError','autostart-rollback':'startupRollback','balanced-runtime':'balancedError','balanced-rollback':'balancedRollback',
  'performance-runtime':'performanceError','performance-rollback':'performanceRollback',
  'autostart-conflict':'startupConflict',
  'startup-read':'startupError','startup-write':'startupError','startup-rollback':'startupRollback',
  network:'network',unavailable:'unavailable',unsupported:'unsupported',
};
// 与原 SettingsWindow 相同的 Font Awesome 图标路径。
const icon=(name,path,width=512)=>`<svg data-icon="${name}" viewBox="0 0 ${width} 512" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg>`;
const sectionIcon={
  general:icon('sliders','M32 64C14.3 64 0 78.3 0 96s14.3 32 32 32l86.7 0c12.3 28.3 40.5 48 73.3 48s61-19.7 73.3-48L480 128c17.7 0 32-14.3 32-32s-14.3-32-32-32L265.3 64C253 35.7 224.8 16 192 16s-61 19.7-73.3 48L32 64zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l246.7 0c12.3 28.3 40.5 48 73.3 48s61-19.7 73.3-48l54.7 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-54.7 0c-12.3-28.3-40.5-48-73.3-48s-61 19.7-73.3 48L32 224zm0 160c-17.7 0-32 14.3-32 32s14.3 32 32 32l54.7 0c12.3 28.3 40.5 48 73.3 48s61-19.7 73.3-48L480 448c17.7 0 32-14.3 32-32s-14.3-32-32-32l-246.7 0c-12.3-28.3-40.5-48-73.3-48s-61 19.7-73.3 48L32 384z'),
  performance:icon('gauge','M256 8C119 8 8 119 8 256c0 61.4 22.3 117.6 59.2 161.1 5.3 6.3 13.1 9.9 21.3 9.9h31.1c11.5 0 20.9-9.3 20.9-20.9 0-5.5-2.2-10.7-6-14.6C105.3 359.3 88 309.3 88 256c0-92.6 75.4-168 168-168s168 75.4 168 168c0 53.3-17.3 103.3-46.5 135.5-3.8 3.9-6 9.1-6 14.6 0 11.5 9.3 20.9 20.9 20.9h31.1c8.2 0 16-3.6 21.3-9.9C489.7 373.6 512 317.4 512 256 512 119 401 8 256 8zM224 288a64 64 0 1 0 64-64 64 64 0 0 0-64 64zm167.8-104.2a16 16 0 0 0-22.6 0l-46.3 46.3a80 80 0 0 1 22.6 22.6l46.3-46.3a16 16 0 0 0 0-22.6z'),
  autostart:icon('rocket','M128 320L24.5 320c-24.9 0-40.2-27.1-27.4-48.5L50 183.3C58.7 168.8 74.3 160 91.2 160l95 0c76.1-128.9 189.6-135.4 265.5-124.3 12.8 1.9 22.8 11.9 24.6 24.6 11.1 75.9 4.6 189.4-124.3 265.5l0 95c0 16.9-8.8 32.5-23.3 41.2l-88.2 52.9c-21.3 12.8-48.5-2.6-48.5-27.4L192 384c0-35.3-28.7-64-64-64l-.1 0zM400 160a48 48 0 1 0 -96 0 48 48 0 1 0 96 0z'),
  diagnostics:icon('wrench','M497.9 115.7c-13.1-13.1-34.4-13.1-47.5 0l-59.1 59.1-44.1-44.1 59.1-59.1c13.1-13.1 13.1-34.4 0-47.5-57.6-57.6-151-57.6-208.6 0-37.8 37.8-50.2 91.7-37.3 140.3L29.8 334.9c-39.7 39.7-39.7 104 0 143.7s104 39.7 143.7 0l170.5-170.5c48.6 12.9 102.5.5 140.3-37.3 57.6-57.6 57.6-151 0-208.6zM125.6 435.8c-16 0-29-13-29-29s13-29 29-29 29 13 29 29-13 29-29 29z'),
  support:icon('message-exclamation','M64 0C28.7 0 0 28.7 0 64L0 352c0 35.3 28.7 64 64 64l96 0 0 80c0 6.1 3.4 11.6 8.8 14.3s11.9 2.1 16.8-1.5L309.3 416 448 416c35.3 0 64-28.7 64-64l0-288c0-35.3-28.7-64-64-64L64 0zM256 96c13.3 0 24 10.7 24 24l0 112c0 13.3-10.7 24-24 24s-24-10.7-24-24l0-112c0-13.3 10.7-24 24-24zM224 320a32 32 0 1 1 64 0 32 32 0 1 1 -64 0z'),
  about:icon('circle-info','M256 512a256 256 0 1 0 0-512 256 256 0 1 0 0 512zM224 160a32 32 0 1 1 64 0 32 32 0 1 1 -64 0zm-8 64l48 0c13.3 0 24 10.7 24 24l0 88 8 0c13.3 0 24 10.7 24 24s-10.7 24-24 24l-80 0c-13.3 0-24-10.7-24-24s10.7-24 24-24l24 0 0-64-24 0c-13.3 0-24-10.7-24-24s10.7-24 24-24z'),
};

const fieldIcon={
  globe:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 4 5.5 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.5-4-9s1.4-6.5 4-9Z"/></svg>',
  power:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8"/><path d="M7.1 5.6a8 8 0 1 0 9.8 0"/></svg>',
  folder:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/></svg>',
};
const laptopIllustration=`<svg class="laptop-illustration" viewBox="0 0 168 118" role="presentation">
  <rect x="32" y="8" width="104" height="76" rx="8" fill="#1f2430"/>
  <rect x="37" y="13" width="94" height="66" rx="4" fill="#0d7ef0"/>
  <path d="M37 13h94v66H37Z" fill="#0d7ef0"/>
  <path d="M37 13h50c-8 15-22 26-50 35Z" fill="#3ba4ff"/>
  <path d="M131 13v40c-20-7-34-19-42-40Z" fill="#52b4ff"/>
  <path d="M37 79V58c18 2 33 9 46 21Z" fill="#1976e8"/>
  <path d="M131 79H89c8-13 21-22 42-26Z" fill="#0b68d6"/>
  <path d="M74 79c4-6 10-9 16-9s12 3 16 9Z" fill="#5bbcff"/>
  <rect x="16" y="84" width="136" height="7" rx="3.5" fill="#d7dbe3"/>
  <path d="M16 87.5h136c0 3-2 5-5 5H21c-3 0-5-2-5-5Z" fill="#bfc5d0"/>
  <rect x="68" y="84" width="32" height="3" rx="1.5" fill="#aab0bc"/>
</svg>`;
/**
 * 主线程接口：mountApplicationSettings(host,{bridge,onBack,onLanguage})。
 * render(section?) 复用/重新挂接现有 DOM；show(section='general') 显示并首次请求 snapshot；
 * hide() 保留分栏滚动及草稿；handleMessage(message) 对有效设置快照返回 true（陈旧消息仅消费）；
 * requestSnapshot() 手动重试；dispose() 释放子控制器与事件，之后调用不再操作 DOM。
 * onBack() 只负责回到原页面；onLanguage(language) 随有效显示语言变化调用，包括失败回退；
 * 主线程应加载 application-settings.css，并将 onLanguage 连接 titlebar.setLanguage。
 * DOM：button[data-settings-section]、[data-settings-panel] 使用 general/performance/diagnostics/support/about。
 */
export function mountApplicationSettings(host,{bridge,onBack=()=>{},onLanguage=()=>{},
  diagnostics=null,getDiagnosticsContext=()=>({})}={}) {
  const doc=host.ownerDocument,root=doc.createElement('div');
  root.className='application-settings';root.dataset.applicationSettings='';
  root.innerHTML=`${pageBanner(text['zh-CN'].appSettings, {subtitle: text['zh-CN'].appSettingsSubtitle})}
    <aside class="application-settings__nav settings-side-nav">
    <button type="button" class="settings-side-nav__back settings-side-nav__back--titlebar" data-settings-back>${titlebarBackIcon}</button>
    <span class="application-settings__nav-divider" aria-hidden="true"></span>
    <nav class="settings-side-nav__links">${sections.map(section=>`<button type="button" data-settings-section="${section}">${sectionIcon[section]}<span class="settings-side-nav__label" data-settings-text="${section}"></span></button>`).join('')}</nav></aside>
    <section class="application-settings__content"><h1 data-settings-heading></h1>
    <div class="application-settings__body">
    <div class="application-settings__panel" data-settings-panel="general">
    <section class="application-settings__section">
    <h2 data-settings-text="preferences"></h2>
    <div class="application-settings__fields">
    <label class="application-settings__field application-settings__field--icon">
    <span class="application-settings__icon application-settings__icon--language" aria-hidden="true">${fieldIcon.globe}</span>
    <span class="application-settings__copy"><span class="application-settings__label" data-settings-text="language"></span><span class="application-settings__description" data-settings-text="languageDescription"></span></span>
    <select data-setting="language"><option value="zh-CN">简体中文</option><option value="zh-TW">繁體中文</option><option value="en">English</option></select></label>
    <div class="application-settings__field application-settings__field--icon"><label class="application-settings__switch-row">
    <span class="application-settings__icon application-settings__icon--power" aria-hidden="true">${fieldIcon.power}</span>
    <span class="application-settings__copy"><span class="application-settings__label" data-settings-text="autostartLabel"></span><span class="application-settings__description" data-settings-text="autostartDescription"></span></span>
    <input type="checkbox" role="switch" data-setting="autostart"></label></div>
    </div></section>
    <section class="application-settings__section">
    <h2 data-settings-text="interfaceScale"></h2>
    <div class="application-settings__field application-settings__scale" data-interface-scale-control>
    <div class="scale-sample" aria-hidden="true">${laptopIllustration}</div>
    <p class="application-settings__description" data-settings-text="scaleHint"></p>
    ${settingsRange('application-interface-scale','缩放比例',75,50,75,'%',true,'app-settings','interfaceScale')}</div></section>
    <section class="application-settings__section">
    <h2 data-settings-text="storage"></h2><div class="application-settings__fields locations">
    <div class="application-settings__field application-settings__field--icon">
    <span class="application-settings__icon application-settings__icon--folder" aria-hidden="true">${fieldIcon.folder}</span>
    <div class="application-settings__copy application-settings__copy--location"><div class="application-settings__label" data-settings-text="dataFolder"></div>
    <code class="application-settings__path" data-settings-path="data">—</code></div>
    <button type="button" class="application-settings__path-button" data-settings-action="chooseDataDirectory" data-settings-text="changeFolder"></button>
    <p class="application-settings__message error" data-directory-error role="alert" hidden></p>
    <div class="application-settings__description application-settings__directory-note" role="status">
    <div data-directory-notice></div><div data-settings-text="dataFolderCancel" hidden></div></div></div>
    <div class="application-settings__field application-settings__field--icon">
    <span class="application-settings__icon application-settings__icon--folder" aria-hidden="true">${fieldIcon.folder}</span>
    <div class="application-settings__copy application-settings__copy--location"><div class="application-settings__label" data-settings-text="wallpaperFolder"></div>
    <code class="application-settings__path" data-settings-path="wallpaper">—</code></div>
    <button type="button" class="application-settings__path-button" data-settings-action="chooseWallpaperDirectory" data-settings-text="changeFolder"></button>
    <p class="application-settings__description" data-settings-text="wallpaperFolderDescription"></p></div></div></section></div>
    <div class="application-settings__panel" data-settings-panel="performance" hidden>
    <div class="application-settings__diagnostics-intro">
    <p class="application-settings__description" data-settings-text="performanceDescription"></p></div>
    <div class="application-settings__fields">
    ${['fullscreenBehavior','focusBehavior','batteryBehavior','powerSaverBehavior','remoteDesktopBehavior'].map((key,index)=>{
      const labels=['pauseWhenFullscreen','pauseWhenFocused','pauseOnBattery','pauseInPowerSaver','pauseInRemoteDesktop'];
      return `<label class="application-settings__field"><span class="application-settings__label" data-settings-text="${labels[index]}"></span><select data-performance-setting="${key}"><option value="pause" data-settings-text="pause"></option><option value="ignore" data-settings-text="ignore"></option></select></label>`;
    }).join('')}
    <div class="application-settings__field"><label class="application-settings__switch-row"><span class="application-settings__label" data-settings-text="resumeAfterLock"></span>
    <input type="checkbox" role="switch" data-performance-setting="restartAfterLockScreen"></label></div>
    <label class="application-settings__field"><span class="application-settings__label" data-settings-text="displayPausePolicy"></span><select data-performance-setting="displayPausePolicy"><option value="per-display" data-settings-text="perDisplay"></option><option value="all" data-settings-text="allDisplays"></option></select></label>
    <label class="application-settings__field"><span class="application-settings__label" data-settings-text="pauseAlgorithm"></span><select data-performance-setting="algorithm"><option value="foreground" data-settings-text="algorithmForeground"></option><option value="all" data-settings-text="algorithmAll"></option><option value="grid" data-settings-text="algorithmGrid"></option></select></label>
    </div></div>
    <div class="application-settings__panel application-settings__diagnostics" data-settings-panel="support" hidden>
    <div class="application-settings__diagnostics-intro">
    <p class="application-settings__description" data-settings-text="supportDescription"></p>
    <p class="application-settings__privacy" data-settings-text="supportPrivacy"></p></div>
    <div class="application-settings__diagnostics-actions">
    <button type="button" data-support-action="create"><span class="application-settings__glyph" aria-hidden="true">&#xE896;</span><span data-settings-text="supportCreate"></span></button>
    <button type="button" data-support-action="copy"><span class="application-settings__glyph" aria-hidden="true">&#xE8C8;</span><span data-settings-text="supportCopy"></span></button>
    <button type="button" data-support-action="open-logs"><span class="application-settings__glyph" aria-hidden="true">&#xE838;</span><span data-settings-text="supportLogs"></span></button></div>
    <p class="application-settings__diagnostics-events" data-support-status role="status"></p>
    <div class="application-settings__field"><div class="application-settings__label" data-settings-text="supportChecks"></div>
    <div class="application-settings__diagnostics-evidence" data-support-checks></div></div>
    </div>
    <div class="application-settings__panel application-settings__diagnostics" data-settings-panel="diagnostics" hidden>
    <div class="application-settings__diagnostics-intro"><div class="application-settings__label" data-settings-text="diagnostics"></div>
    <p class="application-settings__description" data-settings-text="diagnosticDescription"></p>
    <p class="application-settings__privacy" data-settings-text="diagnosticPrivacy"></p></div>
    <div class="application-settings__diagnostics-fields">
    <label class="application-settings__field"><span class="application-settings__label" data-settings-text="diagnosticSummary"></span>
    <textarea data-diagnostic-field="summary" data-settings-placeholder="diagnosticSummaryPlaceholder" rows="4" maxlength="240"></textarea></label></div>
    <div class="application-settings__diagnostics-actions">
    <button type="button" data-diagnostic-action="copy"><span class="application-settings__glyph" aria-hidden="true">&#xE8C8;</span><span data-settings-text="diagnosticCopy"></span></button>
    <button type="button" data-diagnostic-action="export"><span class="application-settings__glyph" aria-hidden="true">&#xE896;</span><span data-settings-text="diagnosticExport"></span></button>
    <button type="button" data-diagnostic-action="clear"><span class="application-settings__glyph" aria-hidden="true">&#xE74D;</span><span data-settings-text="diagnosticClear"></span></button></div>
    <p class="application-settings__diagnostics-events" data-diagnostic-events></p>
    <p class="application-settings__diagnostics-events" data-diagnostic-native></p>
    <p class="application-settings__diagnostics-events" data-diagnostic-mismatches></p>
    <p class="application-settings__diagnostics-events" data-diagnostic-faults></p>
    <div class="application-settings__diagnostics-evidence" data-diagnostic-evidence></div>
    </div>
    <div class="application-settings__panel application-settings__about" data-settings-panel="about" hidden>
    <div class="application-settings__brand"><div class="application-settings__logo">${LUME_LOGO}</div><div class="application-settings__brand-name">LumeDesktop</div>
    <div class="application-settings__version"><span data-settings-text="version"></span> ${desktopVersion}</div>
    </div>
    <div class="application-settings__copyright">Copyright 2026 LumeDesktop · <button type="button" class="application-settings__legal" data-settings-legal data-settings-text="agreement"></button></div><div class="application-settings__legal-text" data-settings-legal-text hidden></div></div></div>
    <p class="application-settings__message" data-settings-message role="status" aria-live="polite"></p></section>`;
  host.replaceChildren(root);
  const $=selector=>root.querySelector(selector),panels=[...root.querySelectorAll('[data-settings-panel]')];
  let state={revision:-1,language:'zh-CN',performanceSettings:{...defaultPerformanceSettings},autostart:true,busy:false,error:''};
  let confirmed={language:'zh-CN',performanceSettings:{...defaultPerformanceSettings},autostart:true,interfaceScale:75};
  let section='general',pending=null,localError='',localNotice='',disposed=false,requested=false,
    displayLanguage='zh-CN',pendingDiagnosticClear=null,revealedTabs='';
  const scroll=new Map();
  // 脱离文档或 display:none 后浏览器会把 scrollTop 读成 0，不能用它覆盖离开前的位置。
  const captureScroll=()=>{
    if(!root.isConnected || root.hidden)return;
    panels.forEach(panel=>{if(!panel.hidden)scroll.set(panel.dataset.settingsPanel,panel.scrollTop);});
  };
  let languageLoading=false,languageFailed=false;
  const effective=key=>{
    const value=pending?.action===key?pending.fields.value:confirmed[key];
    if(key!=='language')return value;
    if(!languageReady(value))return displayLanguage;
    if(value==='zh-TW')traditionalCopy();
    return value;
  };
  const interfaceScale=mountInterfaceScaleControl($('[data-interface-scale-control]'),{
    onPreview:value=>{
      try{return bridge?.applicationSettings?.('previewInterfaceScale',{value})===true;}catch{return false;}
    },
    onCommit:value=>request('interfaceScale',{value}),
  });
  function sync() {
    if(disposed) return;
    const requestedLanguage=pending?.action==='language'?pending.fields.value:confirmed.language;
    if(languageReady(requestedLanguage))languageFailed=false;
    else if(!languageLoading && !languageFailed) {
      languageLoading=true;
      prepareLanguage(requestedLanguage).then(()=>{
        languageLoading=false;
        // Consult current state again. A newer host revision may have rolled back.
        if(!disposed)sync();
      },()=>{
        languageLoading=false;
        if(!disposed && !languageReady(pending?.action==='language'?pending.fields.value:confirmed.language)) {
          languageFailed=true;
          sync();
        }
      });
    }
    syncSettingsPending(root,state.revision>=0&&(state.busy||!!pending));
    const language=effective('language'),t=text[language]||text['zh-CN'];
    root.lang=language;root.dataset.settingsSection=section;
    root.querySelector('nav').setAttribute('aria-label',t.categories);
    root.querySelectorAll('[data-settings-text]').forEach(e=>{e.textContent=t[e.dataset.settingsText];});
    root.querySelectorAll('[data-settings-placeholder]').forEach(e=>{e.placeholder=t[e.dataset.settingsPlaceholder];});
    $('.management-page-head h1').textContent=t.appSettings;
    const subtitle=$('.management-page-subtitle');
    if(subtitle)subtitle.textContent=t.appSettingsSubtitle;
    $('[data-settings-heading]').textContent=t[section];
    $('[data-settings-back]').title=t.back;$('[data-settings-back]').setAttribute('aria-label',t.back);
    root.querySelectorAll('button[data-settings-section]').forEach(button=>{
      const selected=button.dataset.settingsSection===section;
      button.setAttribute('aria-label',t[button.dataset.settingsSection]);
      button.title=t[button.dataset.settingsSection];
      button.classList.toggle('active',selected);
      if(selected)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    });
    const tabKey=`${section}|${language}`;
    if(revealedTabs!==tabKey) {
      const links=root.querySelector('.application-settings__nav .settings-side-nav__links');
      const active=links?.querySelector('button[aria-current="page"]');
      if(links&&active&&links.clientWidth>0) {
        const linkRect=links.getBoundingClientRect(),activeRect=active.getBoundingClientRect();
        if(activeRect.left<linkRect.left)links.scrollLeft-=linkRect.left-activeRect.left+8;
        else if(activeRect.right>linkRect.right)links.scrollLeft+=activeRect.right-linkRect.right+8;
        revealedTabs=tabKey;
      }
    }
    const busy=state.busy || !!pending || state.revision<0;
    interfaceScale.sync(effective('interfaceScale'),busy,t.interfaceScaleRatio);
    const dataPath=$('[data-settings-path="data"]'),wallpaperPath=$('[data-settings-path="wallpaper"]');
    dataPath.textContent=dataPath.title=state.dataDirectory || '—';
    wallpaperPath.textContent=wallpaperPath.title=state.wallpaperDirectory || '—';
    const target=state.pendingDataDirectory,folderError=$('[data-directory-error]');
    $('[data-directory-notice]').textContent=target
      ? t.dataFolderPending.replace('{path}',()=>target) : t.dataFolderDescription;
    const directoryNote=$('.application-settings__directory-note');
    if(directoryNote)directoryNote.classList.toggle('is-pending',!!target);
    $('[data-settings-text="dataFolderCancel"]').hidden=!target;
    folderError.hidden=!state.dataDirectoryError;
    folderError.textContent=state.dataDirectoryError ? (t[state.dataDirectoryError] || t.failure) : '';
    syncSettingsControlBusy($('[data-settings-action="chooseDataDirectory"]'),busy);
    syncSettingsControlBusy($('[data-settings-action="chooseWallpaperDirectory"]'),busy);
    for(const key of ['language','autostart']) {
      const control=root.querySelector('[data-setting="'+key+'"]');
      if(key==='language')control.value=effective(key);
      else {control.checked=effective(key);control.setAttribute('aria-checked',String(effective(key)));}
      syncSettingsControlBusy(control,busy);
    }
    const performanceSettings=effective('performanceSettings');
    root.querySelectorAll('[data-performance-setting]').forEach(control=>{
      const key=control.dataset.performanceSetting,value=performanceSettings[key];
      if(control.type==='checkbox') {
        control.checked=value;control.setAttribute('aria-checked',String(value));
      } else control.value=value;
      syncSettingsControlBusy(control,busy);
    });
    const error=localError || state.error || (languageFailed?'language-load':''),message=$('[data-settings-message]');
    const code=error.toLowerCase().replaceAll('_','-');
    const errorKey=code==='language-load'?'languageLoadError':errorKeys[code] || 'failure';
    message.textContent=localNotice || (error?t[errorKey]:state.revision<0?t.loading:'');
    message.hidden=!message.textContent;message.classList.toggle('error',!!error && !localNotice);
    message.setAttribute('role',error?'alert':'status');
    if(displayLanguage!==language) {displayLanguage=language;onLanguage(language);}
    if (diagnostics) {
      const note=diagnostics.note();
      for (const key of ['summary']) {
        const field=$(`[data-diagnostic-field="${key}"]`);
        if (field && doc.activeElement !== field && field.value !== note[key]) field.value=note[key];
      }
      const events=$('[data-diagnostic-events]');
      if (events) events.textContent=t.diagnosticEvents.replace('{count}',String(diagnostics.diagnosticCount?.() ?? diagnostics.list().length));
      const native=diagnostics.native?.() || {};
      const nativeStatus=native.storage==='failed' ? t.diagnosticNativeFailed :
        native.storage==='unavailable' ? (native.available===false ? t.diagnosticNativeUnavailable : t.diagnosticNativeMemory) :
        (native.available===false ? t.diagnosticNativeUnavailable : t.diagnosticNativeReady);
      const nativeLabel=$('[data-diagnostic-native]');
      if (nativeLabel) nativeLabel.textContent=t.diagnosticNative.replace('{status}',nativeStatus);
      const mismatches=diagnostics.mismatches?.() || native.mismatches || [];
      const mismatchLabel=$('[data-diagnostic-mismatches]');
      if (mismatchLabel) mismatchLabel.textContent=mismatches.length
        ? t.diagnosticMismatch.replace('{count}',String(mismatches.length)) : '';
      const faultsLabel=$('[data-diagnostic-faults]');
      if (faultsLabel) faultsLabel.textContent=(native.faults || []).length
        ? t.diagnosticFault.replace('{count}',String(native.faults.length)) : '';
      const evidence=$('[data-diagnostic-evidence]');
      if(evidence) {
        evidence.replaceChildren();
        const componentName=value=>({dock:'Dock',taskbar:language==='en'?'Taskbar':'任务栏',wallpaper:language==='en'?'Wallpaper':'壁纸',
          icons:language==='en'?'Desktop icons':'桌面图标',organizer:language==='en'?'Organizer':'图标收纳',weather:language==='en'?'Weather':'天气',
          calendar:language==='en'?'Calendar':'日历',performance:language==='en'?'Performance':'性能',almanac:language==='en'?'Almanac':'黄历'})[value] || value;
        for(const mismatch of mismatches.slice(0,12)) {
          const row=doc.createElement('p');
          row.className='application-settings__diagnostics-evidence-item';
          const reason=mismatch.reason?t.diagnosticReason.replace('{reason}',mismatch.reason):'';
          row.textContent=t.diagnosticMismatchDetail.replace('{component}',componentName(mismatch.component))
            .replace('{expected}',mismatch.expected).replace('{actual}',mismatch.actual).replace('{reason}',reason);
          evidence.append(row);
        }
        for(const fault of (native.faults||[]).slice(0,12)) {
          const row=doc.createElement('p');
          row.className='application-settings__diagnostics-evidence-item';
          const message=fault.message?t.diagnosticFaultMessage.replace('{message}',fault.message):'';
          const count=fault.count>1?t.diagnosticRepeat.replace('{count}',String(fault.count)):'';
          row.textContent=t.diagnosticFaultDetail.replace('{component}',componentName(fault.component))
            .replace('{code}',fault.code).replace('{message}',message).replace('{count}',count);
          evidence.append(row);
        }
      }
    }
  }
  let supportBusy=false,supportStatus='',supportChecks=null;
  function syncSupport() {
    const t=text[effective('language')]||text['zh-CN'];
    const status=$('[data-support-status]');
    if(status){status.textContent=supportStatus;status.hidden=!supportStatus;}
    for(const action of ['create','copy']) {
      const button=$(`[data-support-action="${action}"]`);
      if(button){button.disabled=supportBusy;button.setAttribute('aria-busy',String(supportBusy));}
    }
    const list=$('[data-support-checks]');
    if(!list)return;
    list.replaceChildren();
    if(!supportChecks){const row=doc.createElement('p');row.className='application-settings__diagnostics-evidence-item';row.textContent=t.supportChecking;list.append(row);return;}
    for(const check of supportChecks) {
      const row=doc.createElement('p');
      row.className='application-settings__diagnostics-evidence-item';
      row.dataset.checkStatus=check.status;
      const mark=check.status==='ok'?t.supportCheckOk:check.status==='problem'?t.supportCheckProblem:t.supportCheckUnknown;
      row.textContent=`[${mark}] ${check.title}${check.detail?'：'+check.detail:''}`;
      list.append(row);
      if(check.fix){const fix=doc.createElement('p');fix.className='application-settings__diagnostics-evidence-item';fix.textContent=t.supportFix+check.fix;list.append(fix);}
    }
  }
  function render(nextSection) {
    if(disposed) return null;
    if(nextSection==='diagnostics'&&!DIAGNOSTICS_ENABLED)nextSection='general';
    captureScroll();
    if(sections.includes(nextSection))section=nextSection;
    if(root.parentNode!==host)host.replaceChildren(root);
    panels.forEach(panel=>{panel.hidden=panel.dataset.settingsPanel!==section;});
    const panel=$(`[data-settings-panel="${section}"]`);
    panel.scrollTop=scroll.get(section) || 0;
    sync();
    if(section==='diagnostics')try {bridge?.diagnostics?.('snapshot');} catch {}
    if(section==='support'){supportChecks=null;syncSupport();try {bridge?.diagnosticReport?.('self-check');} catch {}}
    return root;
  }
  function request(action,fields={}) {
    if(disposed) return false;
    const snapshot=action==='snapshot';
    // 选择目录由用户直接取消或确认，不进入“保存中”，否则取消后界面会卡在保存态。
    const picking=action==='chooseWallpaperDirectory' || action==='chooseDataDirectory';
    if(!snapshot && (state.revision<0 || state.busy || pending)) return false;
    if(!snapshot && !picking) {pending={action,fields,revision:state.revision};localError='';sync();}
    let sent=false;
    try {sent=bridge?.applicationSettings?.(action,fields)===true;} catch { /* 不显示宿主异常内容。 */ }
    if(!sent) {if(!snapshot && !picking)pending=null;localError='unavailable';sync();}
    return sent;
  }
  function handleMessage(message) {
    if(disposed) return false;
    if(message?.type==='diagnostic-report-state') {
      const t=text[effective('language')];
      const action=message.action||'create';
      if(action==='self-check') {
        if(message.status==='done'&&Array.isArray(message.checks))supportChecks=message.checks;
        syncSupport();return true;
      }
      supportBusy=message.status==='working';
      supportStatus=message.status==='working'?(action==='copy'?t.supportCopying:t.supportWorking):
        message.status==='done'?(action==='copy'?t.supportCopied:t.supportDone.replace('{file}',message.file||'')):
        t.supportFailed.replace('{error}',message.error||'');
      syncSupport();
      return true;
    }
    if(message?.type==='diagnostics-state') {
      if(!DIAGNOSTICS_ENABLED)return false;
      diagnostics?.record?.(message);
      sync();
      if(pendingDiagnosticClear!==null&&message.revision>pendingDiagnosticClear) {
        pendingDiagnosticClear=null;
        if(message.storage!=='failed') {
          diagnostics?.clear();diagnostics?.clearNote();diagnostics?.record?.(message);
        }
        setDiagnosticMessage(message.storage==='failed'
          ? text[effective('language')].diagnosticClearFailed
          : text[effective('language')].diagnosticCleared);
      }
      return true;
    }
    if(!validApplicationSettingsState(message))return false;
    if(message.revision<=state.revision)return true;
    const showFolderChange=state.revision>=0 && section==='general' && !root.hidden &&
      ((message.pendingDataDirectory && message.pendingDataDirectory!==state.pendingDataDirectory) ||
       (message.dataDirectoryError && message.dataDirectoryError!==state.dataDirectoryError));
    state={...message};
    // settled 快照始终携带 native 已确认值；回滚失败也必须显示实际值，不能捏造恢复成功。
    if(!message.busy)confirmed={language:message.language,performanceSettings:{...message.performanceSettings},
      autostart:message.autostart,interfaceScale:message.interfaceScale??75};
    if(pending && !message.busy && message.revision>pending.revision)pending=null;
    localError='';sync();
    if(showFolderChange)$('[data-directory-notice]').closest('.application-settings__field').scrollIntoView?.({block:'nearest'});
    return true;
  }
  const onClick=event=>{
    const button=event.target.closest?.('button');
    if(!button || !root.contains(button) || button.closest('[hidden]'))return;
    if(button.hasAttribute('data-settings-back')) {hide();onBack();return;}
    if(button.hasAttribute('data-settings-legal')) {
      const panel=$('[data-settings-legal-text]');
      if(!panel.hidden){panel.hidden=true;return;}
      import('./user-agreement.js').then(({USER_AGREEMENT})=>{if(disposed)return;panel.textContent=USER_AGREEMENT;panel.hidden=false;panel.scrollIntoView({block:'nearest'});});
      return;
    }
    if(button.dataset.settingsSection) {render(button.dataset.settingsSection);return;}
    if(button.dataset.settingsAction && !button.disabled && button.getAttribute('aria-disabled')!=='true')
      request(button.dataset.settingsAction);
    if(button.dataset.supportAction) {
      event.preventDefault();
      if((button.dataset.supportAction==='create'||button.dataset.supportAction==='copy')&&supportBusy)return;
      let sent=false;
      try {sent=bridge?.diagnosticReport?.(button.dataset.supportAction,'')===true;} catch { /* 宿主不可用时提示即可。 */ }
      const t=text[effective('language')];
      if(!sent) supportStatus=t.supportUnavailable;
      else if(button.dataset.supportAction==='create') {supportBusy=true;supportStatus=t.supportWorking;}
      else if(button.dataset.supportAction==='copy') {supportBusy=true;supportStatus=t.supportCopying;}
      syncSupport();
      return;
    }
    if(DIAGNOSTICS_ENABLED&&button.dataset.diagnosticAction) {
      const note=readDiagnosticNote();
      if(button.dataset.diagnosticAction==='clear') {
        const confirmed=typeof globalThis.confirm==='function' ? globalThis.confirm(text[effective('language')].diagnosticClearConfirm) : true;
        if(confirmed) {
          const nativeWasAvailable=diagnostics?.native?.().available===true;
          if(pendingDiagnosticClear!==null)return;
          const revision=diagnostics?.native?.().revision??0;
          pendingDiagnosticClear=revision;
          let sent=false;
          try { sent=bridge?.diagnostics?.('clear')===true; } catch { /* native diagnostics are optional */ }
          if(!sent && nativeWasAvailable) {
            pendingDiagnosticClear=null;
            setDiagnosticMessage(text[effective('language')].diagnosticClearFailed);return;
          }
          if(!sent) {
            pendingDiagnosticClear=null;
            diagnostics?.clear();diagnostics?.clearNote();
            setDiagnosticMessage(text[effective('language')].diagnosticCleared);
          } else setTimeout(()=>{
            if(!disposed&&pendingDiagnosticClear===revision) {
              pendingDiagnosticClear=null;
              setDiagnosticMessage(text[effective('language')].diagnosticClearFailed);
            }
          },5000);
        }
      } else if(button.dataset.diagnosticAction==='copy') copyDiagnostics(note);
      else if(button.dataset.diagnosticAction==='export') exportDiagnostics(note);
    }
  };
  const readDiagnosticNote=()=>Object.fromEntries(['summary'].map(key=>[
    key,$(`[data-diagnostic-field="${key}"]`)?.value || "",
  ]));
  const setDiagnosticMessage=message=>{
    localError='';localNotice=message;sync();
    setTimeout(()=>{if(localNotice===message){localNotice='';sync();}},3500);
  };
  const reportFor=note=>{
    const context=typeof getDiagnosticsContext==='function'?getDiagnosticsContext():{};
    return diagnostics?.buildReport ? diagnostics.buildReport({
      ...context, note, native: diagnostics.native?.(), mismatches: diagnostics.mismatches?.(),
    }) : null;
  };
  const copyDiagnostics=async note=>{
    const report=reportFor(note);if(!report)return;
    const value=diagnostics.text(report);
    try {
      if (typeof globalThis.navigator?.clipboard?.writeText==='function') await globalThis.navigator.clipboard.writeText(value);
      else {
        const area=doc.createElement('textarea');area.value=value;area.style.position='fixed';area.style.opacity='0';
        doc.body.append(area);area.select();doc.execCommand?.('copy');area.remove();
      }
      diagnostics.saveNote(note);setDiagnosticMessage(text[effective('language')].diagnosticCopied);
    } catch {setDiagnosticMessage(text[effective('language')].failure);}
  };
  const exportDiagnostics=note=>{
    const report=reportFor(note);if(!report)return;
    try {
      const blob=new Blob([diagnostics.text(report)],{type:'application/json'});
      const url=URL.createObjectURL(blob),anchor=doc.createElement('a');
      anchor.href=url;anchor.download=`lume-diagnostic-${new Date().toISOString().replaceAll(':','-')}.json`;
      anchor.click();setTimeout(()=>URL.revokeObjectURL(url),0);
      diagnostics.saveNote(note);setDiagnosticMessage(text[effective('language')].diagnosticExported);
    } catch {setDiagnosticMessage(text[effective('language')].failure);}
  };
  const onChange=event=>{
    const performanceKey=event.target.dataset.performanceSetting;
    if(performanceKey) {
      if(event.target.getAttribute('aria-disabled')==='true') {sync();return;}
      const next={...effective('performanceSettings'),[performanceKey]:event.target.type==='checkbox'?event.target.checked:event.target.value};
      request('performanceSettings',{value:next});return;
    }
    const key=event.target.dataset.setting;
    if(!['language','autostart'].includes(key))return;
    if(event.target.getAttribute('aria-disabled')==='true') {sync();return;}
    const value=key==='language'?event.target.value:event.target.checked;
    if(key==='language' && !['zh-CN','zh-TW','en'].includes(value)) {sync();return;}
    if(key==='language')languageFailed=false;
    request(key,{value});
  };
  const onInput=event=>{
    if(DIAGNOSTICS_ENABLED&&event.target.dataset.diagnosticField && diagnostics) diagnostics.saveNote(readDiagnosticNote());
  };
  const onScroll=event=>{if(event.target.hasAttribute?.('data-settings-panel'))scroll.set(event.target.dataset.settingsPanel,event.target.scrollTop);};
  function hide() {if(disposed)return;interfaceScale.cancel();captureScroll();root.hidden=true;}
  function requestSnapshot() {
    const settingsSent=request('snapshot');
    let diagnosticsSent=true;
    if(DIAGNOSTICS_ENABLED)try { diagnosticsSent=bridge?.diagnostics?.('snapshot') !== false; } catch { diagnosticsSent=false; }
    return settingsSent && diagnosticsSent;
  }
  root.addEventListener('click',onClick);root.addEventListener('change',onChange);root.addEventListener('input',onInput);root.addEventListener('scroll',onScroll,true);
  render();
  return {
    render,handleMessage,hide,requestSnapshot,
    show(nextSection='general') {
      if(disposed)return null;
      render(nextSection);root.hidden=false;
      $(`[data-settings-panel="${section}"]`).scrollTop=scroll.get(section) || 0;
      if(!requested)requested=requestSnapshot();
      return root;
    },
    dispose() {
      if(disposed)return;
      interfaceScale.dispose();
      disposed=true;root.removeEventListener('click',onClick);root.removeEventListener('change',onChange);
      root.removeEventListener('scroll',onScroll,true);root.removeEventListener('input',onInput);pending=null;scroll.clear();root.remove();
    },
  };
}
