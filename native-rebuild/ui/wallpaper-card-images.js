// Decode only visible local stills. The canvas is the entire retained cache.
// Animated, protected and unsupported media stay on the browser's original path.
export function mountCardImages(root,bridge,original,visible=true) {
  const view=root.ownerDocument.defaultView;
  const cards=new Map(),active=new Map();
  let serial=0,frame=0,closed=false;
  function cancel(card) {
    if (!card.token)return;
    active.delete(card.token);
    view.clearTimeout(card.timer);
    bridge.card("cancel",{token:card.token});
    card.token=0;
  }
  function release(card) {
    cancel(card);
    card.width=card.height=0;
    if (card.node.width)card.node.width=card.node.height=0;
    const placeholder=card.node.parentElement?.querySelector("[data-wallpaper-poster-fallback]");
    if (placeholder)placeholder.hidden=false;
  }
  function forget(card) {
    release(card);
    intersection.unobserve(card.node);
    resize.unobserve(card.node);
    cards.delete(card.node);
  }
  function fail(card) {
    forget(card);
    original(card.node);
  }
  function receive(token,result) {
    const card=active.get(token);
    if (!card)return;
    view.clearTimeout(card.timer);
    card.token=0;
    active.delete(token);
    const node=card.node;
    if (!root.contains(node))forget(card);
    else if (!result)fail(card);
    else {
      try {
        const {width,height,buffer}=result;
        const image=new view.ImageData(new Uint8ClampedArray(buffer),width,height);
        node.width=width;
        node.height=height;
        node.getContext("2d").putImageData(image,0,0);
        const placeholder=node.parentElement.querySelector("[data-wallpaper-poster-fallback]");
        if (placeholder)placeholder.hidden=true;
      } catch { fail(card); }
    }
    schedule();
  }
  function pump() {
    frame=0;
    if (!visible||closed)return;
    for (const card of cards.values()) {
      if (!card.near || card.token || !root.contains(card.node))continue;
      if (active.size>=2)break;
      const rect=card.node.getBoundingClientRect();
      if (!rect.width||!rect.height)continue;
      // Include the physical display density. A bucket absorbs sub-pixel
      // resize noise. Never substitute a lower resolution on a large display.
      const width=Math.ceil(rect.width*view.devicePixelRatio/64)*64;
      const height=Math.ceil(rect.height*view.devicePixelRatio/36)*36;
      if (card.width>=width && card.height>=height && card.width<=width*2)continue;
      card.width=width;
      card.height=height;
      const token=serial=serial>=0x7fffffff?1:serial+1;
      if (!bridge.card("load",{token,width,height,file:card.node.dataset.cardFile})) {
        fail(card);
        continue;
      }
      card.token=token;
      active.set(token,card);
      card.timer=view.setTimeout(()=>{fail(card);schedule();},5000);
    }
  }
  function schedule() {
    if (visible&&!closed&&!frame)frame=view.requestAnimationFrame(pump);
  }
  const intersection=new view.IntersectionObserver(entries=>{
    for (const entry of entries) {
      const card=cards.get(entry.target);
      if (!card)continue;
      card.near=entry.isIntersecting;
      if (!card.near)release(card);
    }
    schedule();
  },{rootMargin:"160px"});
  const resize=new view.ResizeObserver(schedule);
  const unsubscribe=bridge.onCard(receive);
  view.addEventListener("resize",schedule);
  return {
    scan() {
      for (const card of cards.values())if(!root.contains(card.node))forget(card);
      for (const node of root.querySelectorAll("canvas[data-card-file]")) {
        if(cards.has(node))continue;
        cards.set(node,{node,token:0,width:0,height:0,near:false});
        intersection.observe(node);
        resize.observe(node);
      }
      schedule();
    },
    setVisible(value) {
      if (value===visible)return;
      visible=value;
      if (!visible)for (const card of cards.values())release(card);
      else schedule();
    },
    dispose() {
      closed=true;
      if (frame)view.cancelAnimationFrame(frame);
      view.removeEventListener("resize",schedule);
      intersection.disconnect();
      resize.disconnect();
      unsubscribe();
      for(const card of cards.values())release(card);
      cards.clear();
    },
  };
}
