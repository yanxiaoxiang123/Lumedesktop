#pragma once
#include "platform/windows/ui_integrity.h"
#include <filesystem>
#include <memory>

namespace lume::platform::windows {
struct WebViewIntegritySnapshot {
    UiIntegrityResult boot;
    UiIntegrityResult result;
    bool bootReady=false;
    bool done=false;
};

// Owns one background UI verification. The worker touches only its own paths
// and result state, never a window, COM pointer or shell object. A window may
// detach while file I/O is still running; reopening the same window observes
// the same in-flight task. Destruction cancels between files and joins before
// logging or UI resources are torn down.
class WebViewIntegrityTask final {
public:
    static std::shared_ptr<WebViewIntegrityTask> Start(const std::filesystem::path& ui,
        const std::filesystem::path& backup,const std::filesystem::path& cache,bool verification);
    ~WebViewIntegrityTask();
    WebViewIntegrityTask(const WebViewIntegrityTask&)=delete;
    WebViewIntegrityTask& operator=(const WebViewIntegrityTask&)=delete;
    void Cancel() noexcept;
    bool Done() const noexcept;
    bool Snapshot(WebViewIntegritySnapshot& out) const;
private:
    WebViewIntegrityTask(const std::filesystem::path& ui,const std::filesystem::path& backup,
        const std::filesystem::path& cache,bool verification);
    void Run();
    void PublishBoot(const UiIntegrityResult& result);
    void PublishFinal(const UiIntegrityResult& result);
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
}
