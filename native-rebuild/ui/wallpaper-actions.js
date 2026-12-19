import {mountWallpaperImages} from './wallpaper-images.js';
import {createWallpaperPreloader} from './wallpaper-preloader.js';
import {mountWallpaperDrop} from './wallpaper-drop.js';
import {createWallpaperScrollMemory} from './wallpaper-navigation.js';
import {wallpaperPreloadTargets} from './wallpapers.js';
export {wallpaperCollection,wallpaperImportFeedback,wallpaperNotice} from './wallpapers.js';
export {search} from './search-page.js';
export {mountSearchGrid} from './search-grid.js';
import {selectedWallpaper,createWallpaperPreviewController,wallpaperNotice} from './wallpapers.js';
import {createWallpaperRemovalController} from './wallpaper-removal-controller.js';
import {t} from './localization.js';

export function createWallpaperActions({content,bridge,dispatch,getState,isDisposed,showNotice,dismissNotice,select,
  updateVisibility,updateWallpaperPreviewButton,syncWallpaperControls,checkSnapshot,reload,layout,focusSearch}) {
  const wallpaperPreloader=createWallpaperPreloader();
  const wallpaperScroll=createWallpaperScrollMemory();

  const unmountWallpaperImages=mountWallpaperImages(content,{bridge});
  const unmountWallpaperDrop=mountWallpaperDrop(document,{
    isEnabled:()=>{
      const state=getState();
      return state.view==='wallpaperLocal'&&state.wallpaper.status!=='busy'&&state.wallpaperLibraryStatus==='loaded'&&
        ['idle','error'].includes(state.wallpaperStatus);
    },
    onError:text=>showNotice(text==="一次最多导入 32 个壁纸文件"
      ? t("一次最多导入 32 个壁纸文件","You can import up to 32 wallpaper files at a time.") : text),
    onFiles:files=>{
      if (bridge.dropFiles(files)) {
        dismissNotice();
        dispatch({type:"request",scope:"wallpaper",key:"import",files:files.map(file=>file.name)});
      } else showNotice(t("无法接收拖入的文件，请使用添加壁纸或更新 WebView2 Runtime","Could not receive dropped files. Use Add wallpaper or update WebView2 Runtime."));
    },
  });
  let wallpaperPreviewLease=null,wallpaperPreviewIntent=null;
  const listeners=[];
  function listen(node,type,fn,capture=false){
    node.addEventListener(type,fn,capture);
    listeners.push(()=>node.removeEventListener(type,fn,capture));
  }
  function previewStatus(text){
    const line=content.querySelector('.wallpaper-preview-status');
    if(line){line.textContent=text;line.hidden=!text;}
  }
  const wallpaperPreview=createWallpaperPreviewController({
    getVideo:()=>content.querySelector(".wallpaper-preview-video"),
    getImage:()=>content.querySelector(".wallpaper-detail-poster"),
    onChange:playing=>updateWallpaperPreviewButton(content,playing),
    onError:failWallpaperPreview,
  });
  const removalController=createWallpaperRemovalController({bridge,content,getState,checkSnapshot,dispatch,showNotice,
    stopPreview:()=>stopWallpaperPreview(),
    onBeforeSubmit:()=>{if(wallpaperPreviewIntent)wallpaperPreviewIntent.wantsPlay=false;},
    getSelectedTitle:()=>selectedWallpaper(getState())?.title,isDisposed,
    syncControls:()=>syncWallpaperControls(content,getState(),wallpaperPreview.playing)});
  function reset(){
    const state=getState();
    stopWallpaperPreview();
    const previewItem=state.view==="wallpaperDetail" ? selectedWallpaper(state) : null;
    if(previewItem && wallpaperPreviewIntent?.selectionId===previewItem.id)return;
    wallpaperPreviewIntent=previewItem && ["video","image"].includes(previewItem.kind)
      ? {selectionId:previewItem.id,wantsPlay:true,failed:false} : null;
  }
  function update(visible){
    const state=getState();
    unmountWallpaperImages.setVisible(visible);
    wallpaperPreloader.setVisible(visible);
    if(visible)wallpaperPreloader.warm(wallpaperPreloadTargets(state));
    const previewItem=state.view==='wallpaperDetail'?selectedWallpaper(state):null;
    const canPreview=visible && state.view==="wallpaperDetail" && ["video","image"].includes(previewItem?.kind) &&
      !previewItem.missing && state.wallpaperStatus!=="unavailable";
    wallpaperPreview.update({
      nativeVisible:state.visible,documentVisible:document.visibilityState==="visible",
      view:state.view,id:previewItem && !previewItem.missing ? previewItem.id : "",
    });
    if (wallpaperPreviewLease && (!canPreview ||
      previewItem?.id!==wallpaperPreviewLease.selectionId)) stopWallpaperPreview();
    if (canPreview && wallpaperPreviewIntent?.wantsPlay && !wallpaperPreviewIntent.failed &&
      wallpaperPreviewIntent.selectionId===previewItem.id && !wallpaperPreviewLease) beginWallpaperPreview(previewItem);
  }
  function stopWallpaperPreview() {
    const leased=wallpaperPreviewLease!==null;
    clearTimeout(wallpaperPreviewLease?.timer);
    previewStatus('');
    wallpaperPreviewLease=null;
    wallpaperPreview.stop();
    if (leased) bridge.wallpaper("endPreview");
  }
  function failWallpaperPreview(text) {
    if (wallpaperPreviewIntent) wallpaperPreviewIntent.failed=true;
    stopWallpaperPreview();
    previewStatus(text);
  }
  function beginWallpaperPreview(item) {
    previewStatus(t('正在加载预览…','Loading preview…'));
    const lease={selectionId:item.id,revision:getState().wallpaper.revision,mediaUrl:''};
    wallpaperPreviewLease=lease;
    lease.timer=setTimeout(()=>{
      if(wallpaperPreviewLease===lease)failWallpaperPreview(t('暂时无法加载预览，请稍后重试','Preview unavailable. Try again later.'));
    },12000);
    if (!bridge.wallpaper("preview",{id:item.libraryItem?.id || item.id}))
      failWallpaperPreview(t("宿主未连接，无法播放预览","Host disconnected. Preview playback is unavailable."));
  }
  function wallpaperPreviewSurface() {
    const state=getState();
    return {
      nativeVisible:state.visible,
      documentVisible:document.visibilityState==="visible",
      view:state.view,
      id:selectedWallpaper(state)?.id || "",
    };
  }
  function continueWallpaperPreview() {
    const state=getState();
    const lease=wallpaperPreviewLease;
    if (!lease || state.wallpaper.revision<=lease.revision) return;
    const item=selectedWallpaper(state);
    if (!item || item.missing) {stopWallpaperPreview();return;}
    if (lease.mediaUrl) {
      if (item.url && item.url!==lease.mediaUrl) {
        stopWallpaperPreview();
        beginWallpaperPreview(item);
      }
      return;
    }
    if (state.wallpaper.error) {
      failWallpaperPreview(wallpaperNotice(state) || t("壁纸预览暂时不可用，请重试","Wallpaper preview is temporarily unavailable. Please try again."));
      return;
    }
    if (!item.url) return;
    clearTimeout(lease.timer);
    lease.mediaUrl=item.url;
    void wallpaperPreview.play(item,wallpaperPreviewSurface(),{reportError:false}).then(playing=>{
      if(playing && wallpaperPreviewLease===lease)previewStatus('');
      if (!playing && wallpaperPreviewLease===lease)
        failWallpaperPreview(t("预览播放失败，请检查媒体文件","Preview playback failed. Check the media file."));
    });
  }
  function requestWallpaper(action,fields={}) {
    if (getState().wallpaperStatus==="saving" && action!=="stopAll") return false;
    if (bridge.wallpaper(action,fields)) {
      dispatch({type:"request",scope:"wallpaper",key:action});
      return true;
    }
    dispatch({type:"unavailable",scope:"wallpaper"});
    return false;
  }
  function setWallpaperPanel(panel,{restoreFocus=false}={}) {
    const previous=getState().wallpaperPanel;
    dispatch({type:"wallpaper-panel",panel});
    if (panel) {
      const overlay=content.querySelector(`[data-wallpaper-overlay="${panel}"]`);
      (panel==="targets" ? overlay?.querySelector("button:not(:disabled)") : overlay)?.focus({preventScroll:true});
    } else if (restoreFocus && previous) {
      content.querySelector(`[data-wallpaper-panel="${previous}"]`)?.focus({preventScroll:true});
    }
  }
  function closeWallpaperSelectMenus() {
    content.querySelectorAll(".wallpaper-select-menu:not([hidden])").forEach(menu => {
      menu.hidden = true;
      menu.closest(".wallpaper-select")?.querySelector(".wallpaper-select-trigger")?.setAttribute("aria-expanded","false");
    });
  }
  function wallpaperAction(button) {
    const state=getState();
    const action=button.dataset.wallpaperAction;
    if(action==='checkRemoval'){removalController.check();return;}
    if(action==='reload'){reload();return;}
    if(action==='clearFilter'){
      dispatch({type:'wallpaper-filter',kind:'all',query:''});
      content.querySelector('.wallpaper-select-trigger')?.focus();return;
    }
    if(action==='clearSearch'){dispatch({type:'search',query:''});focusSearch();return;}
    if(action==='jump'){
      button.closest('.wallpaper-pagination').classList.add('jumping');
      const jump=content.querySelector('#wallpaper-page-jump');jump.focus();jump.select();return;
    }
    if (action==="preview") {
      if (wallpaperPreview.playing || wallpaperPreviewLease) {
        if (wallpaperPreviewIntent) wallpaperPreviewIntent.wantsPlay=false;
        stopWallpaperPreview();
      }
      else {
        const item=selectedWallpaper(state);
        if (!item) return;
        wallpaperPreviewIntent={selectionId:item.id,wantsPlay:true,failed:false};
        updateVisibility();
      }
    } else if (action==="remove") {
      if (["pending","timeout","checking"].includes(state.wallpaperRemoval?.status)) return;
      const id=button.dataset.wallpaperId;
      if (!id) return;
      const item=selectedWallpaper(state);
      dispatch({type:"wallpaper-remove-request",id,title:item?.title || "",
        selection:state.wallpaperSelection ? {...state.wallpaperSelection} : null});

    } else if (action==="apply" || action==="applyAll") {
      dispatch({type:"wallpaper-apply-target",target:action==="applyAll"?"all":"display"});
      if (action==="apply") dispatch({type:"wallpaper-display",display:button.dataset.wallpaperDisplay});
      setWallpaperPanel(null,{restoreFocus:true});
      requestWallpaper(action,{id:button.dataset.wallpaperId,
        ...(action==="apply"?{display:button.dataset.wallpaperDisplay}:{})});
    }
    else if (["pause","resume","stop"].includes(action)) {
      setWallpaperPanel(null,{restoreFocus:true});
      requestWallpaper(action,{display:button.dataset.wallpaperDisplay || state.wallpaperDisplay});
    }
    else if (action==="pauseFullscreen") requestWallpaper(action,{value:!state.wallpaper.pauseFullscreen});
    else if (["import","stopAll"].includes(action)) requestWallpaper(action);
  }
  function click(button){
    const state=getState();
    if (button.dataset.wallpaperSelectTrigger) {
      const selectRoot=button.closest("[data-wallpaper-select]");
      const menu=selectRoot?.querySelector(".wallpaper-select-menu");
      const open=!!menu && !menu.hidden;
      closeWallpaperSelectMenus();
      if (menu) {
        menu.hidden=open;
        if(!open){layout();menu.querySelector('[aria-selected=true]')?.focus({preventScroll:true});}
        button.setAttribute("aria-expanded",String(!open));
      }
    } else if (button.dataset.wallpaperOption) {
      const selectRoot=button.closest("[data-wallpaper-select]");
      const select=selectRoot?.querySelector(".wallpaper-select-native");
      if (select && !select.disabled) {
        select.value=button.dataset.value;
        select.dispatchEvent(new Event("change",{bubbles:true}));
      }
      closeWallpaperSelectMenus();
    } else if (button.dataset.wallpaperPanel) {
      setWallpaperPanel(state.wallpaperPanel===button.dataset.wallpaperPanel?null:button.dataset.wallpaperPanel,
        {restoreFocus:true});
    } else if (button.dataset.wallpaperAction) {
      wallpaperAction(button);
    } else if (button.dataset.wallpaperPage !== undefined) {
      const selector=button.matches('.wallpaper-page-next')?'.wallpaper-page-next':'.wallpaper-page-previous';
      dispatch({type:'wallpaper-page',page:Number(button.dataset.wallpaperPage)});
      const next=content.querySelector(selector+':enabled')??content.querySelector('.wallpaper-page-compact');
      (next?.offsetWidth?next:content.querySelector('[aria-current=page]'))?.focus({preventScroll:true});
    } else if (button.dataset.wallpaperId && button.dataset.wallpaperSource) {
      select(button.dataset.wallpaperId,button.dataset.wallpaperSource);
      dispatch({type:"navigate",view:"wallpaperDetail"});
    } else return false;
    return true;
  }
  listen(document,"click",event=>{
    if (!event.target.closest("[data-wallpaper-select]")) closeWallpaperSelectMenus();
  });
  listen(document,"click",event=>{
    const state=getState(),panel=state.wallpaperPanel;
    if (!panel || state.view!=="wallpaperDetail" ||
      event.target.closest("[data-wallpaper-panel], [data-wallpaper-overlay]")) return;
    setWallpaperPanel(null,{restoreFocus:true});
  });
  function closeJump(){
    const pager=content.querySelector('.wallpaper-pagination.jumping');
    if(!pager)return;
    pager.classList.remove('jumping');
    pager.querySelector('.wallpaper-page-compact')?.focus({preventScroll:true});
  }
  listen(content,'focusout',event=>{
    if(event.target.id==='wallpaper-page-jump'&&event.target.isConnected)closeJump();
  });
  listen(document,'keydown',event=>{
    const state=getState();
    if(event.isComposing||event.keyCode===229||state.wallpaperRemoval?.status==='confirming')return;
    if(event.target.id==='wallpaper-page-jump'){
      if(event.key==='Escape'){
        event.preventDefault();event.target.value=event.target.defaultValue;closeJump();
      }else if(event.key==='Enter'){
        event.preventDefault();event.target.blur();closeJump();
      }
      return;
    }
    const filter=content.querySelector('.wallpaper-select-menu:not([hidden])');
    if(filter){
      if(event.key==='Escape'){
        event.preventDefault();closeWallpaperSelectMenus();content.querySelector('.wallpaper-select-trigger')?.focus();
      }else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
        const options=[...filter.querySelectorAll('button')];
        const i=options.indexOf(document.activeElement);
        event.preventDefault();options[event.key==='Home'?0:event.key==='End'?options.length-1:
          (i+(event.key==='ArrowDown'?1:-1)+options.length)%options.length]?.focus();
      }
      return;
    }
    if (state.view!=="wallpaperDetail" || !state.wallpaperPanel) return;
    if (event.key==="Escape") {
      event.preventDefault();
      setWallpaperPanel(null,{restoreFocus:true});
    } else if (state.wallpaperPanel==="targets" && ["ArrowDown","ArrowUp","Home","End"].includes(event.key)) {
      const buttons=[...content.querySelectorAll("#wallpaper-target-menu button:not(:disabled)")];
      if (!buttons.length) return;
      event.preventDefault();
      const current=buttons.indexOf(document.activeElement);
      const index=event.key==="Home"?0:event.key==="End"?buttons.length-1:
        (current+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length;
      buttons[index].focus();
    }
  });
  listen(content,"error",event=>{
    if (event.target.matches?.(".wallpaper-preview-video")) {
      if (wallpaperPreviewLease?.mediaUrl && event.target.currentSrc===wallpaperPreviewLease.mediaUrl)
        failWallpaperPreview(t("预览播放失败，请检查媒体文件","Preview playback failed. Check the media file."));
    }
  },true);
  listen(window,'resize',layout);
  listen(content,'scroll',event=>{if(event.target.closest?.('.wallpaper-detail-bar,.library-tools')&&!event.target.matches?.('[role=menu],[role=listbox]'))layout();},true);
  return {reset,update,click,continueWallpaperPreview,removalController,scroll:wallpaperScroll,
    release(){wallpaperPreloader.setVisible(false);},
    get playing(){return wallpaperPreview.playing;},
    dispose(){
      listeners.forEach(remove=>remove());
      removalController.dispose();stopWallpaperPreview();
      unmountWallpaperImages();unmountWallpaperDrop();wallpaperPreloader.dispose();
    },
  };
}
