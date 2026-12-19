import {t} from './localization.js';
import {escapeHTML as h} from './dom.js';

// A route owns both the pending import and its error UI. Late completions
// cannot replace a newer page, even if the user has returned to the same view.
export function createPageRouter(content,{back}) {
  let generation=0,retry=null;
  function invalidate(){++generation;retry=null;}
  function begin(){
    invalidate();
    const ticket=generation;
    return ()=>ticket===generation;
  }
  function failed(title,again){
    retry=again;
    content.innerHTML=`<section class="management-layout page-load-error">
      <h1>${h(title)}</h1><p role="alert">${t('页面资源加载失败，请重试','Could not load the page resources. Try again.')}</p>
      <div class="page-load-actions"><button type="button" data-route-action="retry">${t('重试','Retry')}</button>
      <button type="button" data-route-action="back">${t('返回','Back')}</button></div></section>`;
  }
  function click(event){
    const action=event.target.closest('[data-route-action]')?.dataset.routeAction;
    if(!action)return;
    const next=action==='retry'?retry:back;
    invalidate();next?.();
  }
  content.addEventListener('click',click);
  return {begin,invalidate,failed,dispose(){invalidate();content.removeEventListener('click',click);}};
}

// Chromium caches failed module fetches for the life of a document. Only
// retry the explicitly requested, allowlisted entry point with a fresh URL.
export function retryableImport(load,reload) {
  let attempts=0;
  return ()=>{
    const current=attempts;
    return (current?reload(current):load()).catch(error=>{attempts=current+1;throw error;});
  };
}
