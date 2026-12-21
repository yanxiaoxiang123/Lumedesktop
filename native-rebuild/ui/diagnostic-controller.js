import {DIAGNOSTICS_ENABLED,createDiagnosticsRecorder,buildDiagnosticReport,diagnosticReportText} from "./diagnostics.js";
import {desktopVersion} from "./management.js";
import {t} from "./localization.js";

const eventKey=event=>[event.type,event.firstAt,JSON.stringify(event.details)].join("|");
const nativeKey=event=>[event.module||"",event.kind,event.firstAt||event.at,
  event.error||"",event.expected||"",event.actual||""].join("|");
const mismatchKey=item=>JSON.stringify([item.component,item.expected,item.actual]);

// Keep native and page reports together. An ongoing incident is announced once,
// and can be announced again after it clears or the user resets diagnostics.
export function createDiagnosticController(showNotice,{enabled=DIAGNOSTICS_ENABLED,storage}={}) {
  const diagnosticsRecorder=createDiagnosticsRecorder({enabled,storage});
  const announcedDiagnosticMismatches=new Set();
  const announcedDiagnosticFaults=new Set();
  function receive(message) {
    if (!enabled) return;
    const previousEvents=new Set(diagnosticsRecorder.list().map(eventKey));
    const previousNativeEvents=new Set(diagnosticsRecorder.native().events.map(nativeKey));
    diagnosticsRecorder.record(message);
    const newLocalIssue=diagnosticsRecorder.list().find(event=>{
      return !previousEvents.has(eventKey(event)) &&
        (event.details?.error||event.details?.kind==='effect-mismatch');
    });
    const newNativeIssue=diagnosticsRecorder.native().events.find(event=>{
      if(event.kind!=='error'&&event.kind!=='effect-mismatch')return false;
      return !previousNativeEvents.has(nativeKey(event));
    });
    let showedMismatchNotice=false;
    if(message.type==='diagnostics-state'||message.type?.endsWith('-state')) {
      const current=diagnosticsRecorder.mismatches();
      const currentKeys=new Set(current.map(mismatchKey));
      const newlyDetected=[];
      for(const mismatch of current) {
        const key=mismatchKey(mismatch);
        if(!announcedDiagnosticMismatches.has(key)) {
          announcedDiagnosticFaults.add([mismatch.component,'effect-mismatch',mismatch.expected,mismatch.actual].join('|'));
          newlyDetected.push(mismatch);
        }
        announcedDiagnosticMismatches.add(key);
      }
      if(newlyDetected.length) {
        showedMismatchNotice=true;
        const mismatch=newlyDetected[0];
        const component=({dock:'Dock',taskbar:t('任务栏','Taskbar'),wallpaper:t('壁纸','Wallpaper')})[mismatch.component]||mismatch.component;
        showNotice(newlyDetected.length>1
          ? t(`诊断发现 ${newlyDetected.length} 个效果不一致，包括 ${component}（当前状态：${mismatch.actual}）`,
            `Diagnostics found ${newlyDetected.length} effect mismatches, including ${component} (observed: ${mismatch.actual}).`)
          : t(`诊断发现 ${component} 已启用，但当前状态与预期不符（${mismatch.actual}）`,
            `Diagnostics found ${component} enabled, but its observed state differs from the expected effect (${mismatch.actual}).`));
      }
      for(const key of [...announcedDiagnosticMismatches])if(!currentKeys.has(key))announcedDiagnosticMismatches.delete(key);
      for(const key of [...announcedDiagnosticFaults]) {
        const parts=key.split('|');
        if(parts[1]==='effect-mismatch'&&!currentKeys.has(JSON.stringify([parts[0],parts[2],parts[3]])))
          announcedDiagnosticFaults.delete(key);
      }
    }
    const issue=newLocalIssue ? {
      module:newLocalIssue.type.replace(/-state$/,''),kind:newLocalIssue.details?.kind||'error',
      expected:newLocalIssue.details?.expected||'',actual:newLocalIssue.details?.actual||'',
      error:newLocalIssue.details?.error||newLocalIssue.details?.status||'',
    } : newNativeIssue;
    const issueKey=issue?(issue.kind==='effect-mismatch'
      ? [issue.module||'',issue.kind||'',issue.expected||'',issue.actual||''].join('|')
      : [issue.module||'',issue.kind||'',issue.expected||'',issue.actual||'',issue.error||''].join('|')):'';
    if(issue&&!showedMismatchNotice&&!announcedDiagnosticFaults.has(issueKey)) {
      announcedDiagnosticFaults.add(issueKey);
      showNotice(t('Silkdesk 发现组件运行异常，诊断记录已保存。打开“诊断与维护”查看详情。',
        'Silkdesk detected a component fault and saved diagnostic details. Open Diagnostics & maintenance to review them.'));
    }
    if(message.type==='diagnostics-state'&&diagnosticsRecorder.native().events.length===0&&
        diagnosticsRecorder.native().mismatches.length===0)announcedDiagnosticFaults.clear();
  }
  return {
    receive,
    ...diagnosticsRecorder,
    clear() {
      announcedDiagnosticMismatches.clear();
      announcedDiagnosticFaults.clear();
      diagnosticsRecorder.clear();
    },
    buildReport: options => buildDiagnosticReport({
      ...options,
      version: desktopVersion,
      events: diagnosticsRecorder.list(),
      health: diagnosticsRecorder.health(),
      native: diagnosticsRecorder.native(),
      mismatches: diagnosticsRecorder.mismatches(),
    }),
    text: diagnosticReportText,
  };
}
