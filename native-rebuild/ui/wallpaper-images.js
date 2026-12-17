// Timers start on intersection, so lazy offscreen cards cannot time out.
export function mountWallpaperImages(root,{timeoutMs=6000,bridge}={}) {
  const view=root.ownerDocument.defaultView, records=new Map();
  let visible=true,cards,loading=false,disposed=false;
  function original(canvas) {
    if(!root.contains(canvas))return;
    const image=root.ownerDocument.createElement("img");
    image.dataset.wallpaperPreview="";
    image.alt="";
    image.loading="lazy";
    image.decoding="async";
    image.src="https://lume-wallpaper.local/"+canvas.dataset.cardFile;
    canvas.replaceWith(image);
  }
  function loadCards(){
    if(cards){cards.scan();return;}
    if(loading||!root.querySelector("canvas[data-card-file]"))return;
    loading=true;
    import("./wallpaper-card-images.js").then(({mountCardImages})=>{
      if(disposed)return;
      cards=mountCardImages(root,bridge,original,visible);
      cards.scan();
    }).catch(()=>{
      if(!disposed)root.querySelectorAll("canvas[data-card-file]").forEach(original);
    }).finally(()=>{loading=false;});
  }
  const selector='img[data-wallpaper-preview]';
  const placeholder=image=>image.closest('.wallpaper-card,.wallpaper-detail-media,.wallpaper-info-thumbnail')
    ?.querySelector('[data-wallpaper-poster-fallback],[data-wallpaper-info-fallback]');
  function clear(record){if(record.timer){view.clearTimeout(record.timer);record.timer=0;}}
  function arm(image,record){
    clear(record);
    if(!visible||record.done||!record.visible||!image.getAttribute('src'))return;
    // The preview controller owns the full-size decoder and its timeout.
    if(image.classList.contains('wallpaper-detail-poster'))return;
    record.timer=view.setTimeout(()=>fail(image),timeoutMs);
  }
  function fail(image){
    const record=records.get(image);if(!record||record.done)return;
    clear(record);
    record.done=true;image.hidden=true;
    // Abort hung transfers rather than occupying connections indefinitely.
    image.removeAttribute('src');record.src=null;
    const hint=placeholder(image);if(hint)hint.hidden=false;
  }
  function loaded(event){
    const image=event.target,record=records.get(image);
    if(!record||!image.naturalWidth)return;
    clear(record);record.done=true;image.hidden=false;
    const hint=placeholder(image);if(hint)hint.hidden=true;
  }
  function errored(event){if(event.target.matches?.(selector))fail(event.target);}
  const intersection=typeof view.IntersectionObserver==='function'?new view.IntersectionObserver(entries=>{
    for(const entry of entries){const record=records.get(entry.target);if(!record)continue;
      record.visible=entry.isIntersecting;if(record.visible)arm(entry.target,record);else clear(record);}
  },{rootMargin:'160px'}):null;
  function scan(){
    loadCards();
    for(const [image,record] of records)if(!root.contains(image)){
      clear(record);intersection?.unobserve(image);records.delete(image);
    }
    for(const image of root.querySelectorAll(selector)){
      const src=image.getAttribute('src');let record=records.get(image);
      if(record?.src===src)continue;
      if(record)clear(record);
      record={src,done:!src,visible:!intersection,timer:0};
      records.set(image,record);intersection?.observe(image);
      if(image.complete&&image.naturalWidth)loaded({target:image});else arm(image,record);
    }
  }
  const observer=new view.MutationObserver(scan);
  observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
  root.addEventListener('load',loaded,true);root.addEventListener('error',errored,true);scan();
  const dispose=()=>{disposed=true;cards?.dispose();observer.disconnect();intersection?.disconnect();for(const record of records.values())clear(record);
    records.clear();root.removeEventListener('load',loaded,true);root.removeEventListener('error',errored,true);};
  dispose.setVisible=value=>{visible=value;cards?.setVisible(value);for(const [image,record] of records)arm(image,record);};
  return dispose;
}
