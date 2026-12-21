import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mountApplicationSettings} from '../application-settings.js';
import {mountTitlebar} from '../titlebar.js';
import {desktopVersion} from '../management.js';
const {JSDOM}=createRequire(import.meta.url)(process.argv[2]);
const dom=new JSDOM('<header></header><main></main>',{url:'https://lume.local/',pretendToBeVisual:true});
const {document,Event}=dom.window,host=document.querySelector('main'),commands=[],languages=[];
let sent=true,backs=0;
const bridge={applicationSettings:(action,fields={})=>{commands.push([action,fields]);return sent;},
  diagnosticReport:(action,note='')=>{commands.push(['diagnostic-report',action,note]);return sent;},send:()=>true};
const titlebar=mountTitlebar(document.querySelector('header'),bridge,()=>{});
const snapshotRequester={ensure(){},requestNow(){commands.push(['snapshot',{}]);return sent;},dispose(){}};
const controller=mountApplicationSettings(host,{bridge,snapshotRequester,onBack:()=>backs++,onLanguage:language=>{
  languages.push(language);titlebar.setLanguage(language);
}});
const find=selector=>{const e=host.querySelector(selector);assert.ok(e,selector);return e;};
const defaultPerformanceSettings={fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',
  powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,
  displayPausePolicy:'per-display',algorithm:'grid'};
const performanceSettings=(fields={})=>({...defaultPerformanceSettings,...fields});
const snapshot=(revision,fields={})=>({version:1,type:'app-settings-state',revision,language:'zh-CN',uiTheme:'dark-violet',
  performanceSettings:performanceSettings(),autostart:false,busy:false,error:'',...fields});
const change=(selector,value)=>{
  const e=find(selector);
  if(e.type==='checkbox')e.checked=value;else e.value=value;
  e.dispatchEvent(new Event('change',{bubbles:true}));
  return e;
};
try {
  controller.show();
  assert.deepEqual([...host.querySelectorAll('button[data-settings-section] svg')].map(e=>e.dataset.icon),
    ['sliders','gauge','message-exclamation','circle-info'],'开机启动并入通用页，保留本地报告入口');
  assert.deepEqual([...host.querySelectorAll('button[data-settings-section]')].map(e=>e.dataset.settingsSection),
    ['general','performance','support','about'],'开机启动不再占用独立导航项');
  assert.equal(host.querySelector('[data-settings-panel="user"], [data-account-host]'),null,'用户账号面板已移除');
  assert.equal(host.firstElementChild.dataset.settingsSection,'general');
  assert.equal(find('[data-setting="autostart"]').checked,true,'新用户自启默认展示开启');
  assert.equal(find('[data-setting="autostart"]').disabled,true,'真实系统确认前不能操作自启');
  controller.show('performance');
  const root=host.firstElementChild,fullscreenBehavior=find('[data-performance-setting="fullscreenBehavior"]');
  assert.equal(fullscreenBehavior.value,'pause');
  assert.equal(fullscreenBehavior.disabled,true,'初次确认前不允许保存');
  controller.handleMessage(snapshot(5));
  assert.equal(fullscreenBehavior.disabled,false);
  assert.equal(find('[data-setting="autostart"]').checked,false,'已有关闭快照覆盖新用户默认展示');
  assert.equal(controller.handleMessage({type:'wallpaper-state',revision:99}),false);
  fullscreenBehavior.focus();
  change('[data-performance-setting="fullscreenBehavior"]','ignore');
  assert.deepEqual(commands.at(-1),['performanceSettings',{value:performanceSettings({fullscreenBehavior:'ignore'})}]);
  assert.equal(fullscreenBehavior.value,'ignore');
  controller.handleMessage(snapshot(5));
  assert.equal(fullscreenBehavior.value,'ignore','同 revision 不能结束 pending');
  controller.handleMessage(snapshot(6,{busy:true,performanceSettings:performanceSettings({fullscreenBehavior:'ignore'})}));
  assert.equal(fullscreenBehavior.value,'ignore');
  controller.handleMessage(snapshot(7,{error:'preferences-save',performanceSettings:performanceSettings()}));
  assert.equal(fullscreenBehavior.value,'pause','失败清除 pending，回到 native 快照中的已确认策略');
  assert.equal(document.activeElement,fullscreenBehavior);
  assert.equal(host.firstElementChild,root);
  assert.equal(find('[data-performance-setting="fullscreenBehavior"]'),fullscreenBehavior);
  assert.match(find('[data-settings-message]').textContent,/保存失败/);
  change('[data-performance-setting="fullscreenBehavior"]','ignore');
  controller.handleMessage(snapshot(8,{performanceSettings:performanceSettings({fullscreenBehavior:'ignore'})}));
  assert.equal(fullscreenBehavior.value,'ignore');
  controller.show('general');
  assert.equal(find('[data-setting="language"]').closest('.application-settings__field').nextElementSibling
    .querySelector('[data-setting="autostart"]')!==null,true,'开机启动紧接语言设置');
  assert.equal(host.querySelector('[data-setting="uiTheme"], [data-settings-text="uiTheme"]'),null);
  assert.equal(controller.handleMessage(snapshot(9,{uiTheme:'light-blue'})),true);
  assert.equal(host.querySelector('[data-support-note]'),null,'local reports do not request a note');
  const autostart=change('[data-setting="autostart"]',true);
  assert.deepEqual(commands.at(-1),['autostart',{value:true}]);
  controller.handleMessage(snapshot(10,{error:'startup-write',autostart:false,
    performanceSettings:performanceSettings({fullscreenBehavior:'ignore'})}));
  assert.equal(autostart.checked,false);
  controller.show('general');
  change('[data-setting="language"]','en');
  assert.deepEqual(commands.at(-1),['language',{value:'en'}]);
  assert.equal(find('[data-settings-heading]').textContent,'General');
  assert.equal(document.querySelector('[data-titlebar-settings]').title,'App settings');
  controller.handleMessage(snapshot(11,{language:'zh-CN',
    performanceSettings:performanceSettings({fullscreenBehavior:'ignore'}),error:'preferences-save'}));
  assert.equal(find('[data-settings-heading]').textContent,'通用');
  assert.equal(document.querySelector('[data-titlebar-settings]').title,'应用设置');
  change('[data-setting="language"]','en');
  controller.handleMessage(snapshot(12,{language:'en',
    performanceSettings:performanceSettings({fullscreenBehavior:'ignore'})}));
  assert.equal(find('[data-settings-heading]').textContent,'General');
  assert.deepEqual(languages.slice(-3),['en','zh-CN','en']);
  change('[data-setting="language"]','zh-TW');
  controller.handleMessage(snapshot(13,{language:'zh-TW'}));
  await (await import('../localization.js')).prepareLanguage('zh-TW');
  assert.equal(find('[data-settings-heading]').textContent,'通用');
  assert.equal(find('[data-settings-text="language"]').textContent,'語言');
  controller.handleMessage(snapshot(14,{language:'zh-CN',uiTheme:'light-blue'}));
  assert.equal(controller.handleMessage({version:1,type:'account-state',revision:1,status:'signed-in',busy:false,error:'',
    profile:{id:'1',displayName:'原昵称',avatarUrl:'',vip:false,vipExpiresAt:''}}),false,'账号快照不再由设置页处理');
  controller.show('performance');
  const panel=find('[data-settings-panel="performance"]');
  panel.scrollTop=117;panel.dispatchEvent(new Event('scroll'));
  find('[data-settings-back]').click();
  assert.equal(backs,1);
  host.replaceChildren(document.createElement('div'));
  controller.show('performance');
  assert.equal(host.firstElementChild,root,'主线程替换页面后复用原节点');
  assert.equal(find('[data-settings-panel="performance"]'),panel);
  assert.equal(panel.scrollTop,117);
  controller.render();
  assert.equal(panel.scrollTop,117);
  controller.show('about');
  assert.equal(find('.application-settings__version').textContent,`版本 ${desktopVersion}`);
  assert.ok(find('[data-settings-legal]'));
  assert.equal(host.querySelector('[data-setting="updateReminders"],[data-settings-panel="about"] [data-settings-action],[data-update-status],[data-update-progress]'),null);
  controller.show('diagnostics');
  assert.equal(find('[data-settings-heading]').textContent,'通用');
  assert.equal(host.querySelector('[data-settings-section="diagnostics"]'),null,'诊断入口本版隐藏');
  assert.equal(find('[data-settings-panel="diagnostics"]').hidden,true,'深链接不会打开已禁用诊断页');
  controller.handleMessage(snapshot(25,{language:'en'}));
  assert.equal(find('[data-settings-heading]').textContent,'General');
  controller.handleMessage(snapshot(26,{language:'zh-CN'}));
  controller.show('support');
  assert.equal(find('[data-settings-heading]').textContent,'本地诊断报告');
  assert.equal(find('[data-settings-panel="support"]').hidden,false);
  assert.equal(host.querySelector('[data-support-action="open-help"],[data-settings-panel="support"] a'),null);
  assert.deepEqual(commands.at(-1),['diagnostic-report','self-check','']);
  find('[data-support-action="open-logs"]').click();
  assert.deepEqual(commands.at(-1),['diagnostic-report','open-logs','']);
  for(const action of ['copy','create'])assert.ok(find('[data-support-action="'+action+'"]'));
  controller.show('general');
  sent=false;
  controller.show('performance');
  assert.equal(fullscreenBehavior.value,'pause');
  change('[data-performance-setting="fullscreenBehavior"]','ignore');
  assert.equal(fullscreenBehavior.value,'pause');
  assert.match(find('[data-settings-message]').textContent,/宿主未连接/);
  const count=commands.length;
  controller.dispose();titlebar.dispose();
  assert.equal(controller.handleMessage(snapshot(30)),false);
  controller.show('general');
  assert.equal(host.children.length,0);
  fullscreenBehavior.dispatchEvent(new Event('change',{bubbles:true}));
  assert.equal(commands.length,count);
  sent=true;
  const recovered=mountApplicationSettings(host,{bridge,snapshotRequester});
  recovered.handleMessage(snapshot(40,{language:'en',performanceSettings:performanceSettings({fullscreenBehavior:'ignore'}),autostart:true,error:'performance-runtime'}));
  assert.equal(find('[data-settings-heading]').textContent,'General','初次带错误快照仍包含已确认的语言');
  recovered.show('performance');
  assert.equal(find('[data-performance-setting="fullscreenBehavior"]').value,'ignore');
  assert.equal(find('[data-setting="autostart"]').checked,true);
  assert.match(find('[data-settings-message]').textContent,/performance settings/i);
  for(const [index,[error,pattern]] of [
    ['preferences-save',/保存失败/],['preferences-read',/读取失败/],
    ['autostart-write',/开机启动.*失败/],['performance-runtime',/性能.*失败/],
    ['preferences-load',/读取失败/],['startup-read',/开机启动.*失败/],['startup-write',/开机启动.*失败/],
    ['startup-rollback',/开机启动.*恢复失败/],
  ].entries()) {
    recovered.handleMessage(snapshot(41+index,{error}));
    assert.match(find('[data-settings-message]').textContent,pattern,error);
  }
  recovered.show('general');
  assert.equal(find('[data-settings-heading]').textContent,'通用','startup switch is part of General');
  change('[data-setting="autostart"]',true);
  recovered.handleMessage(snapshot(60,{autostart:true,error:'startup-rollback'}));
  assert.equal(find('[data-setting="autostart"]').checked,true,'回滚失败时以 native 实际确认状态为准，不捏造回滚成功');
  recovered.handleMessage(snapshot(61,{autostart:true,error:'autostart-conflict'}));
  assert.equal(find('[data-setting="autostart"]').checked,true,'其他目录旧版命令仍在自启时不能假关闭');
  assert.match(find('[data-settings-message]').textContent,/启动项.*未.*更改|未.*更改.*启动项/);
  recovered.dispose();
  console.log('设置 DOM：自启归入通用、旧主题兼容、繁体切换、pending/错误回退、本地报告回归通过。');
} finally {
  controller.dispose();titlebar.dispose();dom.window.close();
}
