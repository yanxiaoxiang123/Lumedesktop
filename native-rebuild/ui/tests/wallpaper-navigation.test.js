import test from "node:test";
import assert from "node:assert/strict";
import {createWallpaperScrollMemory} from "../wallpaper-navigation.js";
import {initialState} from "../state.js";

function fixture() {
  const grid={scrollTop:0};
  return {grid,querySelector:selector=>selector===".wallpaper-grid"?grid:null};
}
test("returning from detail restores the local wallpaper list position",()=>{
  const memory=createWallpaperScrollMemory(),root=fixture(),state=initialState();
  state.view="wallpaperLocal";
  state.wallpaperBrowse.local.page=3;
  memory.restore(root,state);
  root.grid.scrollTop=1250;
  memory.capture(root);
  memory.restore(root,{...state,view:"wallpaperDetail"});
  memory.restore(root,{...state,view:"wallpaperLocal"});
  assert.equal(root.grid.scrollTop,1250);
});
test("pagination and filtering reset scroll without reusing a stale list position",()=>{
  const memory=createWallpaperScrollMemory(),root=fixture(),state=initialState();
  state.view="wallpaperLocal";
  memory.restore(root,state);
  root.grid.scrollTop=900;
  memory.capture(root);
  state.wallpaperBrowse.local={kind:"image",query:"",page:1};
  memory.restore(root,state);
  assert.equal(root.grid.scrollTop,0);
  root.grid.scrollTop=300;
  memory.capture(root);
  memory.reset();
  memory.capture(root);
  memory.restore(root,state);
  assert.equal(root.grid.scrollTop,0);
});
test("search index cache can be released without losing query or page state",async()=>{
  const {searchWallpapers,wallpaperCollection,releaseWallpaperSearchIndexes}=await import("../wallpapers.js");
  const state=initialState();
  state.wallpaper.library=[{id:"1",title:"Forest",kind:"video",description:"Trees",missing:false},{id:"2",title:"Ocean",kind:"image",missing:false}];
  state.wallpaper.libraryLoaded=true;state.wallpaperLibraryStatus="loaded";state.query="for";
  assert.equal(searchWallpapers(state).length,1);
  const before=wallpaperCollection(state);assert.equal(before.items.length,2);
  releaseWallpaperSearchIndexes();
  assert.equal(searchWallpapers(state).length,1);
  assert.equal(state.query,"for");assert.equal(wallpaperCollection(state).items.length,2);
});
test("search results retain their position and a new query starts at the top",()=>{
  const memory=createWallpaperScrollMemory(),root=fixture();
  const state={...initialState(),view:"search",query:"forest"};
  memory.restore(root,state);
  root.grid.scrollTop=640;
  memory.capture(root);
  memory.restore(root,{...state,view:"wallpaperDetail"});
  memory.restore(root,state);
  assert.equal(root.grid.scrollTop,640);
  memory.restore(root,{...state,query:"space"});
  assert.equal(root.grid.scrollTop,0);
});
