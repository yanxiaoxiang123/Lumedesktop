#include "apps/shell/wallpaper_session.h"
#include "platform/windows/shell_surface.h"
#include <dwmapi.h>
#include <algorithm>
#include <cstdint>
#include <cwchar>

namespace lume::shell {
namespace {
bool FullscreenBounds(const RECT& window,const RECT& display) {
    return window.left<=display.left+2&&window.top<=display.top+2&&
        window.right>=display.right-2&&window.bottom>=display.bottom-2;
}
}
bool detail::WallpaperDisplayCovered(const RECT& display,const std::vector<WallpaperCoverageWindow>& windows,
                                     bool desktopForeground) {
    if(desktopForeground)return false;
    for(const auto& window:windows) {
        if(window.shellOverlay)continue;
        if(!FullscreenBounds(window.bounds,display))continue;
        // A game may remain visible and unminimized behind Show Desktop. Once
        // the desktop above it is reached in Z order it cannot cover this screen.
        return !window.desktop;
    }
    return false;
}
bool detail::WallpaperDisplayGridCovered(const RECT& display,
    const std::vector<WallpaperCoverageWindow>& windows,bool desktopForeground) {
    if(desktopForeground)return false;
    const auto width=static_cast<std::int64_t>(display.right)-display.left;
    const auto height=static_cast<std::int64_t>(display.bottom)-display.top;
    if(width<=0||height<=0)return false;
    constexpr std::int64_t tileSize=50;
    constexpr std::int64_t coveragePercent=95;
    const auto columns=(width+tileSize-1)/tileSize;
    const auto rows=(height+tileSize-1)/tileSize;
    const auto total=rows*columns;
    std::vector<std::uint8_t> occupied(static_cast<std::size_t>(total));
    std::int64_t covered=0;
    for(const auto& window:windows) {
        if(window.shellOverlay)continue;
        if(window.desktop)break;
        const auto left=std::max<std::int64_t>(display.left,window.bounds.left);
        const auto top=std::max<std::int64_t>(display.top,window.bounds.top);
        const auto right=std::min<std::int64_t>(display.right,window.bounds.right);
        const auto bottom=std::min<std::int64_t>(display.bottom,window.bounds.bottom);
        if(left>=right||top>=bottom)continue;
        if(window.maximized)return true;
        const auto intersectionWidth=right-left;
        const auto intersectionHeight=bottom-top;
        if(intersectionWidth*intersectionHeight*100>=width*height*coveragePercent)return true;
        const auto firstColumn=(left-display.left)/tileSize;
        const auto lastColumn=(right-1-display.left)/tileSize;
        const auto firstRow=(top-display.top)/tileSize;
        const auto lastRow=(bottom-1-display.top)/tileSize;
        for(auto row=firstRow;row<=lastRow;++row) {
            for(auto column=firstColumn;column<=lastColumn;++column) {
                auto& tile=occupied[static_cast<std::size_t>(row*columns+column)];
                if(!tile) {
                    tile=1;
                    ++covered;
                    if(covered*100>=total*coveragePercent)return true;
                }
            }
        }
    }
    return false;
}
bool detail::WallpaperForegroundWindowIntersectsDisplay(const RECT& window,const RECT& display) {
    RECT overlap{};
    return IntersectRect(&overlap,&window,&display)!=FALSE;
}
namespace {
struct DisplayWindowSnapshot {
    DWORD shellPid=0;
    std::vector<detail::WallpaperCoverageWindow> windows;
    bool desktopForeground=false;
};
DisplayWindowSnapshot ReadDisplayWindowSnapshot(const RECT& display) {
    DisplayWindowSnapshot result;
    const auto shell=GetShellWindow();
    if(shell)GetWindowThreadProcessId(shell,&result.shellPid);
    struct Context {DWORD shellPid;RECT display;std::vector<detail::WallpaperCoverageWindow>* windows;};
    Context context{result.shellPid,display,&result.windows};
    EnumWindows([](HWND window,LPARAM data)->BOOL {
        auto& context=*reinterpret_cast<Context*>(data);
        if(!IsWindowVisible(window)||IsIconic(window))return TRUE;
        DWORD pid=0;GetWindowThreadProcessId(window,&pid);
        if(pid==GetCurrentProcessId())return TRUE;
        wchar_t name[128]{};GetClassNameW(window,name,128);
        const bool desktop=pid==context.shellPid&&(wcscmp(name,L"Progman")==0||wcscmp(name,L"WorkerW")==0);
        if(wcscmp(name,L"Shell_TrayWnd")==0||wcscmp(name,L"Shell_SecondaryTrayWnd")==0)return TRUE;
        const auto style=GetWindowLongPtrW(window,GWL_EXSTYLE);
        if(!desktop&&((style&(WS_EX_TOOLWINDOW|WS_EX_TRANSPARENT))||
            (GetWindow(window,GW_OWNER)&&!(style&WS_EX_APPWINDOW))))return TRUE;
        DWORD cloaked=0;DwmGetWindowAttribute(window,DWMWA_CLOAKED,&cloaked,sizeof(cloaked));if(cloaked)return TRUE;
        RECT bounds{};if(!GetWindowRect(window,&bounds))return TRUE;
        // Query process identity only for windows that can cover this display.
        // Taskbar thumbnails, Start and search are transparent shell surfaces,
        // so they must not pause/recreate a video playing behind them.
        const bool covers=FullscreenBounds(bounds,context.display);
        const bool overlay=!desktop&&covers&&platform::windows::shell_surface::ShellSurface(window);
        context.windows->push_back({bounds,desktop,overlay,IsZoomed(window)!=FALSE});
        return TRUE;
    },reinterpret_cast<LPARAM>(&context));
    // The Explorer desktop in front means the user has explicitly returned to
    // it, even when a borderless game leaves its WS_VISIBLE flag set behind it.
    const auto foreground=GetAncestor(GetForegroundWindow(),GA_ROOT);
    if(foreground) {
        DWORD pid=0;GetWindowThreadProcessId(foreground,&pid);
        wchar_t name[128]{};GetClassNameW(foreground,name,128);
        RECT bounds{};
        result.desktopForeground=pid==result.shellPid&&(wcscmp(name,L"Progman")==0||wcscmp(name,L"WorkerW")==0)&&
            GetWindowRect(foreground,&bounds)&&FullscreenBounds(bounds,display);
    }
    return result;
}
}
bool detail::WallpaperDisplayCoveredNative(const RECT& display) {
    const auto snapshot=ReadDisplayWindowSnapshot(display);
    return WallpaperDisplayCovered(display,snapshot.windows,snapshot.desktopForeground);
}
bool detail::WallpaperDisplayGridCoveredNative(const RECT& display) {
    const auto snapshot=ReadDisplayWindowSnapshot(display);
    return WallpaperDisplayGridCovered(display,snapshot.windows,snapshot.desktopForeground);
}
bool detail::WallpaperFullscreenWindowNative(const RECT& display,bool foregroundOnly) {
    const auto snapshot=ReadDisplayWindowSnapshot(display);
    if(snapshot.desktopForeground)return false;
    if(foregroundOnly) {
        const HWND active=GetForegroundWindow();
        HWND window=active?GetAncestor(active,GA_ROOTOWNER):nullptr;
        if(!window)window=active;
        if(!window||!WallpaperExternalApplicationForegroundNative(active))return false;
        RECT bounds{};
        return GetWindowRect(window,&bounds)&&WallpaperForegroundWindowIntersectsDisplay(bounds,display)&&
            (IsZoomed(window)||FullscreenBounds(bounds,display));
    }
    for(const auto& window:snapshot.windows) {
        if(window.desktop||window.shellOverlay||!WallpaperForegroundWindowIntersectsDisplay(window.bounds,display))continue;
        if(window.maximized||FullscreenBounds(window.bounds,display))return true;
    }
    return false;
}
bool detail::WallpaperExternalApplicationForegroundNative(HWND active) {
    HWND window=active?GetAncestor(active,GA_ROOTOWNER):nullptr;
    if(!window)window=active;
    if(!window||!IsWindowVisible(window)||IsIconic(window))return false;
    DWORD pid=0,shellPid=0;
    GetWindowThreadProcessId(window,&pid);
    GetWindowThreadProcessId(GetShellWindow(),&shellPid);
    if(!pid||pid==GetCurrentProcessId())return false;
    wchar_t name[128]{};GetClassNameW(window,name,128);
    const bool shellSurface=(shellPid==pid&&(!wcscmp(name,L"Progman")||!wcscmp(name,L"WorkerW")))||
        !wcscmp(name,L"Shell_TrayWnd")||!wcscmp(name,L"Shell_SecondaryTrayWnd")||
        platform::windows::shell_surface::ShellSurface(window);
    const auto exStyle=GetWindowLongPtrW(window,GWL_EXSTYLE);
    return detail::WallpaperForegroundApplicationEligible(IsWindowVisible(window)!=FALSE,IsIconic(window)!=FALSE,
        pid==GetCurrentProcessId(),shellSurface,static_cast<DWORD>(exStyle));
}
bool detail::WallpaperForegroundApplicationEligible(bool visible,bool iconic,bool sameProcess,bool shellSurface,DWORD exStyle) {
    return visible&&!iconic&&!sameProcess&&!shellSurface&&!(exStyle&(WS_EX_TOOLWINDOW|WS_EX_LAYERED|WS_EX_TRANSPARENT));
}
} // namespace lume::shell
