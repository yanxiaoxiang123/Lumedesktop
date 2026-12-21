import {nativeCardFile,validWallpaperMediaUrl} from "./bridge.js";
import {t} from "./localization.js";

export const wallpaperPageSize = 36;

export const WALLPAPER_INITIAL_PRELOAD_COUNT = 8;

export function wallpaperThumbnailUrl(item) {
  if (!item) return "";
  if (validWallpaperMediaUrl(item.thumbnail)) return item.thumbnail;
  return item.kind==="image" && validWallpaperMediaUrl(item.url) ? item.url : "";
}

export function wallpaperPreloadTargets(state) {
  const targets=[];
  const seen=new Set();
  if (state?.view==="wallpaperLocal") {
    const collection=wallpaperCollection(state);
    for (const item of collection.items.slice(0,WALLPAPER_INITIAL_PRELOAD_COUNT)) {
      const url=wallpaperThumbnailUrl(item);
      if (!url || seen.has(url) || item.missing || nativeCardFile(item)) continue;
      seen.add(url);
      targets.push({kind:"thumbnail",url,source:url});
    }
  }
  return targets;
}

// A full host revision replaces the array. Display-only updates reuse it.
// Keep only the last query per surface and never pin a previous library.
let indexes=new WeakMap();
export function releaseWallpaperSearchIndexes(){indexes=new WeakMap();}
function indexFor(items) {
  let index=indexes.get(items);
  if(!index) {index={};indexes.set(items,index);}
  return index;
}
function matches(items,query,kind,global) {
  const q=query.trim().toLocaleLowerCase();
  if(!q && kind==="all")return items;
  const cache=indexFor(items),slot=global?"global":"local";
  const previous=cache[slot];
  if(previous?.q===q && previous.kind===kind)return previous.matches;
  if(q && !cache.titles)cache.titles=items.map(item=>item.title.toLocaleLowerCase());
  const filtered=items.filter((item,i)=>(kind==="all"||item.kind===kind) &&
    (!q || cache.titles[i].includes(q) || (global && item.description &&
      (item.title+" "+item.description).toLocaleLowerCase().includes(q))));
  cache[slot]={q,kind,matches:filtered};
  return filtered;
}
export function searchWallpapers(state) {
  return matches(state.wallpaper.library,state.query,"all",true);
}
export function wallpaperCollection(state) {
  const filter=state.wallpaperBrowse.local;
  const all=state.wallpaper.library, cache=indexFor(all);
  const previous=cache.page;
  if(previous && previous.kind===filter.kind && previous.query===filter.query &&
    previous.page===filter.page)return previous;
  const filtered=matches(all,filter.query,filter.kind,false);
  const pages=Math.max(1,Math.ceil(filtered.length/wallpaperPageSize));
  const page=Math.min(filter.page,pages);
  return cache.page={source:"local",...filter,page,pages,total:filtered.length,
    items:filtered.slice((page-1)*wallpaperPageSize,page*wallpaperPageSize)};
}

export function selectedWallpaper(state) {
  const selection=state.wallpaperSelection;
  if (!selection || selection.source !== "local") return null;
  const items=state.wallpaper.library;
  const index=indexFor(items);
  if(!index.ids)index.ids=new Map(items.map(item=>[item.id,item]));
  const item=index.ids.get(selection.id);
  if (!item) return null;
  return {...item,source:"local",libraryItem:item,
    width:item.width || 0,height:item.height || 0,
    missing:!!item.missing};
}

export function wallpaperPages(page, total) {
  if (total <= 7) return Array.from({length:total},(_,index)=>index+1);
  const chosen=new Set([1,total,page-1,page,page+1]);
  if (page <= 3) [2,3,4,5].forEach(value=>chosen.add(value));
  if (page >= total-2) [total-4,total-3,total-2,total-1].forEach(value=>chosen.add(value));
  const numbers=[...chosen].filter(value=>value>=1 && value<=total).sort((a,b)=>a-b);
  return numbers.flatMap((value,index)=>index && value-numbers[index-1]>1 ? ["…",value] : [value]);
}

export function wallpaperBytes(value) {
  if (!value) return "";
  if (value >= 1024*1024*1024) return `${(value/(1024*1024*1024)).toFixed(1)} GB`;
  if (value >= 1024*1024) return `${(value/(1024*1024)).toFixed(1)} MB`;
  return `${Math.max(1,Math.round(value/1024))} KB`;
}

// A batch reply contains only its first error. Report additions by library ID,
// never by subtracting failures from the number of dropped files.
export function wallpaperImportFeedback(state) {
  const {files=[],library}=state.wallpaperImport;
  const previous=new Set(library.map(item=>item.id));
  const added=state.wallpaper.library.filter(item=>!previous.has(item.id)).map(item=>item.title);
  const unsupported=files.filter(name=>!/^.+\.(mp4|webm|mov|m4v|mkv|avi|jpe?g|png|webp|gif|bmp|avif)$/i.test(name));
  const parts=[];
  if(added.length)parts.push(t('库中新增','Added to library')+' '+added.join(', '));
  if(new Set(files).size<files.length)parts.push(t('存在同名文件，重复路径只导入一次','Some names repeat. Each file path is imported once.'));
  if(unsupported.length)parts.push(t('格式不支持','Unsupported format')+' '+unsupported.join(', '));
  const reason=wallpaperNotice(state);
  if(reason)parts.push(t('首个错误','First error')+' '+reason);
  return parts.join(' · ');
}

export function wallpaperNotice(state) {
  const wallpaper=state.wallpaper;
  if (state.wallpaperStatus === "unavailable") return t("宿主未连接，壁纸操作不可用","Host disconnected. Wallpaper operations are unavailable.");
  if (wallpaper.loadStatus === "failed") return t("壁纸库读取失败，请重试","Could not load the wallpaper library. Please try again.");
  if (wallpaper.error) return wallpaperError(wallpaper.error);
  if (wallpaper.loadStatus === "recovered") return t("壁纸库已从备份恢复","Wallpaper library restored from backup.");
  return "";
}

export function wallpaperError(error) {
  if (!error) return "";
  const messages={
    "WALLPAPER_PLAYER_EXITED":t("壁纸播放器意外退出，请点击“应用”重试",'The wallpaper player exited unexpectedly. Click "Apply" to try again.'),
    "WALLPAPER_RUNTIME_FAILED":t("壁纸服务异常，请重新启动 Silkdesk","The wallpaper service failed. Restart Silkdesk."),
    "WALLPAPER_BUSY":t("正在处理壁纸，请稍候","Processing wallpaper. Please wait."),
    "WALLPAPER_SAVE_FAILED":t("壁纸设置保存失败，请重试","Could not save wallpaper settings. Please try again."),
    "WALLPAPER_MEDIA_IN_USE":t("这张壁纸正在使用，请先停止壁纸和预览","This wallpaper is in use. Stop wallpaper playback and its preview first."),
    "WALLPAPER_FILE_BUSY":t("壁纸文件正在使用，请停止播放后重试","The wallpaper file is in use. Stop playback and try again."),
    "WALLPAPER_DISPLAY_MISSING":t("所选显示器已断开，请重新选择显示器","The selected display was disconnected. Select a display again."),
    "WALLPAPER_PLAYER_MISSING":t("播放器不可用，请检查安装文件","Player unavailable. Check the installation files."),
    "MPV_EXECUTABLE_NOT_FOUND":t("播放器不可用，请检查安装文件","Player unavailable. Check the installation files."),
    "WALLPAPER_FILE_MISSING":t("文件已丢失，请重新导入","File missing. Import it again."),
    "WALLPAPER_IMPORT_MISSING":t("文件已丢失，请重新选择文件","File missing. Select the file again."),
    "WALLPAPER_NOT_PLAYING":t("所选显示器尚未播放壁纸","No wallpaper is playing on the selected display."),
    "WALLPAPER_IMPORT_FORMAT":t("不支持此壁纸格式","This wallpaper format is not supported."),
    "WALLPAPER_IMPORT_LIMIT":t("一次最多导入 32 个壁纸文件","You can import up to 32 wallpaper files at a time."),
    "WALLPAPER_CANCELLED":t("操作已取消","Operation cancelled."),
    "WALLPAPER_MEDIA_SERVER":t("壁纸预览暂时不可用，请重试","Wallpaper preview is temporarily unavailable. Please try again."),
    "WALLPAPER_MEDIA_CAPABILITY":t("壁纸媒体暂时不可用，请重新应用","Wallpaper media is temporarily unavailable. Apply it again."),
    "WALLPAPER_SYSTEM_EFFECTS_DISABLED":t("此验证环境未启用桌面壁纸","Desktop wallpapers are disabled in this validation environment."),
    "player-unavailable":t("播放器不可用，请检查安装文件","Player unavailable. Check the installation files."),
    "missing-player":t("播放器不可用，请检查安装文件","Player unavailable. Check the installation files."),
    "player-start":t("壁纸启动失败，请重试","Could not start the wallpaper. Please try again."),
    "missing":t("文件已丢失，请重新导入","File missing. Please import it again."),
    "missing-file":t("文件已丢失，请重新导入","File missing. Please import it again."),
    "save":t("壁纸设置保存失败，请重试","Could not save wallpaper settings. Please try again."),
    "load":t("壁纸库读取失败，请重试","Could not load the wallpaper library. Please try again."),
    "busy":t("正在处理壁纸，请稍候","Processing wallpaper. Please wait."),
    "unsupported":t("不支持此壁纸格式","This wallpaper format is not supported."),
    "import":t("导入失败，请检查文件后重试","Import failed. Check the file and try again."),
    "cancelled":t("操作已取消","Operation cancelled."),
  };
  const code=error?.split(":",1)[0];
  if (messages[code]) return messages[code];
  if (/^WALLPAPER_(PROTECTION_|PROTECTED_FILE_)/.test(error)) return t("壁纸文件读取失败，请重新导入","Could not read the wallpaper file. Import it again.");
  if (/^WALLPAPER_IMPORT_/.test(error)) return t("导入失败，请检查文件后重试","Import failed. Check the file and try again.");
  if (/^WALLPAPER_LIBRARY_/.test(error)) return t("壁纸库操作失败，请重试","Wallpaper library operation failed. Please try again.");
  if (/^MPV_/.test(error)) return t("壁纸播放失败，请重新应用壁纸","Wallpaper playback failed. Apply the wallpaper again.");
  return messages[error] || (error ? t(`壁纸操作失败：${error}`,`Wallpaper operation failed: ${error}`) : "");
}

// Playback intent belongs to the page. This controller owns only the current
// media source and decoder, which are released whenever the surface is hidden.
export function createWallpaperPreviewController({getVideo,getImage=()=>null,onChange=()=>{},onError=()=>{},timeoutMs=12000}) {
  let active=null,generation=0;
  const visible=surface=>surface.nativeVisible && surface.documentVisible && surface.view === "wallpaperDetail";
  function stop() {
    generation++;
    if (!active) return;
    const {element,kind,previousSrc,cancel}=active;
    active=null;
    cancel?.();
    if (kind==="video") {
      if(element.dataset)delete element.dataset.ready;
      element.pause();
      element.removeAttribute("src");
      element.load();
    } else {
      element.removeAttribute("src");
      if (previousSrc) element.setAttribute("src",previousSrc);
    }
    onChange(false);
  }
  async function decodeImage(image) {
    if (typeof image.decode === "function") {
      await image.decode();
      return;
    }
    if (image.complete) return;
    await new Promise((resolve,reject)=>{
      const loaded=()=>{cleanup();resolve();};
      const failed=()=>{cleanup();reject(Error("image decode failed"));};
      const cleanup=()=>{
        image.removeEventListener?.("load",loaded);
        image.removeEventListener?.("error",failed);
      };
      image.addEventListener?.("load",loaded,{once:true});
      image.addEventListener?.("error",failed,{once:true});
    });
  }
  return {
    get playing() { return active?.playing===true; },
    async play(item,surface,{reportError=true}={}) {
      if (!visible(surface) || !["video","image"].includes(item?.kind) || item.missing ||
        !validWallpaperMediaUrl(item.url)) return false;
      stop();
      const kind=item.kind,element=kind==="video" ? getVideo() : getImage();
      if (!element) return false;
      const token=++generation;
      active={element,kind,id:item.id,previousSrc:element.getAttribute?.("src") || ""};
      element.src=item.url;
      if (kind==="video") {
        element.muted=true;
        element.loop=true;
      }
      let timer;
      try {
        const stopped=new Promise((_,reject)=>{
          active.cancel=()=>reject(Error("preview stopped"));
          // Video play() resolves once buffering permits playback. A slow source
          // must not turn a pending playback into a permanent preview error.
          // Navigation still cancels immediately, and media errors reject play().
          if(kind!=="video")timer=setTimeout(()=>reject(Error("preview timeout")),timeoutMs);
        });
        await Promise.race([kind==="video"?element.play():decodeImage(element),stopped]);
        if(token!==generation || active?.element!==element)return false;
        active.playing=true;
        if(kind==="video"&&element.dataset)element.dataset.ready="true";
        onChange(true);
        return true;
      } catch {
        if (token===generation) {
          stop();
          if (reportError) onError(t("预览播放失败，请检查媒体文件","Preview playback failed. Check the media file."));
        }
        return false;
      } finally {
        clearTimeout(timer);
        if(token===generation&&active)active.cancel=null;
      }
    },
    update(surface) {
      if (active && (!visible(surface) || active.id !== surface.id)) stop();
    },
    stop,
    dispose:stop,
  };
}
