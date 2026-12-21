// 实际 index.html + 全量 CSS + app.js 的 Edge 验证；只替换 native bridge，不写真实设置。
// node tests/application-settings-browser.mjs <playwright目录> <build-artifacts输出目录>
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {DIAGNOSTICS_ENABLED} from '../diagnostics.js';
import {desktopVersion} from '../management.js';

const {chromium}=createRequire(import.meta.url)(path.resolve(process.argv[2]));
const ui=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.resolve(process.argv[3]);
const artifacts=path.resolve(ui,'../../build-artifacts');
assert.ok(output.startsWith(artifacts+path.sep),'测试产物仅写项目 build-artifacts');
fs.mkdirSync(output,{recursive:true});
function installNativeFixture(initialSettings={}) {
  const listeners=new Set(),commands=[];
  const settingsOverrides=initialSettings;
  let settings={version:1,type:'app-settings-state',revision:1,language:'zh-CN',uiTheme:'dark-violet',performanceSettings:{fullscreenBehavior:'pause',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},autostart:false,
    busy:false,error:'',...settingsOverrides};
  let island={version:1,type:'dynamicIsland-state',enabled:false,running:false,locked:true,
    expanded:false,focusing:false,finished:false,remaining:0,hideFullscreen:true,topmost:false,hover:false,autoHide:true,
    size:'standard',material:'none',shape:'capsule',leftWidget:0,rightWidget:0,loadStatus:'loaded',error:'',result:'snapshot',saved:false};
  const wallpaper={version:1,type:'wallpaper-state',revision:1,status:'idle',error:'',loadStatus:'fresh',
    playerAvailable:true,library:[],displays:[],pauseFullscreen:false};
  const receive=message=>listeners.forEach(listener=>listener({data:message}));
  let diagnostic={version:1,type:'diagnostics-state',schemaVersion:1,revision:1,
    available:true,storage:'ready',events:[],health:{},mismatches:[]};
  window.harness={commands,receive,navigate:section=>receive({version:1,type:'navigate',page:'applicationSettings',section}),
    diagnostics(fields={}) {diagnostic={...diagnostic,...fields,revision:diagnostic.revision+1};receive(diagnostic);},
    duplicate(fields={}) {receive({...settings,...fields});},
    settingsSnapshot(fields={}) {settings={...settings,...fields,revision:settings.revision+1};receive(settings);}};
  window.chrome={webview:{
    addEventListener(type,listener) {if(type==='message')listeners.add(listener);},
    removeEventListener(type,listener) {if(type==='message')listeners.delete(listener);},
    postMessage(command) {
      commands.push(command);
      if(command?.scope==='app-settings'&&command.action==='previewInterfaceScale'&&window.harness.simulateScale)
        document.documentElement.style.zoom=String(command.value/75);
      if(command==='v1|ready')queueMicrotask(()=>{receive(settings);receive(wallpaper);receive(island);});
      if(typeof command==='string'&&command.startsWith('v1|dynamicIsland|')){
        const [, ,action,value]=command.split('|');
        if(['topmost','hideFullscreen','autoHide'].includes(action)){
          const previous=island[action];island={...island,[action]:value==='true',saved:true,result:'applied',error:''};
          if(window.harness.rejectIslandSave){island={...island,[action]:previous,saved:false,error:'save'};window.harness.rejectIslandSave=false;}
          queueMicrotask(()=>receive(island));
        }
      }
      if(command?.scope==='app-settings' && command.action==='snapshot')queueMicrotask(()=>{
        if(window.harness.nextRead) {
          window.harness.settingsSnapshot(window.harness.nextRead);window.harness.nextRead=null;
        } else receive(settings);
      });
      if(command?.scope==='diagnostics') {
        if(command.action==='clear')diagnostic={...diagnostic,revision:diagnostic.revision+1,events:[],health:{},mismatches:[]};
        queueMicrotask(()=>receive(diagnostic));
      }
    },
  }};
}
async function testRecoveryAndReports(browser,origin,errors) {
  const page=await browser.newPage({viewport:{width:680,height:560},reducedMotion:'reduce'});
  page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(installNativeFixture);
  await page.goto(origin);await page.waitForFunction(()=>harness.commands.includes('v1|ready'));
  // Tray-style first entry, without clicking the sidebar.
  await page.evaluate(()=>harness.navigate('performance'));
  const section=key=>page.locator(`button[data-settings-section="${key}"]`);
  const back=page.locator('[data-settings-back]'),message=page.locator('[data-settings-message]');
  const field=page.locator('.application-settings__field:has([data-performance-setting="fullscreenBehavior"])');
  const trigger=field.locator('[data-settings-choice-trigger]');
  const actions=()=>page.evaluate(()=>harness.commands.filter(c=>c?.scope==='app-settings').map(c=>c.action));
  const performance=page.locator('[data-settings-panel="performance"]');
  await performance.waitFor();await page.evaluate(()=>document.fonts.ready);
  const lower=performance.locator('[data-settings-choice-trigger]').nth(3);
  await lower.click();
  const popup=page.locator('[data-settings-choice-popup]');
  const gap=async()=>{
    const menu=await popup.boundingBox(),anchor=await lower.boundingBox();
    assert.ok(menu&&anchor&&menu.y>=0&&menu.y+menu.height<=560);
    return anchor.y-menu.y-menu.height;
  };
  assert.ok(Math.abs(await gap()-6)<1,'a menu close to the bottom opens above');
  await performance.evaluate(node=>{node.scrollTop+=30;return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  assert.ok(Math.abs(await gap()-6)<1,'the menu follows a moving trigger');
  await page.keyboard.press('Escape');await performance.evaluate(node=>{node.scrollTop=0;});
  await trigger.click();
  const top=await trigger.boundingBox();
  assert.ok(Math.abs((await popup.boundingBox()).y-top.y-top.height-6)<1,'the top menu opens below');
  await page.locator('[data-settings-choice-option="ignore"]').click();
  assert.match(await field.locator('[data-settings-message]').textContent(),/正在保存/);
  await page.evaluate(()=>{
    harness.settingsSnapshot({busy:true});
    harness.duplicate({busy:false,error:'preferences-save'});
    harness.duplicate({revision:1,busy:false});
  });
  assert.match(await trigger.textContent(),/继续播放/);
  assert.equal(await trigger.getAttribute('aria-disabled'),'true');
  await back.click();await back.waitFor({state:'detached'});
  await page.locator('[data-titlebar-settings]').click();await section('performance').click();
  assert.match(await field.locator('[data-settings-message]').textContent(),/正在保存/);
  await page.waitForFunction(()=>document.querySelector('[data-settings-message]').textContent.includes('正在确认'),null,{timeout:7000});
  assert.deepEqual(await actions(),['performanceSettings','snapshot']);
  const retry=page.locator('[data-settings-recheck]');await retry.waitFor({state:'visible'});
  assert.match(await message.textContent(),/暂时无法确认是否保存/);
  await page.screenshot({path:path.join(output,'unconfirmed.png')});
  await page.evaluate(()=>{
    harness.nextRead={busy:false,performanceSettings:harness.commands.find(c=>c?.action==='performanceSettings').value};
    const button=document.querySelector('[data-settings-recheck]');button.click();button.click();
  });
  await message.waitFor({state:'hidden'});
  assert.deepEqual(await actions(),['performanceSettings','snapshot','snapshot']);
  assert.equal(await trigger.getAttribute('aria-disabled'),'false');assert.match(await trigger.textContent(),/继续播放/);
  await trigger.click();await page.locator('[data-settings-choice-option="pause"]').click();
  await page.evaluate(()=>harness.duplicate({error:'preferences-save'}));
  assert.match(await trigger.textContent(),/暂停壁纸/,'a duplicate from the previous write cannot settle this one');
  await page.evaluate(()=>harness.settingsSnapshot({error:'preferences-save'}));
  assert.match(await field.locator('[data-settings-message]').textContent(),/保存失败/);
  assert.match(await trigger.textContent(),/继续播放/);
  await section('general').click();const start=page.locator('[data-setting="autostart"]');
  await start.click();await back.click();await back.waitFor({state:'detached'});
  await page.evaluate(()=>harness.settingsSnapshot({autostart:true,error:''}));
  assert.equal(await back.count(),0,'a delayed acknowledgement must not reopen settings');
  await page.locator('[data-titlebar-settings]').click();await start.waitFor();
  assert.equal(await start.isChecked(),true);assert.equal(await start.isEnabled(),true);
  assert.deepEqual(await actions(),['performanceSettings','snapshot','snapshot','performanceSettings','autostart']);
  // No busy or final acknowledgement: the one automatic read is sufficient
  // when it returns a newer confirmed snapshot, even while the page is away.
  await page.evaluate(()=>{harness.nextRead={autostart:false};});
  await start.click();await back.click();await back.waitFor({state:'detached'});
  await page.waitForFunction(()=>harness.commands.filter(c=>c?.action==='snapshot'&&c.scope==='app-settings').length===3,null,{timeout:7500});
  await page.locator('[data-titlebar-settings]').click();await start.waitFor();
  assert.equal(await start.isChecked(),false);assert.equal(await start.isEnabled(),true);
  assert.deepEqual((await actions()).slice(5),['autostart','snapshot']);
  await section('support').click();
  const report=(action,status,fields={})=>page.evaluate(({action,status,fields})=>harness.receive({
    version:1,type:'diagnostic-report-state',action,status,...fields,
  }),{action,status,fields});
  const support=action=>page.locator(`[data-support-action="${action}"]`);
  const status=page.locator('[data-support-status]');
  await report('self-check','failed',{error:'check-failed'});
  assert.match(await page.locator('[data-support-checks]').textContent(),/自检失败.*check-failed/);
  await report('self-check','done',{checks:[{id:'log',title:'日志目录',status:'problem',detail:'目录只读',fix:'检查权限'}]});
  assert.deepEqual(await page.locator('[data-check-status] > *').allTextContents(),['日志目录','异常','目录只读\n建议：检查权限']);
  await support('create').click();await support('create').press('Enter');
  await report('create','working');assert.match(await status.textContent(),/正在生成/);
  await report('create','done',{file:'test-$&.zip'});assert.match(await status.textContent(),/test-\$&\.zip/);
  await page.screenshot({path:path.join(output,'report.png')});
  await support('copy').click();await report('copy','failed',{error:'clipboard'});
  assert.match(await status.textContent(),/复制失败.*clipboard/);
  await support('copy').click();await report('copy','done');assert.match(await status.textContent(),/已复制/);
  await support('open-logs').click();
  assert.deepEqual(await page.evaluate(()=>harness.commands.filter(c=>c?.scope==='diagnostic-report')),
    ['self-check','create','copy','copy','open-logs'].map(action=>({version:1,scope:'diagnostic-report',action,note:''})));
  await section('about').click();
  const agreement=page.locator('[data-settings-legal]'),close=page.locator('[data-agreement-back]');
  await agreement.click();await close.waitFor();
  const article=page.locator('[data-settings-legal-text]'),panel=page.locator('[data-settings-panel="about"]');
  assert.ok(await article.locator('p').count()>5);
  assert.deepEqual(await article.evaluate(el=>{const s=getComputedStyle(el);return [s.fontSize,s.lineHeight,s.userSelect];}),['14px','22px','text']);
  await panel.evaluate(node=>{node.scrollTop=360;});await close.click();
  assert.ok(await agreement.evaluate(node=>document.activeElement===node));
  await agreement.click();await close.waitFor();assert.equal(await panel.evaluate(node=>node.scrollTop),360);
  await page.keyboard.press('Escape');assert.ok(await agreement.isVisible());
  await agreement.click();await close.waitFor();await back.click();assert.ok(await agreement.isVisible());
  await page.setViewportSize({width:420,height:560});
  await page.evaluate(()=>harness.settingsSnapshot({language:'en'}));
  await page.waitForFunction(()=>{
    const nav=document.querySelector('.application-settings__nav nav');
    const active=nav.querySelector('[aria-current="page"]').getBoundingClientRect();
    const track=nav.getBoundingClientRect();
    return nav.scrollLeft>0&&active.left>=track.left-1&&active.right<=track.right+1;
  });
  await page.evaluate(()=>harness.navigate('general'));
  assert.equal(await page.locator('.application-settings__nav nav').evaluate(node=>node.scrollLeft),0);
  await page.evaluate(()=>harness.navigate('about'));
  await page.waitForFunction(()=>document.querySelector('.application-settings__nav nav').scrollLeft>0);
  await page.locator('.application-settings__nav nav').evaluate(node=>{node.scrollLeft=0;});
  await page.waitForTimeout(120);
  assert.equal(await page.locator('.application-settings__nav nav').evaluate(node=>node.scrollLeft),0,
    'manual category scrolling is not snapped back to the active tab');
  await page.setViewportSize({width:680,height:560});
  await back.click();await back.waitFor({state:'detached'});
  await page.close();
}
const server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(ui,'.'+(route==='/'?'/index.html':route));
  if(!file.startsWith(ui+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404).end();return;}
  res.setHeader('Content-Type',({'.css':'text/css','.js':'text/javascript','.html':'text/html;charset=utf-8','.svg':'image/svg+xml','.png':'image/png',
    '.webp':'image/webp','.ttf':'font/ttf','.otf':'font/otf','.woff2':'font/woff2'})[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
const results=[],errors=[],remoteRequests=[];
try {
  browser=await chromium.launch({headless:true,channel:process.env.LUME_BROWSER_EXECUTABLE?undefined:'msedge',
    executablePath:process.env.LUME_BROWSER_EXECUTABLE,
    args:['--disable-breakpad','--disable-crash-reporter','--disable-background-networking','--disable-component-update','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const sizes=[{width:680,height:560},{width:800,height:600},{width:960,height:540},{width:1024,height:680},{width:1280,height:720},{width:1536,height:864}];
  const selected=process.env.LUME_UI_TEST_VIEWPORT;
  const viewports=selected?sizes.filter(v=>String(v.width)===selected):sizes;
  assert.ok(viewports.length,'choose a supported settings test width');
  const selectedViewport=selected?viewports[0]:null;
  for(const viewport of viewports)for(const language of viewport.width===680?['zh-CN','en']:viewport.width===800?['zh-CN','zh-TW']:['zh-CN']) {
    // Exercise settings state deterministically; shared transitions have their own real-browser suite.
    const page=await browser.newPage({viewport,reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:')&&!request.url().startsWith('data:'))remoteRequests.push(request.url());});
    await page.addInitScript(installNativeFixture,{language,dataDirectory:'C:/Long Directory/Example/Desktop/My path',wallpaperDirectory:'D:/Wallpapers'});
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(()=>harness.commands.includes('v1|ready'));
    assert.equal(await page.locator('.lume-titlebar__login, [data-lume-account-menu], [data-account-host]').count(),0,
      '登录入口与账号面板已移除');
    assert.deepEqual(await page.locator('link[rel="stylesheet"]').evaluateAll(links=>links.map(link=>link.getAttribute('href')??link.dataset.url)),
      ['assets/fonts/anthropic/fonts.css','reference.css','titlebar.css','app.css','clock.css','calendar.css','settings-frame.css','dynamic-island.css',
        'island-notifications.css','island-tools.css','todo-board.css','lume-icons.css','application-settings.css','interaction-motion.css','settings-choice.css','manager-settings.css','manager-library.css','manager-widgets.css','design-system.css','atelier.css','atelier-components.css','atelier-settings.css','atelier-library.css']);
    await page.locator('[data-titlebar-settings]').click();
    await page.locator('button[data-settings-section="general"]').waitFor();
    await page.waitForFunction(language=>document.querySelector('.application-settings').lang===language,language);
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.evaluate(()=>harness.commands.filter(c=>c?.scope==='app-settings'&&c.action==='snapshot').length),0,
      'native startup batch is reused; entering settings does not request another snapshot');
    assert.equal(await page.locator('[data-setting="updateReminders"]').count(),0);
    await page.evaluate(()=>harness.settingsSnapshot({gamePrograms:['C:/Games/Example.exe']}));
    assert.equal(await page.locator('[data-game-settings]').count(),0);
    await page.locator('button[data-settings-section="performance"]').click();
    assert.equal(await page.locator('[data-performance-setting="fullscreenBehavior"]').locator('xpath=..')
      .locator('[data-settings-choice-trigger]').isVisible(),true);
    await page.locator('button[data-settings-section="general"]').click();
    await page.evaluate(()=>harness.settingsSnapshot({gamePrograms:[]}));
    for(const section of ['general','performance',...(DIAGNOSTICS_ENABLED?['diagnostics']:[]),'support','about']) {
      await page.locator(`button[data-settings-section="${section}"]`).click();
      const geometry=await page.evaluate(section=>{
        const box=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
        const panel=document.querySelector(`[data-settings-panel="${section}"]`);
        return {nav:box('.application-settings__nav'),content:box('.application-settings__content'),
          contentStyle:(()=>{const style=getComputedStyle(document.querySelector('.application-settings__content'));
            return {borderTopWidth:style.borderTopWidth,backgroundColor:style.backgroundColor};})(),
          titlebar:box('.lume-titlebar__top'),banner:box('.banner-short'),
          panel:box(`[data-settings-panel="${section}"]`),horizontalOverflow:panel.scrollWidth>panel.clientWidth,
          tabs:[...document.querySelectorAll('.application-settings__nav button[data-settings-section]')].map(button=>{
            const r=button.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}),
          activeNav:(()=>{const node=document.querySelector('.application-settings__nav button.active');const style=getComputedStyle(node);
            const selected=node.hasAttribute('data-lume-motion-selected')
              ? node.closest('.application-settings__nav').querySelector('[data-lume-motion-indicator]') : node;
            return {text:node.textContent.trim(),background:getComputedStyle(selected).backgroundColor,color:style.color,
              current:node.getAttribute('aria-current'),section:node.dataset.settingsSection};})()};
      },section);
      assert.ok(Math.abs(geometry.nav.x-geometry.content.x)<1,'category bar and content share one left line');
      assert.ok(geometry.nav.width<=geometry.content.width,'the compact segmented control never exceeds the content column');
      assert.ok(geometry.nav.width>=280 && geometry.nav.width<=geometry.content.width,'categories form a compact segmented control');
      assert.equal(Math.round(geometry.nav.height),44,'categories form a single 44px segmented track');
      assert.ok(geometry.tabs.length>=4 && geometry.tabs.every(tab=>Math.abs(tab.y-geometry.tabs[0].y)<1 &&
        Math.abs(tab.height-geometry.tabs[0].height)<1),'settings categories are horizontal tabs');
      assert.ok(geometry.tabs.every((tab,index)=>index===0||tab.x>=geometry.tabs[index-1].x+geometry.tabs[index-1].width-1),
        'settings category tabs flow left to right');
      assert.equal(geometry.activeNav.section,section);
      assert.equal(geometry.activeNav.current,'page');
      assert.equal(geometry.activeNav.color,'rgb(0, 122, 255)');
      assert.equal(geometry.activeNav.background,'rgb(255, 255, 255)');
      assert.equal(geometry.titlebar.height,44,'the clean window strip keeps its height');
      assert.ok(geometry.banner.height>0 && geometry.banner.y>=geometry.titlebar.height);
      assert.ok(geometry.nav.y>=geometry.banner.y+geometry.banner.height);
      assert.ok(geometry.content.y>=geometry.nav.y+geometry.nav.height,'content column sits below the category bar');
      assert.deepEqual(geometry.contentStyle,{borderTopWidth:'0px',backgroundColor:'rgba(0, 0, 0, 0)'},
        'content column stays flat on the page canvas instead of nesting another card');
      assert.ok(geometry.panel.x>=geometry.content.x && geometry.panel.x+geometry.panel.width<=geometry.content.x+geometry.content.width+1,
        'settings panel stays inside the content column');
      assert.equal(geometry.horizontalOverflow,false,`${viewport.width}/${section} 横向溢出`);
      const back=await page.locator('[data-settings-back]').boundingBox();
      assert.equal(back.width,36);assert.equal(back.height,36);
      const title=await page.locator('.management-page-head h1').boundingBox();
      assert.ok(Math.abs(title.x-back.x-back.width-8)<1,'back and title are separated by 8px');
      assert.ok(Math.abs(back.x-geometry.content.x)<1,'back, nav and content align');
      assert.ok(geometry.content.width<=960);
      assert.equal(await page.locator('.application-settings h1').count(),1);
      const active=geometry.tabs.find((tab,index)=>['general','performance','support','about'][index]===section);
      assert.ok(active.x>=geometry.nav.x-1&&active.x+active.width<=geometry.nav.x+geometry.nav.width+1);
      assert.ok(back.y>=geometry.banner.y-2 && back.y+back.height<=geometry.banner.y+geometry.banner.height+2,
        'back control aligns with the page title');
      if(section==='general') {
        const surface=await page.locator(`[data-settings-panel="${section}"]`).evaluate(panel=>({
          descriptions:panel.querySelectorAll('.application-settings__description').length,
          cards:[...panel.querySelectorAll('.application-settings__field')].map(card=>{
            const box=card.getBoundingClientRect(),style=getComputedStyle(card);
            return {width:box.width,radius:parseFloat(style.borderRadius),background:style.backgroundImage,
              scale:card.hasAttribute('data-interface-scale-control')};
          }),
          groups:[...panel.querySelectorAll('.application-settings__fields')].map(group=>{
            const box=group.getBoundingClientRect(),style=getComputedStyle(group);
            return {width:box.width,radius:parseFloat(style.borderRadius),background:style.backgroundImage};
          }),
          sections:[...panel.querySelectorAll('.application-settings__section')].map(section=>{
            const heading=section.querySelector('h2'),card=section.querySelector('.application-settings__fields, .application-settings__field');
            const hb=heading.getBoundingClientRect(),cb=card.getBoundingClientRect(),style=getComputedStyle(heading);
            return {headingX:hb.x,headingBottom:hb.bottom,cardX:cb.x,cardTop:cb.top,cardRadius:parseFloat(getComputedStyle(card).borderRadius),
              fontSize:style.fontSize,fontWeight:style.fontWeight};
          }),
          width:panel.clientWidth-parseFloat(getComputedStyle(panel).paddingLeft)-parseFloat(getComputedStyle(panel).paddingRight),
          switches:[...panel.querySelectorAll('[role="switch"]')].map(control=>{
            const box=control.getBoundingClientRect();return {width:box.width,height:box.height};
          }),
        }));
        assert.ok(surface.descriptions>=2,'general keeps explanatory small text beside controls');
        assert.equal(surface.cards.length,5,'language, startup, scale, data and wallpaper locations');
        assert.equal(surface.groups.length,2);
        assert.equal(surface.sections.length,3,'preferences, interface scale and storage form three captioned sections');
        assert.equal(surface.switches.length,1);
        for(const card of surface.cards){
          assert.equal(card.radius,card.scale?16:0,'cards use the 16px catalog radius; grouped rows stay flush');
          assert.equal(card.background,'none');
        }
        for(const group of surface.groups){assert.ok(Math.abs(group.width-surface.width)<1);assert.equal(group.radius,16);assert.equal(group.background,'none');}
        for(const item of surface.sections){
          assert.ok(Math.abs(item.headingX-item.cardX)<1,'section captions share the card left line');
          assert.ok(item.headingBottom<=item.cardTop,'section caption sits above its card');
          assert.equal(item.cardRadius,16);
          assert.equal(item.fontSize,'14px');
          assert.equal(item.fontWeight,'600');
        }
        for(const control of surface.switches){assert.equal(control.height,24);assert.equal(control.width,44);}
        const rightEdges=await page.locator('[data-settings-panel="general"] :is([data-settings-choice-trigger],[role="switch"],[data-settings-action])').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().right));
        assert.equal(rightEdges.length,4);
        assert.ok(Math.max(...rightEdges)-Math.min(...rightEdges)<2,JSON.stringify(rightEdges));
        if(viewport.height<=600) {
          assert.equal(await page.locator('.scale-sample').isVisible(),false);
          const scale=await page.locator('.setting-range-scale').boundingBox();
          assert.ok(scale.y+scale.height<=viewport.height,'slider, current value and endpoints fit above the fold');
          geometry.scaleBottom=scale.y+scale.height;
        }
        geometry.surface=surface;
      }
      if(section==='performance') {
        const rows=await page.locator('[data-settings-panel="performance"] .application-settings__field').evaluateAll(rows=>rows.map(row=>{
          const r=row.getBoundingClientRect(),control=row.querySelector('[data-settings-choice-trigger], [role="switch"]').getBoundingClientRect(),label=row.querySelector('.application-settings__label').getBoundingClientRect();
          return {height:r.height,width:r.width,controlWidth:control.width,controlHeight:control.height,bottomGap:r.bottom-control.bottom,
            inside:r.top<=control.top&&r.bottom>=control.bottom&&r.left<=control.left&&r.right>=control.right,
            overlap:label.right>control.left&&label.bottom>control.top};
        }));
        assert.equal(rows.length,8);assert.ok(rows.every(row=>row.height>=64&&row.inside&&!row.overlap),JSON.stringify(rows));
        if(geometry.content.width<640)assert.ok(rows[0].height>=94&&rows[0].bottomGap>=12);
        else assert.ok(rows.every(row=>row.controlWidth<=340));
        geometry.rows=rows;
      }
      if(section==='support') {
        assert.equal(await page.locator('[data-support-note]').count(),0);
        const actions=await page.locator('[data-support-action]').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
        if(geometry.content.width<640)assert.ok(actions[0].bottom<actions[1].top&&actions[0].width>=geometry.content.width-2);
      }
      if(section==='about')assert.ok((await page.locator('.application-settings__brand').boundingBox()).width<=640);
      if(section==='diagnostics') {
        assert.equal(await page.locator('[data-diagnostic-field="summary"]').isVisible(),true);
        assert.match(await page.locator('[data-diagnostic-field="summary"]').getAttribute('placeholder'),/现象|context/i);
        await page.locator('[data-diagnostic-field="summary"]').fill('测试问题');
        assert.match(await page.locator('[data-diagnostic-events]').textContent(),/0|recorded|记录/);
        await page.waitForFunction(()=>document.querySelector('[data-diagnostic-native]').textContent.includes('正常记录中'));
        await page.evaluate(()=>harness.diagnostics({
          events:[{at:1700000000000,firstAt:1700000000000,repeatCount:1,module:'dock',kind:'effect-mismatch',
            error:'dock-layers-hidden',expected:'layers-visible',actual:'hidden'}],
          health:{dock:{enabled:true,running:true,layersVisible:false}},
          mismatches:[{component:'dock',expected:'layers-visible',actual:'hidden',confidence:'confirmed',reason:'dock-layers-hidden'}],
        }));
        assert.match(await page.locator('[data-diagnostic-evidence]').textContent(),/Dock.*layers-visible.*hidden/);
        assert.match(await page.locator('#notice').textContent(),/Dock/);
        await page.evaluate(()=>{document.querySelector('#notice').textContent='unchanged';harness.diagnostics();});
        assert.equal(await page.locator('#notice').textContent(),'unchanged','重复快照不得重复提示');
        await page.evaluate(()=>harness.diagnostics({mismatches:[],health:{dock:{enabled:true,running:true,layersVisible:true}}}));
        assert.equal(await page.locator('[data-diagnostic-mismatches]').textContent(),'','恢复后清除当前不一致，历史保留');
        page.once('dialog',dialog=>dialog.accept());
        await page.locator('[data-diagnostic-action="clear"]').click();
        await page.waitForFunction(()=>document.querySelector('[data-settings-message]').textContent.includes('已清除'));
        assert.match(await page.locator('[data-diagnostic-events]').textContent(),/0/);
        assert.equal(await page.locator('[data-diagnostic-field="summary"]').inputValue(),'');
      }
      results.push({viewport,language,section,...geometry});
      await page.screenshot({path:path.join(output,`${viewport.width}-${language}-${section}.png`)});
    }
    if(!DIAGNOSTICS_ENABLED) {
      assert.equal(await page.locator('button[data-settings-section="diagnostics"]').count(),0);
      await page.evaluate(()=>{harness.navigate('diagnostics');document.querySelector('#notice').textContent='unchanged';
        harness.diagnostics({events:[{at:1700000000000,module:'dock',kind:'error',error:'test-fault'}],
          mismatches:[{component:'dock',expected:'visible',actual:'hidden',confidence:'confirmed',reason:'test'}]});});
      assert.equal(await page.locator('[data-settings-panel="diagnostics"]').isVisible(),false);
      assert.equal(await page.locator('[data-settings-panel="general"]').isVisible(),true);
      assert.equal(await page.locator('#notice').textContent(),'unchanged','disabled diagnostics do not show notices');
      const recorded=await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('lume-diagnostic')));
      assert.deepEqual(recorded,[],'disabled diagnostics do not persist runtime data');
    }
    await page.evaluate(()=>{harness.navigate('performance');harness.navigate('autostart');});
    assert.equal(await page.locator('[data-settings-panel="general"] [data-setting="autostart"]').isVisible(),true);
    await page.evaluate(()=>{harness.navigate('general');harness.settingsSnapshot({language:'en'});});
    assert.equal(await page.locator('[data-titlebar-settings]').getAttribute('aria-label'),'App settings');
    await page.evaluate(()=>harness.receive({version:1,type:'window',fullscreen:true}));
    await page.mouse.move(viewport.width-20,viewport.height-20);
    await page.waitForFunction(()=>document.querySelector('[data-lume-shared-titlebar]').dataset.visible==='false');
    await page.keyboard.press('F6');
    assert.equal(await page.locator('[data-titlebar-settings]').evaluate(e=>document.activeElement===e),true);
    assert.equal(await page.locator('[data-lume-shared-titlebar]').getAttribute('data-visible'),'true');
    await page.evaluate(()=>harness.receive({version:1,type:'window',fullscreen:false}));
    await page.evaluate(()=>{
      harness.settingsSnapshot({language:'en'});
      harness.navigate('about');
    });
    assert.equal(await page.locator('[data-settings-panel="about"] [data-settings-action],[data-support-action="open-help"]').count(),0);
    assert.equal(await page.locator('.application-settings__version').textContent(),`Version ${desktopVersion}`);
    await page.close();
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(remoteRequests,[],'UI 不得直接访问 HTTP 账号服务');
  await testRecoveryAndReports(browser,`http://127.0.0.1:${server.address().port}/`,errors);
  const restored=await browser.newPage({viewport:selectedViewport||{width:960,height:540}});
  restored.on('pageerror',e=>errors.push(e.message));
  await restored.addInitScript(installNativeFixture,{language:'en',performanceSettings:{fullscreenBehavior:'ignore',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'},error:'performance-runtime'});
  await restored.goto(`http://127.0.0.1:${server.address().port}/`);
  await restored.waitForFunction(()=>document.documentElement.lang==='en');
  assert.equal(await restored.locator('[data-view="desktopBeauty"]').textContent(),'Desktop styles');
  await restored.locator('[data-titlebar-settings]').click();
  assert.equal(await restored.locator('[data-settings-heading]').textContent(),'General');
  await restored.locator('button[data-settings-section="performance"]').click();
  assert.equal(await restored.locator('[data-performance-setting="fullscreenBehavior"]').inputValue(),'ignore');
  assert.match(await restored.locator('[data-settings-message]').textContent(),/performance settings/i);
  await restored.screenshot({path:path.join(output,`${restored.viewportSize().width}-en-restored-error.png`)});
  await restored.close();
  const fixedTheme=await browser.newPage({viewport:selectedViewport||{width:1280,height:720},reducedMotion:'reduce',colorScheme:'light'});
  fixedTheme.on('pageerror',e=>errors.push(e.message));
  await fixedTheme.addInitScript(installNativeFixture,{language:'zh-TW',uiTheme:'light-blue'});
  let releaseEntry;
  const entryReady=new Promise(resolve=>{releaseEntry=resolve;});
  await fixedTheme.route('**/app.js',async route=>{await entryReady;await route.continue();});
  try {
    await fixedTheme.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'commit'});
    await fixedTheme.waitForFunction(()=>document.querySelector('#app')&&getComputedStyle(document.querySelector('#app')).backgroundColor==='rgb(245, 246, 250)');
    const firstPaint=await fixedTheme.evaluate(()=>({
      theme:document.documentElement.dataset.uiTheme,
      root:getComputedStyle(document.documentElement).backgroundColor,
      declaredScheme:document.querySelector('meta[name="color-scheme"]').content,
      scheme:getComputedStyle(document.documentElement).colorScheme,
      page:getComputedStyle(document.querySelector('#app')).backgroundColor,
    }));
    assert.deepEqual(firstPaint,{root:'rgba(0, 0, 0, 0)',theme:'light-blue',declaredScheme:'light',scheme:'light',page:'rgb(245, 246, 250)'});
  } finally {releaseEntry();}
  await fixedTheme.waitForFunction(()=>document.documentElement.lang==='zh-TW');
  await fixedTheme.locator('[data-titlebar-settings]').click();
  assert.equal(await fixedTheme.locator('[data-settings-heading]').textContent(),'通用');
  assert.equal(await fixedTheme.locator('[data-settings-text="language"]').textContent(),'語言');
  assert.equal(await fixedTheme.locator('[data-setting="uiTheme"], [data-settings-text="uiTheme"]').count(),0);
  await fixedTheme.evaluate(()=>harness.settingsSnapshot({uiTheme:'light-blue',performanceSettings:{fullscreenBehavior:'ignore',focusBehavior:'ignore',batteryBehavior:'ignore',powerSaverBehavior:'ignore',remoteDesktopBehavior:'pause',restartAfterLockScreen:false,displayPausePolicy:'per-display',algorithm:'grid'}}));
  await fixedTheme.locator('button[data-settings-section="performance"]').click();
  assert.equal(await fixedTheme.locator('[data-performance-setting="fullscreenBehavior"]').inputValue(),'ignore');
  assert.deepEqual(await fixedTheme.evaluate(()=>({
    theme:document.documentElement.dataset.uiTheme,
    scheme:getComputedStyle(document.documentElement).colorScheme,
    accent:getComputedStyle(document.documentElement).getPropertyValue('--beauty-accent').trim(),
    themeCommands:harness.commands.filter(command=>command?.action==='uiTheme').length,
  })),{theme:'light-blue',scheme:'light',accent:'#007aff',themeCommands:0});
  await fixedTheme.screenshot({path:path.join(output,`${fixedTheme.viewportSize().width}-zh-TW-console.png`)});
  await fixedTheme.close();
  const scalePage=await browser.newPage({viewport:selectedViewport||{width:1536,height:864}});
  scalePage.on('pageerror',e=>errors.push(e.message));
  await scalePage.addInitScript(installNativeFixture,{interfaceScale:75});
  await scalePage.goto(`http://127.0.0.1:${server.address().port}/`);
  await scalePage.locator('[data-titlebar-settings]').click();
  const slider=scalePage.locator('#application-interface-scale');
  const number=scalePage.locator('#application-interface-scale-number');
  await slider.waitFor({state:'visible'});
  await scalePage.waitForFunction(()=>document.querySelector('#application-interface-scale').getAttribute('aria-disabled')==='false');
  assert.deepEqual(await slider.evaluate(node=>[node.min,node.max,node.step,node.value]),['50','75','1','75']);
  assert.deepEqual(await scalePage.evaluate(()=>{
    const language=document.querySelector('[data-setting="language"]').closest('.application-settings__field');
    const startup=language.nextElementSibling;
    const scale=document.querySelector('[data-interface-scale-control]');
    return [startup.querySelector('[data-setting="autostart"]')!==null,
        startup.compareDocumentPosition(scale)&Node.DOCUMENT_POSITION_FOLLOWING];
    }),[true,4],'language, startup and scale are in order');
  await number.fill('49');await number.press('Enter');
  assert.equal(await number.inputValue(),'75','invalid numeric input restores the confirmed scale');
  await scalePage.evaluate(()=>{harness.simulateScale=true;harness.commands.length=0;});
  const track=await slider.boundingBox();
  const left=track.x+8,right=track.x+track.width-8,y=track.y+track.height/2;
  await scalePage.mouse.move(right,y);await scalePage.mouse.down();
  await scalePage.mouse.move(left+(right-left)*.56,y,{steps:8});
  await scalePage.waitForTimeout(80);
  assert.equal(await slider.inputValue(),'64','pointer mapping stays stable after the control itself shrinks');
  assert.equal(await scalePage.evaluate(()=>harness.commands.filter(c=>c?.action==='interfaceScale').length),0,
    'drag preview does not persist on every frame');
  await scalePage.mouse.move(left,y,{steps:10});await scalePage.mouse.up();
  await scalePage.waitForTimeout(80);
  const scaleCommands=await scalePage.evaluate(()=>harness.commands.filter(c=>c?.scope==='app-settings'));
  assert.deepEqual(scaleCommands.filter(c=>c.action==='interfaceScale').map(c=>c.value),[50],
    'one completed drag persists only its final value');
  assert.ok(scaleCommands.filter(c=>c.action==='previewInterfaceScale').length>1,'drag previews update the whole interface');
  await scalePage.evaluate(()=>harness.settingsSnapshot({interfaceScale:75,error:'preferences-save'}));
  assert.equal(await scalePage.evaluate(()=>document.documentElement.style.zoom),'1','failed save actively restores the preview zoom');
  assert.equal(await slider.inputValue(),'75','failed save restores the confirmed scale and thumb');
  await scalePage.evaluate(()=>{harness.settingsSnapshot({interfaceScale:75,error:''});document.activeElement?.blur();});
  await scalePage.evaluate(()=>{const field=document.querySelector('#application-interface-scale-number');field.value='60';
    field.dispatchEvent(new Event('input',{bubbles:true}));});
  await scalePage.waitForTimeout(35);
  assert.equal(await slider.inputValue(),'60','valid numeric input previews the shared interface scale');
  await number.press('Escape');
  assert.equal(await slider.inputValue(),'75','Escape restores the saved scale without a write');
  await scalePage.waitForTimeout(30);
  assert.equal(await scalePage.evaluate(()=>harness.commands.filter(c=>c?.action==='interfaceScale').length),1);
  await number.blur();
  for(const cancel of ['Escape','pointercancel','lostpointercapture']) {
    const track=await slider.boundingBox();
    await scalePage.mouse.move(track.x+track.width-8,track.y+track.height/2);await scalePage.mouse.down();
    await scalePage.mouse.move(track.x+8,track.y+track.height/2,{steps:4});
    await scalePage.waitForFunction(()=>document.documentElement.style.zoom!=='1');
    if(cancel==='Escape')await scalePage.keyboard.press('Escape');
    else await slider.evaluate((el,type)=>el.dispatchEvent(new PointerEvent(type,{pointerId:1,bubbles:true})),cancel);
    await scalePage.mouse.up();
    assert.equal(await slider.inputValue(),'75',cancel);
    assert.equal(await scalePage.evaluate(()=>document.documentElement.style.zoom),'1',cancel);
    assert.equal(await scalePage.evaluate(()=>harness.commands.filter(c=>c?.action==='interfaceScale').length),1,cancel);
  }
  await scalePage.screenshot({path:path.join(output,'interface-scale-general-75.png')});
  await scalePage.close();
  for(const width of selectedViewport?[selectedViewport.width]:[1536,680]){
    const islandPage=await browser.newPage({viewport:selectedViewport||{width,height:864}});
    islandPage.on('pageerror',e=>errors.push(e.message));
    await islandPage.addInitScript(installNativeFixture);
    await islandPage.goto(`http://127.0.0.1:${server.address().port}/`);
    await islandPage.waitForFunction(()=>harness.commands.includes('v1|ready'));
    await islandPage.evaluate(()=>harness.receive({version:1,type:'navigate',page:'dynamicIsland'}));
    await islandPage.locator('[data-island-styles]').waitFor();
    assert.equal(await islandPage.locator('[data-island-compact-widget],[data-island-native-preview]').count(),0);
    assert.equal(await islandPage.locator('[data-island-style-widget]').count(),6);
    await islandPage.locator('[data-island-style-widget="system"]').click();
    assert.equal(await islandPage.locator('[data-island-style-card]').count(),1);
    await islandPage.locator('[data-island-style-widget="clock"]').click();
    assert.equal(await islandPage.locator('[data-island-clock-style]').count(),6);
    assert.deepEqual(await islandPage.evaluate(()=>harness.commands.filter(command=>typeof command==='string'&&command.startsWith('v1|dynamicIsland|preview|'))),[]);
    await islandPage.screenshot({path:path.join(output,`island-styles-${width}.png`)});
    await islandPage.locator('[data-tab="settings"]').click();
    const layer=islandPage.locator('#dynamicIsland-layer');
    await layer.click();
    await islandPage.locator('[data-select-owner="dynamicIsland-layer"][data-select-value="above"]').click();
    await islandPage.waitForFunction(()=>document.querySelector('#dynamicIsland-layer')?.textContent.includes('应用上方'));
    assert.equal(await islandPage.locator('[data-action="dynamicIsland-hideFullscreen"]').count(),0);
    const idle=islandPage.locator('[data-action="dynamicIsland-autoHide"]');
    assert.equal(await idle.getAttribute('aria-label'),'空闲时隐藏');
    await idle.click();await islandPage.waitForFunction(()=>document.querySelector('[data-action="dynamicIsland-autoHide"]').getAttribute('aria-checked')==='false');
    await idle.click();await islandPage.waitForFunction(()=>document.querySelector('[data-action="dynamicIsland-autoHide"]').getAttribute('aria-checked')==='true');
    await islandPage.evaluate(()=>{harness.rejectIslandSave=true;});
    await layer.click();await islandPage.locator('[data-select-owner="dynamicIsland-layer"][data-select-value="desktop"]').click();
    await islandPage.waitForFunction(()=>document.querySelector('[data-settings-scope="dynamicIsland"] .status')?.textContent.includes('失败'));
    assert.match(await layer.textContent(),/应用上方/,'failed save retains the confirmed layer');
    const commands=await islandPage.evaluate(()=>harness.commands.filter(c=>typeof c==='string'&&/dynamicIsland\|(topmost|hideFullscreen|autoHide)\|/.test(c)));
    assert.deepEqual(commands,['v1|dynamicIsland|topmost|true',
      'v1|dynamicIsland|autoHide|false','v1|dynamicIsland|autoHide|true','v1|dynamicIsland|topmost|false']);
    assert.equal(await islandPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await layer.click();await islandPage.locator('[data-select-owner="dynamicIsland-layer"][data-select-value="above"]').click();
    await islandPage.waitForFunction(()=>document.querySelector('[data-settings-scope="dynamicIsland"] .status')?.hidden===true);
    await islandPage.evaluate(()=>document.activeElement?.blur());
    await islandPage.screenshot({path:path.join(output,`island-layer-options-${width}.png`)});
    await islandPage.close();
  }
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(output,'layout.json'),JSON.stringify({entry:'index.html + app.js',results,errors,remoteRequests},null,2));
  console.log(`实际 app.js Edge 验证通过：${results.length} 组设置布局，${viewports.length} 个主视口，简繁英切换；缩放真实拖动、单次提交、范围校验、数字预览、Escape 及失败回退通过。`);
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
