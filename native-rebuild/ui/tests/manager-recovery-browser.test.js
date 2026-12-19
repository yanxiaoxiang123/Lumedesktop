import test from 'node:test';
import assert from 'node:assert/strict';
import {withManager,sampleLibrary} from './manager-fixture.mjs';
import {wallpaperColumns} from '../search-grid.js';

const enabled=process.env.LUME_UI_BROWSER_TESTS==='1';
const libraryLink='.lume-tabs [data-view="wallpaperLocal"]';
const card='.wallpaper-card[data-wallpaper-id]';
const openLibrary=async page=>{
  await page.locator(libraryLink).click();
  await page.waitForSelector('[data-wallpaper-library]');
};
const count=(page,action)=>page.evaluate(action=>testCommands.filter(c=>c.scope==='wallpaper'&&c.action===action).length,action);
const query=async(page,text)=>{
  await page.keyboard.press('Control+k');
  await page.locator('.SearchInput').fill(text);
  await page.keyboard.press('Enter');
};
const finish=async page=>{assert.deepEqual(page.errors,[]);await page.close();};

test('grid width follows 180px minimum, 16px gaps and five-column limit',()=>{
  for(let n=2;n<=6;n++){
    const threshold=n*196-16;
    assert.deepEqual([-1,0,1].map(d=>wallpaperColumns(threshold+d)),[n-1,Math.min(n,5),Math.min(n,5)]);
  }
});

test('manager navigation and recovery with isolated host messages',{skip:!enabled,timeout:120000},async t=>{
  await withManager(async({open})=>{
    await t.test('modal locks shortcuts, checks before retry and keeps late results on their page',async()=>{
      const page=await open({width:680,height:560,reply:false});
      await page.clock.install();
      await openLibrary(page);
      await page.locator(card).nth(1).click();
      const remove=page.locator('[data-wallpaper-action=remove]');
      await remove.click();
      const cancel=page.locator('[data-wallpaper-remove-cancel]'),confirm=page.locator('[data-wallpaper-remove-confirm]');
      assert.equal(await cancel.evaluate(el=>el===document.activeElement),true);
      for(const key of ['Shift+Tab','Tab','Tab'])await page.keyboard.press(key);
      assert.equal(await confirm.evaluate(el=>el===document.activeElement),true);
      await page.keyboard.press('Control+k');
      await page.evaluate(()=>testEmit({version:1,type:'navigate',page:'applicationSettings'}));
      assert.ok(await page.locator('#app').evaluate(el=>el.inert));
      await page.keyboard.press('Escape');
      assert.ok(await remove.evaluate(el=>el===document.activeElement));
      assert.equal(await count(page,'remove'),0);
      await remove.click();await confirm.evaluate(el=>{el.click();el.click();});
      await page.keyboard.press('Enter');
      await page.evaluate(()=>testEmitWallpaper({}));
      await page.clock.fastForward(6100);
      assert.match(await page.locator('.wallpaper-detail-notice').innerText(),/正在确认移除结果/);
      assert.equal(await count(page,'snapshot'),1);
      assert.ok(await remove.isDisabled());
      // Completely lost check response. Manual recheck must send another read.
      await page.clock.fastForward(6100);
      await page.locator('[data-wallpaper-action=checkRemoval]').click();
      assert.equal(await count(page,'snapshot'),2);
      assert.equal(await count(page,'remove'),1);
      await page.evaluate(()=>testEmitWallpaper({status:'busy',library:testLibrary()}));
      assert.ok(await remove.isDisabled());
      await page.evaluate(()=>testEmitWallpaper({status:'idle'}));
      assert.ok(await remove.isDisabled());
      await page.evaluate(()=>testEmitWallpaper({library:testLibrary()}));
      assert.ok(await remove.isEnabled());
      await remove.click();await confirm.click();
      assert.equal(await count(page,'remove'),2);
      await page.locator('.lume-tabs [data-view=widgets]').click();
      await page.evaluate(()=>testEmitWallpaper({library:testLibrary().filter((_,i)=>i!==1)}));
      assert.ok(await page.locator('.widget-catalog').isVisible());
      await finish(page);
    });
    await t.test('search waits for the library, keeps the latest query, retries once and ignores old revisions',async()=>{
      const page=await open({library:null,reply:false});
      await page.clock.install();
      await query(page,'时间');
      await page.waitForSelector('.search-module-group');
      assert.match(await page.locator('.library-feedback').textContent(),/正在搜索/);
      assert.equal(await page.locator('.search-page .management-result-count').textContent(),'');
      await query(page,'Forest');await page.clock.fastForward(12500);
      assert.match(await page.locator('.library-feedback').innerText(),/暂时无法读取/);
      assert.equal(await count(page,'snapshot'),1);
      await page.locator('[data-wallpaper-action=reload]').click();
      assert.equal(await count(page,'snapshot'),2);
      await page.evaluate(library=>testEmitWallpaper({library,revision:5,libraryRevision:3}),sampleLibrary(3));
      assert.equal(await page.locator(card).count(),2);
      await page.evaluate(()=>{
        testEmit({...testState,revision:2,library:[]});
        const {library,...meta}=testState;
        for(let n=0;n<4;n++)testEmit({...meta,revision:7+n,libraryRevision:6+n,libraryDelta:{fromRevision:5+n,toRevision:6+n,upsert:[],remove:[]}});
      });
      assert.equal(await count(page,'snapshot'),3);
      await page.clock.fastForward(12500);
      assert.equal(await page.locator(card).count(),2);
      assert.match(await page.locator('.library-feedback').innerText(),/可能未更新/);
      await page.locator('.SearchResultsHead [data-action=back]').click();
      await page.evaluate(()=>testEmitWallpaper({revision:12,libraryRevision:10,library:[]}));
      assert.equal(await page.locator('.search-page').count(),0);
      await finish(page);
    });
    await t.test('page script and style failures can retry and stale errors stay local',async()=>{
      for(const asset of ['wallpaper-pages.js','atelier-library.css','application-settings.js']){
        const page=await open();
        const link=asset.includes('application')?'[data-titlebar-settings]':libraryLink;
        await page.route('**/'+asset,route=>route.abort(),{times:1});
        await page.locator(link).click();await page.waitForSelector('[data-route-action=retry]');
        await page.locator('[data-route-action=retry]').click();
        await page.waitForSelector(asset.includes('application')?'[data-settings-back]':card);
        await finish(page);
      }
      const page=await open();
      let fail;
      const paused=new Promise(resolve=>{fail=resolve;});
      await page.route('**/atelier-library.css',async route=>{await paused;await route.abort();});
      await page.locator(libraryLink).click();await page.locator('.lume-tabs [data-view=widgets]').click();
      fail();await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('.page-load-error,#notice:not([hidden])').count(),0);
      await finish(page);
    });
    await t.test('keyboard movement, column changes, end of list and removal on the last page',async()=>{
      const page=await open({library:sampleLibrary(500)});
      await query(page,'Forest');await page.waitForSelector('[data-result-index="0"]');
      await page.locator(card).first().focus();await page.keyboard.press('End');
      await page.setViewportSize({width:680,height:560});
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('.wallpaper-grid')).gridTemplateColumns.split(' ').length===3);
      const index=()=>page.evaluate(()=>Number(document.activeElement.dataset.resultIndex));
      assert.equal(await index(),333);
      await page.keyboard.press('ArrowUp');assert.equal(await index(),330);
      assert.ok(await page.evaluate(()=>{
        const surface=document.querySelector('.search-results-content').getBoundingClientRect();
        const box=document.activeElement.getBoundingClientRect();return box.top>=surface.top-1&&box.bottom<=surface.bottom+1;
      }));
      await page.keyboard.press('Enter');await page.waitForSelector('[data-wallpaper-detail]');await page.keyboard.press('Escape');
      assert.equal(await index(),330);
      await page.evaluate(library=>testEmitWallpaper({library}),sampleLibrary(37));
      await openLibrary(page);
      await page.locator('.wallpaper-page-compact').click();
      const jump=page.locator('#wallpaper-page-jump');await jump.fill('2');await jump.press('Enter');
      await page.locator(card).click();await page.locator('[data-wallpaper-action=remove]').click();
      await page.locator('[data-wallpaper-remove-confirm]').click();
      await page.evaluate(()=>testEmitWallpaper({library:testLibrary().slice(0,36)}));
      assert.equal(await page.locator('.wallpaper-page-compact').innerText(),'1 / 1');
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.wallpaperId),'custom-1234-36');
      await finish(page);
    });
    await t.test('short monitor transition and return to an interrupted settings visit',async()=>{
      const page=await open({width:768,height:432});
      let release;
      const held=new Promise(resolve=>{release=resolve;});
      await page.route('**/application-settings.js',async route=>{await held;await route.continue();});
      await page.locator('[data-titlebar-settings]').click();
      await query(page,'Forest');await page.waitForSelector('.search-page');
      release();await page.locator('.SearchResultsHead [data-action=back]').click();
      await page.waitForSelector('[data-settings-panel=general]');
      const sizes=await page.evaluate(()=>{
        const panel=document.querySelector('[data-settings-panel=general]').getBoundingClientRect();
        return [...document.querySelectorAll('[data-interface-scale-control] :is(input,.setting-range-scale)')]
          .map(node=>node.getBoundingClientRect()).filter(box=>box.width)
          .map(box=>[box.top-panel.top,panel.bottom-box.bottom]);
      });
      assert.ok(sizes.length>=3&&sizes.every(([top,bottom])=>top>=-1&&bottom>=-1),JSON.stringify(sizes));
      await finish(page);
    });
    await t.test('gallery and search share track thresholds, captions and single-row keyboard steps',async()=>{
      const page=await open({width:1536,height:864,library:sampleLibrary(150)});
      await openLibrary(page);
      for(const view of ['library','search']){
        if(view==='search'){await query(page,'Forest');await page.waitForSelector('.search-page .wallpaper-grid');}
        for(const n of [2,3,4,5])for(const offset of [-1,0,1]){
          const width=n*196-16+offset;
          const measured=await page.locator('.wallpaper-grid').evaluate(async(grid,width)=>{
            grid.style.width=width+'px';grid.style.overflow='visible';
            await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            const cards=[...grid.querySelectorAll('.wallpaper-card')];
            return {columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
              equal:cards.every(node=>Math.abs(node.offsetHeight-cards[0].offsetHeight)<=1),
              separate:cards.every(node=>{
                const title=node.querySelector('.CardTitle');if(!title)return true;
                const r=title.getBoundingClientRect(),meta=node.querySelector('.CardMeta').getBoundingClientRect();
                return r.height<=18.1&&meta.top>=r.bottom+1&&node.title===title.textContent;
              })};
          },width);
          assert.deepEqual(measured,{columns:wallpaperColumns(width),equal:true,separate:true},`${view} ${width}`);
        }
        await page.locator('.wallpaper-grid').evaluate(grid=>{grid.style.removeProperty('width');grid.style.removeProperty('overflow');});
      }
      await finish(page);
    });
    await t.test('empty and filtered lists, single row and many displays in a short window',async()=>{
      const page=await open({width:680,height:560,library:[]});await openLibrary(page);
      assert.equal(await page.locator('.wallpaper-import-card').count(),1);
      await page.locator('.wallpaper-select-trigger').click();await page.locator('[data-wallpaper-option][data-value=video]').click();
      assert.equal(await page.locator('.wallpaper-import-card').count(),0);
      await page.locator('[data-wallpaper-action=clearFilter]').click();
      for(const size of [1,2,3,4]){
        await page.evaluate(library=>testEmitWallpaper({library}),sampleLibrary(size));
        assert.equal(await page.locator(card).count(),size);
        assert.equal(await page.locator('.wallpaper-grid').evaluate(g=>new Set([...g.querySelectorAll('.wallpaper-card')].map(c=>c.offsetTop)).size),Math.ceil((size+1)/3));
      }
      await page.evaluate(()=>testEmitWallpaper({displays:Array.from({length:20},(_,i)=>({...testState.displays[0],id:String(i+1),primary:!i,
        state:i?'stopped':'playing',wallpaperId:i?'':testLibrary()[0].id}))}));
      await page.locator(card).first().click();await page.locator('.wallpaper-apply').click();
      const menu=page.locator('#wallpaper-target-menu');
      assert.match(await menu.innerText(),/已应用/);
      assert.ok(await menu.evaluate(el=>{
        const box=el.getBoundingClientRect(),bar=el.closest('.wallpaper-detail-bar').getBoundingClientRect();
        const button=document.querySelector('.wallpaper-apply').getBoundingClientRect();
        return el.scrollHeight>el.clientHeight&&box.top>=44&&Math.abs(box.bottom-bar.top+8)<1&&
          Math.abs(box.right-button.right)<=1&&Math.abs(button.left-bar.left-16)<1;
      }));
      await page.keyboard.press('End');await page.keyboard.press('Escape');
      assert.ok(await page.locator('.wallpaper-apply').evaluate(el=>el===document.activeElement));
      await finish(page);
    });
    await t.test('mixed file drop reports only confirmed titles and the first error',async()=>{
      const page=await open({library:[]});await openLibrary(page);
      await page.evaluate(()=>{
        chrome.webview.postMessageWithAdditionalObjects=(command,files)=>testCommands.push({command,count:files.length});
        const dataTransfer=new DataTransfer();
        for(const name of ['Forest.jpg','Forest.jpg','bad.exe'])dataTransfer.items.add(new File(['a'],name));
        document.querySelector('.wallpaper-grid').dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
      });
      assert.equal(await page.evaluate(()=>testCommands.at(-1).count),3);
      await page.evaluate(library=>testEmitWallpaper({library,error:'WALLPAPER_IMPORT_FORMAT'}),sampleLibrary(1));
      const text=await page.locator('.wallpaper-inline-notice').textContent();
      for(const part of ['Forest Autumn','同名','bad.exe','首个错误'])assert.ok(text.includes(part),text);
      await finish(page);
    });
  });
});
