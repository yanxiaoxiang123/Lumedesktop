#pragma once
#include <atomic>
#include <cstdint>
#include <functional>
#include <string>
#include <thread>
#include <vector>

namespace lume::shell {
// Runs a local wallpaper-library import batch on one owned worker thread.
// The worker never touches session playback state: completion is delivered
// through the supplied callback, which the session posts to its actor queue.
// Start/Join are actor-thread operations; Cancel and Busy are safe from other
// threads. Destruction always cancels and joins.
class WallpaperImportWorker final {
public:
    enum class StartResult { Started, Busy, Failed };
    using StopRequested=std::function<bool()>;
    using Completion=std::function<void(std::string failure)>;
    WallpaperImportWorker()=default;
    ~WallpaperImportWorker();
    WallpaperImportWorker(const WallpaperImportWorker&)=delete;
    WallpaperImportWorker& operator=(const WallpaperImportWorker&)=delete;
    StartResult Start(std::string libraryRoot,std::vector<std::string> imported,
        StopRequested stop,Completion completion);
    bool Busy() const noexcept { return busy_.load(std::memory_order_acquire); }
    void Cancel() noexcept { cancel_.store(true,std::memory_order_release); }
    void Join();
private:
    std::atomic<bool> busy_{false},cancel_{false};
    std::thread worker_;
};
}
