#pragma once
#include "core/ui/page_bridge.h"
#include "core/ui/wallpaper_page_protocol.h"
#include <windows.h>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace lume::platform::windows {
class WebViewIntegrityTask;
// Owns only the presentation window and WebView lifetime. Business state stays in Shell.
class WebViewPageWindow final {
public:
    using CommandHandler = std::function<std::wstring(ui::PageCommand)>;
    using WallpaperHandler = std::function<void(const ui::WallpaperPageCommand&)>;
    using WallpaperDropHandler = std::function<void(std::vector<std::wstring>)>;
    using ApplicationCommandHandler = std::function<void(std::wstring_view)>;
    using TodoBoardDeclinedHandler = std::function<void(std::uint32_t requestId, const std::string& error)>;
    using VisibilityHandler = std::function<void(bool)>;
    // UI-thread manifest lookup. Zero or a missing callback denies access.
    using ThumbnailLookup = std::function<std::uint64_t(const std::string&)>;
    void ConfigureThumbnails(ThumbnailLookup lookup);
    // The composition root owns the exact domain parsers. This window only
    // validates the page origin, bounds the envelope, and defers delivery.
    void ConfigureApplicationCommands(ApplicationCommandHandler handler);
    // Replies to to-do requests that the intake could not queue ("too-large",
    // "busy" or "unavailable"), keyed by the page's request id.
    void ConfigureTodoBoardDeclined(TodoBoardDeclinedHandler handler);
    void ConfigureVisibility(VisibilityHandler handler);
    void ConfigureThreadWake(UINT message, std::function<void()> handler);
    // UI thread; callable before Run. Resizes around the current top-left.
    bool SetInterfaceScale(int percent);
    void ConfigureWallpaper(WallpaperHandler handler,std::wstring mediaDirectory,
        WallpaperDropHandler dropHandler = {});
    int Run(HINSTANCE instance, CommandHandler handler, bool verification = false,
        const std::wstring& verificationReadyScript = {},unsigned verificationRasterDpi = 0);
    void RequestClose();
    void SetGameCovered(bool covered);
    void Post(const std::wstring& message);
    void Present();
    HWND Handle() const;
private:
    struct State;
    std::shared_ptr<State> state_;
    // Kept across Run() calls so reopening during slow verification resumes
    // observing the same in-flight check. Destroyed after the window closes.
    std::shared_ptr<WebViewIntegrityTask> integrityTask_;
    ThumbnailLookup thumbnailLookup_;
    WallpaperHandler wallpaperHandler_;
    WallpaperDropHandler wallpaperDropHandler_;
    std::wstring wallpaperMediaDirectory_;
    ApplicationCommandHandler applicationHandler_;
    TodoBoardDeclinedHandler todoBoardDeclinedHandler_;
    VisibilityHandler visibilityHandler_;
    UINT wakeMessage_ = 0;
    int interfaceScale_ = 75;
    std::function<void()> wakeHandler_;
    static LRESULT CALLBACK WindowProc(HWND, UINT, WPARAM, LPARAM);
};
}
