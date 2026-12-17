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
      positions.set(current.view,{key:current.key,top:grid.scrollTop,id,index:focused?.dataset.resultIndex});
    },
    restore(root,state,searchGrid) {
      current=listContext(state);
      const grid=scrollContainer(root);
      if (!current || !grid) return;
      const saved=positions.get(current.view);
      const sameList=saved?.key===current.key;
      grid.scrollTop=sameList ? saved.top : 0;
      searchGrid?.refresh();
      // Restore keyboard focus after returning from detail, without stealing it
      // from the search input while the user is changing the query.
      if (!sameList || !saved.id || root.ownerDocument.activeElement!==root.ownerDocument.body) return;
      if (searchGrid) searchGrid.restoreFocus(saved.id,Number(saved.index));
      else Array.from(grid.querySelectorAll("[data-wallpaper-id]"))
        .find(node=>node.dataset.wallpaperId===saved.id)?.focus({preventScroll:true});
    },
    reset() {
      if (current) positions.delete(current.view);
      current=null;
    },
  };
}
