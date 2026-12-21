import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createBridge, validHostMessage} from "../bridge.js";
import {initialState, reduce} from "../state.js";
import {library, search, wallpaperCard, wallpaperDetail} from "../pages.js";
import * as model from "../wallpapers.js";
import {getLanguage,setLanguage} from "../localization.js";

const localUrl = "https://lume-wallpaper.local/library-1.mp4";
test("buffering video keeps the poster and can start after the image timeout",async()=>{
  const {video,visible}=previewFixture();video.dataset={};let finish;
  video.play=()=>new Promise(resolve=>{finish=resolve;});
  const changes=[],errors=[];
  const controller=model.createWallpaperPreviewController({getVideo:()=>video,timeoutMs:15,
    onChange:v=>changes.push(v),onError:v=>errors.push(v)});
  const pending=controller.play(local(),visible);
  assert.equal(controller.playing,false);assert.equal(video.dataset.ready,undefined);
  await new Promise(resolve=>setTimeout(resolve,40));
  assert.equal(controller.playing,false);assert.equal(video.src,localUrl);assert.equal(errors.length,0);
  assert.ok(!changes.includes(true));finish();
  assert.equal(await pending,true);assert.equal(video.dataset.ready,"true");
  controller.dispose();assert.equal(video.dataset.ready,undefined);
});
test("leaving a hung preview settles immediately and ignores late play",async()=>{
  const {video,visible}=previewFixture();let finish;video.play=()=>new Promise(resolve=>{finish=resolve;});
  const changes=[];const controller=model.createWallpaperPreviewController({getVideo:()=>video,onChange:v=>changes.push(v)});
  const pending=controller.play(local(),visible);controller.stop();assert.equal(await pending,false);
  finish();await Promise.resolve();assert.equal(controller.playing,false);assert.ok(!changes.includes(true));
});
const local = (fields = {}) => ({
  id:"library-1",title:"My video",kind:"video",thumbnail:"",url:localUrl,bytes:1024,missing:false,...fields,
});
const display = (fields = {}) => ({
  id:"18446744073709551615",name:"主显示器",width:1920,height:1080,primary:true,wallpaperId:"",
  state:"stopped",autoPaused:false,fit:"cover",volume:0,error:"",...fields,
});
const message = (fields = {}) => ({
  version:1,type:"wallpaper-state",revision:0,status:"idle",error:"",loadStatus:"fresh",playerAvailable:true,
  library:[local()],displays:[display()],pauseFullscreen:false,...fields,
});
const ready = fields => reduce(initialState(),{type:"host",message:message(fields)});
const sidebarOf = state => wallpaperDetail(state).match(/<aside[\s\S]*?<\/aside>/)?.[0] || "";

test("wallpaper commands are structured objects with only the defined action fields", () => {
  const sent=[],bridge=createBridge({postMessage:value=>sent.push(value)});
  assert.equal(typeof bridge.wallpaper,"function");
  const commands=[
    ["snapshot"],["import"],["stopAll"],["endPreview"],
    ["remove",{id:"library-1"}],["apply",{id:"library-1",display:"18446744073709551615"}],
    ["pause",{display:"1"}],["resume",{display:"1"}],["stop",{display:"1"}],
    ["fit",{display:"1",value:"cover"}],["fit",{display:"1",value:"contain"}],
    ["volume",{display:"1",value:0}],["volume",{display:"1",value:100}],
    ["pauseFullscreen",{value:false}],["pauseFullscreen",{value:true}],["preview",{id:"library-1"}],
    ["applyAll",{id:"library-1"}],
  ];
  for(const args of commands) assert.equal(bridge.wallpaper(...args),true,JSON.stringify(args));
  assert.deepEqual(sent,commands.map(([action,fields={}])=>({version:1,scope:"wallpaper",action,...fields})));
});

test("wallpaper commands reject paths, URLs, extra fields, removed actions and non-uint64 display identities", () => {
  let sends=0;const bridge=createBridge({postMessage(){sends++;}});
  assert.equal(typeof bridge.wallpaper,"function");
  const invalid=[
    ["download",{id:"library-1"}],["cancelDownload",{id:"library-1"}],["like",{id:"official-1",value:true}],
    ["stats",{id:"official-1"}],["endStats"],["refresh"],["refreshVideos"],["loadCatalog"],["cancel"],
    ["remove",{id:"../outside"}],["remove",{id:"x".repeat(97)}],["remove",{id:""}],
    ["remove",{id:"x",url:localUrl}],["import",{path:"C:\\private.mp4"}],
    ["apply",{id:"x",display:1}],["apply",{id:"x",display:"18446744073709551616"}],
    ["apply",{id:"x",display:"01"}],["apply",{id:"x",display:"0"}],["apply",{id:"x",display:"-1"}],
    ["pause",{display:"1",args:"--script=x"}],
    ["fit",{display:"1",value:"stretch"}],["volume",{display:"1",value:0.5}],
    ["volume",{display:"1",value:-1}],["volume",{display:"1",value:101}],
    ["pauseFullscreen",{value:1}],["preview",{id:"../media"}],["endPreview",{id:"x"}],
    ["applyAll",{id:"library-1",display:"1"}],
    ["snapshot",{extra:true}],["unknown"],["import",null],
  ];
  for(const args of invalid) assert.equal(bridge.wallpaper(...args),false,JSON.stringify(args));
  assert.equal(sends,0);
  assert.equal(createBridge().wallpaper("snapshot"),false);
  assert.equal(createBridge({postMessage(){throw Error("offline");}}).wallpaper("snapshot"),false);
});

test("wallpaper snapshots validate complete records and approved media origins", () => {
  assert.equal(validHostMessage(message()),true);
  assert.equal(validHostMessage(message({
    library:[local({id:"library.4k-retrolake-v.13.6"})],
    displays:[display({wallpaperId:"library.4k-retrolake-v.13.6"})],
  })),true,"local IDs may contain dots just like the native library policy");
  assert.equal(validHostMessage(message({library:[],displays:[]})),true);
  assert.equal(validHostMessage(message({library:[local({url:""})]})),true);
  assert.equal(validHostMessage(message({library:[local({width:1920,height:1080})]})),true);
  assert.equal(validHostMessage(message({library:[local({width:0,height:0})]})),true);
  assert.equal(validHostMessage(message({library:[local({url:`http://127.0.0.1:49152/${"a".repeat(64)}/media.mp4`})]})),true);
  assert.equal(validHostMessage(message({library:[local({thumbnail:"https://lume-12345-1444884137.cos.ap-nanjing.myqcloud.com/lume/video.jpg"})]})),false);
  const badFields=[
    {revision:-1},{revision:1.5},{extra:true},{status:"saved"},{pauseFullscreen:"false"},
    {playerAvailable:1},{loadStatus:"backup"},{catalogStatus:"ready"},{catalog:[]},
    {library:[local({url:"https://other.invalid/local.mp4"})]},
    {library:[local({url:"http://static.lumedesktop.com/a.mp4"})]},
    {library:[local({url:"https://static.lumedesktop.com.evil.invalid/a.mp4"})]},
    {library:[local({url:"https://user@static.lumedesktop.com/a.mp4"})]},
    {library:[local({thumbnail:"file:///C:/private.jpg"})]},
    {library:[local({url:"javascript:alert(1)"})]},
    {library:[local({missing:1})]},{library:[local({path:"C:\\private.mp4"})]},
    {library:[local({official:true})]},{library:[local({homeOrder:1})]},{library:[local({heroThumbnail:localUrl})]},{library:[local({width:-1})]},{library:[local({height:"1080"})]},
    {library:[local({url:"http://127.0.0.1:49152/media.mp4"})]},
    {library:[local({url:`http://127.0.0.1:65536/${"a".repeat(64)}/media.mp4`})]},
    {library:[local({url:`http://localhost:49152/${"a".repeat(64)}/media.mp4`})]},
    {library:[local({url:`http://127.0.0.1:49152/${"a".repeat(64)}/media.mp4?extra=1`})]},
    {library:[local(),local()]},
    {displays:[display({id:"18446744073709551616"})]},{displays:[display({volume:101})]},
    {displays:[display({id:"0"})]},
    {displays:[display({fit:"stretch"})]},{displays:[display({state:"unknown"})]},
  ];
  for(const fields of badFields)assert.equal(validHostMessage(message(fields)),false,JSON.stringify(fields));
});

test("metadata-only snapshots are accepted before the library is requested", () => {
  const {library,...partial}=message({revision:2,displays:[display({volume:55})]});
  assert.equal(validHostMessage(partial),true);
  assert.equal(validHostMessage({...partial,library}),true);
  assert.equal(validHostMessage({...partial,library:null}),false);
  const start=initialState();
  const metadata=reduce(start,{type:"host",message:partial});
  assert.equal(metadata.wallpaper.revision,2);
  assert.equal(metadata.wallpaper.libraryLoaded,false);
  assert.equal(metadata.wallpaperLibraryStatus,"unloaded");
  assert.deepEqual(metadata.wallpaper.library,[]);
  assert.equal(metadata.wallpaper.displays[0].volume,55);
  const previous=ready({revision:1});
  let state=reduce(previous,{type:"host",message:partial});
  assert.equal(state.wallpaper.library,previous.wallpaper.library);
  assert.equal(state.wallpaper.libraryLoaded,true);
  assert.equal(state.wallpaper.displays[0].volume,55);
  state=reduce(state,{type:"host",message:{...partial,revision:3,library:[]}});
  assert.deepEqual(state.wallpaper.library,[]);
});

test("incremental wallpaper updates require a contiguous library revision", () => {
  const item=local({id:"entry-2",title:"Second"});
  const {library:baseLibrary,...base}=message({});
  const full=message({revision:5,libraryRevision:4});
  assert.equal(validHostMessage(full),true);
  const delta={...base,revision:6,libraryRevision:5,libraryDelta:{
    fromRevision:4,toRevision:5,upsert:[item],remove:["library-1"]}};
  assert.equal(validHostMessage(delta),true);
  let state=reduce(initialState(),{type:"host",message:full});
  state=reduce(state,{type:"host",message:delta});
  assert.deepEqual(state.wallpaper.library.map(entry=>entry.id),["entry-2"]);
  assert.equal(state.wallpaper.libraryRevision,5);
  assert.equal(state.wallpaperLibraryStatus,"loaded");
  const gap={...base,revision:7,libraryRevision:7,libraryDelta:{
    fromRevision:6,toRevision:7,upsert:[local({id:"entry-3"})],remove:[]}};
  assert.equal(validHostMessage(gap),true);
  state=reduce(state,{type:"host",message:gap});
  assert.equal(state.wallpaperLibraryStatus,"stale");
  assert.deepEqual(state.wallpaper.library.map(entry=>entry.id),["entry-2"]);
  assert.equal(validHostMessage({...delta,libraryRevision:6}),false);
  assert.equal(validHostMessage(message({libraryRevision:-1})),false);
  assert.equal(validHostMessage({...base,revision:8,libraryRevision:2,libraryDelta:{
    fromRevision:1,toRevision:2,upsert:[local()],remove:["library-1"]}}),false);
  assert.equal(validHostMessage({...base,revision:8,libraryRevision:2,libraryDelta:{
    fromRevision:1,toRevision:1,upsert:[local()],remove:[]}}),false);
});

test("wallpaper state starts empty and only advances to confirmed newer snapshots", () => {
  const start=initialState();
  assert.deepEqual(start.wallpaper?.library,[]);
  assert.equal(start.wallpaper?.pauseFullscreen,false);
  let state=ready({revision:5});
  assert.equal(state.wallpaperDisplay,"18446744073709551615");
  state=reduce(state,{type:"request",scope:"wallpaper",key:"apply"});
  assert.equal(state.wallpaperStatus,"saving");
  assert.equal(state.wallpaper.displays[0].state,"stopped");
  state=reduce(state,{type:"host",message:message({revision:5})});
  assert.equal(state.wallpaperStatus,"saving");
  const pending=state;
  assert.equal(reduce(state,{type:"host",message:message({revision:4})}),pending);
  state=reduce(state,{type:"host",message:message({revision:6,status:"busy"})});
  assert.equal(state.wallpaperStatus,"saving");
  state=reduce(state,{type:"host",message:message({revision:7,displays:[display({state:"playing",wallpaperId:"library-1"})]})});
  assert.equal(state.wallpaperStatus,"idle");
  assert.equal(state.wallpaper.displays[0].state,"playing");
  assert.equal(state.wallpaperRequestRevision,null);
  assert.equal(state.status,"loading");
});

test("wallpaper failures and display removal settle independently of other modules", () => {
  let state=ready({revision:1,displays:[display(),display({id:"2",primary:false})]});
  state=reduce(state,{type:"wallpaper-display",display:"2"});
  assert.equal(state.wallpaperDisplay,"2");
  state=reduce(state,{type:"request",scope:"wallpaper",key:"apply"});
  state=reduce(state,{type:"host",message:message({revision:2,error:"player-start"})});
  assert.equal(state.wallpaperStatus,"error");
  assert.equal(state.wallpaperDisplay,"18446744073709551615");
  assert.equal(state.clock.enabled,false);
  assert.equal(reduce(state,{type:"unavailable",scope:"wallpaper"}).wallpaperStatus,"unavailable");
  assert.equal(reduce(state,{type:"unavailable",scope:"all"}).wallpaperStatus,"unavailable");
});

test("local wallpaper query, kind and page changes are tracked independently of search", () => {
  let state=ready();
  state=reduce(state,{type:"navigate",view:"wallpaperLocal"});
  state=reduce(state,{type:"wallpaper-filter",kind:"image",query:"sun"});
  assert.deepEqual(state.wallpaperBrowse.local,{kind:"image",query:"sun",page:1});
  state=reduce(state,{type:"wallpaper-page",page:3});
  assert.equal(state.wallpaperBrowse.local.page,3);
  state=reduce(state,{type:"wallpaper-filter",query:"rain"});
  assert.equal(state.wallpaperBrowse.local.page,1);
  assert.equal(reduce(state,{type:"navigate",view:"wallpaperOfficial"}).view,"wallpaperLocal");
});

test("local library filtering and pagination use source records instead of bundled previews", () => {
  assert.equal(typeof model.wallpaperCollection,"function");
  let state=ready({library:Array.from({length:78},(_,n)=>local({id:`entry-${n}`,title:`Video ${n}`}))});
  state=reduce(state,{type:"navigate",view:"wallpaperLocal"});
  let result=model.wallpaperCollection(state);
  assert.equal(result.items.length,36);
  assert.equal(result.pages,3);
  state=reduce(state,{type:"wallpaper-page",page:3});
  result=model.wallpaperCollection(state);
  assert.equal(result.items.length,6);
  assert.equal(result.items[0].id,"entry-72");
  state=reduce(state,{type:"wallpaper-filter",query:"video 77"});
  result=model.wallpaperCollection(state);
  assert.deepEqual(result.items.map(value=>value.id),["entry-77"]);
  state=reduce(state,{type:"wallpaper-filter",kind:"image"});
  assert.equal(model.wallpaperCollection(state).total,0);
});

test("wallpaper thumbnails never fall back to a remote catalog or a video", () => {
  for (const thumbnail of ["https://static.lumedesktop.com/lume/one.jpg","https://example.invalid/poster.jpg"]) {
    assert.equal(model.wallpaperThumbnailUrl(local({thumbnail})),"");
    assert.equal(validHostMessage(message({library:[local({thumbnail})]})),false);
    assert.ok(!wallpaperCard(local({thumbnail})).includes(thumbnail));
  }
});

test("wallpaper preload targets stay bounded to visible covers", () => {
  const covers=Array.from({length:20},(_,index)=>local({
    id:`preload-${index}`,
    thumbnail:`https://lume-wallpaper.local/thumbnails/preload-${index}.jpg`,

  }));
  const state={...ready({library:covers}),view:"wallpaperLocal"};
  const targets=model.wallpaperPreloadTargets(state);
  assert.equal(targets.length,8);
  assert.ok(targets.every(target=>target.kind==="thumbnail"));
  assert.ok(targets.every(target=>target.url.includes("thumbnails/")));
  assert.doesNotMatch(targets.at(-1).url,/preload-8\.jpg/);
  assert.deepEqual(model.wallpaperPreloadTargets({...state,view:"wallpaperDetail"}),[]);
});

test("a protected local image reserves its decoder until the host supplies a preview URL", () => {
  const state=reduce(ready({library:[local({url:"",kind:"image"})]}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  assert.match(wallpaperDetail(state),/<img class="wallpaper-detail-poster"[^>]+alt="">/);
  assert.doesNotMatch(wallpaperDetail(state),/<img [^>]*src=/);
});

test("wallpaper images keep an explicit gradient fallback on card, detail and sidebar surfaces", () => {
  const cover="https://lume-wallpaper.local/thumbnails/fallback-test.jpg";
  const state=reduce(ready({library:[local({thumbnail:cover})]}),{type:"wallpaper-select",source:"local",id:"library-1"});
  const card=wallpaperCard(local({thumbnail:cover}));
  const detail=wallpaperDetail(state);
  assert.match(card,/data-wallpaper-preview/);
  assert.match(card,/data-wallpaper-poster-fallback="true"/);
  assert.match(detail,/class="wallpaper-detail-placeholder"[^>]*data-wallpaper-poster-fallback="true"/);
  assert.match(detail,/class="wallpaper-detail-poster"[^>]*data-wallpaper-preview/);
  assert.match(detail,/data-wallpaper-info-fallback="true"/);
  assert.doesNotMatch(wallpaperCard(local({thumbnail:""})),/data-wallpaper-preview/);
});

test("library renders true empty states, import, pagination and no list video decoder", () => {
  let state=reduce(ready({library:[]}),{type:"navigate",view:"wallpaperLocal"});
  let html=library(state);
  assert.match(html,/data-wallpaper-action="import"/);
  assert.match(html,/还没有添加壁纸/);
  assert.doesNotMatch(html,/Forest|Floating In Space|内置预览|<video/);
  assert.doesNotMatch(html,/wallpaper-library-actions|刷新目录|停止全部壁纸/);
  state=ready({library:Array.from({length:40},(_,n)=>local({id:`entry-${n}`,title:`Video ${n}`,
    thumbnail:`https://lume-wallpaper.local/thumbnails/entry-${n}.jpg`}))});
  state=reduce(state,{type:"navigate",view:"wallpaperLocal"});
  html=library(state);
  assert.match(html,/data-wallpaper-id="entry-0"/);
  assert.match(html,/data-wallpaper-source="local"/);
  assert.match(html,/data-wallpaper-page="1"/);
  assert.equal((html.match(/loading="eager"/g)||[]).length,8);
  assert.equal((html.match(/loading="lazy"/g)||[]).length,28);
  assert.match(html,/共 2 页，跳至/);
  assert.match(html,/data-wallpaper-result-count>共 40 张壁纸<\/p>/);
  assert.doesNotMatch(html,/<video|autoplay|暂未接入/);
});

test("wallpaper cards use source type and file size metadata instead of resolution", () => {
  const html=wallpaperCard(local({bytes:37*1024*1024}));
  const metadata=html.match(/<div class="CardMeta">([\s\S]*?)<\/div>/)?.[1] || "";
  assert.match(metadata,/视频壁纸/);
  assert.match(metadata,/37\.0 MB/);
  assert.doesNotMatch(metadata,/1920\s*×\s*1080/);
});

test("wallpaper cards keep a poster fallback and tone gradient when the preview is unavailable", () => {
  const html=wallpaperCard(local({thumbnail:""}));
  assert.match(html,/class="wallpaper-card-placeholder video"/);
  assert.match(html,/data-wallpaper-poster-fallback="true"/);
  assert.match(html,/--wallpaper-tone-a:/);
  assert.match(html,/--wallpaper-tone-b:/);
  assert.doesNotMatch(html,/src="https:\/\/static\.lumedesktop\.com\/wallpaper\/forest\.mp4"/);
});

test("the custom wallpaper entry is a centered plus card without source-only copy", async () => {
  const state=reduce(ready({library:[]}),{type:"navigate",view:"wallpaperLocal"});
  const html=library(state);
  assert.match(html,/class="wallpaper-card wallpaper-import-card"/);
  assert.match(html,/class="wallpaper-import-plus"[^>]*><svg data-icon="Plus"/);
  assert.match(html,/data-wallpaper-drop-zone="local"/);
  assert.doesNotMatch(html,/从本地导入视频或图片/);
  const attribution=await readFile(new URL("../assets/sources/wallpaper-detail-icons.md",import.meta.url),"utf8");
  assert.match(attribution,/ISC License/);
  assert.match(attribution,/The MIT License \(MIT\)/);
  assert.match(attribution,/Copyright \(c\) 2013-present Cole Bemis/);
});

test("only my wallpaper exposes the native drop zone", () => {
  const localHtml=library(reduce(ready({library:[]}),{type:"navigate",view:"wallpaperLocal"}));
  const detail=wallpaperDetail(reduce(ready(),{type:"wallpaper-select",source:"local",id:"library-1"}));
  assert.match(localHtml,/data-wallpaper-drop-zone="local"/);
  assert.doesNotMatch(detail,/data-wallpaper-drop-zone="local"/);
});

test("wallpaper import icon and label are centered together in their card", async () => {
  const css=await readFile(new URL("../manager-library.css",import.meta.url),"utf8");
  assert.match(css,/\.wallpaper-import-card\s*\{[^}]*display:\s*grid[^}]*align-content:\s*center[^}]*justify-items:\s*center/);
  assert.match(css,/\.wallpaper-import-plus\s*\{[^}]*position:\s*static[^}]*transform:\s*none/);
});

test("page drag wiring delegates only blank content surfaces to the native window", async () => {
  const source=await readFile(new URL("../app.js",import.meta.url),"utf8");
  const interaction=await readFile(new URL("../window-interaction.js",import.meta.url),"utf8");
  assert.match(source,/content\.addEventListener\(\s*"pointerdown"/);
  assert.match(source,/isWindowDragTarget/);
  assert.match(interaction,/button|textarea|select|label/);
  assert.match(interaction,/wallpaper-grid|CardGrid|ModuleToolbar/);
});

test("wallpaper pagination uses the original text controls and page summary", () => {
  const state=reduce(ready({library:Array.from({length:78},(_,n)=>local({id:`entry-${n}`}))}),
    {type:"navigate",view:"wallpaperLocal"});
  const html=library(state);
  assert.match(html,/aria-label="上一页"[^>]*>上一页<\/button>/);
  assert.match(html,/aria-label="下一页"[^>]*>下一页<\/button>/);
  assert.match(html,/共 3 页，跳至/);
  assert.match(html,/>页<\/label>/);
  assert.match(html,/data-wallpaper-result-count>共 78 张壁纸<\/p>/);
  assert.doesNotMatch(html,/>‹<\/button>|>›<\/button>/);
});

test("wallpaper filters retain their menu roles and native value hooks", () => {
  const localHtml=library(reduce(ready(),{type:"navigate",view:"wallpaperLocal"}));
  assert.match(localHtml,/data-wallpaper-select="wallpaper-kind"/);
  assert.match(localHtml,/data-wallpaper-option="wallpaper-kind" data-value="all"/);
  assert.match(localHtml,/data-wallpaper-option="wallpaper-kind" data-value="video"/);
  assert.match(localHtml,/data-wallpaper-option="wallpaper-kind" data-value="image"/);
  assert.match(localHtml,/class="wallpaper-select-menu"[^>]*role="listbox"/);
  const detail=wallpaperDetail(reduce(ready(),{type:"wallpaper-select",source:"local",id:"library-1"}));
  assert.doesNotMatch(detail,/data-wallpaper-select="wallpaper-display"|data-wallpaper-select="wallpaper-fit"/);
  assert.match(detail,/data-wallpaper-action="apply"[^>]*data-wallpaper-display="18446744073709551615"/);
  assert.doesNotMatch(detail,/wallpaper-download-status|wallpaper-detail-download|data-wallpaper-action="download"|data-wallpaper-action="like"/);
});

test("search includes local library and desktop features without official catalog records", () => {
  const state={...ready(),query:"video"};
  const html=search(state);
  assert.match(html,/My video/);
  assert.match(html,/data-wallpaper-source="local"/);
  assert.doesNotMatch(html,/内置壁纸预览|Floating In Space|官方目录/);
});

test("detail preview controls and apply state use the local library identity", () => {
  let state=reduce(ready(),{type:"wallpaper-select",source:"local",id:"library-1"});
  let html=wallpaperDetail(state);
  assert.match(html,/data-wallpaper-action="preview"/);
  assert.match(html,/<video[^>]*preload="none"/);
  assert.doesNotMatch(html,/<video[^>]*\ssrc=|autoplay/);
  assert.match(html,/data-wallpaper-action="apply"[^>]*data-wallpaper-id="library-1"/);
  assert.match(html,/data-wallpaper-action="apply"[^>]*data-wallpaper-display="18446744073709551615"/);
  assert.doesNotMatch(html,/id="wallpaper-volume"|data-wallpaper-action="pauseFullscreen"|id="wallpaper-fit"/);
  assert.doesNotMatch(html,/wallpaper-download-status|wallpaper-detail-download/);
});

test("cancellation requires confirmed playback and remains independently available per screen", () => {
  let state=reduce(ready({displays:[display({wallpaperId:"library-1",state:"playing"})]}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  assert.match(wallpaperDetail(state),/class="wallpaper-apply[^"]*is-cancel[^"]*" data-wallpaper-action="stop" data-wallpaper-display="18446744073709551615"/);
  assert.match(wallpaperDetail(state),/>取消应用<\/span>/);
  state=reduce(state,{type:"host",message:message({revision:1,
    displays:[display({wallpaperId:"library-1",state:"failed",error:"WALLPAPER_PLAYER_EXITED"})]})});
  assert.doesNotMatch(wallpaperDetail(state),/>取消应用<\/span>/);
  state=reduce(state,{type:"wallpaper-panel",panel:"targets"});
  assert.equal(state.wallpaperPanel,"targets");
  state=reduce(state,{type:"wallpaper-panel",panel:"settings"});
  assert.equal(state.wallpaperPanel,"settings");
  state=reduce(state,{type:"host",message:message({revision:2,
    displays:[display({wallpaperId:"library-1",state:"playing"}),display({id:"2",primary:false,state:"failed"})]})});
  assert.match(wallpaperDetail(state),/>取消应用<\/span>/);
  assert.match(wallpaperDetail(state),/data-wallpaper-action="stop" data-wallpaper-display="18446744073709551615"/);
  assert.match(wallpaperDetail(state),/data-wallpaper-action="apply" data-wallpaper-id="library-1" data-wallpaper-display="2"/);
  state=reduce(state,{type:"host",message:message({revision:3,
    displays:[display({wallpaperId:"library-1",state:"playing"}),display({id:"2",primary:false,wallpaperId:"library-1",state:"paused"})]})});
  assert.match(wallpaperDetail(state),/>取消应用<\/span>/);
  const html=wallpaperDetail(state);
  assert.match(html,/data-wallpaper-action="applyAll"/);
  assert.match(html,/>应用到全部<\/button>/);
  assert.match(html,/>显示器 1 · 已应用，点击取消<\/button>/);
  assert.match(html,/>显示器 2 · 已应用，点击取消<\/button>/);
});

test("screen target menu matches connected screens and never cancels another wallpaper", () => {
  const state=reduce(ready({
    displays:[display({name:"\\\\.\\DISPLAY2",wallpaperId:"another-wallpaper",state:"playing"}),
      display({id:"2",name:"\\\\.\\DISPLAY1",primary:false})]}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  const html=wallpaperDetail(state);
  assert.equal((html.match(/role="menuitem"/g)||[]).length,3);
  assert.doesNotMatch(html,/DISPLAY|data-wallpaper-action="stop"/);
  assert.match(html,/>应用到显示器 1<\/button>/);
  assert.match(html,/>应用到显示器 2<\/button>/);
});

test("protected media URLs accept the native supported extensions with the same restricted lease path", () => {
  for (const extension of ["mp4","webm","mov","m4v","mkv","avi","jpg","jpeg","png","webp","gif","bmp","avif"]) {
    const url=`http://127.0.0.1:49152/${"a".repeat(64)}/media.${extension}`;
    assert.equal(validHostMessage(message({library:[local({url})]})),true,extension);
  }
  for (const suffix of ["html","svg","exe","mp4?key=1","mp4#fragment","../media.mp4"]) {
    const url=`http://127.0.0.1:49152/${"a".repeat(64)}/media.${suffix}`;
    assert.equal(validHostMessage(message({library:[local({url})]})),false,suffix);
  }
});

test("missing files and unavailable player never present an enabled apply action", () => {
  let state=reduce(ready({library:[local({missing:true,url:""})]}),{type:"wallpaper-select",source:"local",id:"library-1"});
  assert.match(wallpaperDetail(state),/文件已丢失/);
  assert.match(wallpaperDetail(state),/data-wallpaper-action="apply"[^>]*disabled/);
  state=reduce(ready({playerAvailable:false}),{type:"wallpaper-select",source:"local",id:"library-1"});
  assert.match(wallpaperDetail(state),/播放器不可用/);
  assert.match(wallpaperDetail(state),/data-wallpaper-action="apply"[^>]*disabled/);
});

test("static images remain applicable without the video player", () => {
  const image=local({kind:"image",title:"Native image",url:"https://lume-wallpaper.local/photo.png"});
  const state=reduce(ready({playerAvailable:false,library:[image]}),
    {type:"wallpaper-select",source:"local",id:image.id});
  const html=wallpaperDetail(state);
  assert.match(html,/data-wallpaper-action="apply"/);
  assert.doesNotMatch(html,/data-wallpaper-action="apply"[^>]*disabled/);
  assert.doesNotMatch(html,/播放器不可用|Player unavailable/);
});

test("missing static image files remain disabled without the video player", () => {
  const state=reduce(ready({playerAvailable:false,
    library:[local({kind:"image",missing:true,url:""})]}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  const html=wallpaperDetail(state);
  assert.match(html,/文件已丢失/);
  assert.match(html,/data-wallpaper-action="apply"[^>]*disabled/);
});

test("missing local media disables the preview action", () => {
  const state=reduce(ready({library:[local({missing:true,url:""})]}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  assert.match(wallpaperDetail(state),/data-wallpaper-action="preview"[^>]*disabled/);
});

test("unleased local media can be applied and preview requested without exposing a path", () => {
  const state=reduce(ready({library:[local({url:""})]}),{type:"wallpaper-select",source:"local",id:"library-1"});
  const html=wallpaperDetail(state);
  assert.doesNotMatch(html,/data-wallpaper-action="apply"[^>]*disabled/);
  assert.doesNotMatch(html,/data-wallpaper-action="preview"[^>]*disabled/);
});

test("detail escapes untrusted titles and errors instead of injecting markup", () => {
  const state=reduce(ready({library:[local({title:'<img src=x onerror="run()">'})],error:"<script>bad()</script>"}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  const html=wallpaperDetail(state);
  assert.doesNotMatch(html,/<img src=x|<script>/);
  assert.match(html,/&lt;img/);
});

test("native wallpaper failures present clear recovery actions in Simplified Chinese", () => {
  const messages={
    WALLPAPER_PLAYER_EXITED:"壁纸播放器意外退出，请点击“应用”重试",
    WALLPAPER_RUNTIME_FAILED:"壁纸服务异常，请重新启动 Silkdesk",
    WALLPAPER_BUSY:"正在处理壁纸，请稍候",
    WALLPAPER_SAVE_FAILED:"壁纸设置保存失败，请重试",
    WALLPAPER_MEDIA_IN_USE:"这张壁纸正在使用，请先停止壁纸和预览",
    WALLPAPER_DISPLAY_MISSING:"所选显示器已断开，请重新选择显示器",
    WALLPAPER_PLAYER_MISSING:"播放器不可用，请检查安装文件",
    WALLPAPER_IMPORT_FORMAT:"不支持此壁纸格式",
    WALLPAPER_IMPORT_LIMIT:"一次最多导入 32 个壁纸文件",
  };
  for (const [code,text] of Object.entries(messages)) assert.equal(model.wallpaperError(code),text);
  const state=reduce(ready({error:"WALLPAPER_IMPORT_FORMAT"}),{type:"navigate",view:"wallpaperLocal"});
  assert.match(library(state),/不支持此壁纸格式/);
  assert.doesNotMatch(library(state),/WALLPAPER_IMPORT_FORMAT/);
  const english=getLanguage();
  try {
    setLanguage("en");
    assert.equal(model.wallpaperError("WALLPAPER_PLAYER_MISSING"),"Player unavailable. Check the installation files.");
  } finally {setLanguage(english);}
});

test("wallpaper info sidebar mirrors the original metadata-only surface", () => {
  const state=reduce(ready({library:[local({width:3840,height:2160})]}),
    {type:"wallpaper-select",source:"local",id:"library-1"});
  const html=wallpaperDetail(state);
  const sidebar=sidebarOf(state);
  assert.notEqual(sidebar,"");
  assert.match(sidebar,/class="wallpaper-info-thumbnail"/);
  assert.match(sidebar,/class="wallpaper-info-overlay"/);
  assert.match(sidebar,/class="wallpaper-info-meta"/);
  assert.match(html,/>3840x2160<\/strong>/);
  assert.doesNotMatch(sidebar,/wallpaper-playback-settings|wallpaper-setting-row|wallpaper-screen-state|wallpaper-playback-buttons|wallpaper-volume|wallpaper-pauseFullscreen|wallpaper-stop-all/);
  assert.doesNotMatch(sidebar,/显示器|画面适配|壁纸音量|全屏应用时暂停|停止全部壁纸/);
});

test("detail controls keep target selection, settings and the preview control separate", () => {
  const state=reduce(ready(),{type:"wallpaper-select",source:"local",id:"library-1"});
  const html=wallpaperDetail(state);
  assert.match(html,/data-wallpaper-panel="targets"[^>]*>[\s\S]*?应用/);
  assert.doesNotMatch(html,/data-wallpaper-action="applyAll"/);
  assert.match(html,/data-wallpaper-action="apply"[^>]*data-wallpaper-display="18446744073709551615"/);
  assert.match(html,/wallpaper-info-sidebar/);
  assert.match(html,/data-wallpaper-panel="settings"/);
  assert.match(html,/data-icon="faArrowLeft"/);
  assert.match(html,/data-icon="faTrashCan"/);
  assert.match(html,/data-icon="Settings2"/);
  assert.doesNotMatch(html,/data-icon="faHeart"|data-icon="faDownload"/);
  assert.doesNotMatch(html,/深度强度|景深开关/);
});

test("local detail never renders the removed bundled preview path", async () => {
  const source=await readFile(new URL("../wallpapers.js",import.meta.url),"utf8");
  const pages=await readFile(new URL("../pages.js",import.meta.url),"utf8");
  assert.doesNotMatch(source,/assets\/[A-Za-z0-9-]+\.jpg|source\s*===\s*"builtin"|source\s*===\s*'builtin'/);
  assert.doesNotMatch(pages,/source\s*===\s*"builtin"|source\s*===\s*'builtin'|前往官方库/);
});

function previewFixture() {
  const events=[];
  const video={src:"",pause(){events.push("pause");},play(){events.push("play");return Promise.resolve();},
    removeAttribute(name){events.push(`remove:${name}`);if(name==="src")this.src="";},load(){events.push("load");}};
  const controller=model.createWallpaperPreviewController({getVideo:()=>video});
  const visible={view:"wallpaperDetail",nativeVisible:true,documentVisible:true,id:"library-1"};
  return {video,events,controller,visible};
}

test("preview controller attaches only on request and hiding or navigating releases its media source", async () => {
  assert.equal(typeof model.createWallpaperPreviewController,"function");
  const {video,events,controller,visible}=previewFixture();
  controller.update(visible);
  assert.equal(video.src,"");
  assert.deepEqual(events,[]);
  assert.equal(await controller.play(local(),visible),true);
  assert.equal(video.src,localUrl);
  assert.equal(video.loop,true);
  assert.equal(events.filter(value=>value==="play").length,1);
  controller.update({...visible,nativeVisible:false});
  assert.equal(video.src,"");
  assert.deepEqual(events.slice(-3),["pause","remove:src","load"]);
  controller.update(visible);
  assert.equal(video.src,"");
  await controller.play(local(),visible);
  controller.update({...visible,view:"wallpaperLocal"});
  assert.equal(video.src,"");
  controller.dispose();
});

test("preview rejects hidden, untrusted or absent media, including pending play after disposal", async () => {
  assert.equal(typeof model.createWallpaperPreviewController,"function");
  const {video,controller,visible}=previewFixture();
  assert.equal(await controller.play(local(),{...visible,documentVisible:false}),false);
  assert.equal(await controller.play(local({url:"file:///C:/secret.mp4"}),visible),false);
  assert.equal(await controller.play(local({kind:"image"}),visible),false);
  assert.equal(video.src,"");
  let settle;
  video.play=()=>new Promise(resolve=>{settle=resolve;});
  const pending=controller.play(local(),visible);
  controller.dispose();
  settle();
  assert.equal(await pending,false);
  assert.equal(video.src,"");
});

test("preview releases a removed selection and reports failed play without retaining its source", async () => {
  const {video,controller,visible}=previewFixture();
  await controller.play(local(),visible);
  controller.update({...visible,id:""});
  assert.equal(video.src,"");
  video.play=()=>Promise.reject(Error("decode"));
  assert.equal(await controller.play(local(),visible),false);
  assert.equal(video.src,"");
});

test("image detail acquires the full media source and hiding releases the image decoder", async () => {
  const image={src:"",decodes:0,decode(){this.decodes++;return Promise.resolve();},
    removeAttribute(name){if(name==="src")this.src="";}};
  const controller=model.createWallpaperPreviewController({getVideo:()=>null,getImage:()=>image});
  const visible={view:"wallpaperDetail",nativeVisible:true,documentVisible:true,id:"library-1"};
  const full="https://lume-wallpaper.local/full-image.jpg";
  assert.equal(await controller.play(local({kind:"image",thumbnail:"https://lume-wallpaper.local/thumb.jpg",url:full}),visible),true);
  assert.equal(image.src,full);
  assert.equal(image.decodes,1);
  controller.update(visible);
  assert.equal(image.decodes,1);
  controller.update({...visible,documentVisible:false});
  assert.equal(image.src,"");
});

test("wallpaper CSP permits only trusted local media mappings", async () => {
  const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
  const images=html.match(/img-src ([^;]+);/)[1].split(/\s+/);
  assert.deepEqual(images,["'self'","data:","https://lume-wallpaper.local","http://127.0.0.1:*"]);
  assert.match(html,/media-src https:\/\/lume-wallpaper\.local http:\/\/127\.0\.0\.1:\*;/);
  assert.match(html,/connect-src 'self' http:\/\/127\.0\.0\.1:\*;/);
  assert.doesNotMatch(html,/media-src\s+\*|img-src[^;]*https:;/);
});

test("removal stays locked across preview and display updates until the target disappears or fails", () => {
  let state=ready({revision:4,libraryRevision:2});
  state=reduce(state,{type:"wallpaper-select",source:"local",id:"library-1"});
  state=reduce(state,{type:"wallpaper-remove-request",id:"library-1",title:"My video"});
  assert.equal(state.wallpaperRemoval.status,"confirming");
  state=reduce(state,{type:"wallpaper-remove-confirm"});
  assert.equal(state.wallpaperRemoval.status,"pending");
  const locked=state;
  // EndPreview and normal display revisions arrive before the remove reply.
  state=reduce(state,{type:"host",message:message({revision:5,libraryRevision:2})});
  assert.equal(state.wallpaperRemoval.status,"pending");
  state=reduce(state,{type:"host",message:message({revision:6,libraryRevision:2,
    displays:[display({state:"playing",wallpaperId:"library-1"})]})});
  assert.equal(state.wallpaperRemoval.status,"pending");
  assert.match(wallpaperDetail(state),/data-wallpaper-action="remove"[^>]*disabled/);
  // A preview error does not count as a remove failure.
  state=reduce(state,{type:"host",message:message({revision:7,error:"WALLPAPER_PLAYER_EXITED",
    libraryRevision:2})});
  assert.equal(state.wallpaperRemoval.status,"pending");
  // Timeout keeps the lock but exposes a retry path until a fresh snapshot arrives.
  state=reduce(state,{type:"wallpaper-remove-timeout",id:"library-1"});
  assert.equal(state.wallpaperRemoval.status,"timeout");
  assert.match(wallpaperDetail(state),/data-wallpaper-action="checkRemoval"/);
  const {library:ignored,...withoutLibrary}=message({revision:8,libraryRevision:2});
  state=reduce(state,{type:"host",message:withoutLibrary});
  assert.equal(state.wallpaperRemoval.status,"timeout");
  state=reduce(state,{type:"host",message:{...withoutLibrary,revision:9,libraryRevision:3,
    libraryDelta:{fromRevision:2,toRevision:3,upsert:[],remove:["library-1"]}}});
  assert.equal(state.wallpaperRemoval.status,"removed");
  assert.deepEqual(state.wallpaper.library,[]);
  // An explicit removal failure unlocks the button.
  let failed=reduce(locked,{type:"host",message:message({revision:5,error:"WALLPAPER_FILE_BUSY",libraryRevision:2})});
  assert.equal(failed.wallpaperRemoval.status,"idle");
  assert.equal(failed.wallpaperStatus,"error");
});
