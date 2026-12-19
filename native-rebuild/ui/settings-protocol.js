// Shared page-state validators kept independent from panel controllers.
export const validScreenNames=(names,count)=>Array.isArray(names)&&names.length===count&&
  names.every(name=>typeof name==='string'&&name.length<=128);
