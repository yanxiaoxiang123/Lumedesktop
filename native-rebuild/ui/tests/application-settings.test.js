import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import path from 'node:path';
const moduleUrl=new URL('../application-settings.js',import.meta.url);
test('独立设置模块验证固定快照，不接受旧更新协议或凭据',async()=>{
  assert.ok(existsSync(moduleUrl),'需要独立 application-settings.js');
  const {mountApplicationSettings,isApplicationSettingsSnapshot}=await import(moduleUrl);
  assert.equal(typeof mountApplicationSettings,'function');
  const message={version:1,type:'app-settings-state',revision:1,language:'zh-CN',uiTheme:'dark-violet',performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},autostart:false,
    busy:false,error:''};
  assert.equal(isApplicationSettingsSnapshot(message),true);
  assert.equal(isApplicationSettingsSnapshot({...message,interfaceScale:70}),true);
  assert.equal(isApplicationSettingsSnapshot({...message,updateReminders:false}),false);
  assert.equal(isApplicationSettingsSnapshot({...message,update:{status:'idle',version:'',progress:0}}),false);
  const {createBridge,validHostMessage}=await import('../bridge.js');
  const bridge=createBridge({postMessage:()=>assert.fail('retired command crossed the bridge')});
  for(const action of ['checkUpdate','downloadUpdate','installUpdate'])assert.equal(bridge.applicationSettings(action,{}),false);
  assert.equal(bridge.applicationSettings('updateReminders',{value:true}),false);
  assert.equal(bridge.diagnosticReport('open-help'),false);
  assert.equal(validHostMessage({version:1,type:'app-update-notice',kind:'current',updateVersion:'1.1.7',error:'',manual:true}),false);
  for(const fields of [{language:'fr'},{uiTheme:'bright-red'},
    {performanceSettings:{...message.performanceSettings,algorithm:'unknown'}},{autostart:null},{busy:'true'},{revision:-1},
    {revision:Infinity},{error:'<script>'},{token:'secret'},{update:{status:'latest',version:'',progress:0}},
    {update:{status:'available',version:'2',progress:101}}])
    assert.equal(isApplicationSettingsSnapshot({...message,...fields}),false,JSON.stringify(fields));
  const css=readFileSync(new URL('../application-settings.css',import.meta.url),'utf8');
  const shared=readFileSync(new URL('../settings-frame.css',import.meta.url),'utf8');
  assert.match(shared,/\.settings--sidebar, \.application-settings\s*\{/);
  assert.doesNotMatch(css,/grid-template-columns:\s*(?:220|190)px/,'application settings reuse the shared responsive sidebar');
  assert.doesNotMatch(css,/\.application-account|data-account-avatar/);
  assert.doesNotMatch(css,/__update-actions|data-update-progress|support-help/);
  assert.equal(isApplicationSettingsSnapshot({...message,uiTheme:'light-blue'}),true,'旧云白快照的其他设置仍可读取');
  assert.match(await readFileSync(new URL('../application-settings.js',import.meta.url),'utf8'),/data-setting="autostart"/);
  assert.doesNotMatch(await readFileSync(new URL('../application-settings.js',import.meta.url),'utf8'),/data-support-note/);
});
test('设置 DOM 的保存状态、语言、返回与本地诊断回归',t=>{
  const jsdom=process.env.LUME_JSDOM_PATH || process.env.LUME_JSDOM;
  if(!jsdom) return t.skip('设置 LUME_JSDOM_PATH 为已有 jsdom/lib/api.js 绝对路径后运行 DOM 回归');
  assert.ok(existsSync(moduleUrl),'需要独立 application-settings.js');
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('./application-settings-dom.mjs',import.meta.url)),jsdom],{encoding:'utf8'});
  assert.equal(result.status,0,result.stdout+result.stderr);
  t.diagnostic(result.stdout.trim());
});
test('真实浏览器验证标题栏鼠标退出、无账号入口及五种尺寸设置页面',{
  skip:process.env.LUME_UI_BROWSER_TESTS!=='1',
},()=>{
  const playwright=process.env.LUME_PLAYWRIGHT_DIR ||
    path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
  const output=fileURLToPath(new URL('../../../build-artifacts/native-rebuild/application-settings-browser/',import.meta.url));
  const result=spawnSync(process.execPath,[
    fileURLToPath(new URL('./application-settings-browser.mjs',import.meta.url)),playwright,output,
  ],{encoding:'utf8',timeout:120000});
  assert.equal(result.status,0,result.stdout+result.stderr);
});
