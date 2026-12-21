import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness} from './component-settings-browser.mjs';

test('data folder cancellation, pending migration, errors and applied path in the real settings page',
  {skip:process.env.LUME_UI_BROWSER_TESTS!=='1',timeout:45000}, async()=>{
    const harness=await createBrowserHarness(fileURLToPath(new URL('../../../build-artifacts/frontend-audit/settings/directory/',import.meta.url)));
    try {
      const page=await harness.browser.newPage({viewport:{width:800,height:640},reducedMotion:'reduce'});
      page.setDefaultTimeout(5000);
      const current='D:\\Lume\\Data',target='E:\\'+'个人文件\\'.repeat(60)+'Lume $& 数据';
      await page.addInitScript(dataDirectory=>{
        const listeners=new Set(),commands=[];
        let state={version:1,type:'app-settings-state',revision:1,language:'zh-CN',autostart:false,busy:false,error:'',
          dataDirectory,wallpaperDirectory:'D:\\Lume\\Wallpapers',
          performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',
            powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,
            displayPausePolicy:'per-display',algorithm:'grid'}};
        const send=data=>listeners.forEach(listener=>listener({data}));
        window.folders={commands,reply(fields){state={...state,...fields,revision:state.revision+1};send(state);}};
        Object.defineProperty(navigator,'clipboard',{value:{async writeText(value){
          if(window.folders.denyCopy)throw Error('denied');
          window.folders.copied=value;
        }}});
        window.chrome={webview:{
          addEventListener(type,fn){if(type==='message')listeners.add(fn);},
          removeEventListener(type,fn){if(type==='message')listeners.delete(fn);},
          postMessage(command){
            if(command==='v1|ready')queueMicrotask(()=>{
              send(state);send({version:1,type:'navigate',page:'applicationSettings',section:'general'});
            });
            if(command?.scope==='app-settings'){
              if(command.action.startsWith('choose'))commands.push(command.action);
              queueMicrotask(()=>send(state)); // Cancel returns the same revision.
            }
          },
        }};
      },current);
      await page.goto(harness.origin);
      const data=page.locator('[data-settings-action="chooseDataDirectory"]');
      const wallpaper=page.locator('[data-settings-action="chooseWallpaperDirectory"]');
      const path=page.locator('[data-settings-path="data"]'),notice=page.locator('[data-directory-notice]');
      const error=page.locator('[data-directory-error]');
      const reply=fields=>page.evaluate(fields=>folders.reply(fields),fields);
      const downloads=page.locator('[data-settings-text="wallpaperFolderDescription"]');
      await notice.waitFor({state:'attached'});
      assert.match(await notice.textContent(),/设置、待办/);
      assert.equal(await notice.isVisible(),false,'the default folder description stays quiet until a change is pending');
      assert.match(await downloads.textContent(),/下次启动.*新导入.*已有壁纸不会移动/);
      await data.click();await wallpaper.click();await data.click();
      assert.deepEqual(await page.evaluate(()=>folders.commands),['chooseDataDirectory','chooseWallpaperDirectory','chooseDataDirectory']);
      await data.evaluate(el=>el.scrollIntoView({block:'end'}));
      await reply({pendingDataDirectory:target});
      assert.equal(await path.textContent(),current);
      assert.ok((await notice.textContent()).includes(target));
      assert.equal(await notice.locator('[data-directory-target]').textContent(),target,'pending target is visually distinct from the live path');
      assert.match(await notice.textContent(),/完全退出 Silkdesk 再启动/);
      assert.equal(await page.locator('[data-settings-text="dataFolderCancel"]').isVisible(),true);
      assert.equal(await notice.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
      assert.equal(await notice.evaluate(el=>el.getBoundingClientRect().bottom<=
        el.closest('[data-settings-panel]').getBoundingClientRect().bottom+1),true,'new path must be in view');
      await reply({dataDirectoryError:'data-directory-conflict'});
      assert.match(await error.textContent(),/空文件夹/);
      assert.ok((await notice.textContent()).includes(target));
      await reply({language:'zh-TW',dataDirectoryError:'data-directory-unwritable'});
      await page.waitForFunction(()=>document.documentElement.lang==='zh-TW');
      assert.match(await error.textContent(),/無法寫入/);
      assert.ok((await notice.textContent()).includes(target),'localization must leave the path intact');
      await reply({language:'en',pendingDataDirectory:'',dataDirectoryError:'data-move'});
      assert.match(await error.textContent(),/original folder/);
      assert.equal(await page.locator('[data-settings-text="dataFolderCancel"]').isVisible(),false);
      await reply({dataDirectoryError:'data-directory-unavailable'});
      assert.match(await error.textContent(),/fallback folder.*original drive.*fully quit and restart Silkdesk/);
      assert.match(await downloads.textContent(),/restart Silkdesk.*new imports.*Existing wallpapers/);
      await reply({language:'zh-CN'});
      assert.match(await error.textContent(),/本次使用备用目录.*磁盘.*完全退出 Silkdesk 后再启动/);
      await reply({dataDirectory:'D:\\Lume',dataDirectoryError:''});
      assert.equal(await path.textContent(),'D:\\Lume');
      assert.equal(await path.locator('span').count(),2,'short path keeps only prefix and leaf, with no phantom middle slot');
      const shortWidth=await path.locator('.path-leaf').evaluate(node=>({client:node.clientWidth,scroll:node.scrollWidth,text:node.textContent}));
      assert.equal(shortWidth.text,'Lume');
      assert.ok(shortWidth.client>=shortWidth.scroll-1,`short path uses its full available width: ${JSON.stringify(shortWidth)}`);
      await reply({dataDirectory:target,dataDirectoryError:''});
      assert.equal(await path.textContent(),target);
      assert.equal(await path.getAttribute('title'),target);
      const parts=await path.locator('span').allTextContents();
      assert.equal(parts[0],'E:\\');assert.equal(parts[2],'\\Lume $& 数据');
      assert.equal(await path.locator('span').nth(1).evaluate(el=>el.scrollWidth>el.clientWidth),true);
      const copy=page.locator('[data-copy-path="data"]');
      await copy.click();assert.equal(await page.evaluate(()=>folders.copied),target);
      await page.locator('[data-copy-path="wallpaper"]').click();
      assert.equal(await page.evaluate(()=>folders.copied),'D:\\Lume\\Wallpapers');
      await page.evaluate(()=>{folders.denyCopy=true;});
      await copy.click();
      assert.match(await page.locator('[data-copy-status].error').textContent(),/Ctrl\+C/);
      assert.ok(await path.evaluate(node=>document.activeElement===node&&node.clientWidth>=node.scrollWidth-1));
      await path.blur();
      await page.screenshot({path:harness.output+'/directories.png'});
      assert.equal(await error.isVisible(),false);
      assert.equal(await page.locator('[data-setting="autostart"]').isEnabled(),true);
      await reply({busy:true});
      for(const control of [data,wallpaper])assert.equal(await control.getAttribute('aria-disabled'),'true');
    } finally {await harness.close();}
  });
