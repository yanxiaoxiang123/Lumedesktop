import {escapeHTML as h,titlebarBackIcon} from './dom.js';
import {t} from './localization.js';
import {lumeIcon} from './lume-icons.js';
import {anchorSettingsMenu} from './settings-choice.js';

// All component settings use the island's sidebar frame; services and commands
// remain owned by each component. Unfinished island pages stay out of navigation.
export function settingsFrame({title,description,tab,body,status='',error=false,scope='',backLabel=t('返回组件列表','Back to widgets'),variant='',extraPages=[],navigationPages,pageTitle}) {
  const island=variant==='island';
  // Music, quick launch and clock are hidden for now;
  // their routes still render a placeholder if reached directly.
  const pages=navigationPages??(island?[
    ['home',t('首页','Home')],['todo',t('待办','To-do')],['notifications',t('通知','Notifications')],['tools',t('工具','Tools')],['settings',t('设置','Settings')],['details',t('详情','Details')]
  ]:[...extraPages,['settings',t('设置','Settings')],['details',t('详情','Details')]]);
  // A workspace (Island or To-do) keeps its name beside the back button.
  // On simple settings pages the component name already heads the content.
  const workspace=island||extraPages.length>0;
  const sideTitle=workspace?title:t('设置分类','Settings categories');
  const currentLabel=pages.find(([key])=>key===tab)?.[1];
  const navigation=`<aside class="settings-side-nav" aria-label="${h(title)}">
    <button type="button" class="settings-side-nav__back settings-side-nav__back--titlebar" data-action="back" aria-label="${h(backLabel)}" title="${h(backLabel)}">${titlebarBackIcon}</button>
    <h1 class="settings-side-nav__title">${h(sideTitle)}</h1>
    <nav class="settings-side-nav__links" role="tablist" aria-label="${h(title)}">
      ${pages.map(([key,label,icon=key])=>
        `<button type="button" role="tab" aria-label="${h(label)}" title="${h(label)}" aria-selected="${tab===key}" data-tab="${key}">${lumeIcon(icon,{selected:tab===key})}<span class="settings-side-nav__label">${h(label)}</span></button>`).join('')}
    </nav>
  </aside>`;
  const regionLabel=navigationPages?` ${currentLabel||''}`:tab==='settings'?t('设置',' settings'):tab==='home'?t('主页',' home'):tab==='todo'?t('待办',' to-dos'):tab==='notifications'?t('通知',' notifications'):t('详情',' details');
  // The component name is always the page title above the tab bar; the
  // active tab names the section, matching the manager's other settings pages.
  const heading=(tab==='settings'&&instanceScopes.includes(scope)?settingsInstances(scope):'');
  const header=`<header class="settings-page-head"><h1 class="settings-component-title">${h(title)}</h1></header>`;
  return `<div class="settings settings--sidebar${island?' settings--island':''}" data-settings-scope="${h(scope)}" aria-label="${h(title)}">${header}${navigation}<div class="settings-card"><div class="settings-body" role="region" aria-label="${h(title)}${regionLabel}" tabindex="0">${heading}${body}</div><p role="${error?'alert':'status'}" class="status ${error?'error':''}" ${status?'':'hidden'}>${h(status)}</p></div></div>`;
}

// A row whose button shows a colour and opens the native colour picker:
// action is the data-action the page's command table maps to a host command.
export function settingsColor(action,label,color,disabled=false) {
  const value=typeof color==='string'&&color?color:'#ffffff',valueText=value.toUpperCase();
  return `<div class="setting-row"><label for="${action}">${h(label)}</label><button type="button" id="${action}" class="calendar-color-control" data-action="${action}" aria-label="${h(`${label} ${valueText}`)}" ${disabled?'disabled':''}><span class="calendar-color-value">${h(valueText)}</span><span class="calendar-color-swatch" aria-hidden="true" style="background-color:${h(value)}"></span></button></div>`;
}
export function syncSettingsColor(root,action,color,disabled=false) {
  const button=root.querySelector(`[data-action="${action}"]`);if(!button)return;
  const value=typeof color==='string'&&color?color:'#ffffff';
  button.disabled=disabled;
  button.querySelector('.calendar-color-value').textContent=value.toUpperCase();
  button.querySelector('.calendar-color-swatch').style.backgroundColor=value;
  const label=button.closest?.('.setting-row')?.querySelector('label')?.textContent?.trim();
  if(label)button.setAttribute('aria-label',`${label} ${value.toUpperCase()}`);
}
// The kinds that can have several widgets on the desktop (新建 in a widget's
// right-click menu). Their state carries instance (from 1) and instances.
export const instanceScopes=['weather','performance','almanac','calendar','clock','spectrum','organizer','pomodoro','countdown','moments','todayTodo'];
const instanceNumerals=['一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四','十五','十六'];
// The switch between a kind's widgets; hidden while there is only one.
export function settingsInstances(scope,item={}) {
  const count=Number.isInteger(item?.instances)?item.instances:1,current=Number.isInteger(item?.instance)?item.instance:1;
  const tabs=count<2?'':Array.from({length:count},(_,index)=>
    `<button type="button" role="tab" aria-selected="${index+1===current}" data-action="${scope}-instance-${index+1}">${t('组件'+(instanceNumerals[index]??index+1),'Widget '+(index+1))}</button>`).join('');
  return `<div class="settings-instances glass-settings__tabs" role="tablist" aria-label="${t('组件','Widgets')}" data-settings-instances="${scope}" data-count="${count}" data-current="${current}"${count<2?' hidden':''}>${tabs}</div>`;
}
export function syncSettingsInstances(root,scope,item) {
  const host=root.querySelector?.(`[data-settings-instances="${scope}"]`);if(!host)return;
  const count=Number.isInteger(item?.instances)?item.instances:1,current=Number.isInteger(item?.instance)?item.instance:1;
  if(host.dataset.count===String(count)&&host.dataset.current===String(current))return;
  if((scope==='organizer'||scope==='todayTodo')&&host.dataset.count===String(count)) {
    host.dataset.current=String(current);
    const tabs=host.querySelectorAll('[role="tab"]');
    tabs.forEach((tab,index)=>tab.setAttribute('aria-selected',String(index+1===current)));
    tabs[current-1]?.scrollIntoView({block:'nearest',inline:'nearest'});
    return;
  }
  host.outerHTML=settingsInstances(scope,item);
  if((scope==='organizer'||scope==='todayTodo')&&count>1) {
    const selected=root.querySelector(`[data-settings-instances="${scope}"] [aria-selected="true"]`);
    selected?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
}
export function settingsGroup(body,label='',{collapsible=false}={}) {
  const group=collapsible?'details':'div',head=collapsible?'summary':'div';
  return `<${group} class="settings-group">${label?`<${head} class="settings-group__head"><h2>${h(label)}</h2></${head}>`:''}<div class="settings-group__body">${body}</div></${group}>`;
}

export const validScreenNames=(names,count)=>Array.isArray(names)&&names.length===count&&
  names.every(name=>typeof name==='string'&&name.length<=128);

function screenLabel(id) {
  return id?`${t('屏幕','Screen')} ${id}`:t('全部屏幕','All screens');
}
function screenTitle(value,id) {
  const name=value.screenNames?.[id-1]?.trim();
  return name?`${screenLabel(id)} · ${name}`:'';
}
function selectedScreenName(value) {
  return value.screenNames?.length>1?screenTitle(value,value.screen??1):'';
}
export function settingsScreenName(value) {
  const name=selectedScreenName(value);
  return `<p class="island-display__hint settings-screen-name" data-settings-screen-name${name?'':' hidden'}>${h(name)}</p>`;
}
export function settingsScreenButtons(scope,ids,value,disabled) {
  return [...ids,0].map(id=>{
    const title=screenTitle(value,id);
    return `<button type="button" data-${scope}-screen="${id}" aria-pressed="${(value.screen??1)===id}"${title?` title="${h(title)}" aria-label="${h(title)}"`:''} ${disabled?'disabled':''}>${screenLabel(id)}</button>`;
  }).join('');
}
export function syncSettingsScreens(root,scope,value,syncBusy) {
  // Windows can reassign both display numbers without changing the count.
  root.querySelectorAll(`[data-${scope}-screen]`).forEach(button=>{
    const id=Number(button.getAttribute(`data-${scope}-screen`));
    const title=screenTitle(value,id);
    if(title){
      button.title=title;
      button.setAttribute('aria-label',title);
    }else{
      button.removeAttribute('title');
      button.removeAttribute('aria-label');
    }
    button.setAttribute('aria-pressed',String(id===(value.screen??1)));
    syncBusy(button);
  });
  const hint=root.querySelector('[data-settings-screen-name]');
  if(hint){
    const name=selectedScreenName(value);
    if(hint.textContent!==name)hint.textContent=name;
    hint.hidden=!name;
  }
}

export function settingsReset(action,disabled=false,options={}) {
  return `<div class="reset-row settings-reset-card" data-settings-reset>${settingsResetButton(action,disabled,options)}</div>`;
}

export function settingsResetButton(action,disabled=false,{currentStyle=false,title,className=''}={}) {
  title??=currentStyle?t('恢复当前样式的默认设置','Restore defaults for the current style'):t('恢复默认设置','Restore defaults');
  return `<button type="button" class="reset settings-reset-button ${h(className)}" data-action="${h(action)}" ${disabled?'disabled':''} aria-label="${h(title)}" title="${h(title)}"><span class="settings-reset-button__text">${t('恢复默认','Restore defaults')}</span></button>`;
}

export function settingsSelect(id,label,value,options,disabled=false) {
  const selected=options.find(option=>option[0]===value);
  return `<div class="setting-select"><button class="setting-select-trigger" id="${id}" type="button" role="combobox" aria-label="${h(label)}" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-options" data-select="${id}" ${disabled?'disabled':''}><span>${h(selected?.[1]||'')}</span><svg viewBox="0 0 12 12" width="12" height="12"><path d="m2 4 4 4 4-4" fill="none" stroke="currentColor"/></svg></button><div class="setting-select-options" id="${id}-options" role="listbox" aria-label="${h(label)}" hidden>${options.map(([key,text])=>`<button type="button" role="option" aria-selected="${key===value}" data-select-value="${key}" data-select-owner="${id}">${h(text)}<span aria-hidden="true">${key===value?'✓':''}</span></button>`).join('')}</div></div>`;
}

// Saving locks controls briefly; keep their idle appearance instead of dimming
// the whole panel. Controls already unavailable retain their disabled styling.
export function syncSettingsPending(root,pending) {
  if(!root?.querySelectorAll)return;
  const selector='button,input,select,textarea';
  const controls=[...(root.matches?.(selector)?[root]:[]),...root.querySelectorAll(selector)];
  for(const control of controls) {
    if(!pending) {
      control.removeAttribute('data-settings-pending');
      control.style.removeProperty('--settings-idle-opacity');
    } else if(!control.disabled&&control.getAttribute('aria-disabled')!=='true'&&!control.hasAttribute('data-settings-pending')) {
      const opacity=control.ownerDocument.defaultView.getComputedStyle(control).opacity;
      control.style.setProperty('--settings-idle-opacity',opacity);
      control.setAttribute('data-settings-pending','');
    }
  }
}

import {syncSettingsControlBusy,syncSettingsSwitch} from './settings-switch.js';
export {syncSettingsControlBusy,syncSettingsSwitch} from './settings-switch.js';
export function syncSettingsFeedback(root,scope,state,busy,format) {
  const action=scope==='clock'?'reset':scope+'-reset';
  const reset=root.querySelector(`[data-action="${action}"]`);
  if(reset)syncSettingsControlBusy(reset,busy);
  const status=root.querySelector(`[data-settings-scope="${scope}"] .status`);
  if(!status)return;
  const error=state[scope==='clock'?'status':scope+'Status']==='error';
  const text=format(state);
  if(status.textContent!==text)status.textContent=text;
  status.hidden=!text;
  status.setAttribute('role',error?'alert':'status');
  status.classList.toggle('error',error);
}

export function syncSettingsSelect(root,id,value,options,disabled,preserveFocus=true) {
  const trigger=root.querySelector(`#${id}`);
  if(!trigger) return;
  trigger.querySelector('span').textContent=options.find(([key])=>key===value)?.[1] || '';
  if(preserveFocus)syncSettingsControlBusy(trigger,disabled);
  else trigger.disabled=disabled;
  const list=trigger.nextElementSibling;
  if(disabled) {list.hidden=true;trigger.setAttribute('aria-expanded','false');}
  list.querySelectorAll('[role="option"]').forEach(option=>{
    const selected=option.dataset.selectValue===value;
    option.disabled=disabled;
    option.setAttribute('aria-selected',String(selected));
    option.querySelector('span').textContent=selected?'✓':'';
  });
}

export function mountSettingsSelect(root,onChange) {
  const doc=root.ownerDocument;
  let active=null;
  function close() {
    if(!active)return;
    const {list,trigger,observer,unanchor}=active;active=null;
    observer.disconnect();unanchor?.();
    if(list.matches(':popover-open'))list.hidePopover();
    list.hidden=true;trigger.setAttribute('aria-expanded','false');
  }
  function open(trigger) {
    if(active?.trigger===trigger)return;
    close();
    const list=trigger.nextElementSibling;
    // Keep event delegation and host sync in the original DOM subtree, but
    // let the browser paint outside rounded cards and scroll containers.
    list.setAttribute('popover','manual');list.hidden=false;list.showPopover?.();
    trigger.setAttribute('aria-expanded','true');
    const observer=new doc.defaultView.MutationObserver(()=>{if(list.hidden)close();});
    observer.observe(list,{attributes:true,attributeFilter:['hidden']});
    active={trigger,list,observer};
    const unanchor=anchorSettingsMenu(list,trigger,close);
    if(active)active.unanchor=unanchor;else unanchor();
  }
  const click=event=>{
    const trigger=event.target.closest('[data-select]');
    if(trigger && !trigger.disabled && trigger.getAttribute('aria-disabled')!=='true') {
      const list=trigger.nextElementSibling,opening=list.hidden;
      if(!opening)close();
      else {
        open(trigger);
        (list.querySelector('[aria-selected="true"]')||list.querySelector('button'))?.focus({preventScroll:true});
      }
    }
    const option=event.target.closest('[data-select-value]');
    if(option) {
      const owner=root.querySelector(`#${option.dataset.selectOwner}`);
      if(!owner || owner.disabled || owner.getAttribute('aria-disabled')==='true' || option.disabled || option.closest('[role="listbox"]').hidden) return;
      close(); owner.focus(); onChange(option.dataset.selectOwner,option.dataset.selectValue);
    }
  };
  const key=event=>{
    const select=event.target.closest('.setting-select'); if(!select) return;
    const trigger=select.querySelector('[role="combobox"]');
    if(trigger.disabled || trigger.getAttribute('aria-disabled')==='true') {
      close();
      if(['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key)) event.preventDefault();
      return;
    }
    if(event.key==='Escape') {close();select.querySelector('[role="combobox"]').focus();event.preventDefault();}
    if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
      event.preventDefault(); const list=select.querySelector('[role="listbox"]');open(trigger);
      const options=[...list.querySelectorAll('button')]; const current=options.indexOf(doc.activeElement);
      const index=event.key==='Home'?0:event.key==='End'?options.length-1:(current+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
      options[index]?.focus();
    }
    if(event.key==='Tab'&&active){close();trigger.focus({preventScroll:true});}
  };
  const outside=event=>{if(!event.target.closest('.setting-select'))close();};
  root.addEventListener('click',click);root.addEventListener('keydown',key);doc.addEventListener('pointerdown',outside);
  return ()=>{close();root.removeEventListener('click',click);root.removeEventListener('keydown',key);doc.removeEventListener('pointerdown',outside);};
}
