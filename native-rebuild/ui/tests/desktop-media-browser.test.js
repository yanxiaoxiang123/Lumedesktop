import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ui=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const runtime=path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const enabled=process.env.LUME_UI_BROWSER_TESTS==='1';

async function setup(t) {
  const {chromium}=createRequire(import.meta.url)(process.env.LUME_PLAYWRIGHT_DIR||path.join(runtime,'playwright'));
  const server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const file=path.resolve(ui,'.'+pathname);
    if(!file.startsWith(ui+path.sep))return res.writeHead(403).end();
    try {
      res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream');
      res.end(await readFile(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  t.after(async()=>{await browser?.close();await new Promise(resolve=>server.close(resolve));});
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const origin=`http://127.0.0.1:${server.address().port}`;
  const errors=[],external=[];
  const context=await browser.newContext({reducedMotion:'reduce'});
  context.setDefaultTimeout(6500);
  await context.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(origin+'/')||url.startsWith('data:'))return route.continue();
    external.push(url);return route.abort();
  });
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
  return {context,origin,errors,external};
}

for(const width of [1440,390])test(`生产 app：音乐卡片启停、失败回滚、pending 和后台跨页同步 (${width}px)`,
  {skip:!enabled,timeout:120000},async t=>{
  const {context,origin,errors,external}=await setup(t),page=await context.newPage();
  await page.setViewportSize({width,height:900});
  await page.addInitScript(()=>{
    const listeners=new Set();
    window.harness={commands:[],failNext:false,receive:message=>listeners.forEach(listener=>listener({data:message}))};
    window.chrome={webview:{addEventListener:(_,listener)=>listeners.add(listener),
      removeEventListener:(_,listener)=>listeners.delete(listener),postMessage:message=>{
        harness.commands.push(message);
        if(message?.scope==='music-desktop'&&harness.failNext) {
          harness.failNext=false;throw new Error('Disconnected');
        }
      }}};
    window.desktopReply=(enabled,error='',result='applied')=>harness.receive({
      version:1,type:'music-desktop-state',enabled,running:enabled,stopped:!enabled,locked:false,
      material:'liquid-glass',width:320,height:152,loadStatus:'loaded',error,
      result,saved:result==='applied'&&!error,
    });
  });
  await page.goto(origin+'/index.html');
  await page.waitForFunction(()=>harness.commands.includes('v1|ready'));
  await page.evaluate(()=>desktopReply(true,'','snapshot'));
  await page.locator('[data-view="widgets"]').click();
  const card=page.locator('.Card [data-action="music-toggle"]');
  const settings=page.locator('[data-music-action="desktop-enabled"]');
  const commands=()=>page.evaluate(()=>harness.commands.filter(command=>command?.scope==='music-desktop'));
  const checkCard=async(enabled,pending)=>{
    assert.equal(await card.count(),1);
    assert.equal(await card.getAttribute('aria-checked'),String(enabled));
    assert.equal(await card.evaluate(node=>node.classList.contains('checked')),enabled);
    assert.equal(await card.isDisabled(),pending);
  };
  await checkCard(true,false);
  await card.evaluate(node=>window.musicCardNode=node);
  await card.click();
  await page.waitForFunction(()=>harness.commands.some(command=>command?.scope==='music-desktop'&&command.action==='setEnabled'));
  assert.deepEqual((await commands()).at(-1),{version:1,scope:'music-desktop',action:'setEnabled',value:false});
  await checkCard(true,true);
  const sent=await commands();
  await card.evaluate(node=>{
    node.click();
    node.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  });
  assert.deepEqual(await commands(),sent,'忙碌时不重复发送');
  await page.evaluate(()=>desktopReply(true,'save'));
  await checkCard(true,false);
  assert.equal(await card.evaluate(node=>node===window.musicCardNode),true,'回执不重建卡片');
  assert.equal(await page.locator('#notice').isVisible(),true);
  assert.match(await page.locator('#notice').innerText(),/失败/);
  await card.click();
  await page.evaluate(()=>desktopReply(false));
  await checkCard(false,false);
  assert.equal(await page.evaluate(()=>harness.commands.some(command=>command?.scope==='music')),false,
    '卡片启停无需打开播放器');

  await card.click();
  await checkCard(false,true);
  const beforeOpen=await commands();
  await page.locator('[data-open="music"]').click();
  assert.deepEqual(await commands(),beforeOpen,'跨页不得用 snapshot 清除尚未完成的 pending');
  assert.equal(await settings.isDisabled(),true);
  await settings.evaluate(node=>node.click());
  assert.deepEqual(await commands(),beforeOpen);
  await page.evaluate(()=>desktopReply(false,'save'));
  assert.equal(await settings.getAttribute('aria-checked'),'false');
  assert.equal(await settings.isDisabled(),false);
  assert.match(await page.locator('[data-settings-scope="music-desktop"] [role="alert"]').innerText(),/失败/);
  await settings.click();
  await page.evaluate(()=>desktopReply(true));
  assert.equal(await settings.getAttribute('aria-checked'),'true');
  await settings.click();
  await page.locator('[data-music-root] [data-action="back"]').click();
  await checkCard(true,true);
  await page.evaluate(()=>desktopReply(false));
  await checkCard(false,false);

  await card.click();
  await page.locator('[data-view="wallpaperLocal"]').click();
  const wallpaper=await page.locator('.wallpaper-library').elementHandle();
  await page.evaluate(()=>{
    harness.receive({version:1,type:'visibility',visible:false,generation:1});
    desktopReply(true);
    desktopReply(false,'','snapshot');
    harness.receive({version:1,type:'visibility',visible:true,generation:2});
  });
  assert.equal(await wallpaper.evaluate(node=>node===document.querySelector('.wallpaper-library')),true,
    '后台状态更新不重建当前页面');
  await page.locator('[data-view="widgets"]').click();
  await checkCard(false,false);
  await page.evaluate(()=>harness.failNext=true);
  await card.click();
  await checkCard(false,false);
  assert.equal(await page.locator('#notice').isVisible(),true);
  assert.match(await page.locator('#notice').innerText(),/失败/);
  await card.click();
  await checkCard(false,true);
  await page.evaluate(()=>desktopReply(true));
  await checkCard(true,false);

  if(width===1440) {
    await page.locator('[data-view="desktopBeauty"]').click();
    await page.locator('.SearchInput').fill('音乐');
    await page.locator('.SearchInput').press('Enter');
    await checkCard(true,false);
    await card.click();
    await checkCard(true,true);
    await page.evaluate(()=>desktopReply(false));
    await checkCard(false,false);
  }
  assert.equal(await page.evaluate(()=>harness.commands.some(command=>command?.scope==='music'&&
    ['play','pause','toggle','playNow','clearQueue'].includes(command.action))),false);
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
});

test('生产 app：组件卡片和原生导航打开桌面设置，旧播放器入口不可用',
  {skip:!enabled,timeout:120000},async t=>{
  const {context,origin,errors,external}=await setup(t),page=await context.newPage();
  await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(()=>{
    const listeners=new Set();
    window.harness={commands:[],receive:message=>listeners.forEach(listener=>listener({data:message}))};
    window.chrome={webview:{addEventListener:(_,listener)=>listeners.add(listener),
      removeEventListener:(_,listener)=>listeners.delete(listener),postMessage:message=>harness.commands.push(message)}};
    window.desktopReply=(enabled,material='liquid-glass')=>harness.receive({version:1,type:'music-desktop-state',enabled,running:enabled,
      stopped:!enabled,locked:false,material,width:320,height:152,loadStatus:'loaded',error:'',
      result:'applied',saved:true});
  });
  await page.goto(origin+'/index.html');
  await page.waitForFunction(()=>harness.commands.includes('v1|ready'));
  await page.locator('[data-view="widgets"]').click();
  await page.locator('[data-open="music"]').click();
  assert.equal(await page.locator('[data-music-root]').getAttribute('data-screen'),'desktop');
  assert.equal(await page.locator('[data-settings-scope="music-desktop"]').count(),1);
  assert.equal(await page.locator('[data-music-search], [data-music-stage]').count(),0);
  await page.evaluate(()=>desktopReply(false));
  await page.locator('[data-music-action="desktop-enabled"]').click();
  assert.deepEqual(await page.evaluate(()=>harness.commands.filter(command=>command?.scope==='music-desktop').at(-1)),
    {version:1,scope:'music-desktop',action:'setEnabled',value:true});
  await page.evaluate(()=>desktopReply(true));
  assert.equal(await page.locator('[data-music-action="desktop-enabled"]').getAttribute('aria-checked'),'true');
  await page.locator('#music-desktop-material').click();
  await page.locator('[data-select-owner="music-desktop-material"][data-select-value="acrylic"]').click();
  assert.deepEqual(await page.evaluate(()=>harness.commands.filter(command=>command?.scope==='music-desktop').at(-1)),
    {version:1,scope:'music-desktop',action:'setMaterial',value:'acrylic'});
  await page.evaluate(()=>desktopReply(true,'acrylic'));
  assert.match(await page.locator('#music-desktop-material').innerText(),/亚克力材质/);
  await page.locator('[data-tab="details"]').click();
  await page.locator('[data-music-root] [data-action="back"]').click();
  await page.locator('.widget-catalog [data-open="music"]').waitFor();
  assert.equal(await page.locator('[data-music-root]').count(),0);
  await page.locator('[data-view="wallpaperLocal"]').click();
  const wallpaper='[data-view="wallpaperLocal"][aria-current="page"]';
  await page.locator(wallpaper).waitFor();
  assert.equal(await page.locator('[data-titlebar-music]').count(),0);
  await page.evaluate(()=>harness.receive({version:1,type:'navigate',page:'music'}));
  assert.equal(await page.locator(wallpaper).count(),1);
  assert.equal(await page.locator('[data-music-root]').count(),0);
  assert.equal(await page.evaluate(()=>harness.commands.includes('v1|window|dropzone-music')),false);
  await page.evaluate(async()=>{
    const {validHostMessage}=await import('/bridge.js');
    const message={version:1,type:'navigate',page:'musicDesktop'};
    if(!validHostMessage(message))throw new Error('Native desktop navigation fixture rejected');
    harness.receive(message);
  });
  assert.equal(await page.locator('[data-music-root]').getAttribute('data-screen'),'desktop');
  await page.locator('[data-music-root] [data-action="back"]').focus();
  await page.keyboard.press('Enter');
  await page.locator(wallpaper).waitFor();
  assert.equal(await page.locator('[data-music-root]').count(),0);
  assert.equal(await page.evaluate(()=>harness.commands.some(command=>
    ['music','music-online','music-library'].includes(command?.scope))),false);
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
});
