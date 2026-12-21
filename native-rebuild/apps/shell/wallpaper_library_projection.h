#pragma once
#include "core/wallpaper/library.h"
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <set>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace lume::shell {
// Maintains the actor-owned cache for the manager wallpaper library: encoded
// full snapshots, incremental deltas, revision continuity and pending card
// index updates. It never examines the filesystem for unchanged entries; only
// a full snapshot or an explicitly dirty entry validates its file.
class WallpaperLibraryProjection final {
public:
    using CardFiles=std::unordered_map<std::string,std::uint64_t>;
    struct Prepared {
        bool publishFull=false;
        bool publishDelta=false;
        std::shared_ptr<const std::string> full;
        std::shared_ptr<const std::string> delta;
        std::shared_ptr<const std::string> stateLibrary;
        std::shared_ptr<CardFiles> cards;
    };
    using UrlResolver=std::function<std::string(const lume::wallpaper::LibraryEntry&)>;
    WallpaperLibraryProjection(const lume::wallpaper::Library& library,UrlResolver url);
    std::uint64_t Revision()const noexcept { return libraryRevision_; }
    void RequestFull()noexcept { libraryFullRequested_=true; }
    void MarkItemChanged(const std::string& id);
    void MarkContentsChanged();
    // Called by the session actor for each published metadata state.
    Prepared Prepare(bool active,bool fullPendingView,bool deltaPendingView);
    void Reset();
    void ApplyPendingCards(std::shared_ptr<CardFiles>& cardFiles);
    // Actor thread only: serialize the latest prepared records.
    std::shared_ptr<const std::string> SerializeCached();
private:
    std::string LibraryItemJson(const lume::wallpaper::LibraryEntry& entry,bool missing)const;
    static bool CardEligible(const lume::wallpaper::LibraryEntry& entry,bool missing);
    std::pair<std::shared_ptr<const std::string>,std::shared_ptr<CardFiles>> BuildFull();
    std::shared_ptr<const std::string> SerializePendingDelta()const;
    bool ProcessDirty();
    const lume::wallpaper::Library& library_;
    UrlResolver url_;
    std::uint64_t libraryRevision_=0,libraryPublishedRevision_=0;
    bool librarySnapshotBuilt_=false,libraryFullRequested_=false;
    bool pendingDeltaActive_=false;
    std::uint64_t pendingDeltaFrom_=0;
    std::shared_ptr<const std::string> cachedFull_;
    bool cachedFullValid_=false;
    std::map<std::string,std::string> cachedLibraryRecords_;
    std::vector<std::string> cachedLibraryOrder_;
    std::map<std::string,std::pair<std::string,std::uint64_t>> cachedCardEntries_;
    std::set<std::string> libraryDirtyIds_;
    std::map<std::string,std::string> pendingDeltaUpsert_;
    std::set<std::string> pendingDeltaRemove_;
    std::vector<std::string> pendingCardErase_;
    std::map<std::string,std::uint64_t> pendingCardUpsert_;
};
}
