// 通过 LUME_JSDOM_PATH 或首个参数加载既有 jsdom 依赖，不随产品发布。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {installStartupBrowserApis} from './startup-dom.mjs';
const {JSDOM}=createRequire(import.meta.url)(process.env.LUME_JSDOM_PATH || process.argv[2]);
const dom=new JSDOM('<div id="app"><header id="titlebar"></header><main id="content"></main><div id="notice" hidden></div></div>',
  {url:'https://lume.local/',pretendToBeVisual:true});
globalThis.window=dom.window;
globalThis.document=dom.window.document;
const finishStartup=installStartupBrowserApis(dom.window);
globalThis.matchMedia=()=>({matches:true});
const callbacks=new Set(),commands=[];
window.chrome={webview:{
  addEventListener:(_,fn)=>callbacks.add(fn),removeEventListener:(_,fn)=>callbacks.delete(fn),
  postMessage:value=>commands.push(value),
}};
const receive=data=>callbacks.forEach(fn=>fn({data}));
const taskbar=(fields={})=>receive({
  version:1,type:'taskbar-state',enabled:false,running:false,transparentTaskbar:true,autoHideTaskbar:true,hideBehavior:'auto-hide',
  applying:false,pendingRecovery:false,taskbars:0,mode:'classic',error:'',loadStatus:'loaded',revision:0,...fields,
});
const find=selector=>{
  const element=document.querySelector(selector);
  assert.ok(element,`Expected settings control ${selector}`);return element;
};
const click=selector=>find(selector).click();
const status=()=>find('.status').textContent;
try {
  await import('../app.js?system-settings-dom');
  await finishStartup(commands);
  taskbar();
  click('[data-view="desktopBeauty"]');
  // The controller is lazy-loaded when a settings page is first opened.
  click('[data-open="taskbar"]');
  await import('../component-settings.js');
  await new Promise(resolve=>setImmediate(resolve));
  click('[data-action="back"]');
  const taskbarToggle=find('.Card [data-action="taskbar-toggle"]');
  taskbarToggle.focus();taskbarToggle.click();
  assert.equal(commands.at(-1),'v1|taskbar|enabled|true');
  assert.equal(taskbarToggle.getAttribute('aria-checked'),'true','requested position responds in the same event');
  assert.equal(taskbarToggle.getAttribute('aria-busy'),'true');
  assert.equal(taskbarToggle.getAttribute('aria-disabled'),'true');
  assert.equal(document.activeElement,taskbarToggle,'pending must retain the focused switch');
  const count=commands.length;taskbarToggle.click();assert.equal(commands.length,count,'pending switch cannot submit twice');
  taskbar({applying:true,enabled:true});
  assert.equal(taskbarToggle.getAttribute('aria-checked'),'true','applying snapshot preserves immediate feedback');
  assert.equal(document.activeElement,taskbarToggle);
  taskbar();
  assert.equal(taskbarToggle.getAttribute('aria-disabled'),'true','old snapshot does not complete the operation');
  taskbar({revision:1,enabled:true,running:true,effectStatus:'applied',hideApplied:true,effectiveAutoHide:true});
  assert.equal(taskbarToggle.getAttribute('aria-checked'),'true');
  assert.equal(taskbarToggle.getAttribute('aria-disabled'),'false');
  assert.equal(document.activeElement,taskbarToggle);
  click('[data-open="taskbar"]');
  assert.ok(find('[data-settings-scope="taskbar"]'));
  assert.equal(document.querySelector('[data-action="taskbar-toggle"]'),null);
  assert.match(status(),/已应用/);
  click('[data-action="taskbar-autoHide"]');
  assert.equal(commands.at(-1),'v1|taskbar|autoHide|false');
  assert.equal(status(),'');
  assert.equal(find('.status').hidden,true);
  assert.doesNotMatch(status(),/已应用/);
  assert.equal(find('[data-action="taskbar-autoHide"]').getAttribute('aria-checked'),'false');
  taskbar({revision:2,enabled:true,error:'apply-auto-hide',pendingRecovery:true});
  assert.equal(find('[data-action="taskbar-autoHide"]').getAttribute('aria-checked'),'true','failure restores the actual preference');
  assert.match(status(),/自动隐藏/);
  assert.doesNotMatch(status(),/尚未完全恢复/,'an enabled taskbar reports the apply failure directly');
  assert.equal(find('.status').getAttribute('role'),'alert');
  assert.doesNotMatch(status(),/已应用|保存成功/);
  click('[data-action="taskbar-transparent"]');
  assert.equal(commands.at(-1),'v1|taskbar|transparent|false');
  taskbar({revision:3,enabled:true,running:true,transparentTaskbar:false});
  click('[data-action="taskbar-reset"]');assert.equal(commands.at(-1),'v1|taskbar|reset');
  taskbar({revision:4,enabled:true,running:true,effectStatus:'applied',autoHideTaskbar:false});
  click('[data-tab="details"]');
  assert.match(find('.settings-body').textContent,/关闭/);
  receive({version:1,type:'navigate',page:'taskbar'});
  assert.ok(find('[data-action="taskbar-transparent"]'));
  click('[data-action="back"]');
  assert.ok(find('[data-open="taskbar"]'));

  for(const page of ['minimize','radial','notes']) {
    receive({version:1,type:'navigate',page});
    assert.equal(document.querySelector('[data-open="'+page+'"],[data-settings-scope="'+page+'"]'),null);
    assert.ok(find('[data-open="taskbar"]'));
  }
  click('[data-window="minimize"]');
  assert.equal(commands.at(-1),'v1|window|minimize');
  click('[data-action="taskbar-toggle"]');
  taskbar({revision:5,enabled:false,pendingRecovery:true,error:'recovery'});
  assert.match(find('#notice').textContent,/恢复/);
  assert.doesNotMatch(find('#notice').textContent,/已应用|保存成功/);
  console.log('任务栏设置、已移除的入口与普通窗口最小化验证通过。');
} finally {
  window.dispatchEvent(new window.Event('beforeunload'));
  assert.equal(callbacks.size,0);
  dom.window.close();
}
