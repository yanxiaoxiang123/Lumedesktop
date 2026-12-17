import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('local wallpaper detail preview loops, pauses on hide and releases its media source',{
  skip:process.env.LUME_UI_BROWSER_TESTS!=='1'||!process.env.LUME_UI_TEST_VIDEO,timeout:60000,
},async()=>{
  const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
  const video=await readFile(process.env.LUME_UI_TEST_VIDEO);
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      const target=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
      if(!target.startsWith(root+path.sep))return res.writeHead(403).end();
      const type={'.html':'text/html','.js':'text/javascript','.css':'text/css'}[path.extname(target)];
      const data=await readFile(target);
      res.writeHead(200,{'Content-Type':type||'application/octet-stream'}).end(data);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const {chromium}=createRequire(import.meta.url)(process.env.LUME_PLAYWRIGHT_DIR||
    path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.LUME_BROWSER_EXECUTABLE});
    const page=await browser.newPage({viewport:{width:1100,height:720}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://lume-wallpaper.local/**',route=>
      route.fulfill({contentType:'video/mp4',body:video}));
    await page.addInitScript(()=>{
      const listeners=new Set();
      const item={id:'preview-flow',title:'Preview flow',kind:'video',thumbnail:'',
        url:'https://lume-wallpaper.local/preview.mp4',width:160,height:90,bytes:1024,missing:false};
      window.previewCommands=[];
      window.previewState={version:1,type:'wallpaper-state',revision:0,status:'idle',error:'',loadStatus:'loaded',
        playerAvailable:true,library:[item],displays:[],pauseFullscreen:false};
      window.emitPreview=fields=>{
        window.previewState={...window.previewState,...fields,revision:window.previewState.revision+1};
        for(const fn of listeners)fn({data:window.previewState});
      };
      window.emitPreviewVisibility=visible=>{
        for(const fn of listeners)fn({data:{version:1,type:'visibility',visible}});
      };
      window.chrome={webview:{addEventListener:(type,fn)=>listeners.add(fn),
        removeEventListener:(type,fn)=>listeners.delete(fn),postMessage(command){
          window.previewCommands.push(command);
          if(command==='v1|ready'||command?.scope==='wallpaper'&&['snapshot','preview','endPreview'].includes(command.action))
            queueMicrotask(()=>window.emitPreview({}));
        }}};
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForSelector('.lume-sidebar [data-view="wallpaperLocal"]');
    await page.locator('.lume-sidebar [data-view="wallpaperLocal"]').click();
    await page.locator('.wallpaper-card[data-wallpaper-id="preview-flow"]').click();
    await page.waitForFunction(()=>document.querySelector('.wallpaper-preview-video')?.dataset.ready==='true');
    assert.match(await page.locator('video').getAttribute('src'),/preview\.mp4$/);
    await page.evaluate(()=>{
      const v=document.querySelector('video');window.loopVideo=v;window.previewLoops=0;
      let previous=v.currentTime;
      v.addEventListener('timeupdate',()=>{if(previous>v.currentTime+0.25)window.previewLoops++;previous=v.currentTime;});
    });
    await page.waitForFunction(()=>window.previewLoops>=1,null,{timeout:26000});
    assert.deepEqual(await page.locator('video').evaluate(v=>({same:v===window.loopVideo,loop:v.loop,
      playing:!v.paused&&!v.ended,rate:v.playbackRate})),{same:true,loop:true,playing:true,rate:1});
    await page.locator('[data-wallpaper-action="preview"]').click();
    await page.waitForFunction(()=>!document.querySelector('video')?.hasAttribute('src'));
    await page.evaluate(()=>{window.emitPreviewVisibility(false);window.emitPreviewVisibility(true);});
    assert.equal(await page.locator('video').getAttribute('src'),null,'manual pause survives hide and show');
    await page.locator('[data-wallpaper-action="preview"]').click();
    await page.waitForFunction(()=>document.querySelector('video')?.dataset.ready==='true');
    await page.evaluate(()=>window.emitPreviewVisibility(false));
    await page.waitForFunction(()=>!document.querySelector('video')?.hasAttribute('src'));
    const commands=await page.evaluate(()=>window.previewCommands.filter(c=>c?.scope==='wallpaper').map(c=>c.action));
    assert.ok(commands.includes('preview'));
    assert.ok(commands.includes('endPreview'));
    if(process.env.LUME_UI_SCREENSHOT_DIR){
      await mkdir(process.env.LUME_UI_SCREENSHOT_DIR,{recursive:true});
      await page.screenshot({path:path.join(process.env.LUME_UI_SCREENSHOT_DIR,'preview-loop.png')});
    }
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
