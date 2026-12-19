#pragma once
#include "platform/windows/local_settings_file_store.h"
#include "vendor/nlohmann/json.hpp"
#include <cstdint>
#include <filesystem>
#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace lume::shell {
// Durable per-display sign-in still index. Owns frames.json validation, safe
// directory checks, delayed collection of unreferenced stills and the
// verification fixture's system-wallpaper path source. Actor-thread only.
class WallpaperFrameIndex final {
public:
    using Json=nlohmann::json;
    using SystemPathsProvider=std::function<std::optional<std::vector<std::wstring>>()>;
    WallpaperFrameIndex(std::string libraryRoot,bool verification,SystemPathsProvider verificationPaths={});
    std::filesystem::path Directory()const;
    void Load();
    bool Loaded()const noexcept { return loaded_; }
    Json& Frames()noexcept { return frames_; }
    bool Save(const Json& index);
    void MarkDirty(bool dirty)noexcept { dirty_=dirty; }
    bool Dirty()const noexcept { return dirty_; }
    void Schedule(std::uint32_t delayMilliseconds=120000);
    bool SafeDirectory()const;
    void Sweep();
    bool IsManaged(const std::filesystem::path& path,const std::string& displayId={})const;
    std::uint64_t DueAt()const noexcept { return sweepAt_; }
private:
    std::string root_;
    bool verification_=false,sweepEnabled_=false,loaded_=false,dirty_=false;
    SystemPathsProvider verificationPaths_;
    platform::windows::LocalSettingsFileStore files_;
    Json frames_=Json::object();
    std::uint64_t sweepAt_=0;
};
}
