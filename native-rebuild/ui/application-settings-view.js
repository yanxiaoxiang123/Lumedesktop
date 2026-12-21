import {titlebarBackIcon} from './dom.js';
import {desktopVersion,pageBanner,DIAGNOSTICS_ENABLED} from './management.js';
import {productIcon, productName} from './lume-brand.js';
import {settingsRange} from './settings-range.js';
import {syncSettingsControlBusy} from './settings-frame.js';
import {localizeChinese} from './localization.js';

export const sections=['general','performance',...(DIAGNOSTICS_ENABLED?['diagnostics']:[]),'support','about'];
export const defaultPerformanceSettings={fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',
  powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,
  displayPausePolicy:'per-display',algorithm:'grid'};
export const text={
  'zh-CN':{
    appSettings:'应用设置',settings:'设置',categories:'设置分类',back:'返回',general:'通用',performance:'性能设置',autostart:'开机启动',diagnostics:'诊断与维护',support:'本地诊断报告',about:'关于',agreement:'用户协议',
    appSettingsSubtitle:'语言、性能与维护设置',
    supportDescription:'查看启动自检结果和运行日志，或将诊断报告保存到桌面。',
    supportPrivacy:'报告包含系统、显卡、组件异常摘要、白名单内的组件偏好设置与指定运行日志；无关文件、账号、位置和壁纸库不会收录。报告仅保存在本机，分享前请检查内容。',
    supportCreate:'生成诊断报告',supportLogs:'打开日志文件夹',supportWorking:'正在生成诊断报告…',
    supportCopy:'复制诊断信息',supportCopying:'正在收集诊断信息…',supportCopied:'诊断信息已复制。',
    supportChecks:'启动自检',supportChecking:'正在检查…',supportCheckOk:'正常',supportCheckProblem:'异常',supportCheckUnknown:'未知',supportFix:'建议：',
    supportDone:'报告已保存到桌面，文件名为 {file}。',supportFailed:'生成失败：{error}',supportUnavailable:'当前无法生成诊断报告。',
    language:'语言',languageLoadError:'繁体中文资源加载失败，请重新选择繁体中文。',languageDescription:'选择 Silkdesk 的显示语言。',
    interfaceScale:'界面缩放',interfaceScaleRatio:'缩放比例',
    interfaceScaleDescription:'等比例调整管理界面的窗口、文字和控件大小，默认 75%。',
    pauseWhenFullscreen:'其他应用全屏时',pauseWhenFocused:'其他应用获得焦点时',pauseOnBattery:'使用电池供电时',
    pauseInPowerSaver:'Windows 节能模式开启时',pauseInRemoteDesktop:'使用远程桌面时',resumeAfterLock:'从锁屏返回后恢复壁纸',
    displayPausePolicy:'暂停范围',pauseAlgorithm:'暂停算法',pause:'暂停壁纸',ignore:'继续播放',
    perDisplay:'每个屏幕分别判断',allDisplays:'任一屏幕触发时暂停全部屏幕',
    algorithmForeground:'前台应用',algorithmAll:'所有应用',algorithmGrid:'Grid 网格',
    performanceDescription:'设置动态壁纸在全屏应用、系统电源状态和不同屏幕下的播放策略。',
    autostartLabel:'开机时自动启动 Silkdesk',
    dataFolder:'用户数据目录',dataFolderDescription:'更改后，完全退出 Silkdesk 再启动即可迁移设置、待办等数据。',
    dataFolderPending:'完全退出 Silkdesk 再启动后，设置、待办等数据将迁移到：{path}',
    dataFolderCancel:'重新选择当前目录可取消迁移。',
    'data-directory-invalid':'请选择有效文件夹，不能选择磁盘根目录或与当前目录互相包含的文件夹。',
    'data-directory-unwritable':'无法写入所选目录，请选择有写入权限的文件夹。',
    'data-directory-unavailable':'原数据目录暂时不可用，本次使用备用目录。请检查原目录所在的磁盘，完全退出 Silkdesk 后再启动。',
    'data-directory-conflict':'目标目录已有同名数据，请选择空文件夹。',
    'data-directory-save':'无法保存目录更改，请重试。',
    'data-move':'数据迁移失败，仍在使用原目录。请重新选择文件夹。',
    wallpaperFolder:'壁纸保存目录',wallpaperFolderDescription:'下次启动 Silkdesk 后，新导入的壁纸会保存到这里，已有壁纸不会移动。',
    changeFolder:'更改…',
    autostartDescription:'登录 Windows 后自动启动 Silkdesk。',version:'版本',
    loading:'正在读取设置…',saving:'正在保存…',checking:'正在确认保存结果…',unknown:'暂时无法确认是否保存',recheck:'重新检查',
    copyPath:'复制完整路径',copiedPath:'路径已复制',copyPathError:'复制失败，请选中完整路径后按 Ctrl+C。',
    backToAbout:'返回关于',agreementError:'暂时无法打开用户协议，请重试。',
    checkFailed:'自检失败',noChecks:'暂无自检结果',supportCopyFailed:'复制失败：{error}',
    save:'保存失败，已恢复此前设置，请重试。',network:'网络连接失败，请稍后重试。',startupError:'开机启动设置保存失败，请重试。',
    unavailable:'宿主未连接，设置未保存。',unsupported:'此操作暂不可用。',failure:'操作失败，请重试。',
    readError:'设置读取失败，请重试。',balancedError:'壁纸播放策略应用失败，请重试。',balancedRollback:'壁纸播放策略恢复失败，请重试。',
    performanceError:'性能设置应用失败，请重试。',performanceRollback:'性能设置恢复失败，请重试。',
    startupRollback:'开机启动设置恢复失败，请重试。',
    startupConflict:'检测到其他安装目录或未知启动项，未作更改。',
    diagnosticDescription:'Silkdesk 会自动记录各模块的错误状态；你只需在需要时补充现象，再复制或导出诊断摘要。',
    diagnosticPrivacy:'运行摘要自动保存在本机，基础报告只含故障摘要、错误码和必要日志；完整模块清单、原始日志与崩溃转储可在本地预览后选择附带。复制或导出后由你决定是否分享，不会自动上传。窗口和运行状态不能证明每个像素都已正确显示。',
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
    supportPrivacy:'Reports include system and graphics information, component error summaries, allowlisted preference files and explicit runtime logs. Unrelated files, accounts, locations and the wallpaper library are excluded. Review the local file before sharing it.',
    supportCreate:'Create diagnostic report',supportLogs:'Open log folder',supportWorking:'Creating the diagnostic report…',
    supportCopy:'Copy diagnostic info',supportCopying:'Collecting diagnostic info…',supportCopied:'Diagnostic info copied.',
    supportChecks:'Startup self-check',supportChecking:'Checking…',supportCheckOk:'OK',supportCheckProblem:'Problem',supportCheckUnknown:'Unknown',supportFix:'Suggestion: ',
    supportDone:'Saved {file} to your desktop.',supportFailed:'Could not create the report: {error}',supportUnavailable:'The diagnostic report is not available right now.',
    language:'Language',languageLoadError:'Could not load Traditional Chinese. Select it again to retry.',languageDescription:'Choose the display language for Silkdesk.',
    interfaceScale:'Interface scale',interfaceScaleRatio:'Scale',
    interfaceScaleDescription:'Scale the manager window, text and controls together. Default: 75%.',
    pauseWhenFullscreen:'When another app is fullscreen',pauseWhenFocused:'When another app is in focus',pauseOnBattery:'When running on battery',
    pauseInPowerSaver:'When Windows Energy Saver is on',pauseInRemoteDesktop:'When using Remote Desktop',resumeAfterLock:'Resume wallpaper after unlocking',
    displayPausePolicy:'Pause scope',pauseAlgorithm:'Pause algorithm',pause:'Pause wallpaper',ignore:'Keep playing',
    perDisplay:'Handle each display separately',allDisplays:'Pause all displays when any display triggers',
    algorithmForeground:'Foreground app',algorithmAll:'All apps',algorithmGrid:'Grid',
    performanceDescription:'Choose how dynamic wallpapers respond to fullscreen apps, system power state and multiple displays.',
    autostartLabel:'Start Silkdesk with Windows',
    dataFolder:'User data folder',dataFolderDescription:'After changing the folder, fully quit and restart Silkdesk to move your settings, tasks and related data.',
    dataFolderPending:'Once you fully quit and restart Silkdesk, your settings, tasks and related data will move to: {path}',
    dataFolderCancel:'Select the current folder again to cancel the move.',
    'data-directory-invalid':'Choose a valid folder other than a drive root, a parent of the current folder or a folder inside it.',
    'data-directory-unwritable':'Silkdesk cannot write to this folder. Choose a folder with write access.',
    'data-directory-unavailable':'Your configured data folder is temporarily unavailable. Silkdesk is using a fallback folder for this session. Check the original drive, then fully quit and restart Silkdesk.',
    'data-directory-conflict':'The destination already contains data with the same name. Choose an empty folder.',
    'data-directory-save':'Could not save the folder change. Please try again.',
    'data-move':'The move failed. Silkdesk is still using the original folder. Please choose a folder again.',
    wallpaperFolder:'Wallpaper folder',wallpaperFolderDescription:'After you restart Silkdesk, new imports will be saved here. Existing wallpapers will stay where they are.',
    changeFolder:'Change…',
    autostartDescription:'Start Silkdesk automatically when you sign in to Windows.',version:'Version',
    loading:'Loading settings…',saving:'Saving…',checking:'Checking the saved settings…',unknown:'Unable to confirm whether your settings were saved.',recheck:'Check again',
    copyPath:'Copy full path',copiedPath:'Path copied',copyPathError:'Copy failed. Select the full path and press Ctrl+C.',
    backToAbout:'Back to About',agreementError:'Could not open the user agreement. Please try again.',
    checkFailed:'Self-check failed',noChecks:'No self-check results',supportCopyFailed:'Could not copy: {error}',
    save:'Could not save. Your previous settings have been restored.',network:'Network connection failed. Please try again.',
    startupError:'Could not save the startup setting. Please try again.',unavailable:'The host is disconnected. Settings were not saved.',
    unsupported:'This operation is currently unavailable.',failure:'The operation failed. Please try again.',
    readError:'Could not read the settings. Please try again.',balancedError:'Could not apply the wallpaper playback policy.',
    balancedRollback:'Could not restore the wallpaper playback policy.',performanceError:'Could not apply the performance settings.',
    performanceRollback:'Could not restore the performance settings.',startupRollback:'Could not restore the startup setting.',
    startupConflict:'A startup entry belongs to another installation or is unrecognized. It has not been changed.',
    diagnosticDescription:'Silkdesk records module health and error states automatically. Add a note only if you want, then copy or export the redacted summary.',
    diagnosticPrivacy:'Runtime summaries are stored locally. The basic report keeps failure summaries, error codes and necessary logs; full module states, raw logs and crash dumps can be attached after local preview. You choose whether to share an export; nothing is uploaded automatically. Window and runtime state cannot prove every pixel is rendered correctly.',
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
Object.assign(text['zh-CN'],{preferences:'启动与偏好',storage:'存储位置',scaleHint:'调整 Silkdesk 窗口、文字和控件的大小。'});
Object.assign(text.en,{preferences:'Startup and preferences',storage:'Storage locations',scaleHint:'Resize the Silkdesk window, text and controls.'});
// The settings copy remains untouched in Simplified Chinese and English.
export function traditionalCopy() {
  if (!text['zh-TW']) text['zh-TW']=Object.fromEntries(Object.entries(text['zh-CN']).map(([key,value])=>[
    key,typeof value==='string'?localizeChinese(value,'zh-TW'):value,
  ]));
}
export const errorKeys={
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
const pathRow=key=>`<div class="application-settings__path-line">
  <code class="application-settings__path" data-settings-path="${key}" tabindex="0"></code>
  <button type="button" data-copy-path="${key}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1"/></svg></button>
  </div><span data-copy-status role="status" hidden></span>`;
export function applicationSettingsMarkup() {
  const back=`<button type="button" class="settings-side-nav__back" data-settings-back>${titlebarBackIcon}</button>`;
  return `${pageBanner(text['zh-CN'].appSettings, {subtitle: text['zh-CN'].appSettingsSubtitle,tools:back})}
    <aside class="application-settings__nav settings-side-nav">
    <nav class="settings-side-nav__links">${sections.map(section=>`<button type="button" data-settings-section="${section}">${sectionIcon[section]}<span class="settings-side-nav__label" data-settings-text="${section}"></span></button>`).join('')}</nav></aside>
    <section class="application-settings__content"><h2 data-settings-heading></h2>
    <div class="application-settings__body">
    <div class="application-settings__panel" data-settings-panel="general" role="region" tabindex="0">
    <section class="application-settings__section">
    <h2 data-settings-text="preferences"></h2>
    <div class="application-settings__fields">
    <div class="application-settings__field application-settings__field--icon">
    <span class="application-settings__icon application-settings__icon--language" aria-hidden="true">${fieldIcon.globe}</span>
    <span class="application-settings__copy"><label class="application-settings__label" for="app-language" data-settings-text="language"></label><span class="application-settings__description" data-settings-text="languageDescription"></span></span>
    <select id="app-language" data-setting="language"><option value="zh-CN">简体中文</option><option value="zh-TW">繁體中文</option><option value="en">English</option></select></div>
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
    ${pathRow('data')}</div>
    <button type="button" class="application-settings__path-button" data-settings-action="chooseDataDirectory" data-settings-text="changeFolder"></button>
    <p class="application-settings__message error" data-directory-error role="alert" hidden></p>
    <div class="application-settings__description application-settings__directory-note" role="status">
    <div data-directory-notice></div><div data-settings-text="dataFolderCancel" hidden></div></div></div>
    <div class="application-settings__field application-settings__field--icon">
    <span class="application-settings__icon application-settings__icon--folder" aria-hidden="true">${fieldIcon.folder}</span>
    <div class="application-settings__copy application-settings__copy--location"><div class="application-settings__label" data-settings-text="wallpaperFolder"></div>
    ${pathRow('wallpaper')}</div>
    <button type="button" class="application-settings__path-button" data-settings-action="chooseWallpaperDirectory" data-settings-text="changeFolder"></button>
    <p class="application-settings__description" data-settings-text="wallpaperFolderDescription"></p></div></div></section></div>
    <div class="application-settings__panel" data-settings-panel="performance" role="region" tabindex="0" hidden>
    <div class="application-settings__diagnostics-intro">
    <p class="application-settings__description" data-settings-text="performanceDescription"></p></div>
    <div class="application-settings__fields">
    ${['fullscreenBehavior','focusBehavior','batteryBehavior','powerSaverBehavior','remoteDesktopBehavior'].map((key,index)=>{
      const labels=['pauseWhenFullscreen','pauseWhenFocused','pauseOnBattery','pauseInPowerSaver','pauseInRemoteDesktop'];
      return `<div class="application-settings__field"><label class="application-settings__label" for="app-${key}" data-settings-text="${labels[index]}"></label><select id="app-${key}" data-performance-setting="${key}"><option value="pause" data-settings-text="pause"></option><option value="ignore" data-settings-text="ignore"></option></select></div>`;
    }).join('')}
    <div class="application-settings__field"><label class="application-settings__switch-row"><span class="application-settings__label" data-settings-text="resumeAfterLock"></span>
    <input type="checkbox" role="switch" data-performance-setting="restartAfterLockScreen"></label></div>
    <div class="application-settings__field"><label class="application-settings__label" for="app-displayPausePolicy" data-settings-text="displayPausePolicy"></label><select id="app-displayPausePolicy" data-performance-setting="displayPausePolicy"><option value="per-display" data-settings-text="perDisplay"></option><option value="all" data-settings-text="allDisplays"></option></select></div>
    <div class="application-settings__field"><label class="application-settings__label" for="app-algorithm" data-settings-text="pauseAlgorithm"></label><select id="app-algorithm" data-performance-setting="algorithm"><option value="foreground" data-settings-text="algorithmForeground"></option><option value="all" data-settings-text="algorithmAll"></option><option value="grid" data-settings-text="algorithmGrid"></option></select></div>
    </div></div>
    <div class="application-settings__panel application-settings__diagnostics" data-settings-panel="support" role="region" tabindex="0" hidden>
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
    <div class="application-settings__panel application-settings__diagnostics" data-settings-panel="diagnostics" role="region" tabindex="0" hidden>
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
    <div class="application-settings__panel application-settings__about" data-settings-panel="about" role="region" tabindex="0" hidden>
    <div class="application-settings__brand"><div class="application-settings__logo">${productIcon(128)}</div><div class="application-settings__brand-name">${productName}</div>
    <div class="application-settings__version"><span data-settings-text="version"></span> ${desktopVersion}</div>
    </div>
    <div class="application-settings__copyright">Copyright 2026 LumeDesktop · <button type="button" class="application-settings__legal" data-settings-legal data-settings-text="agreement" aria-controls="settings-agreement" aria-expanded="false"></button></div>
    <p data-agreement-error role="alert" data-settings-text="agreementError" hidden></p>
    <article id="settings-agreement" hidden><button type="button" data-agreement-back>${titlebarBackIcon}<span data-settings-text="backToAbout"></span></button>
    <div class="application-settings__legal-text" data-settings-legal-text tabindex="0" lang="zh-CN"></div></article></div></div>
    <div class="application-settings__message" data-settings-message role="status" aria-live="polite" hidden><span></span><button type="button" data-settings-recheck hidden></button></div></section>`;
}

export function splitPathDisplay(path) {
  const value=String(path??'');
  if(!value)return [];
  let prefix='',rest=value;
  const unc=value.match(/^([\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?)(.*)$/);
  if(unc){prefix=unc[1];rest=unc[2];}
  else {
    const rooted=value.match(/^([A-Za-z]:[\\/]?|[\\/])(.*)$/);
    if(rooted){prefix=rooted[1];rest=rooted[2];}
  }
  if(!rest)return [{text:prefix||value,cls:'path-leaf'}];
  const lastSep=Math.max(rest.lastIndexOf('\\'),rest.lastIndexOf('/'));
  if(lastSep<0)return [
    ...(prefix?[{text:prefix,cls:'path-prefix'}]:[]),
    {text:rest,cls:'path-leaf'},
  ];
  const middle=rest.slice(0,lastSep),leaf=rest.slice(lastSep);
  return [
    ...(prefix?[{text:prefix,cls:'path-prefix'}]:[]),
    ...(middle?[{text:middle,cls:'path-middle'}]:[]),
    {text:leaf,cls:'path-leaf'},
  ];
}

function syncPath(root,key,path,t) {
  const code=root.querySelector(`[data-settings-path="${key}"]`),button=root.querySelector(`[data-copy-path="${key}"]`);
  button.title=t.copyPath;button.setAttribute('aria-label',t.copyPath);button.hidden=!path;
  code.tabIndex=path?0:-1;
  if(code.title===(path||'—'))return;
  code.title=path||'—';
  code.dataset.fullPath=path||'';
  // Preserve textContent (including separators) for keyboard selection. Only
  // the middle span can shrink; short paths use the full available width.
  const parts=splitPathDisplay(code.title);
  code.classList.toggle('has-middle',parts.some(part=>part.cls==='path-middle'));
  code.replaceChildren(...parts.map(part=>{const span=code.ownerDocument.createElement('span');span.className=part.cls;span.textContent=part.text;return span;}));
  code.closest('.application-settings__copy').querySelector('[data-copy-status]').hidden=true;
}

export function revealSettingsTab(root,{reveal=true}={}) {
  const links=root.querySelector('.application-settings__nav .settings-side-nav__links');
  const active=links?.querySelector('button[aria-current="page"]');
  if(!links)return;
  const nav=links.closest('.application-settings__nav');
  if(reveal&&active&&links.clientWidth) {
    const linkRect=links.getBoundingClientRect(),activeRect=active.getBoundingClientRect();
    if(activeRect.left<linkRect.left)links.scrollLeft-=linkRect.left-activeRect.left+8;
    else if(activeRect.right>linkRect.right)links.scrollLeft+=activeRect.right-linkRect.right+8;
  }
  if(nav) {
    const max=Math.max(0,links.scrollWidth-links.clientWidth);
    nav.classList.toggle('is-scrollable',max>1);
    nav.dataset.scrollStart=links.scrollLeft>1?'true':'false';
    nav.dataset.scrollEnd=links.scrollLeft<max-1?'true':'false';
  }
}

export function syncApplicationSettingsView({root,doc,section,state,effective,pending,confirmed,savePhase,feedbackField,
  interfaceScale,localError,localNotice,languageFailed,diagnostics,revealedTabs,displayLanguage,onLanguage}) {
  const $=selector=>root.querySelector(selector);
    const language=effective('language'),t=text[language]||text['zh-CN'];
    root.lang=language;root.dataset.settingsSection=section;
    root.querySelector('nav').setAttribute('aria-label',t.categories);
    root.querySelectorAll('[data-settings-text]').forEach(e=>{e.textContent=t[e.dataset.settingsText];});
    root.querySelectorAll('[data-settings-panel]').forEach(panel=>{panel.setAttribute('aria-label',t[panel.dataset.settingsPanel]||t.appSettings);});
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
      revealSettingsTab(root);
      revealedTabs=tabKey;
    }
    const busy=state.busy || !!pending || state.revision<0;
    interfaceScale.sync(confirmed.interfaceScale,busy,t.interfaceScaleRatio,pending?.action==='interfaceScale'?pending.fields.value:null);
    syncPath(root,'data',state.dataDirectory,t);
    syncPath(root,'wallpaper',state.wallpaperDirectory,t);
    const target=state.pendingDataDirectory,folderError=$('[data-directory-error]');
    const notice=$('[data-directory-notice]');
    if(notice){
      if(target){
        const parts=t.dataFolderPending.split('{path}');
        const targetNode=root.ownerDocument.createElement('strong');
        targetNode.className='application-settings__pending-target';
        targetNode.dataset.directoryTarget=target;
        targetNode.textContent=target;
        notice.replaceChildren(parts[0]||'',targetNode,parts.slice(1).join('{path}')||'');
      }else notice.textContent=t.dataFolderDescription;
    }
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
    const field=feedbackField?.closest('.application-settings__field');
    const currentField=field?.closest('[data-settings-panel]')?.dataset.settingsPanel===section;
    const parent=currentField?field:$('.application-settings__content');
    if(parent!==message.parentElement)parent.append(message);
    const status=savePhase?t[savePhase]:localNotice || (error?(!field||currentField?t[errorKey]:''):state.revision<0?t.loading:'');
    const alert=savePhase?savePhase==='unknown':!!error&&!localNotice;
    const retry=message.querySelector('button');
    retry.hidden=savePhase!=='unknown';retry.textContent=retry.hidden?'':t.recheck;
    message.hidden=!status;message.classList.toggle('error',alert);
    message.setAttribute('role',alert?'alert':'status');
    const label=message.querySelector('span');
    if(label.textContent!==status)label.textContent=status;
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
  return {revealedTabs,displayLanguage};
}

export function syncApplicationSettingsSupport({root,doc,effective,supportBusy,supportStatus,supportChecks,supportCheckError}) {
  const t=text[effective('language')]||text['zh-CN'];
  const status=root.querySelector('[data-support-status]');
  const {action,status:result,file,error}=supportStatus||{};
  const copy=action==='copy';
  status.hidden=!supportStatus;
  status.classList.toggle('error',result==='failed');
  status.textContent=!supportStatus?'':result==='working'?(copy?t.supportCopying:t.supportWorking):
    result==='done'?(copy?t.supportCopied:t.supportDone.replace('{file}',()=>file||'')):
    !error?t.supportUnavailable:(copy?t.supportCopyFailed:t.supportFailed).replace('{error}',()=>error);
  for(const key of ['create','copy']) {
    const button=root.querySelector(`[data-support-action="${key}"]`);
    syncSettingsControlBusy(button,supportBusy);
    button.setAttribute('aria-busy',String(supportBusy&&key===action));
  }
  const list=root.querySelector('[data-support-checks]');
  list.replaceChildren();
  if(!supportChecks?.length) {
    const row=doc.createElement('p');row.className='application-settings__diagnostics-evidence-item';
    if(supportCheckError) {
      row.dataset.checkStatus='problem';
      row.textContent=t.checkFailed+(supportCheckError==='unavailable'?'':` · ${supportCheckError}`);
    } else row.textContent=supportChecks?t.noChecks:t.supportChecking;
    list.append(row);return;
  }
  for(const check of supportChecks) {
    const row=doc.createElement('div');row.className='application-settings__diagnostics-evidence-item';
    row.dataset.checkStatus=check.status;
    const title=doc.createElement('span'),mark=doc.createElement('strong'),detail=doc.createElement('span');
    title.textContent=check.title;
    mark.textContent=check.status==='ok'?t.supportCheckOk:check.status==='problem'?t.supportCheckProblem:t.supportCheckUnknown;
    detail.textContent=[check.detail,check.fix&&t.supportFix+check.fix].filter(Boolean).join('\n');
    row.append(title,mark,detail);list.append(row);
  }
}
