import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {homedir} from "node:os";
import path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const enabled=process.env.LUME_UI_BROWSER_TESTS==="1";
test("my wallpapers browser commands, snapshot updates and preview cleanup",{skip:!enabled},async()=>{
  const root=fileURLToPath(new URL("../",import.meta.url));
  const playwrightDirectory=process.env.LUME_PLAYWRIGHT_DIR ||
    path.join(homedir(),".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
  const {chromium}=await import(pathToFileURL(path.join(playwrightDirectory,"index.mjs")).href);
  const server=createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,"http://localhost").pathname);
      const target=path.resolve(root,pathname==="/"?"index.html":pathname.slice(1));
      if (!target.startsWith(root)) {response.writeHead(403).end();return;}
      const data=await readFile(target);
      const type={".html":"text/html",".js":"text/javascript",".css":"text/css",".jpg":"image/jpeg"}[path.extname(target)];
      response.writeHead(200,{"Content-Type":type || "application/octet-stream"}).end(data);
    } catch {response.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,
      ...(process.env.LUME_BROWSER_EXECUTABLE?{executablePath:process.env.LUME_BROWSER_EXECUTABLE}:{channel:"msedge"})});
    const page=await browser.newPage({viewport:{width:1536,height:864}});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route(/^https:\/\/lume-wallpaper\.local\//,route=>
      route.fulfill({status:200,contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="#345"/></svg>'}));
    await page.addInitScript(()=>{
      const listeners=new Set();
      const localItem=(fields={})=>({id:"local-1",title:"Forest",kind:"video",
        thumbnail:"https://lume-wallpaper.local/thumbnails/forest.jpg",
        url:"https://lume-wallpaper.local/forest.mp4",width:1920,height:1080,bytes:1024,missing:false,...fields});
      window.wallpaperFixture={version:1,type:"wallpaper-state",revision:0,status:"idle",error:"",loadStatus:"loaded",
        playerAvailable:true,library:[localItem()],
        displays:[{id:"1",name:"主显示器",width:1920,height:1080,primary:true,wallpaperId:"",
          state:"stopped",autoPaused:false,fit:"cover",volume:0,error:""}],
        pauseFullscreen:false};
      window.wallpaperCommands=[];
      window.emitHost=value=>listeners.forEach(listener=>listener({data:value}));
      window.emitWallpaper=fields=>{
        window.wallpaperFixture={...window.wallpaperFixture,...fields,revision:window.wallpaperFixture.revision+1};
        const {library,...partial}=window.wallpaperFixture;
        window.emitHost({...partial,...(Object.hasOwn(fields,"library")?{library}:{})});
      };
      window.chrome={webview:{
        addEventListener(name,callback){if(name==="message")listeners.add(callback);},
        removeEventListener(name,callback){listeners.delete(callback);},
        postMessageWithAdditionalObjects(command,files){
          (window.wallpaperDroppedFiles ||= []).push({command,names:files.map(file=>file.name)});
          queueMicrotask(()=>window.emitWallpaper({error:"",status:"idle"}));
        },
        postMessage(command){
          window.wallpaperCommands.push(command);
          if(command==="v1|ready") queueMicrotask(()=>window.emitHost(window.wallpaperFixture));
          if(command?.scope==="wallpaper") queueMicrotask(()=>{
            if(command.action==="apply" || command.action==="applyAll"){
              if(window.wallpaperFixture.library.some(item=>item.id===command.id))
                window.emitWallpaper({error:"",displays:window.wallpaperFixture.displays.map(display=>
                  command.action==="applyAll" || display.id===command.display ?
                    {...display,wallpaperId:command.id,state:"playing",error:""} : display)});
            }
            else if(command.action==="remove"){
              if(window.wallpaperFixture.displays.some(display=>display.wallpaperId===command.id && display.state!=="stopped"))
                window.emitWallpaper({error:"WALLPAPER_MEDIA_IN_USE"});
              else window.emitWallpaper({error:"",library:window.wallpaperFixture.library.filter(item=>item.id!==command.id)});
            }
            else if(command.action==="stop" || command.action==="stopAll")
              window.emitWallpaper({error:"",displays:window.wallpaperFixture.displays.map(display=>
                command.action==="stopAll" || display.id===command.display ? {...display,state:"stopped",wallpaperId:"",error:""} : display)});
            else window.emitWallpaper({error:""});
          });
        },
      }};
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        window.previewPlayCount=(window.previewPlayCount || 0)+1;
        return Promise.resolve();
      };
      HTMLMediaElement.prototype.pause=function(){};
      HTMLMediaElement.prototype.load=function(){};
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(()=>window.wallpaperCommands.includes("v1|ready"));
    assert.equal(await page.locator('.lume-nav-link.is-active').getAttribute('data-view'),'desktopBeauty','default page is desktop styles');
    await page.locator('.lume-tabs [data-view="wallpaperLocal"]').click();
    await page.waitForSelector('[data-wallpaper-library]');
    await page.locator('.wallpaper-card[data-wallpaper-id="local-1"]').waitFor({timeout:5000});
    assert.equal(await page.locator('.wallpaper-card[data-wallpaper-id="local-1"]').count(),1);
    assert.equal(await page.locator('.wallpaper-card.wallpaper-import-card').count(),1);
    await page.locator('.wallpaper-card[data-wallpaper-id="local-1"]').click();
    await page.waitForSelector('[data-wallpaper-detail]');
    assert.match(await page.locator('.wallpaper-detail-title').textContent(),/Forest/);
    await page.locator('.wallpaper-apply').click();
    await page.locator('[data-wallpaper-action="apply"][data-wallpaper-display="1"]').click();
    await page.waitForFunction(()=>window.wallpaperCommands.some(command=>command.action==="apply"));
    assert.deepEqual(await page.evaluate(()=>window.wallpaperCommands.find(command=>command.action==="apply")),
      {version:1,scope:"wallpaper",action:"apply",id:"local-1",display:"1"});
    await page.waitForFunction(()=>document.querySelector('.wallpaper-apply')?.textContent.includes("取消应用"));
    await page.locator('.wallpaper-apply').click();
    await page.waitForFunction(()=>window.wallpaperCommands.some(command=>command.action==="stop"));
    await page.locator('[data-wallpaper-action="remove"]').click();
    await page.locator('[data-wallpaper-remove-confirm]').click();
    await page.waitForFunction(()=>window.wallpaperCommands.some(command=>command.action==="remove"));
    await page.waitForSelector('[data-wallpaper-library]');
    assert.equal(await page.locator('.wallpaper-card[data-wallpaper-id="local-1"]').count(),0);
    assert.match(await page.locator('#notice').textContent(),/已从我的壁纸移除/);
    await page.evaluate(()=>window.emitWallpaper({library:[{
      id:"local-2",title:"Second",kind:"image",thumbnail:"",url:"https://lume-wallpaper.local/second.webp",
      bytes:2048,missing:false}]}));
    await page.waitForSelector('.wallpaper-card[data-wallpaper-id="local-2"]');
    await page.locator('.wallpaper-card[data-wallpaper-id="local-2"]').click();
    await page.waitForSelector('[data-wallpaper-detail]');
    await page.waitForFunction(()=>window.wallpaperCommands.some(command=>command.action==="preview"&&command.id==="local-2"));
    await page.locator('[data-action="back"]').click();
    await page.waitForSelector('[data-wallpaper-library]');
    await page.locator('.SearchInput').fill('Second');
    await page.locator('.ModuleSearch').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    await page.waitForFunction(()=>document.querySelectorAll('.wallpaper-card[data-wallpaper-id]').length===1);
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
