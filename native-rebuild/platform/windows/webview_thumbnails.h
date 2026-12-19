#pragma once
#include <windows.h>
#include <objbase.h>
#include <WebView2.h>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <string_view>

namespace lume::platform::windows {
// Page-owned work. Only the UI thread touches WebView2 interfaces or the
// manifest callback. The worker receives a verified local filename and size.
class WebViewThumbnails final {
public:
    using Lookup = std::function<std::uint64_t(const std::string&)>;
    static constexpr UINT Ready = WM_APP+28;
    WebViewThumbnails();
    ~WebViewThumbnails();
    bool Handle(std::wstring_view message, HWND window, const std::wstring& directory,
                const Lookup& lookup, ICoreWebView2* view);
    void Deliver(ICoreWebView2Environment* environment, ICoreWebView2* view);
    void Cancel();
    void Stop();
private:
    struct Work;
    struct Cleanup;
    static Cleanup& Cleaner();
    std::shared_ptr<Work> work_;
};
}
