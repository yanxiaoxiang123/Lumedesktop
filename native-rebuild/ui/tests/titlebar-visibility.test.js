import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness} from './component-settings-browser.mjs';

const options={skip:process.env.LUME_UI_BROWSER_TESTS!=='1',timeout:120000};
async function openTitlebar(t, name) {
  const output=fileURLToPath(new URL(`../../../build-artifacts/frontend-audit/shell/${name}/`,import.meta.url));
  const harness=await createBrowserHarness(output);
  t.after(()=>harness.close());
  const page=await harness.browser.newPage({viewport:{width:1280,height:720},serviceWorkers:'block'});
  await page.route('**/__test',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/titlebar.css"><header id="titlebar"></header>'}));
  await page.goto(`${harness.origin}/__test`);
  await page.evaluate(async()=>{
    const {mountTitlebar}=await import('/titlebar.js');
    window.sent=[];
    window.queries=[];
    window.titlebar=mountTitlebar(document.getElementById('titlebar'),{
      send(scope, action) {
        window.sent.push([scope,action]);
        if(action==='maximize')queueMicrotask(()=>window.titlebar.update(true));
        return true;
      },
    },undefined,{onSearch:query=>window.queries.push(query)});
  });
  return page;
}

// Real Edge: :focus-visible is what tells a clicked button from a keyboard-focused one.
nodeTest('the window bar tucks away in fullscreen, even after a click',options,async t=>{
    const page=await openTitlebar(t,'visibility');
    const shown=()=>page.evaluate(()=>document.querySelector('[data-lume-shared-titlebar]').dataset.visible==='true');
    assert.equal(await shown(),true);
    await page.click('[data-window="maximize"]');
    assert.deepEqual(await page.evaluate(()=>window.sent),[['window','maximize']]);
    await page.mouse.move(640,400);
    assert.equal(await page.evaluate(()=>document.activeElement?.dataset.window),'maximize','the click left focus on the button');
    assert.equal(await shown(),false,'fullscreen hides the bar although the button kept focus');
    await page.mouse.move(640,10);
    assert.equal(await shown(),true,'reaching the top brings it back');
    await page.mouse.move(640,400);
    await page.keyboard.press('F6');
    assert.equal(await page.locator('[data-titlebar-settings]').evaluate(e=>document.activeElement===e),true);
    assert.equal(await shown(),true);
    await page.evaluate(()=>window.titlebar.update(false));
    assert.equal(await shown(),true);
});

nodeTest('IME confirmation never submits; the next Enter submits exactly once',options,async t=>{
  const page=await openTitlebar(t,'ime');
  const input=page.locator('.SearchInput');
  const queries=()=>page.evaluate(()=>window.queries);
  await page.setViewportSize({width:680,height:560});
  await page.locator('.SearchToggle').click();
  const session=await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition',{text:'zhuo',selectionStart:4,selectionEnd:4});
  await input.press('Enter');
  assert.deepEqual(await queries(),[], 'candidate selection did not navigate or submit');
  await session.send('Input.insertText',{text:'桌'});
  await input.press('Enter');
  assert.deepEqual(await queries(),['桌']);
  await input.evaluate(node=>{
    const key=(type,properties)=>node.dispatchEvent(new KeyboardEvent(type,{bubbles:true,key:'Enter',...properties}));
    const submit=()=>node.form.requestSubmit();
    // WebView2 can finish composition before the implicit submit, or report only VK_PROCESSKEY.
    node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    key('keydown',{isComposing:true});
    node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    submit();
    key('keyup');
    key('keydown',{keyCode:229});
    submit();
    key('keyup');
  });
  assert.deepEqual(await queries(),['桌']);
  await input.fill('  桌面  ');
  await input.press('Enter');
  assert.deepEqual(await queries(),['桌','桌面']);
  assert.equal(await input.inputValue(),'桌面');
  assert.deepEqual(await page.evaluate(()=>window.sent),[], 'typing never starts a window drag');
  await page.evaluate(()=>window.titlebar.dispose());
  assert.equal(await page.locator('[data-sidebar-rail]').count(),0);
});
