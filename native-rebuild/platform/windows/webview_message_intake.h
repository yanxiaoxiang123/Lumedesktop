#pragma once
#include "platform/windows/webview_thumbnails.h"
#include "core/ui/page_bridge.h"
#include "core/ui/wallpaper_page_protocol.h"
#include <WebView2.h>
#include <windows.h>
#include <deque>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace lume::platform::windows {
inline constexpr UINT kWebViewPageCommandMessage=WM_APP+29;
inline constexpr UINT kWebViewWallpaperCommandMessage=WM_APP+24;
inline constexpr UINT kWebViewWallpaperDropMessage=WM_APP+25;
inline constexpr UINT kWebViewApplicationCommandMessage=WM_APP+26;
inline constexpr UINT kWebViewLifecycleCleanupMessage=WM_APP+27;

// Parses trusted page messages and moves native-side work into bounded queues.
// WebView2 event callbacks never run modal native commands; the window loop
// drains these queues on the UI thread. The class owns no COM or window
// resources and is UI-thread only.
class WebViewMessageIntake final {
public:
    struct Ports {
        HWND hwnd=nullptr;
        bool ready=false;
        std::wstring mediaDirectory;
        const WebViewThumbnails::Lookup* thumbnailLookup=nullptr;
        ICoreWebView2* view=nullptr;
        std::function<bool(std::wstring_view,HWND,const std::wstring&,
            const WebViewThumbnails::Lookup&,ICoreWebView2*)> thumbnail;
    };
    void Handle(std::wstring_view payload,ICoreWebView2WebMessageReceivedEventArgs* args,const Ports& ports);
    void SetDropZone(ui::PageCommand command)noexcept {
        dropZoneLocal_=command==ui::PageCommand::WallpaperDropZoneLocal;
    }
    std::optional<ui::WallpaperPageCommand> TakeWallpaper();
    std::optional<std::vector<std::wstring>> TakeDrop();
    std::optional<std::wstring> TakeApplication();
    void Clear()noexcept;
private:
    void QueueDrop(ICoreWebView2WebMessageReceivedEventArgs* args,HWND hwnd);
    std::deque<ui::WallpaperPageCommand> wallpaper_;
    std::deque<std::vector<std::wstring>> drops_;
    std::deque<std::wstring> application_;
    bool dropZoneLocal_=false;
};
}
