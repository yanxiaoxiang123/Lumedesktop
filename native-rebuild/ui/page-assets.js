import {retryableImport} from './page-router.js';
import {ensurePageStyles} from './startup.js';

// Lazy page assets: wallpaper pages, their stylesheet bundle and the optional
// UI controls are fetched only when their page is opened.
export function createPageAssets({ensureStyles=ensurePageStyles}={}) {
  let libraryStylesReady=false,libraryStylesLoading=null;
  let pagesModule=null,pagesLoading=null,actions=null,actionsLoading=null;
  const loadActions=retryableImport(()=>import('./wallpaper-actions.js'),n=>import(`./wallpaper-actions.js?retry=${n}`));
  const load=retryableImport(()=>import('./wallpaper-pages.js'),n=>import(`./wallpaper-pages.js?retry=${n}`));
  const loadPages=()=>{
    if(pagesModule)return Promise.resolve(pagesModule);
    if(!pagesLoading){
      pagesLoading=load().then(module=>{
        pagesModule=module;return module;
      }).catch(error=>{pagesLoading=null;throw error;});
    }
    return pagesLoading;
  };
  const loadStyles=()=>{
    if(libraryStylesReady)return Promise.resolve();
    if(!libraryStylesLoading){
      libraryStylesLoading=ensureStyles(document,'library').then(()=>{libraryStylesReady=true;})
        .catch(error=>{libraryStylesLoading=null;throw error;});
    }
    return libraryStylesLoading;
  };
  return {
    get module(){return pagesModule;},
    get actions(){return actions;},
    get stylesReady(){return libraryStylesReady;},
    loadPages,loadStyles,
    async prepare(view) {
      const tasks=[];
      if(['wallpaperLocal','search','wallpaperDetail'].includes(view)){
        if(!actions){
          actionsLoading??=loadActions().then(module=>{actions=module;}).catch(error=>{actionsLoading=null;throw error;});
          tasks.push(actionsLoading);
        }
        if(!libraryStylesReady)tasks.push(loadStyles());
        if(view!=='search'&&!pagesModule)tasks.push(loadPages());
      }
      if(tasks.length)await Promise.all(tasks);
    },
    syncWallpaperControls(root,state,playing){pagesModule?.syncWallpaperControls(root,state,playing);},
    updateWallpaperPreviewButton(root,playing){pagesModule?.updateWallpaperPreviewButton(root,playing);},
  };
}
