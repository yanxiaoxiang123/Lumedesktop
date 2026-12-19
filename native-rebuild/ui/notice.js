export function createNoticeController(element, {
  timers = globalThis,
  reducedMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true,
} = {}) {
  let timer = null, generation = 0, disposed = false;
  const doc=element.ownerDocument,view=doc?.defaultView;
  function position(){
    if(element.hidden||!doc)return;
    const footer=doc.querySelector('.wallpaper-library-footer,.wallpaper-detail-bar');
    const bounds=element.getBoundingClientRect();
    const bottom=footer?Math.max(16,view.innerHeight-footer.getBoundingClientRect().top+12):24;
    const top=view.innerHeight-bottom-bounds.height;
    const overlaps=[doc.activeElement,...doc.querySelectorAll('#content input:not([type=hidden]),#content textarea')]
      .some(node=>{
        if(!node||node===doc.body)return false;
        const box=node.getBoundingClientRect();
        return box.width>0&&box.top<top+bounds.height+4&&box.bottom>top-4&&box.left<bounds.right&&box.right>bounds.left;
      });
    element.style.bottom=overlaps?'auto':bottom+'px';
    element.style.top=overlaps?'48px':'auto';
  }
  function dismiss() {
    ++generation;
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    doc?.removeEventListener('focusin',position);
    view?.removeEventListener('resize',position);
    element.hidden = true;
    element.classList.remove("is-hiding");
    element.textContent = "";
  }
  return {
    show(text, { autoDismiss = false } = {}) {
      if (disposed) return;
      dismiss();
      if (!text) return;
      element.textContent = text;
      element.hidden = false;
      position();
      doc?.addEventListener('focusin',position);
      view?.addEventListener('resize',position);
      if (!autoDismiss) return;
      const current = generation;
      timer = timers.setTimeout(() => {
        if (disposed || current !== generation) return;
        timer = null;
        if (reducedMotion()) { dismiss(); return; }
        element.classList.add("is-hiding");
        timer = timers.setTimeout(() => {
          if (!disposed && current === generation) dismiss();
        }, 180);
      }, 2500);
    },
    dismiss,
    dispose() { if (!disposed) { dismiss(); disposed = true; } },
  };
}
