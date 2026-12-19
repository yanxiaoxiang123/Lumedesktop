// Plain control-state helpers shared by catalogs and settings pages.
// A pending native request must block activation without discarding keyboard focus.
export function syncSettingsControlBusy(control,busy) {
  const disabled=busy && control.ownerDocument?.activeElement!==control;
  if(control.getAttribute?.('aria-disabled')!==String(busy))control.setAttribute('aria-disabled',String(busy));
  if(control.disabled!==disabled)control.disabled=disabled;
  if(control.tagName==='INPUT' && control.readOnly!==busy)control.readOnly=busy;
}

export function syncSettingsSwitch(control,enabled,busy) {
  control.classList.toggle('checked',enabled);
  if(control.getAttribute?.('aria-checked')!==String(enabled))control.setAttribute('aria-checked',String(enabled));
  syncSettingsControlBusy(control,busy);
}

// Pages keep their own error translations, including recovery notices.
// Do not format messages for panels that are not mounted.
