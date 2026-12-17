#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <optional>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace lume::wallpaper {

inline constexpr std::uint64_t kMaxWallpaperBytes = 1024ull * 1024ull * 1024ull;
inline constexpr std::size_t kMaxLibraryItems = 20000u;

enum class MediaKind { Image, Video };

struct LibraryItem {
    std::string id;
    std::string title;
    MediaKind kind = MediaKind::Image;
    std::uint32_t width = 0;
    std::uint32_t height = 0;
    std::uint64_t sizeBytes = 0;
    std::string extension;
};

struct LibraryEntry {
    LibraryItem item;
    std::string localPath; // Absolute UTF-8; always underneath this library root.
    bool imported = false;
    bool protectedMedia = true;
    // Preserve version-one protected records on save. Never send these fields to the page.
    std::string legacyMetadata = {};
};

struct LibraryResult {
    bool ok = false;
    std::string id;
    std::string path;
    std::string error;
};

// All calls are serialized by the owning wallpaper actor.
class Library final {
public:
    // Previously saved protected files remain encrypted at rest. The resolver returns the owning
    // native protected-media service's capability URL, never a cleartext file.
    using ProtectedResolver = std::function<LibraryResult(const LibraryEntry&)>;
    explicit Library(std::string root);
    LibraryResult Load() noexcept;
    LibraryResult Save() noexcept;
    LibraryResult ImportLocal(const std::string& path, const std::atomic<bool>* cancel = nullptr) noexcept;
    // Paths are de-duplicated by the host and retain their original order.
    // Successful copies survive a later invalid entry or cancellation.
    LibraryResult ImportLocalBatch(const std::vector<std::string>& paths, const std::atomic<bool>* cancel = nullptr) noexcept;
    LibraryResult Remove(const std::string& id) noexcept;
    std::optional<LibraryEntry> Find(const std::string& id) const noexcept;
    LibraryResult ResolvePlayablePath(const std::string& id) const noexcept;
    const std::vector<LibraryEntry>& Items() const noexcept { return items_; }
    void SetProtectedResolver(ProtectedResolver resolver) noexcept;
    const std::string& Root() const noexcept { return root_; }
    // True after loading a backup, until a primary load or save succeeds.
    bool Recovered() const noexcept { return recovered_; }

private:
    LibraryResult SaveManifest(bool initialBatch) noexcept;
    LibraryResult ImportOne(const std::string& path, const std::atomic<bool>* cancel) noexcept;
    LibraryResult CopyLocal(const std::string& path, const std::atomic<bool>* cancel) noexcept;
    LibraryResult RecoverImports() noexcept;
    LibraryResult CommitCopies(std::size_t start,
        std::vector<std::pair<std::string, std::string>>* failures = nullptr) noexcept;
    const char* EncodeManifest(std::string& text) const noexcept;
    std::string root_;
    std::vector<LibraryEntry> items_;
    // Built on first lookup. The actor serializes all access, including reads.
    mutable std::unordered_map<std::string, std::size_t> byId_;
    ProtectedResolver protectedResolver_;
    bool recovered_ = false;
    // The last committed primary was replaced by SaveManifest.
    bool primaryCommitted_ = false;
    // library.json.bak matches the last committed primary.
    bool backupFresh_ = false;
};

} // namespace lume::wallpaper
