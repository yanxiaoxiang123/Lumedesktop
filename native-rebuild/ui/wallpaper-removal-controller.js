import {escapeHTML as h} from './dom.js';
import {t} from './localization.js';

// Keep modal focus and host confirmation independent of page navigation.
export function createWallpaperRemovalController({bridge,content,getState,dispatch,showNotice,
  stopPreview,onBeforeSubmit,checkSnapshot,getSelectedTitle,isDisposed,syncControls}) {
  let dialog=null,timer=null;
  const clearTimer=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
  const background=content.closest?.('#app');
  const keydown=event=>{
    if(!dialog)return;
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();cancel();
    }else if(event.key==='Tab'){
      event.preventDefault();event.stopPropagation();
      const controls=[...dialog.querySelectorAll('button')];
      const current=controls.indexOf(document.activeElement);
      controls[(current+(event.shiftKey?-1:1)+controls.length)%controls.length].focus();
    }else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
      event.preventDefault();event.stopPropagation();
    }
  };
  const close=()=>{
    if(!dialog)return;
    window.removeEventListener('keydown',keydown,true);
    dialog.remove();dialog=null;
    if(background)background.inert=false;
  };
  const cancel=()=>{
    const confirming=getState().wallpaperRemoval?.status==='confirming';
    close();
    if(confirming)dispatch({type:'wallpaper-remove-cancel'});
    content.querySelector('[data-wallpaper-action="remove"]')?.focus({preventScroll:true});
  };
  const check=()=>{
    const {id,status}=getState().wallpaperRemoval;
    if(isDisposed()||!['pending','timeout'].includes(status))return;
    clearTimer();
    dispatch({type:'wallpaper-remove-check',id});
    const unconfirmed=()=>{
      timer=null;
      if(!isDisposed())dispatch({type:'wallpaper-remove-timeout',id});
    };
    timer=setTimeout(unconfirmed,6000);
    if(!checkSnapshot()){clearTimer();unconfirmed();}
  };
  const submit=()=>{
    const removal=getState().wallpaperRemoval;
    if(removal?.status!=='confirming')return;
    dispatch({type:'wallpaper-remove-confirm'});
    const pending=getState().wallpaperRemoval;
    if(pending?.status!=='pending'){cancel();return;}
    if(onBeforeSubmit)onBeforeSubmit();
    stopPreview();
    if(!bridge.wallpaper('remove',{id:pending.id})){
      dispatch({type:'wallpaper-remove-failure',id:pending.id});
      showNotice(t('宿主未连接，无法移除壁纸','Host disconnected. The wallpaper could not be removed.'));
      return;
    }
    if(getState().wallpaperRemoval===pending)timer=setTimeout(check,6000);
  };
  const open=()=>{
    if(dialog)return;
    const state=getState(),removal=state.wallpaperRemoval;
    if(removal?.status!=='confirming')return;
    const title=removal.title||getSelectedTitle()||t('这张壁纸','this wallpaper');
    const overlay=document.createElement('div');
    overlay.className='wallpaper-remove-overlay';
    overlay.dataset.wallpaperRemoveDialog='';
    overlay.innerHTML=`<div class="wallpaper-remove-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wallpaper-remove-title" aria-describedby="wallpaper-remove-name wallpaper-remove-description">
      <h2 id="wallpaper-remove-title">${h(t('移除壁纸？','Remove wallpaper?'))}</h2>
      <div class="wallpaper-remove-body"><p class="wallpaper-remove-name" id="wallpaper-remove-name">${h(title)}</p>
      <p id="wallpaper-remove-description">${h(t('将从 Silkdesk 壁纸库中删除该壁纸的文件副本。导入时的原始文件不会被删除。',"This deletes the wallpaper's file copy from the Silkdesk wallpaper library. Your original imported file will not be deleted."))}</p>
      </div><div class="wallpaper-remove-actions">
        <button type="button" class="wallpaper-remove-cancel" data-wallpaper-remove-cancel>${h(t('取消','Cancel'))}</button>
        <button type="button" class="wallpaper-remove-confirm" data-wallpaper-remove-confirm>${h(t('移除壁纸','Remove wallpaper'))}</button>
      </div>
    </div>`;
    overlay.addEventListener('click',event=>{
      if(event.target===overlay||event.target.closest('[data-wallpaper-remove-cancel]'))cancel();
      else if(event.target.closest('[data-wallpaper-remove-confirm]'))submit();
    });
    document.body.append(overlay);
    dialog=overlay;
    if(background)background.inert=true;
    window.addEventListener('keydown',keydown,true);
    overlay.querySelector('[data-wallpaper-remove-cancel]')?.focus({preventScroll:true});
  };
  const leavePending=(previous,next)=>{
    if(!['pending','checking','timeout'].includes(next.wallpaperRemoval?.status) &&
       ['pending','checking','timeout'].includes(previous.wallpaperRemoval?.status)) {
      clearTimer();close();
    }
  };
  return {
    open,
    cancel,
    submit,check,
    close,
    leavePending,
    reconcile(next) {
      if(next.wallpaperRemoval?.status!=='confirming')close();
      if(next.wallpaperRemoval?.status==='confirming')open();
      syncControls();
    },
    clearTimer,
    dispose(){clearTimer();close();},
  };
}
