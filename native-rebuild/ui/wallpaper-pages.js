import { escapeHTML as h } from "./dom.js";
import { getLanguage, t } from "./localization.js";
import { wallpaperCollection, selectedWallpaper,
  wallpaperPages, wallpaperBytes, wallpaperNotice, wallpaperError,
  wallpaperThumbnailUrl } from "./wallpapers.js";
import { pageBanner } from "./management.js";

import {wallpaperCard,wallpaperIcon,libraryFeedback} from "./search-page.js";
export {wallpaperCard,initialSearchCards,search} from "./search-page.js";

function wallpaperFilter(kind, total) {
  const options = [["all",t("全部壁纸","All wallpapers")],["video",t("动态壁纸","Dynamic wallpapers")],["image",t("静态壁纸","Static wallpapers")]];
  return `<div class="library-tools">
    <p class="management-result-count" data-wallpaper-result-count>${total===null?"":h(wallpaperCount(total))}</p>
    ${wallpaperSelect("wallpaper-kind", kind, options, t("壁纸类型","Wallpaper type"))}
  </div>`;
}
const wallpaperCount = total => t(`共 ${total} 张壁纸`, `${total} ${total === 1 ? "wallpaper" : "wallpapers"}`);


const disabled = value => value ? " disabled" : "";
const wallpaperBusy = state => ["loading","saving","unavailable"].includes(state.wallpaperStatus) ||
  state.wallpaperLibraryStatus==="loading";
function wallpaperSelect(id, value, options, label, disabledValue = false) {
  const selected = options.find(([option]) => option === value) || options[0] || ["", t("暂无选项","No options")];
  const optionMarkup = options.map(([option, text]) =>
    `<option value="${h(option)}"${option === selected[0] ? " selected" : ""}>${h(text)}</option>`).join("");
  const menuMarkup = options.map(([option, text]) =>
    `<button type="button" role="option" class="wallpaper-select-option" data-wallpaper-option="${h(id)}" data-value="${h(option)}" aria-selected="${option === selected[0]}">${h(text)}</button>`).join("");
  return `<div class="wallpaper-select" data-wallpaper-select="${h(id)}"><select id="${h(id)}" class="wallpaper-select-native"${disabledValue ? " disabled" : ""} aria-hidden="true" tabindex="-1">${optionMarkup}</select><button type="button" class="wallpaper-select-trigger" data-wallpaper-select-trigger="${h(id)}" aria-haspopup="listbox" aria-expanded="false"${disabledValue ? " disabled" : ""}><span>${h(selected[1])}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="wallpaper-select-menu" role="listbox" aria-label="${h(label)}" hidden>${menuMarkup}</div></div>`;
}
export function wallpaperPagination(page,pages,total) {
  return `<div class="wallpaper-pagination" aria-label="${t("壁纸分页","Wallpaper pages")}"><div class="wallpaper-page-list"><button class="wallpaper-page-button wallpaper-page-previous" data-wallpaper-page="${page-1}" aria-label="${t("上一页","Previous page")}"${disabled(page<=1)}>${t("上一页","Previous page")}</button><button type="button" class="wallpaper-page-button wallpaper-page-compact" data-wallpaper-action="jump" aria-label="${t(`第 ${page} 页，共 ${pages} 页，跳页`,`Page ${page} of ${pages}, jump to page`)}">${page} / ${pages}</button>${wallpaperPages(page,pages).map(value=>value==="…"?'<span class="wallpaper-page-ellipsis">…</span>':`<button class="wallpaper-page-button${value===page?" active":""}" data-wallpaper-page="${value}" ${value===page?'aria-current="page"':""}>${value}</button>`).join("")}<button class="wallpaper-page-button wallpaper-page-next" data-wallpaper-page="${page+1}" aria-label="${t("下一页","Next page")}"${disabled(page>=pages)}>${t("下一页","Next page")}</button></div><label class="wallpaper-page-jump"><span class="wallpaper-page-summary">${t(`共 ${pages} 页，跳至`,`${pages} ${pages===1?"page":"pages"}, go to`)}</span><input id="wallpaper-page-jump" inputmode="numeric" type="number" min="1" max="${pages}" value="${page}" aria-label="${t("跳转到页码","Page number")}">${t("页","page")}</label></div>`;
}
function wallpaperImportCard(state) {
  return `<button class="wallpaper-card wallpaper-import-card" data-wallpaper-action="import" aria-label="${t("添加壁纸","Add wallpaper")}" title="${t("添加壁纸","Add wallpaper")}"${disabled(wallpaperBusy(state))}><div class="wallpaper-import-plus" aria-hidden="true">${wallpaperIcon("plus")}</div>${t("添加壁纸","Add wallpaper")}</button>`;
}
function wallpaperGrid(state,collection) {
  const {items,query,kind,page}=collection;
  const importCard=page===1 && !query && kind==="all" ? wallpaperImportCard(state) : "";
  const status=libraryFeedback(state);
  if(!items.length && status)return status;
  if(!items.length && !importCard)return `<div class="empty" role="status">${t('没有找到匹配的壁纸','No matching wallpapers found')}
    <button type="button" data-wallpaper-action="clearFilter">${t('清除筛选','Clear filters')}</button></div>`;
  const empty=items.length?'':`<div class="empty wallpaper-library-empty" role="status">${t('还没有添加壁纸，也可以将文件拖到这里','No wallpapers yet. You can also drop files here.')}</div>`;
  return status+importCard+items.map((item,index)=>wallpaperCard(item,'local',index<8)).join('')+empty;
}
function wallpaperLibraryFooter(state,collection) {
  const notice=state.wallpaperLibraryStatus==='error'?'':(state.wallpaperImportNotice||wallpaperNotice(state));
  const pagination=collection.total ? wallpaperPagination(collection.page,collection.pages,collection.total) : "";
  return `${pagination}${notice ? `<span class="wallpaper-inline-notice" role="status">${h(notice)}</span>` : ""}`;
}
function libraryParts(state,previous) {
  const collection=wallpaperCollection(state);
  const language=getLanguage(),loading=state.wallpaperLibraryStatus;
  const grid=previous?.collection===collection && previous.language===language && previous.loading===loading
    ? previous.grid : wallpaperGrid(state,collection);
  return {collection,language,loading,grid,footer:wallpaperLibraryFooter(state,collection)};
}

export function renderWallpaperLibrary(root,state) {
  const parts=libraryParts(state);
  root.innerHTML=library(state,parts);
  // A browser serializes HTML differently from the source. Cache the original
  // markup before the image loader starts filling or replacing canvases.
  wallpaperRenderCache.set(root.querySelector("[data-wallpaper-library]"),parts);
}

export function library(state,{collection,grid,footer}=libraryParts(state)) {
  const title=t("我的壁纸","My wallpapers");
  const tools=wallpaperFilter(collection.kind,state.wallpaperLibraryStatus==='loaded'?collection.total:null);
  return `<div class="ExperienceRoot wallpaper-library" data-wallpaper-library>
    <div class="MarketShell"><section class="WallpaperLibraryLayout" data-wallpaper-drop-zone="local">
      ${pageBanner(title, {tools})}
      <div class="wallpaper-grid" role="region" aria-label="${h(title)}" tabindex="0">${grid}</div>
      <div class="wallpaper-library-footer">${footer}</div>
    </section></div>
  </div>`;
}
function wallpaperMetadata(item) {
  const values=[
    item.width && item.height ? ["resolution",t("分辨率","Resolution"),`${item.width}x${item.height}`] : null,
    item.bytes ? ["size",t("大小","Size"),wallpaperBytes(item.bytes)] : null,
    item.kind==="video" && item.durationSeconds>0 ?
      ["duration",t("时长","Duration"),`${Math.floor(item.durationSeconds/60)}:${String(Math.floor(item.durationSeconds%60)).padStart(2,"0")}`] : null,
  ].filter(Boolean);
  if(!values.length)return "";
  return `<dl class="wallpaper-meta-list">${values.map(([icon,label,value])=>
    `<div class="wallpaper-meta-item"><dt><span class="wallpaper-meta-icon" aria-hidden="true">${wallpaperIcon(icon)}</span><span class="wallpaper-meta-label">${h(label)}</span></dt><dd><strong>${h(value)}</strong></dd></div>`).join("")}</dl>`;
}
function wallpaperSettings(state,item) {
  const image=wallpaperThumbnailUrl(item);
  const open=state.wallpaperPanel==="settings";
  const imageMarkup=image?`<img data-wallpaper-preview src="${h(image)}" alt="">`:"";
  const unavailable=`<span data-wallpaper-info-fallback="true"${image ? " hidden" : ""}>${t("暂无预览图","Preview unavailable")}</span>`;
  return `<aside class="wallpaper-info-sidebar" id="wallpaper-info-sidebar" data-wallpaper-overlay="settings" tabindex="-1" aria-label="${t("壁纸设置","Wallpaper settings")}"${open?"":" hidden"}><div class="wallpaper-info-thumbnail">${imageMarkup}${unavailable}<div class="wallpaper-info-overlay"><h3 title="${h(item.title)}">${h(item.title)}</h3><div class="wallpaper-info-meta">${wallpaperMetadata(item)}</div></div></div></aside>`;
}
function wallpaperApplyLabel(state,item) {
  return state.wallpaper.displays.some(display=>wallpaperDisplayApplied(display,item)) ?
    t("取消应用","Unapply") : t("应用","Apply");
}
function wallpaperDisplayApplied(display,item) {
  return !!item.libraryItem && display && !display.error && ["playing","paused"].includes(display.state) &&
    display.wallpaperId===item.libraryItem?.id;
}
function wallpaperApplyTargets(state,item,canApply) {
  const id=item.libraryItem?.id || item.id,open=state.wallpaperPanel==="targets",title=item.title||"";
  const all=state.wallpaper.displays.length>1
    ? `<button role="menuitem" data-wallpaper-action="applyAll" data-wallpaper-id="${h(id)}" aria-label="${h(t(`将“${title}”应用到全部显示器`,`Apply “${title}” to all displays`))}" title="${h(t(`将“${title}”应用到全部显示器`,`Apply “${title}” to all displays`))}"${disabled(!canApply)}>${t("应用到全部","Apply to all displays")}</button>`
    : "";
  return `<div class="wallpaper-detail-target-menu glass" id="wallpaper-target-menu" data-wallpaper-overlay="targets" role="menu" aria-label="${t("选择屏幕","Select screen")}"${open?"":" hidden"}>${all}${state.wallpaper.displays.map((display,index)=>{
    const applied=wallpaperDisplayApplied(display,item),displayError=display.error?wallpaperError(display.error):"";
    const target=t(`显示器 ${index+1}`,`Display ${index+1}`);
    const accessible=applied?t(`取消“${title}”在${target}上的应用`,`Unapply “${title}” from ${target}`):
      displayError?t(`重新将“${title}”应用到${target}`,`Retry applying “${title}” to ${target}`):
      t(`将“${title}”应用到${target}`,`Apply “${title}” to ${target}`);
    const visible=applied?t(`显示器 ${index+1} · 已应用，点击取消`,`Display ${index+1} · Applied, click to unapply`):
      displayError?t(`重试应用到显示器 ${index+1}`,`Retry on display ${index+1}`):t(`应用到显示器 ${index+1}`,`Apply to display ${index+1}`);
    return `<button role="menuitem" class="${applied?"is-cancel":""}${displayError?" has-error":""}" ${applied ?
      `data-wallpaper-action="stop" data-wallpaper-display="${h(display.id)}"` :
      `data-wallpaper-action="apply" data-wallpaper-id="${h(id)}" data-wallpaper-display="${h(display.id)}"`} aria-label="${h(accessible)}" title="${h(displayError?`${accessible} · ${displayError}`:accessible)}"${disabled(!canApply)}>${h(visible)}${displayError?`<span class="wallpaper-target-error" role="status">${h(displayError)}</span>`:""}</button>`;
  }).join("")}</div>`;
}
function wallpaperDetailControls(state) {
  const item=selectedWallpaper(state);
  if (!item) return `<div class="wallpaper-detail-bar glass"><button class="wallpaper-detail-back" data-action="back" aria-label="${t("返回壁纸列表","Back to wallpapers")}" title="${t("返回壁纸列表","Back to wallpapers")}">${wallpaperIcon("back")}</button><span class="wallpaper-detail-info">${t("这张壁纸已不在库中","This wallpaper is no longer in the library")}</span></div>`;
  const local=item.libraryItem;
  const operationBlock=state.wallpaperStatus==="unavailable" ? wallpaperNotice(state) :
    state.wallpaperStatus==="loading" ? t("正在读取壁纸库，请稍候","Loading your wallpaper library. Please wait.") :
    wallpaperBusy(state) || state.wallpaper.status==="busy" ? wallpaperError("WALLPAPER_BUSY") : "";
  const applyBlock=item.missing ? wallpaperError("missing-file") :
    item.kind==="video" && !state.wallpaper.playerAvailable ? wallpaperError("WALLPAPER_PLAYER_MISSING") :
    !state.wallpaper.displays.length ? t("未检测到可用的显示器","No display is available.") : operationBlock;
  const canApply=!applyBlock && !!local;
  const settingsOpen=state.wallpaperPanel==="settings";
  const applied=state.wallpaper.displays.some(display=>wallpaperDisplayApplied(display,item));
  const singleDirect=state.wallpaper.displays.length===1 && applied;
  const primary=`<div class="wallpaper-detail-apply-wrap"><button class="wallpaper-apply${applied ? " glass is-cancel" : ""}" ${singleDirect ? `data-wallpaper-action="stop" data-wallpaper-display="${h(state.wallpaper.displays[0].id)}"` : `data-wallpaper-panel="targets" aria-haspopup="menu" aria-expanded="${state.wallpaperPanel==="targets"}" aria-controls="wallpaper-target-menu"`} aria-label="${h(t(`${wallpaperApplyLabel(state,item)}：${item.title}`,`${wallpaperApplyLabel(state,item)}: ${item.title}`))}"${applyBlock ? ` title="${h(applyBlock)}"` : ` title="${h(t(`${wallpaperApplyLabel(state,item)}：${item.title}`,`${wallpaperApplyLabel(state,item)}: ${item.title}`))}"`}${disabled(!canApply)}><span>${wallpaperApplyLabel(state,item)}</span></button>${singleDirect ? "" : wallpaperApplyTargets(state,item,canApply)}</div>`;
  const removal=state.wallpaperRemoval;
  const removalForItem=!!local && removal?.id===local.id;
  const removalLocked=['pending','checking','timeout'].includes(removal?.status);
  const removalNote=removalForItem?{
    pending:t('正在移除壁纸…','Removing wallpaper…'),
    checking:t('正在确认移除结果…','Checking removal status…'),
    timeout:t('暂时无法确认移除结果','Removal could not be confirmed.'),
    retry:t('壁纸仍在库中，可再次确认移除','This wallpaper is still in the library. You can confirm removal again.'),
  }[removal.status]:'';
  const retry=removalForItem && removal.status==='timeout'
    ? `<button type="button" class="wallpaper-remove-retry" data-wallpaper-action="checkRemoval">${t('重新检查','Check again')}</button>` : '';
  const note=removalNote || wallpaperNotice(state) || applyBlock;
  const preview=item.kind==="video" ? `<button class="wallpaper-preview-button" data-wallpaper-action="preview" aria-label="${t("播放预览","Play preview")}" title="${t("播放预览","Play preview")}" aria-pressed="false"${disabled(item.missing || state.wallpaperStatus==="unavailable")}>${wallpaperIcon("play")}</button>` : "";
  return `<div class="wallpaper-detail-bar glass"><button class="wallpaper-detail-back" data-action="back" aria-label="${t("返回壁纸列表","Back to wallpapers")}" title="${t("返回壁纸列表","Back to wallpapers")}">${wallpaperIcon("back")}</button><div class="wallpaper-detail-info"><h1 class="wallpaper-detail-title" title="${h(item.title)}">${h(item.title)}</h1><div class="wallpaper-detail-meta">${wallpaperMetadata(item)}</div></div><button class="wallpaper-icon-action delete" data-wallpaper-action="remove" data-wallpaper-id="${h(local?.id || "")}" aria-label="${t("从我的壁纸移除","Remove from My wallpapers")}" title="${t("从我的壁纸移除","Remove from My wallpapers")}"${disabled(!local || operationBlock || removalLocked || removal?.status==='confirming')}>${wallpaperIcon("trash")}</button><button class="wallpaper-icon-action settings" data-wallpaper-panel="settings" aria-label="${t("壁纸设置","Wallpaper settings")}" title="${t("壁纸设置","Wallpaper settings")}" aria-expanded="${settingsOpen}" aria-controls="wallpaper-info-sidebar">${wallpaperIcon("settings")}</button><div class="wallpaper-detail-actions">${primary}</div></div>${wallpaperSettings(state,item)}${preview}<div class="wallpaper-detail-notice" role="status">${h(note)}${retry}</div>`;
}
export function wallpaperDetail(state) {
  const item=selectedWallpaper(state);
  const image=wallpaperThumbnailUrl(item);
  const placeholder=`<div class="wallpaper-detail-placeholder" data-wallpaper-poster-fallback="true"${image ? " hidden" : ""}>${t("壁纸预览","Wallpaper preview")}</div>`;
  // A protected image receives a local URL only after the native preview lease starts.
  const imageMarkup=image || item?.kind==="image"
    ? `<img class="wallpaper-detail-poster" data-wallpaper-preview decoding="async" fetchpriority="high"${image ? ` src="${h(image)}"` : ""} alt="">` : "";
  return `<div class="wallpaper-detail" data-wallpaper-detail><div class="wallpaper-detail-media">${placeholder}${imageMarkup}${item?.kind==="video"?`<video class="wallpaper-preview-video" preload="none" loop playsinline aria-label="${t("壁纸视频预览","Wallpaper video preview")}"></video>`:""}</div><div class="wallpaper-preview-status" role="status" hidden></div><div data-wallpaper-controls>${wallpaperDetailControls(state)}</div></div>`;
}

// Anchor to the entire bar, including the second row in narrow windows.
export function updateWallpaperDetailLayout(root) {
  const bar=root.querySelector('.wallpaper-detail-bar');
  const targets=bar?.querySelector('#wallpaper-target-menu:not([hidden])');
  const menu=root.querySelector('.wallpaper-select-menu:not([hidden])');
  if(!targets&&!menu)return;
  const anchor=targets?bar:menu.closest('.wallpaper-select');
  const box=anchor.getBoundingClientRect();
  const view=root.ownerDocument.defaultView;
  const above=box.top-48-8, below=view.innerHeight-box.bottom-12;
  const popup=targets||menu;
  const height=popup.scrollHeight+2;
  const up=!!targets || (below<height && above>below);
  menu?.classList.toggle('above',up);
  popup.style.setProperty('--menu-available',Math.max(0,Math.min(height,up?above:below))+'px');
}

const wallpaperRenderCache=new WeakMap();
// Snapshot updates keep the current preview, search field and scroll position.
export function syncWallpaperControls(root,state,previewPlaying=false) {
  const detail=root.querySelector("[data-wallpaper-detail]");
  const list=root.querySelector("[data-wallpaper-library]");
  if (detail) {
    // Compare only this surface's markup. A display or revision update must not
    // serialize the whole library or reset focus.
    const signature=wallpaperDetailControls(state);
    if (wallpaperRenderCache.get(detail)!==signature) {
      const focused=root.ownerDocument?.activeElement;
      const focusId=focused?.id;
      const focusPanel=focused?.dataset.wallpaperPanel;
      const focusAction=focused?.dataset.wallpaperAction;
      detail.querySelector("[data-wallpaper-controls]").innerHTML=signature;
      const replacement=focusId ? detail.querySelector(`#${CSS.escape(focusId)}`) :
        focusPanel ? detail.querySelector(`[data-wallpaper-panel="${focusPanel}"]`) :
          focusAction ? [...detail.querySelectorAll("[data-wallpaper-action]")].find(button=>
            button.dataset.wallpaperAction===focusAction && button.dataset.wallpaperDisplay===focused.dataset.wallpaperDisplay) : null;
      if (replacement && !replacement.disabled && !replacement.closest("[hidden]")) replacement.focus({preventScroll:true});
      updateWallpaperDetailLayout(detail);
      wallpaperRenderCache.set(detail,signature);
    }
    updateWallpaperPreviewButton(root,previewPlaying);
  } else if (list) {
    const previous=wallpaperRenderCache.get(list);
    const parts=libraryParts(state,previous),grid=list.querySelector(".wallpaper-grid");
    if (previous?.grid!==parts.grid) {
      const scroll=grid.scrollTop;
      const focused=root.ownerDocument.activeElement;
      const index=grid.contains(focused)?[...grid.querySelectorAll('[data-wallpaper-id]')].indexOf(focused):-1;
      grid.innerHTML=parts.grid;
      grid.scrollTop=scroll;
      if(index>=0){
        const cards=[...grid.querySelectorAll('[data-wallpaper-id]')];
        const next=cards.find(card=>card.dataset.wallpaperId===focused.dataset.wallpaperId)??cards[Math.min(index,cards.length-1)]??grid.querySelector('button');
        next?.focus({preventScroll:true});
      }
    }
    const add=grid.querySelector("[data-wallpaper-action=import]");
    if (add) add.disabled=wallpaperBusy(state);
    if (previous?.footer!==parts.footer) {
      const focused=root.ownerDocument?.activeElement;
      const jumpValue=focused?.id==="wallpaper-page-jump" ? focused.value : null;
      list.querySelector(".wallpaper-library-footer").innerHTML=parts.footer;
      const input=jumpValue!==null && list.querySelector("#wallpaper-page-jump");
      if (input) {
        if(!input.offsetWidth)input.closest('.wallpaper-pagination').classList.add('jumping');
        input.value=jumpValue;
        input.focus({preventScroll:true});
      }
    }
    const resultCount=list.querySelector("[data-wallpaper-result-count]");
    const label=state.wallpaperLibraryStatus==='loaded'?wallpaperCount(parts.collection.total):'';
    if(resultCount && resultCount.textContent!==label)resultCount.textContent=label;
    wallpaperRenderCache.set(list,parts);
  }
}
export function updateWallpaperPreviewButton(root,playing) {
  const button=root.querySelector(".wallpaper-preview-button");
  if (button) {
    const label=playing?t("暂停预览","Pause preview"):t("播放预览","Play preview");
    button.setAttribute("aria-pressed",String(playing));
    button.setAttribute("aria-label",label);
    button.title=label;
    button.innerHTML=wallpaperIcon(playing?"pause":"play");
  }
}
