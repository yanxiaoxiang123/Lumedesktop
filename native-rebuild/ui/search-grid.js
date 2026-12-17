import {initialSearchCards,wallpaperCard} from "./pages.js";
import {searchWallpapers} from "./wallpapers.js";

// Give the scroll area the full grid geometry. Only visible rows, a small
// overscan and the currently focused button need image loaders and DOM nodes.
export function mountSearchGrid(root,state) {
  const items=searchWallpapers(state);
  if(items.length<=initialSearchCards)return null;
  const view=root.ownerDocument.defaultView;
  const surface=root.querySelector(".search-results-content");
  const grid=surface.querySelector(".wallpaper-grid");
  grid.style.minHeight="max-content";
  grid.style.overflowAnchor="none";
  const live=new Map();
  let columns=0,pitch=0,first=-1,last=-1,frame=0,disposed=false;
  function place(node,index) {
    node.style.gridRowStart=String(1+Math.floor(index/columns));
    node.style.gridColumnStart=String(1+index%columns);
  }
  function register(node,index) {
    node.dataset.resultIndex=String(index);
    node.setAttribute("aria-description",(index+1)+" / "+items.length);
    live.set(index,node);
    if(columns)place(node,index);
  }
  Array.from(grid.children).forEach(register);
  function insert(index) {
    if(live.has(index))return live.get(index);
    // Keep DOM order for native tab navigation without detaching live images.
    const before=Array.from(grid.children).find(node=>Number(node.dataset.resultIndex)>index);
    if(before)before.insertAdjacentHTML("beforebegin",wallpaperCard(items[index]));
    else grid.insertAdjacentHTML("beforeend",wallpaperCard(items[index]));
    const node=before?before.previousElementSibling:grid.lastElementChild;
    register(node,index);
    return node;
  }
  const scrollOffset=()=>surface.getBoundingClientRect().top-grid.getBoundingClientRect().top;
  function refresh() {
    if(disposed||!pitch)return;
    const offset=scrollOffset();
    const start=Math.max(0,Math.floor(offset/pitch)-3)*columns;
    const length=Math.max(initialSearchCards,(Math.ceil(surface.clientHeight/pitch)+7)*columns);
    const end=Math.min(items.length,start+length);
    const begin=Math.max(0,end-length);
    if(begin===first&&end===last)return;
    first=begin;last=end;
    const focused=root.ownerDocument.activeElement;
    for(const [index,node] of live){
      if((index<begin||index>=end)&&node!==focused){node.remove();live.delete(index);}
    }
    for(let index=begin;index<end;index++)insert(index);
  }
  function measure() {
    if(disposed)return;
    const style=view.getComputedStyle(grid);
    const width=Number.parseInt(style.getPropertyValue("--card-columns"),10)||4;
    const height=Number.parseFloat(view.getComputedStyle(grid.firstElementChild).height);
    const step=height+(Number.parseFloat(style.rowGap)||0);
    if(!height||!step)return;
    if(columns!==width||step!==pitch){
      // Preserve a logical row, not the pixel distance of thousands of rows.
      // Do not follow an off-screen button after a manual scroll.
      const offset=scrollOffset(),row=pitch ? Math.max(0,Math.floor(offset/pitch)) : 0;
      const focused=root.ownerDocument.activeElement;
      const index=Number(focused?.dataset?.resultIndex);
      const visible=live.get(index)===focused && index>=row*columns &&
        index<(row+Math.ceil(surface.clientHeight/pitch)+1)*columns;
      const anchor=row*columns;
      const fraction=pitch ? (offset-row*pitch)/pitch : 0;
      const scrolled=pitch && offset>0;
      columns=width;pitch=step;
      grid.style.gridTemplateRows="repeat("+Math.ceil(items.length/columns)+", "+height+"px)";
      for(const [i,node] of live)place(node,i);
      if(scrolled)surface.scrollTop+=(Math.floor(anchor/columns)+fraction)*pitch-scrollOffset();
      if(visible)focused.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
    }
    first=-1;refresh();
  }
  function schedule() {
    if(!frame)frame=view.requestAnimationFrame(()=>{frame=0;refresh();});
  }
  function keydown(event) {
    const node=event.target.closest("[data-result-index]");
    if(!node||event.altKey||event.metaKey||event.ctrlKey)return;
    const i=Number(node.dataset.resultIndex);
    const next={Tab:i+(event.shiftKey?-1:1),ArrowUp:i-columns,ArrowDown:i+columns,
      ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:items.length-1}[event.key];
    if(!Number.isInteger(next)||next<0||next>=items.length)return;
    if(event.key==="Tab"&&live.has(next))return;
    event.preventDefault();
    const target=insert(next);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
    first=-1;refresh();
  }
  measure();
  const observer=view.ResizeObserver?new view.ResizeObserver(measure):null;
  observer?.observe(surface);
  observer?.observe(grid);
  view.addEventListener("resize",measure);
  surface.addEventListener("scroll",schedule,{passive:true});
  grid.addEventListener("keydown",keydown);
  function restoreFocus(id,index) {
    if (items[index]?.id!==id) {
      const found=items.findIndex(item=>item.id===id);
      // The focused card may have been removed; keep keyboard focus on the
      // result now occupying the same position.
      index=found>=0 ? found : Math.min(Number.isInteger(index)?index:0,items.length-1);
    }
    if (index<0 || disposed) return;
    const target=insert(index);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
  }
  return {refresh,restoreFocus,dispose(){
    disposed=true;observer?.disconnect();
    view.removeEventListener("resize",measure);
    surface.removeEventListener("scroll",schedule);
    grid.removeEventListener("keydown",keydown);
    if(frame)view.cancelAnimationFrame(frame);
    live.clear();
  }};
}
