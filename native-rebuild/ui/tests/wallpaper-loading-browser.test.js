import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('my wallpaper image loading recovery with production CSP and real image decoding',{
  skip:process.env.LUME_UI_BROWSER_TESTS!=='1',timeout:45000,
},async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const html=await readFile(path.join(root,'index.html'),'utf8');
  const csp=html.match(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?>/)[0];
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/')return res.end(`<!doctype html><html><head>${csp}<link rel="stylesheet" href="/app.css"></head><body><div id="fixture" style="position:relative;width:900px;height:520px"></div></body></html>`);
      const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
      if(!file.startsWith(root))return res.writeHead(403).end();
      res.setHeader('Content-Type',file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'application/octet-stream');
      res.end(await readFile(file));
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const {chromium}=createRequire(import.meta.url)(process.env.LUME_PLAYWRIGHT_DIR||path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LUME_BROWSER_EXECUTABLE});
  try{
    const page=await browser.newPage({viewport:{width:1000,height:650}});
    const cover=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
    const requests=[];
    await page.route('https://lume-wallpaper.local/**',async route=>{
      const url=new URL(route.request().url());requests.push(url.href);

      if(url.pathname.includes('thumbnails/slow')){
        await new Promise(resolve=>setTimeout(resolve,1200));
        return route.fulfill({contentType:'image/png',body:cover}).catch(()=>{});
      }

      if(url.pathname.endsWith('/all-broken.jpg'))return route.fulfill({status:404,body:''});
      return route.fulfill({contentType:'image/png',body:cover});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    async function show(name,detail=false){
      await page.evaluate(async({name,detail})=>{
        const {mountWallpaperImages}=await import('/wallpaper-images.js');
        const {wallpaperDetail,wallpaperCard}=await import('/pages.js');
        const {initialState}=await import('/state.js');
        window.imageCleanup?.();const root=document.querySelector('#fixture');
        const thumbnail=`https://lume-wallpaper.local/thumbnails/${name}.jpg`;
        const item={id:'test',title:name,kind:'video',thumbnail,url:'https://lume-wallpaper.local/video.mp4',bytes:1024,width:1920,height:1080,missing:false};
        const state=initialState();state.wallpaper.library=[item];state.wallpaperSelection={source:'local',id:'test'};
        root.innerHTML=detail?wallpaperDetail(state):wallpaperCard(item,'local',true);
        window.imageCleanup=mountWallpaperImages(root,{timeoutMs:180});
      },{name,detail});
    }
    await t.test('the detail waits for a local poster while the video is hidden',async()=>{
      await show('slow',true);
      assert.equal(await page.locator('.wallpaper-preview-video').evaluate(i=>getComputedStyle(i).opacity),'0');
      await page.waitForTimeout(400);
      assert.ok(await page.locator('.wallpaper-detail-poster').evaluate(i=>i.src.includes('/thumbnails/slow.jpg')));
      await page.waitForFunction(()=>document.querySelector('.wallpaper-detail-poster')?.naturalWidth>0);
      assert.equal(await page.locator('.wallpaper-detail-placeholder').isVisible(),false);
    });
    await t.test('a missing poster reveals the local placeholder without remote fallback',async()=>{
      await show('all-broken',true);
      await page.waitForFunction(()=>document.querySelector('.wallpaper-detail-poster')?.hidden);
      assert.equal(await page.locator('.wallpaper-detail-placeholder').isVisible(),true);
      assert.equal(requests.filter(url=>url.endsWith('/all-broken.jpg')).length,1);
    });
    await t.test('permanent failures stop and revisiting starts fresh',async()=>{
      await show('all-broken');await page.waitForFunction(()=>document.querySelector('.wallpaper-card img')?.hidden);
      const before=requests.filter(s=>s.includes('all-broken')).length;
      assert.ok(before===2);await show('all-broken');
      await page.waitForFunction(()=>document.querySelector('.wallpaper-card img')?.hidden);
      assert.ok(requests.filter(s=>s.includes('all-broken')).length>before);
    });
    await t.test('removed surfaces do not retry later or request remote images',async()=>{
      await show('slow');const before=requests.length;
      await page.evaluate(()=>{window.imageCleanup();document.querySelector('#fixture').innerHTML='';});
      await page.waitForTimeout(400);assert.equal(requests.length,before);
      assert.ok(requests.every(s=>new URL(s).hostname==='lume-wallpaper.local'));
    });
    await show('slow',true);
    await page.waitForFunction(()=>document.querySelector('.wallpaper-detail-poster')?.naturalWidth>0);
    const evidence=path.resolve(root,'../../build-artifacts/wallpaper-loading');await mkdir(evidence,{recursive:true});
    await page.screenshot({path:path.join(evidence,'local-detail.png')});
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
