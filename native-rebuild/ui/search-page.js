// Wallpaper card and global search renderers, loaded with the home shell so
// search stays synchronous while the wallpaper library/detail code is lazy.
import {nativeCardFile} from "./bridge.js";
import { escapeHTML as h, back } from "./dom.js";
import { modules, widgets } from "./catalog.js";
import { t } from "./localization.js";
import { searchWallpapers, wallpaperBytes, wallpaperThumbnailUrl } from "./wallpapers.js";
import { searchCatalog } from "./state.js";
import { card } from "./catalog-pages.js";

/*
 * Original Lume detail icons, copied without path changes from the historical
 * @fortawesome/free-solid-svg-icons 7.1.0 package (fa*.js).
 * Font Awesome Free by Fonticons, Inc. — SVG icons: CC BY 4.0.
 * https://fontawesome.com/license/free
 * https://creativecommons.org/licenses/by/4.0/
 * CSS presentation is adapted to the original Lume detail controls.
 *
 * Settings2 / Plus: lucide-react 1.37.0, settings-2.mjs / plus.mjs, ISC License.
 * Copyright (c) 2026 Lucide Icons and Contributors.
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 * Plus also derives from Feather (Cole Bemis, MIT). Both full notices ship in
 * assets/sources/wallpaper-detail-icons.md.
 */
const originalWallpaperIcons={
  back:[512,512,"faArrowLeft","M9.4 233.4c-12.5 12.5-12.5 32.8 0 45.3l160 160c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 288 480 288c17.7 0 32-14.3 32-32s-14.3-32-32-32l-370.7 0 105.4-105.4c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-160 160z"],
  trash:[448,512,"faTrashCan","M136.7 5.9C141.1-7.2 153.3-16 167.1-16l113.9 0c13.8 0 26 8.8 30.4 21.9L320 32 416 32c17.7 0 32 14.3 32 32s-14.3 32-32 32L32 96C14.3 96 0 81.7 0 64S14.3 32 32 32l96 0 8.7-26.1zM32 144l384 0 0 304c0 35.3-28.7 64-64 64L96 512c-35.3 0-64-28.7-64-64l0-304zm88 64c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24zm104 0c-13.3 0-24 10.7-24 24l0 192c0 13.3 10.7 24 24 24s24-10.7 24-24l0-192c0-13.3-10.7-24-24-24z"],
  resolution:[512,512,"faCropSimple","M128 32c0-17.7-14.3-32-32-32S64 14.3 64 32l0 32-32 0C14.3 64 0 78.3 0 96s14.3 32 32 32l32 0 0 256c0 35.3 28.7 64 64 64l208 0 0-64-208 0 0-352zM384 480c0 17.7 14.3 32 32 32s32-14.3 32-32l0-32 32 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-32 0 0-256c0-35.3-28.7-64-64-64l-208 0 0 64 208 0 0 352z"],
  size:[448,512,"faHardDrive","M64 32C28.7 32 0 60.7 0 96L0 260.1C18.1 247.4 40.2 240 64 240l320 0c23.8 0 45.9 7.4 64 20.1L448 96c0-35.3-28.7-64-64-64L64 32zM448 352c0-35.3-28.7-64-64-64L64 288c-35.3 0-64 28.7-64 64l0 64c0 35.3 28.7 64 64 64l320 0c35.3 0 64-28.7 64-64l0-64zM224 384a32 32 0 1 1 64 0 32 32 0 1 1 -64 0zm128-32a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"],
  duration:[512,512,"faClock","M256 0a256 256 0 1 1 0 512 256 256 0 1 1 0-512zM232 120l0 136c0 8 4 15.5 10.7 20l96 64c11 7.4 25.9 4.4 33.3-6.7s4.4-25.9-6.7-33.3L280 243.2 280 120c0-13.3-10.7-24-24-24s-24 10.7-24 24z"],
};
export const wallpaperIcon = (name) => {
  const original=originalWallpaperIcons[name];
  if (original) {
    const [width,height,id,shape]=original;
    return `<svg class="wallpaper-fa-icon" data-icon="${id}" viewBox="0 0 ${width} ${height}" style="--wallpaper-fa-width:${width/height}em" fill="currentColor" aria-hidden="true"><path d="${shape}"/></svg>`;
  }
  if (name==="settings") return '<svg data-icon="Settings2" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 17H5"/><path d="M19 7h-9"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>';
  if (name==="plus") return '<svg data-icon="Plus" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';
  const paths={
    play:'<path d="m9 5 10 7-10 7Z"/>',
    pause:'<path d="M8 5v14M16 5v14"/>',
    stop:'<rect x="6" y="6" width="12" height="12" rx="1"/>',
    image:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 6-5 4 3 3-4 5 6"/>',
  };
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.image}</svg>`;
};

function wallpaperTone(seed, offset = 0) {
  let hash = offset + 17;
  for (const character of String(seed || "wallpaper")) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return `hsl(${(hash % 360 + offset) % 360} 58% ${offset ? 58 : 28}%)`;
}
function wallpaperCardTones(item) {
  const validTone = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  return {
    toneA: validTone(item.toneA) ? item.toneA : wallpaperTone(`${item.id}:${item.title}`, 0),
    toneB: validTone(item.toneB) ? item.toneB : wallpaperTone(`${item.id}:${item.title}`, 64),
  };
}

export function wallpaperCard(item, source = "local", eager = false) {
  const image=wallpaperThumbnailUrl(item);
  const metadata=[item.size || (item.kind==="image" ? t("图片壁纸","Image wallpaper") : t("视频壁纸","Video wallpaper")),
    item.size || wallpaperBytes(item.bytes)].filter(Boolean);
  if (item.size) metadata[0] = item.type || (item.kind==="image" ? t("图片壁纸","Image wallpaper") : t("视频壁纸","Video wallpaper"));
  const tones=wallpaperCardTones(item);
  const badge=item.missing ? t("文件已丢失","File missing") : "";
  const fallbackClass=item.kind==="video" ? " video" : "";
  const placeholder=`<div class="wallpaper-card-placeholder${fallbackClass}" data-wallpaper-poster-fallback="true" style="--wallpaper-tone-a:${h(tones.toneA)};--wallpaper-tone-b:${h(tones.toneB)}">${wallpaperIcon(item.kind==="video"?"play":"image")}</div>`;
  const file=nativeCardFile(item);
  const imageMarkup=file ? `<canvas data-card-file="${h(file)}" aria-hidden="true" width="0" height="0"></canvas>`
    : image?`<img data-wallpaper-preview src="${h(image)}" alt="" loading="${eager?"eager":"lazy"}" decoding="async" fetchpriority="${eager?"high":"low"}">`:"";
  return `<button class="wallpaper-card" data-wallpaper-id="${h(item.id)}" data-wallpaper-source="${source}" title="${h(item.title)}" aria-label="${t("查看","View")} ${h(item.title)}">${placeholder}${imageMarkup}<div class="wallpaper-card-shade"></div>${badge?`<span class="wallpaper-card-badge error">${badge}</span>`:""}<div class="wallpaper-caption"><div class="CardTitle">${h(item.title)}</div><div class="CardMeta">${h(metadata.join(" · "))}</div></div></button>`;
}

export const initialSearchCards=48;
export function search(state) {
  const wallpaperItems=searchWallpapers(state);
  const moduleItems=searchCatalog([...modules,...widgets],state.query);
  const count=wallpaperItems.length+moduleItems.length;
  const status=libraryFeedback(state,true);
  const total=status?'':t(`共 ${count} 项`,`${count} results`);
  const modulesTitle=t('桌面功能','Desktop features');
  const moduleMarkup=moduleItems.length?`<section class="management-group search-module-group" aria-label="${modulesTitle}">
    <h2>${modulesTitle} <span>${moduleItems.length}</span></h2><div class="management-list">${moduleItems.map(item=>
      card(item,state,widgets.some(widget=>widget.id===item.id))).join('')}</div></section>`:'';
  const wallpaperMarkup=wallpaperItems.length?`<section class="search-wallpapers">
    <h2>${t('我的壁纸','My wallpapers')} ${status?'':`<span>${wallpaperItems.length}</span>`}</h2>
    <div class="wallpaper-grid">${wallpaperItems.slice(0,initialSearchCards).map(item=>wallpaperCard(item,'local')).join('')}</div></section>`:'';
  const empty=!count&&!status?`<div class="empty">${t('没有找到匹配的内容','No matching content found')}
    <button type="button" data-wallpaper-action="clearSearch">${t('清除搜索','Clear search')}</button></div>`:'';
  return `<div class="ExperienceRoot search-page"><div class="MarketShell">
    <section class="SearchResultsLayout wallpaper-search-results">
      <div class="SearchResultsHead">${back(t('返回上一页','Back'))}<h1>${t('搜索结果','Search results')}</h1><span class="management-result-count">${total}</span></div>
      <div class="search-results-content">${moduleMarkup}${status}${wallpaperMarkup}${empty}</div>
      <p class="availability">${t('搜索范围：我的壁纸与桌面功能','Search scope: My wallpapers and desktop features')}</p>
    </section></div></div>`;
}

export function libraryFeedback(state,searching=false) {
  const status=state.wallpaperLibraryStatus;
  if(status==='loaded')return '';
  if(status==='error') {
    const stale=state.wallpaper.libraryLoaded?t('，已有结果可能未更新','. Results may be out of date.'):'';
    return `<div role="status" class="library-feedback">${t('暂时无法读取壁纸库','Could not read the wallpaper library')}${stale}
      <button type="button" data-wallpaper-action="reload">${t('重试','Retry')}</button></div>`;
  }
  const text=searching?t('正在搜索壁纸…','Searching wallpapers…'):t('正在读取壁纸库…','Loading your wallpaper library…');
  return `<div role="status" class="library-feedback" aria-busy="true">${text}</div>`;
}
