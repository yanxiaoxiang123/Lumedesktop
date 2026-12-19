function listContext(state) {
  if (state.view==="search")
    return {view:state.view,key:JSON.stringify([state.query])};
  if (state.view!=="wallpaperLocal") return null;
  const {kind,query,page}=state.wallpaperBrowse.local;
  return {view:state.view,key:JSON.stringify([kind,query,page])};
}

export function createWallpaperScrollMemory() {
  // Retain only the latest position of each list, not detached media nodes.
  const positions=new Map();
  let current=null;
  const scrollContainer=root=>
    (current?.view==="search" && root.querySelector(".search-results-content")) || root.querySelector(".wallpaper-grid");
  return {
    capture(root) {
      const grid=scrollContainer(root);
      if (!current || !grid) return;
      const focused=root.ownerDocument?.activeElement;
      const id=focused && grid.contains(focused) ? focused.dataset.wallpaperId : undefined;
      const index=focused?.dataset.resultIndex ??
        (id ? Array.from(grid.querySelectorAll("[data-wallpaper-id]")).indexOf(focused) : undefined);
      positions.set(current.view,{key:current.key,top:grid.scrollTop,id,index:Number(index)});
    },
    detach(){current=null;},
    previousPage(page){
      const saved=positions.get('wallpaperLocal');
      if(!saved)return;
      const [kind,query]=JSON.parse(saved.key);
      saved.key=JSON.stringify([kind,query,page]);
      saved.atEnd=true;
    },
    restore(root,state,searchGrid) {
      current=listContext(state);
      const grid=scrollContainer(root);
      if (!current || !grid) return;
      const saved=positions.get(current.view);
      const sameList=saved?.key===current.key;
      grid.scrollTop=sameList ? (saved.atEnd?grid.scrollHeight:saved.top) : 0;
      searchGrid?.refresh();
      // Restore keyboard focus after returning from detail, without stealing it
      // from the search input while the user is changing the query.
      if (!sameList || !saved.id || root.ownerDocument.activeElement!==root.ownerDocument.body) return;
      if (searchGrid?.restoreFocus) searchGrid.restoreFocus(saved.id,Number(saved.index));
      else {
        const cards=Array.from(grid.querySelectorAll("[data-wallpaper-id]"));
        const node=(saved.atEnd?cards.at(-1):cards.find(node=>node.dataset.wallpaperId===saved.id)) ||
          (Number.isInteger(saved.index) ? cards[Math.min(saved.index,cards.length-1)] : null) || grid.querySelector("button");
        node?.focus({preventScroll:true});
        node?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
      }
    },
    reset() {
      if (current) positions.delete(current.view);
      current=null;
    },
  };
}
