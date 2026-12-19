#include "platform/windows/webview_integrity_task.h"
#include <atomic>
#include <mutex>
#include <thread>
#include <utility>

namespace lume::platform::windows {
struct WebViewIntegrityTask::Impl {
    std::filesystem::path ui,backup,cache;
    bool verification=false;
    mutable std::mutex mutex;
    WebViewIntegritySnapshot progress;
    std::atomic<bool> cancel{false};
    std::thread worker;
};
WebViewIntegrityTask::WebViewIntegrityTask(const std::filesystem::path& ui,
    const std::filesystem::path& backup,const std::filesystem::path& cache,bool verification)
    : impl_(std::make_unique<Impl>()) {
    impl_->ui=ui;impl_->backup=backup;impl_->cache=cache;impl_->verification=verification;
}
WebViewIntegrityTask::~WebViewIntegrityTask() {
    impl_->cancel.store(true);
    if (impl_->worker.joinable()) impl_->worker.join();
}
void WebViewIntegrityTask::Cancel() noexcept { impl_->cancel.store(true); }
bool WebViewIntegrityTask::Done() const noexcept {
    std::lock_guard<std::mutex> lock(impl_->mutex);
    return impl_->progress.done;
}
bool WebViewIntegrityTask::Snapshot(WebViewIntegritySnapshot& out) const {
    std::lock_guard<std::mutex> lock(impl_->mutex);
    out=impl_->progress;
    return out.bootReady||out.done;
}
void WebViewIntegrityTask::PublishBoot(const UiIntegrityResult& result) {
    std::lock_guard<std::mutex> lock(impl_->mutex);
    if (impl_->cancel.load()) return;
    impl_->progress.boot=result;
    impl_->progress.bootReady=true;
}
void WebViewIntegrityTask::PublishFinal(const UiIntegrityResult& result) {
    std::lock_guard<std::mutex> lock(impl_->mutex);
    impl_->progress.result=result;
    impl_->progress.done=true;
}
void WebViewIntegrityTask::Run() {
    try {
        const auto manifest=BuiltUiManifest();
        std::vector<std::size_t> startup;
        startup.reserve(manifest.size());
        for (std::size_t index=0;index<manifest.size();++index) {
            const auto& relative=manifest[index].relative;
            const auto dot=relative.rfind(L'.');
            if (dot==std::wstring::npos) continue;
            const auto extension=relative.substr(dot);
            if (extension==L".js"||extension==L".mjs"||extension==L".css"||extension==L".html")
                startup.push_back(index);
        }
        const auto final=PrepareUiDirectoryStaged(impl_->ui,impl_->backup,impl_->cache,manifest,startup,
            [this](const UiIntegrityResult& result) { PublishBoot(result); },&impl_->cancel);
        PublishFinal(final);
    } catch (...) {
        UiIntegrityResult failure;
        failure.failedFile=L"ui";
        std::lock_guard<std::mutex> lock(impl_->mutex);
        if (!impl_->progress.bootReady) {
            impl_->progress.boot=failure;
            impl_->progress.bootReady=true;
        }
        impl_->progress.result=failure;
        impl_->progress.done=true;
    }
}
std::shared_ptr<WebViewIntegrityTask> WebViewIntegrityTask::Start(const std::filesystem::path& ui,
    const std::filesystem::path& backup,const std::filesystem::path& cache,bool verification) {
    // Reuse only a still-running check for the same verification mode. A
    // completed check is never cached across manager opens.
    static std::mutex mutex;
    static std::weak_ptr<WebViewIntegrityTask> active[2];
    std::lock_guard<std::mutex> lock(mutex);
    auto& slot=active[verification?1:0];
    if (auto existing=slot.lock()) {
        if (!existing->Done()) return existing;
    }
    std::shared_ptr<WebViewIntegrityTask> task(new WebViewIntegrityTask(ui,backup,cache,verification));
    try {
        // The owning window keeps this task alive; destruction cancels and
        // joins. The worker must not keep a self-reference whose last release
        // could run the destructor on the worker thread itself.
        task->impl_->worker=std::thread([raw=task.get()] { raw->Run(); });
    } catch (...) {
        return {};
    }
    slot=task;
    return task;
}
}
