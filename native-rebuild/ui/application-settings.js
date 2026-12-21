import {syncSettingsPending} from './settings-frame.js';
import {DIAGNOSTICS_ENABLED} from './management.js';
import {validApplicationSettingsState} from './application-settings-protocol.js';
import {mountInterfaceScaleControl} from './interface-scale-control.js';
import {languageReady,prepareLanguage} from './localization.js';
import {sections,defaultPerformanceSettings,text,traditionalCopy,applicationSettingsMarkup,
  syncApplicationSettingsView,syncApplicationSettingsSupport,revealSettingsTab} from './application-settings-view.js';
import {createApplicationSettingsStore} from './application-settings-state.js';
import {createApplicationSettingsRequester,createSettingsSaveCheck} from './application-settings-sync.js';

export {validApplicationSettingsState as isApplicationSettingsSnapshot};

/**
 * 主线程接口：mountApplicationSettings(host,{bridge,onBack,onLanguage})。
 * render(section?) 复用/重新挂接现有 DOM；show(section='general') 显示并在快照缺失时启动有界回退请求；
 * hide() 保留分栏滚动及草稿；handleMessage(message) 对有效设置快照返回 true（陈旧消息仅消费）；
 * requestSnapshot() 手动重试；dispose() 释放子控制器与事件，之后调用不再操作 DOM。
 * onBack() 只负责回到原页面；onLanguage(language) 随有效显示语言变化调用，包括失败回退；
 * 主线程应加载 application-settings.css，并将 onLanguage 连接 titlebar.setLanguage。
 * DOM：button[data-settings-section]、[data-settings-panel] 使用 general/performance/diagnostics/support/about。
 */
export function mountApplicationSettings(host,{bridge,onBack=()=>{},onLanguage=()=>{},
  diagnostics=null,getDiagnosticsContext=()=>({}),store=null,snapshotRequester=null}={}) {
  const doc=host.ownerDocument,root=doc.createElement('div');
  root.className='application-settings';root.dataset.applicationSettings='';
  root.innerHTML=applicationSettingsMarkup();
  host.replaceChildren(root);
  const $=selector=>root.querySelector(selector),panels=[...root.querySelectorAll('[data-settings-panel]')];
  const settingsStore=store ?? createApplicationSettingsStore();
  const requester=snapshotRequester ?? createApplicationSettingsRequester({bridge,store:settingsStore});
  const ownsRequester=!snapshotRequester;
  let state=settingsStore.current;
  let confirmed=settingsStore.confirmed
    ? {language:settingsStore.confirmed.language,performanceSettings:{...settingsStore.confirmed.performanceSettings},
        autostart:settingsStore.confirmed.autostart,interfaceScale:settingsStore.confirmed.interfaceScale??75}
    : {language:'zh-CN',performanceSettings:{...defaultPerformanceSettings},autostart:true,interfaceScale:75};
  let section='general',pending=null,localError='',localNotice='',disposed=false,
    displayLanguage='zh-CN',pendingDiagnosticClear=null,revealedTabs='';
  const scroll=new Map();
  const saveCheck=createSettingsSaveCheck({requestSnapshot:()=>requester.requestNow(),onChange:sync});
  let feedbackField=null,picker=null,agreementVisit=0,agreementScroll=0,aboutScroll=0;
  const copyTimers=new Map();
  const tabObserver=doc.defaultView.ResizeObserver && new doc.defaultView.ResizeObserver(()=>revealSettingsTab(root));
  tabObserver?.observe($('.settings-side-nav__links'));
  const navLinks=$('.application-settings__nav .settings-side-nav__links');
  const onNavScroll=()=>revealSettingsTab(root,{reveal:false});
  navLinks?.addEventListener('scroll',onNavScroll,{passive:true});
  if(state.busy&&settingsStore.hasConfirmed)saveCheck.begin();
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
    onCommit:value=>request('interfaceScale',{value},$('[data-interface-scale-control]')),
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
    const synced=syncApplicationSettingsView({root,doc,section,state,effective,pending,confirmed,savePhase:saveCheck.phase,feedbackField,
      interfaceScale,localError,localNotice,languageFailed,
      diagnostics,revealedTabs,displayLanguage,onLanguage});
    revealedTabs=synced.revealedTabs;
    const changedLanguage=displayLanguage!==synced.displayLanguage;
    displayLanguage=synced.displayLanguage;
    if(changedLanguage&&section==='support')syncSupport();
  }
  let supportBusy=false,supportStatus=null,supportChecks=null,supportCheckError='',supportTimer=null;
  function syncSupport() {
    syncApplicationSettingsSupport({root,doc,effective,supportBusy,supportStatus,supportChecks,supportCheckError});
  }
  function render(nextSection) {
    if(disposed) return null;
    if(nextSection==='diagnostics'&&!DIAGNOSTICS_ENABLED)nextSection='general';
    captureScroll();root.hidden=false;
    if(sections.includes(nextSection)&&nextSection!==section) {
      ++agreementVisit;
      if(section==='general')interfaceScale.cancel();
      section=nextSection;
    }
    if(root.parentNode!==host)host.replaceChildren(root);
    panels.forEach(panel=>{panel.hidden=panel.dataset.settingsPanel!==section;});
    const panel=$(`[data-settings-panel="${section}"]`);
    panel.scrollTop=scroll.get(section) || 0;
    sync();
    if(section==='diagnostics')try {bridge?.diagnostics?.('snapshot');} catch {}
    if(section==='support') {
      supportChecks=null;supportCheckError='';
      let sent=false;
      try {sent=bridge?.diagnosticReport?.('self-check')===true;} catch {}
      if(!sent)supportCheckError='unavailable';
      syncSupport();
    }
    return root;
  }
  function request(action,fields={},field=$(`[data-setting="${action}"]`)) {
    if(disposed) return false;
    // 选择目录由用户直接取消或确认，不进入“保存中”，否则取消后界面会卡在保存态。
    const picking=action==='chooseWallpaperDirectory' || action==='chooseDataDirectory';
    if(state.revision<0 || state.busy || pending) return false;
    picker=picking?field:null;
    if(!picking) {
      pending={action,fields};feedbackField=field;localError='';
      saveCheck.begin();sync();
    }
    let sent=false;
    try {sent=bridge?.applicationSettings?.(action,fields)===true;} catch { /* 不显示宿主异常内容。 */ }
    if(!sent) {
      picker=null;pending=null;feedbackField=field;saveCheck.stop();localError='unavailable';sync();
    }
    return sent;
  }
  function handleMessage(message) {
    if(disposed) return false;
    if(message?.type==='diagnostic-report-state') {
      const action=message.action||'create';
      if(action==='self-check') {
        supportChecks=message.status==='done'?message.checks||[]:null;
        supportCheckError=message.status==='failed'?message.error||'unavailable':'';
      } else {
        clearTimeout(supportTimer);
        supportBusy=message.status==='working';supportStatus={...message,action};
        if(action==='copy'&&message.status==='done')supportTimer=setTimeout(()=>{
          supportStatus=null;syncSupport();
        },3000);
      }
      syncSupport();return true;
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
    const received=settingsStore.receive(message);
    if(!received.accepted)return false;
    if(received.stale) {
      // A cancelled native directory picker echoes the unchanged revision.
      if(message.revision===state.revision&&!state.busy)picker=null;
      return true;
    }
    const previous=state;
    const showFolderChange=previous.revision>=0 && section==='general' && !root.hidden &&
      ((message.pendingDataDirectory && message.pendingDataDirectory!==previous.pendingDataDirectory) ||
       (message.dataDirectoryError && message.dataDirectoryError!==previous.dataDirectoryError));
    state=settingsStore.current;
    // settled 快照始终携带 native 已确认值；回滚失败也必须显示实际值，不能捏造恢复成功。
    if(received.confirmed) {
      confirmed={language:message.language,performanceSettings:{...message.performanceSettings},
        autostart:message.autostart,interfaceScale:message.interfaceScale??75};
      if(!message.error||(!saveCheck.phase&&!picker))feedbackField=null;
      else if(picker)feedbackField=picker;
      saveCheck.stop();pending=null;picker=null;localError='';
    } else if(settingsStore.hasConfirmed) {
      if(!pending)feedbackField=picker;
      saveCheck.begin();
    }
    sync();
    if(showFolderChange)$('[data-directory-notice]').closest('.application-settings__field').scrollIntoView?.({block:'nearest'});
    return true;
  }
  async function copyPath(button) {
    const container=button.closest('.application-settings__copy');
    const code=container.querySelector('[data-settings-path]'),status=container.querySelector('[data-copy-status]');
    const path=code.textContent;
    let copied=false;
    try {await doc.defaultView.navigator.clipboard.writeText(path);copied=true;} catch {}
    if(disposed||code.textContent!==path)return;
    clearTimeout(copyTimers.get(button));
    const t=text[effective('language')];status.hidden=false;status.classList.toggle('error',!copied);
    status.textContent=copied?t.copiedPath:t.copyPathError;
    if(copied)copyTimers.set(button,setTimeout(()=>{status.hidden=true;copyTimers.delete(button);},2500));
    else if(doc.activeElement===button)code.focus();
  }
  function toggleAgreement(open) {
    const panel=$('[data-settings-panel="about"]'),article=$('#settings-agreement');
    if(open)aboutScroll=panel.scrollTop;else agreementScroll=panel.scrollTop;
    $('.application-settings__brand').hidden=$('.application-settings__copyright').hidden=open;
    article.hidden=!open;
    $('[data-settings-legal]').setAttribute('aria-expanded',String(open));
    panel.scrollTop=open?agreementScroll:aboutScroll;
    $(open?'[data-agreement-back]':'[data-settings-legal]').focus({preventScroll:true});
  }
  async function showAgreement() {
    const visit=++agreementVisit,content=$('[data-settings-legal-text]');
    $('[data-agreement-error]').hidden=true;
    if(!content.hasChildNodes()) {
      try {
        const {USER_AGREEMENT}=await import('./user-agreement.js');
        if(disposed||agreementVisit!==visit)return;
        for(const part of USER_AGREEMENT.split(/\n\n+/)) {
          const block=doc.createElement('p');block.textContent=part;content.append(block);
        }
      } catch {
        if(!disposed&&agreementVisit===visit)$('[data-agreement-error]').hidden=false;
        return;
      }
    }
    toggleAgreement(true);
  }
  const onKey=event=>{
    if(event.key==='Escape'&&section==='about'&&!$('#settings-agreement').hidden) {
      event.preventDefault();toggleAgreement(false);
    }
  };
  const onClick=event=>{
    const button=event.target.closest?.('button');
    if(!button || !root.contains(button) || button.closest('[hidden]'))return;
    if(button.hasAttribute('data-settings-recheck')){event.preventDefault();saveCheck.retry();return;}
    if(button.dataset.copyPath){copyPath(button);return;}
    if(button.hasAttribute('data-settings-back')) {
      if(section==='about'&&!$('#settings-agreement').hidden)toggleAgreement(false);
      else {hide();onBack();}
      return;
    }
    if(button.hasAttribute('data-settings-legal')) {showAgreement();return;}
    if(button.hasAttribute('data-agreement-back')) {toggleAgreement(false);return;}
    if(button.dataset.settingsSection) {render(button.dataset.settingsSection);return;}
    if(button.dataset.settingsAction && !button.disabled && button.getAttribute('aria-disabled')!=='true')
      request(button.dataset.settingsAction,{},button);
    if(button.dataset.supportAction) {
      event.preventDefault();
      const action=button.dataset.supportAction;
      if(action!=='open-logs') {
        if(supportBusy)return;
        clearTimeout(supportTimer);supportBusy=true;supportStatus={action,status:'working'};
      }
      let sent=false;
      try {sent=bridge?.diagnosticReport?.(action,'')===true;} catch { /* 宿主不可用时提示即可。 */ }
      if(!sent) {
        if(action!=='open-logs')supportBusy=false;
        if(!supportBusy)supportStatus={action,status:'failed'};
      }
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
      request('performanceSettings',{value:next},event.target);return;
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
  function hide() {if(disposed||root.hidden)return;++agreementVisit;interfaceScale.cancel();captureScroll();root.hidden=true;}
  function requestSnapshot() {
    const settingsSent=requester.requestNow();
    let diagnosticsSent=true;
    if(DIAGNOSTICS_ENABLED)try { diagnosticsSent=bridge?.diagnostics?.('snapshot') !== false; } catch { diagnosticsSent=false; }
    return settingsSent && diagnosticsSent;
  }
  root.addEventListener('keydown',onKey);
  root.addEventListener('click',onClick);root.addEventListener('change',onChange);root.addEventListener('input',onInput);root.addEventListener('scroll',onScroll,true);
  render();
  return {
    render,handleMessage,hide,requestSnapshot,
    show(nextSection='general') {
      if(disposed)return null;
      if(root.hidden)revealedTabs='';
      render(nextSection);
      $(`[data-settings-panel="${section}"]`).scrollTop=scroll.get(section) || 0;
      requester.ensure();
      return root;
    },
    dispose() {
      if(disposed)return;
      interfaceScale.dispose();saveCheck.stop();tabObserver?.disconnect();
      navLinks?.removeEventListener('scroll',onNavScroll);
      clearTimeout(supportTimer);copyTimers.forEach(timer=>clearTimeout(timer));copyTimers.clear();
      root.removeEventListener('keydown',onKey);
      if(ownsRequester)requester.dispose();
      disposed=true;root.removeEventListener('click',onClick);root.removeEventListener('change',onChange);
      root.removeEventListener('scroll',onScroll,true);root.removeEventListener('input',onInput);pending=null;scroll.clear();root.remove();
    },
  };
}
