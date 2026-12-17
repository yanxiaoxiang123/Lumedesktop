import test from "node:test";
import assert from "node:assert/strict";
import {createBridge,nativeCardFile} from "../bridge.js";
import {mountCardImages} from "../wallpaper-card-images.js";

const file="custom-1234-5.png";
const item={id:"custom-1234-5",kind:"image",url:"https://lume-wallpaper.local/"+file,bytes:1024};

test("unsupported WebViews, protected media and unowned paths retain their original image route",()=>{
  const api={releaseBuffer(){}};
  assert.equal(nativeCardFile(item,api),file);
  assert.equal(nativeCardFile(item,{}),"");
  for(const patch of [{id:"custom-1-1"},{kind:"video"},{thumbnail:item.url},{missing:true},
    {bytes:0},{bytes:32*1024*1024+1},{url:item.url.replace(".png",".gif")},
    {url:"http://127.0.0.1:8080/"+file},{url:item.url+"?alt=1"},{url:item.url.replace(file,"../"+file)}])
    assert.equal(nativeCardFile({...item,...patch},api),"");
});

test("shared card buffers are released on success, invalid metadata and stale responses",()=>{
  const handlers={},released=[],updates=[],commands=[];
  const bridge=createBridge({addEventListener:(name,cb)=>handlers[name]=cb,
    removeEventListener:name=>delete handlers[name],releaseBuffer:b=>released.push(b),
    postMessage:m=>commands.push(m)});
  const stop=bridge.onCard((token,value)=>updates.push([token,!!value]));
  const request={token:1,width:256,height:144,file};
  assert.equal(bridge.card("load",request),true);
  for(const bad of [{token:0},{height:1537},{file:"../"+file},{url:item.url}])
    assert.equal(bridge.card("load",{...request,...bad}),false);
  assert.equal(bridge.card("cancel",{token:1}),true);
  assert.equal(commands.length,2);
  const buffer=new ArrayBuffer(16);
  for(const meta of [{},{token:0},{token:2,width:3},{token:3,extra:true}])
    handlers.sharedbufferreceived({additionalData:{type:"wallpaper-card",token:1,width:2,height:2,...meta},getBuffer:()=>buffer});
  handlers.message({data:{type:"card-fallback",version:1,token:4}});
  assert.deepEqual(updates,[[1,true],[2,false],[3,false],[4,false]]);
  assert.equal(released.length,4);
  stop();assert.deepEqual(handlers,{});
});

test("visible card loads are bounded, cancel offscreen and fall back after timeout",()=>{
  const frames=new Map(),timers=new Map(),requests=[],fallback=[];
  let observe,reply,serial=0,removed=false;
  const flush=()=>{for(const [id,fn] of frames){frames.delete(id);fn();}};
  const view={devicePixelRatio:2,
    requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial;},
    cancelAnimationFrame:id=>frames.delete(id),
    setTimeout:(fn,ms)=>{assert.equal(ms,5000);timers.set(++serial,fn);return serial;},
    clearTimeout:id=>timers.delete(id),
    addEventListener(){},removeEventListener(){},
    IntersectionObserver:class{constructor(fn){observe=fn;}observe(){}unobserve(){}disconnect(){}},
    ResizeObserver:class{observe(){}unobserve(){}disconnect(){}},
  };
  const nodes=Array.from({length:3},()=>({dataset:{cardFile:file},width:0,height:0,
    getBoundingClientRect:()=>({width:223,height:126})}));
  const root={ownerDocument:{defaultView:view},contains:n=>nodes.includes(n),querySelectorAll:()=>nodes};
  const bridge={card:(action,data)=>{requests.push({action,...data});return true;},
    onCard:fn=>{reply=fn;return ()=>removed=true;}};
  const cards=mountCardImages(root,bridge,node=>fallback.push(node));
  cards.scan();flush();assert.equal(requests.length,0);
  observe(nodes.map(target=>({target,isIntersecting:true})));flush();
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],{action:"load",file,token:1,width:448,height:252});
  observe([{target:nodes[0],isIntersecting:false}]);flush();
  assert.deepEqual(requests[2],{action:"cancel",token:1});
  assert.equal(requests[3].token,3);
  reply(1,null);assert.deepEqual(fallback,[]);
  Array.from(timers.values())[0]();flush();
  assert.deepEqual(fallback,[nodes[1]]);
  cards.setVisible(false);assert.equal(timers.size,0);
  assert.deepEqual(requests.at(-1),{action:"cancel",token:3});
  cards.setVisible(true);flush();
  assert.equal(requests.at(-1).token,4);
  cards.dispose();assert.equal(timers.size,0);assert.equal(removed,true);
  reply(4,null);assert.equal(fallback.length,1);
});
