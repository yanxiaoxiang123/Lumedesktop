import test from 'node:test';
import assert from 'node:assert/strict';
import {createMusicDesktop,validMusicDesktopMessage} from '../music-desktop.js';
import {createBridge,validHostMessage} from '../bridge.js';
import {initialState,reduce} from '../state.js';
import {widgets} from '../catalog.js';
import {card,catalog,search} from '../pages.js';

const desktop=()=>({version:1,type:'music-desktop-state',enabled:false,running:false,stopped:false,
  locked:false,material:'liquid-glass',width:320,height:152,loadStatus:'loaded',error:'',
  result:'snapshot',saved:false});

test('桌面开关由原生确认，失败和忙态不伪造成功',()=>{
  const sent=[],controls=createMusicDesktop({send:(action,fields)=>{sent.push({action,...fields});return true;}});
  assert.equal(validMusicDesktopMessage(desktop()),true);
  assert.equal(validHostMessage(desktop()),true);
  assert.equal(controls.receive(desktop()),true);
  controls.setEnabled(true);
  assert.equal(controls.state.enabled,false);
  assert.equal(controls.state.pending,true);
  assert.equal(controls.setEnabled(false),false);
  controls.receive({...desktop(),result:'applied',error:'save'});
  assert.equal(controls.state.pending,false);
  assert.equal(controls.state.enabled,false);
  assert.equal(controls.receive({...desktop(),path:'private'}),false);
  controls.dispose();assert.equal(controls.load(),false);
});
test('音乐组件卡片和搜索结果复用桌面控制器的开关及忙态',()=>{
  const widget=widgets.find(item=>item.id==='music');
  for(const enabled of [false,true])for(const pending of [false,true]) {
    const state={...initialState(),query:widget.title,musicDesktop:{enabled,pending}};
    for(const html of [card(widget,state,true),catalog(state,true),search(state)]) {
      const button=html.match(/<button\b[^>]*data-action="music-toggle"[^>]*>/)?.[0];
      assert.ok(button,'音乐卡片应使用可操作的开关');
      assert.ok(button.includes(`aria-checked="${enabled}"`));
      assert.ok(button.includes(`class="switch${enabled?' checked':''}"`));
      assert.equal(/\bdisabled\b/.test(button),pending);
    }
  }
});

test('production navigation rejects the player and opens only desktop music settings',()=>{
  const widgets={...initialState(),view:'widgets',history:['desktopBeauty']};
  assert.equal(reduce(widgets,{type:'navigate',view:'music'}),widgets);
  const desktop=reduce(widgets,{type:'navigate',view:'musicDesktop'});
  assert.equal(desktop.view,'musicDesktop');
  assert.deepEqual(desktop.history,['desktopBeauty','widgets']);
  assert.deepEqual(reduce(desktop,{type:'back'}),widgets);
});

test('only the desktop widget accepts media settings messages',()=>{
  const calls=[];
  const bridge=createBridge({postMessage:msg=>calls.push(msg)});
  for(const old of ['music','musicPreferences','musicProviderAccount','musicLibrary','musicBackground',
    'musicOnline','musicFonts','musicFontAssets','musicDropFiles']) assert.equal(bridge[old],undefined);
  assert.equal(validHostMessage({version:1,type:'navigate',page:'musicDesktop'}),true);
  for(const fields of [{page:'music'},{page:'music',section:'desktop'},{page:'musicDesktop',section:'online'}])
    assert.equal(validHostMessage({version:1,type:'navigate',...fields}),false);
  assert.equal(bridge.send('window','dropzone-music'),false);
  assert.equal(bridge.musicDesktop('play'),false);
  assert.deepEqual(calls,[]);
});
