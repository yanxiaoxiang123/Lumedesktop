import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {homedir} from "node:os";
import path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";

const enabled=process.env.LUME_UI_BROWSER_TESTS==="1";

function items(count,prefix="custom-1234-") {
  return Array.from({length:count},(_,index)=>({
    id:`${prefix}${index+1}`,title:`Forest ${index+1}`,kind:"image",
    thumbnail:"https://lume-wallpaper.local/thumbnails/forest.jpg",
    url:"https://lume-wallpaper.local/forest.webp",
    width:1920,height:1080,bytes:1024,missing:false,
  }));
}

function installFixture({library}) {
  const listeners=new Set(),commands=[];
  const state={version:1,type:"wallpaper-state",revision:0,status:"idle",error:"",loadStatus:"loaded",
    playerAvailable:true,library,displays:[{id:"1",name:"主显示器",width:1920,height:1080,primary:true,wallpaperId:"",
      state:"stopped",autoPaused:false,fit:"cover",volume:0,error:""}],pauseFullscreen:false};
  const settings={version:1,type:"app-settings-state",revision:1,language:"zh-CN",
    performanceSettings:{fullscreenBehavior:"pause",focusBehavior:"ignore",batteryBehavior:"ignore",
      powerSaverBehavior:"ignore",remoteDesktopBehavior:"pause",restartAfterLockScreen:false,
      displayPausePolicy:"per-display",algorithm:"grid"},
    autostart:false,busy:false,error:"",interfaceScale:75,
    dataDirectory:"C:/Data",wallpaperDirectory:"C:/Data/media"};
  window.testCommands=commands;
  window.testEmit=message=>listeners.forEach(listener=>listener({data:message}));
  window.testEmitWallpaper=fields=>{
    Object.assign(state,fields);state.revision++;
    const {library:current,...partial}=state;
    window.testEmit({...partial,...(Object.hasOwn(fields,"library")?{library:current}:{})});
  };
  window.testLibrary=()=>state.library;
  window.chrome={webview:{
    addEventListener(name,callback){if(name==="message")listeners.add(callback);},
    removeEventListener(name,callback){listeners.delete(callback);},
    postMessage(command){
      commands.push(command);
      if(command==="v1|ready")queueMicrotask(()=>{window.testEmit(state);window.testEmit(settings);});
      else if(command?.scope==="wallpaper"&&command.action==="snapshot")queueMicrotask(()=>window.testEmit(state));
      else if(command?.scope==="app-settings"&&command.action==="snapshot")queueMicrotask(()=>window.testEmit(settings));
      // Import and remove replies are emitted explicitly by each scenario.
    },
  }};
}

test("wallpaper review regressions in the manager page",{skip:!enabled},async()=>{
  const root=fileURLToPath(new URL("../",import.meta.url));
  const playwrightDirectory=process.env.LUME_PLAYWRIGHT_DIR||
    path.join(homedir(),".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
  const {chromium}=await import(pathToFileURL(path.join(playwrightDirectory,"index.mjs")).href);
  const server=createServer(async(request,response)=>{
    try {
      const pathname=decodeURIComponent(new URL(request.url,"http://localhost").pathname);
      const target=path.resolve(root,pathname==="/"?"index.html":pathname.slice(1));
      if(!target.startsWith(root)){response.writeHead(403).end();return;}
      const data=await readFile(target);
      const type={".html":"text/html",".js":"text/javascript",".css":"text/css",".jpg":"image/jpeg",".webp":"image/webp",".svg":"image/svg+xml"}[path.extname(target)];
      response.writeHead(200,{"Content-Type":type||"application/octet-stream"}).end(data);
    } catch {response.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,
      ...(process.env.LUME_BROWSER_EXECUTABLE?{executablePath:process.env.LUME_BROWSER_EXECUTABLE}:{channel:"msedge"})});
    const open=async library=>{
      const page=await browser.newPage({viewport:{width:1536,height:864}});
      const errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.route(/^https:\/\/lume-wallpaper\.local\//,route=>
        route.fulfill({status:200,contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="#345"/></svg>'}));
      await page.addInitScript(installFixture,{library});
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(()=>window.testCommands.includes("v1|ready"));
      return {page,errors};
    };
    const searchFor=async(page,query)=>{
      await page.locator(".SearchInput").fill(query);
      await page.locator(".ModuleSearch").evaluate(form=>form.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));
    };

    // 1. Cancelling the file picker unlocks "Add wallpaper" once a fresh idle
    //    revision arrives, and shows no error.
    {
      const {page,errors}=await open([]);
      await page.locator('.lume-tabs [data-view="wallpaperLocal"]').click();
      await page.waitForSelector("[data-wallpaper-library]");
      const add=page.locator(".wallpaper-import-card");
      assert.equal(await add.isDisabled(),false);
      await add.click();
      await page.waitForFunction(()=>window.testCommands.some(command=>command?.scope==="wallpaper"&&command.action==="import"));
      await page.waitForFunction(()=>document.querySelector(".wallpaper-import-card")?.disabled===true);
      await page.locator('.lume-tabs [data-view="desktopBeauty"]').click();
      await page.locator('.lume-tabs [data-view="wallpaperLocal"]').click();
      await page.waitForSelector("[data-wallpaper-library]");
      assert.equal(await page.locator(".wallpaper-import-card").isDisabled(),true,"same revision keeps the button locked");
      await page.evaluate(()=>window.testEmitWallpaper({error:"",status:"idle"}));
      await page.waitForFunction(()=>document.querySelector(".wallpaper-import-card")?.disabled===false);
      assert.equal((await page.locator("#notice").textContent()).trim(),"","cancelled import shows no failure notice");
      assert.deepEqual(errors,[]);
      await page.close();
    }

    // 2. Removing from a detail page updates the search results and count both
    //    when the reply arrives before returning and after returning.
    {
      const {page,errors}=await open(items(3));
      await searchFor(page,"Forest");
      await page.waitForSelector(".search-page");
      assert.equal(await page.locator(".search-results-content .wallpaper-card[data-wallpaper-id]").count(),3);
      assert.match(await page.locator(".search-page .management-result-count").textContent(),/共 3 项/);
      // Reply arrives while still on the detail page.
      await page.locator('.wallpaper-card[data-wallpaper-id="custom-1234-1"]').click();
      await page.waitForSelector("[data-wallpaper-detail]");
      await page.locator('[data-wallpaper-action="remove"]').click();
      await page.waitForFunction(()=>window.testCommands.some(command=>command?.scope==="wallpaper"&&command.action==="remove"));
      await page.evaluate(()=>window.testEmitWallpaper({error:"",library:window.testLibrary().filter(item=>item.id!=="custom-1234-1")}));
      await page.waitForSelector(".search-page");
      await page.waitForFunction(()=>document.querySelectorAll(".search-results-content .wallpaper-card[data-wallpaper-id]").length===2);
      assert.match(await page.locator(".search-page .management-result-count").textContent(),/共 2 项/);
      assert.match(await page.locator("#notice").textContent(),/已从我的壁纸移除/);
      // Reply arrives after the user returned to the search page.
      await page.locator('.wallpaper-card[data-wallpaper-id="custom-1234-2"]').click();
      await page.waitForSelector("[data-wallpaper-detail]");
      await page.locator('[data-wallpaper-action="remove"]').click();
      await page.locator('[data-action="back"]').click();
      await page.waitForSelector(".search-page");
      await page.evaluate(()=>window.testEmitWallpaper({error:"",library:window.testLibrary().filter(item=>item.id!=="custom-1234-2")}));
      await page.waitForFunction(()=>document.querySelectorAll(".search-results-content .wallpaper-card[data-wallpaper-id]").length===1);
      assert.match(await page.locator(".search-page .management-result-count").textContent(),/共 1 项/);
      assert.equal(await page.locator('.wallpaper-card[data-wallpaper-id="custom-1234-2"]').count(),0);
      assert.match(await page.locator("#notice").textContent(),/已从我的壁纸移除/);
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.wallpaperId),"custom-1234-3",
        "focus moves to the result now occupying the removed card's position");
      assert.deepEqual(errors,[]);
      await page.close();
    }

    // 3. A virtualized search grid recomputes after a late removal reply and
    //    keeps its scroll position and keyboard focus.
    {
      const {page,errors}=await open(items(80,"custom-2000-"));
      await searchFor(page,"Forest");
      await page.waitForSelector(".search-page");
      await page.waitForFunction(()=>document.querySelector(".search-page .management-result-count")?.textContent.includes("80"));
      await page.evaluate(()=>{const surface=document.querySelector(".search-results-content");surface.scrollTop=240;surface.dispatchEvent(new Event("scroll"));});
      await page.waitForTimeout(100);
      const before=await page.evaluate(()=>document.querySelector(".search-results-content").scrollTop);
      assert.ok(before>0,"search grid scrolled");
      const removedId=await page.evaluate(()=>{
        const surface=document.querySelector(".search-results-content").getBoundingClientRect();
        const card=[...document.querySelectorAll(".search-results-content .wallpaper-card[data-result-index]")]
          .find(node=>{const r=node.getBoundingClientRect();return r.top>=surface.top-1&&r.bottom<=surface.bottom+1;});
        if(!card)return null;const id=card.dataset.wallpaperId;card.focus({preventScroll:true});card.click();return id;
      });
      assert.ok(removedId,"clicked a visible result");
      await page.waitForSelector("[data-wallpaper-detail]");
      await page.locator('[data-wallpaper-action="remove"]').click();
      await page.locator('[data-action="back"]').click();
      await page.waitForSelector(".search-page");
      await page.evaluate(id=>window.testEmitWallpaper({error:"",library:window.testLibrary().filter(item=>item.id!==id)}),removedId);
      await page.waitForFunction(()=>document.querySelector(".search-page .management-result-count")?.textContent.includes("79"));
      const after=await page.evaluate(id=>({
        scrollTop:document.querySelector(".search-results-content").scrollTop,
        removed:!!document.querySelector(`.wallpaper-card[data-wallpaper-id="${id}"]`),
        first:document.querySelector('.search-results-content .wallpaper-card[data-result-index="0"]')?.dataset.wallpaperId,
        focused:document.activeElement?.matches?.(".wallpaper-card[data-wallpaper-id]")||false,
      }),removedId);
      assert.equal(after.removed,false);
      assert.equal(after.first,"custom-2000-1");
      assert.ok(after.scrollTop>0&&Math.abs(after.scrollTop-before)<=2,`scroll retained: ${before} -> ${after.scrollTop}`);
      assert.equal(after.focused,true,"focus moves to the next result");
      assert.deepEqual(errors,[]);
      await page.close();
    }

    // 4. The first application settings visit keeps the wallpaper list scroll.
    {
      const {page,errors}=await open(items(36));
      await page.locator('.lume-tabs [data-view="wallpaperLocal"]').click();
      await page.waitForSelector("[data-wallpaper-library]");
      await page.waitForFunction(()=>document.querySelectorAll(".wallpaper-grid .wallpaper-card[data-wallpaper-id]").length>0);
      const before=await page.evaluate(()=>{const grid=document.querySelector(".wallpaper-grid");grid.scrollTop=540;return grid.scrollTop;});
      assert.equal(before,540,"wallpaper grid can scroll");
      await page.locator("[data-titlebar-settings]").click();
      await page.waitForSelector("[data-settings-back]");
      await page.locator("[data-settings-back]").click();
      await page.waitForSelector("[data-wallpaper-library]");
      assert.equal(await page.evaluate(()=>document.querySelector(".wallpaper-grid").scrollTop),540,"first visit returns to the same position");
      await page.locator("[data-titlebar-settings]").click();
      await page.waitForSelector("[data-settings-back]");
      await page.locator("[data-settings-back]").click();
      await page.waitForSelector("[data-wallpaper-library]");
      assert.equal(await page.evaluate(()=>document.querySelector(".wallpaper-grid").scrollTop),540,"second visit also restores");
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
});
