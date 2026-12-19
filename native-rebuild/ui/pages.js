// Aggregates rendered page templates; the manager loads catalog and wallpaper
// templates independently so the first screen only fetches what it draws.
export { catalog, card, syncManagementRows, syncMusicDesktopControls, unavailablePage } from "./catalog-pages.js";
export { wallpaperCard, wallpaperPagination, renderWallpaperLibrary, library, initialSearchCards,
  search, wallpaperDetail, updateWallpaperDetailLayout, syncWallpaperControls,
  updateWallpaperPreviewButton } from "./wallpaper-pages.js";
