#include "apps/shell/wallpaper_library_projection.h"
#include "vendor/nlohmann/json.hpp"
#include <algorithm>
#include <filesystem>

namespace lume::shell {
namespace {
namespace fs=std::filesystem;
using Json=nlohmann::json;
std::string Kind(lume::wallpaper::MediaKind value) {
    return value==lume::wallpaper::MediaKind::Video?"video":"image";
}
}
WallpaperLibraryProjection::WallpaperLibraryProjection(const lume::wallpaper::Library& library,UrlResolver url)
    : library_(library),url_(std::move(url)) {}
void WallpaperLibraryProjection::MarkItemChanged(const std::string& id) {
    if(librarySnapshotBuilt_){libraryDirtyIds_.insert(id);cachedFullValid_=false;}
}
void WallpaperLibraryProjection::MarkContentsChanged() {
    if(!librarySnapshotBuilt_)return;
    cachedFullValid_=false;
    // Import workers reload the manifest. Compare ids in memory; the full
    // snapshot path alone performs filesystem checks for every item.
    for(const auto& entry:library_.Items())
        if(!cachedLibraryRecords_.count(entry.item.id))libraryDirtyIds_.insert(entry.item.id);
    for(const auto& [id,record]:cachedLibraryRecords_)
        if(!library_.Find(id))libraryDirtyIds_.insert(id);
}
std::string WallpaperLibraryProjection::LibraryItemJson(const lume::wallpaper::LibraryEntry& entry,bool missing)const {
    Json record={{"id",entry.item.id},{"title",entry.item.title},{"kind",Kind(entry.item.kind)},
        {"thumbnail",""},{"url",url_(entry)},{"bytes",entry.item.sizeBytes},
        {"width",entry.item.width},{"height",entry.item.height},{"missing",missing}};
    return record.dump();
}
bool WallpaperLibraryProjection::CardEligible(const lume::wallpaper::LibraryEntry& entry,bool missing) {
    if(!entry.imported||entry.protectedMedia||entry.item.kind!=lume::wallpaper::MediaKind::Image||
       missing||entry.item.sizeBytes>32u*1024u*1024u)return false;
    const auto& ext=entry.item.extension;
    return ext==".jpg"||ext==".jpeg"||ext==".png"||ext==".bmp";
}
std::pair<std::shared_ptr<const std::string>,std::shared_ptr<WallpaperLibraryProjection::CardFiles>>
WallpaperLibraryProjection::BuildFull() {
    cachedLibraryRecords_.clear();
    cachedLibraryOrder_.clear();
    cachedCardEntries_.clear();
    libraryDirtyIds_.clear();
    pendingDeltaActive_=false;pendingDeltaFrom_=0;
    pendingDeltaUpsert_.clear();pendingDeltaRemove_.clear();
    pendingCardErase_.clear();pendingCardUpsert_.clear();
    auto cards=std::make_shared<CardFiles>();
    std::string local="[";bool first=true;
    for(const auto& entry:library_.Items()) {
        std::error_code ec;
        const bool missing=!fs::is_regular_file(fs::u8path(entry.localPath),ec);
        auto record=LibraryItemJson(entry,missing);
        cachedLibraryRecords_[entry.item.id]=record;
        cachedLibraryOrder_.push_back(entry.item.id);
        if(CardEligible(entry,missing)){
            const auto name=fs::u8path(entry.localPath).filename().u8string();
            cards->emplace(name,entry.item.sizeBytes);
            cachedCardEntries_[entry.item.id]={name,entry.item.sizeBytes};
        }
        if(!first)local.push_back(',');
        local+=record;first=false;
    }
    local.push_back(']');
    cachedFull_=std::make_shared<const std::string>(std::move(local));
    cachedFullValid_=true;
    return {cachedFull_,std::move(cards)};
}
std::shared_ptr<const std::string> WallpaperLibraryProjection::SerializeCached() {
    if(cachedFull_&&cachedFullValid_)return cachedFull_;
    std::string local="[";bool first=true;
    for(const auto& id:cachedLibraryOrder_) {
        const auto found=cachedLibraryRecords_.find(id);
        if(found==cachedLibraryRecords_.end())continue;
        if(!first)local.push_back(',');
        local+=found->second;first=false;
    }
    local.push_back(']');
    cachedFull_=std::make_shared<const std::string>(std::move(local));
    cachedFullValid_=true;
    return cachedFull_;
}
std::shared_ptr<const std::string> WallpaperLibraryProjection::SerializePendingDelta() const {
    Json delta={{"fromRevision",pendingDeltaFrom_},{"toRevision",libraryRevision_},
        {"upsert",Json::array()},{"remove",Json::array()}};
    std::set<std::string> emitted;
    for(const auto& id:cachedLibraryOrder_){
        const auto found=pendingDeltaUpsert_.find(id);
        if(found==pendingDeltaUpsert_.end())continue;
        delta["upsert"].push_back(Json::parse(found->second));
        emitted.insert(id);
    }
    for(const auto& [id,record]:pendingDeltaUpsert_)
        if(!emitted.count(id))delta["upsert"].push_back(Json::parse(record));
    for(const auto& id:pendingDeltaRemove_)delta["remove"].push_back(id);
    return std::make_shared<const std::string>(delta.dump());
}
bool WallpaperLibraryProjection::ProcessDirty() {
    bool changed=false;
    for(const auto& id:libraryDirtyIds_) {
        const auto entry=library_.Find(id);
        const auto old=cachedLibraryRecords_.find(id);
        if(entry) {
            std::error_code ec;
            const bool missing=!fs::is_regular_file(fs::u8path(entry->localPath),ec);
            auto record=LibraryItemJson(*entry,missing);
            if(old!=cachedLibraryRecords_.end()&&old->second==record)continue;
            if(old==cachedLibraryRecords_.end())cachedLibraryOrder_.push_back(id);
            cachedLibraryRecords_[id]=record;
            const auto oldCard=cachedCardEntries_.find(id);
            if(oldCard!=cachedCardEntries_.end()){
                pendingCardErase_.push_back(oldCard->second.first);
                cachedCardEntries_.erase(oldCard);
            }
            if(CardEligible(*entry,missing)){
                const auto name=fs::u8path(entry->localPath).filename().u8string();
                cachedCardEntries_[id]={name,entry->item.sizeBytes};
                pendingCardUpsert_[name]=entry->item.sizeBytes;
            }
            pendingDeltaUpsert_[id]=std::move(record);
            pendingDeltaRemove_.erase(id);
            changed=true;
        } else {
            if(old==cachedLibraryRecords_.end())continue;
            cachedLibraryRecords_.erase(old);
            cachedLibraryOrder_.erase(std::remove(cachedLibraryOrder_.begin(),cachedLibraryOrder_.end(),id),
                cachedLibraryOrder_.end());
            const auto oldCard=cachedCardEntries_.find(id);
            if(oldCard!=cachedCardEntries_.end()){
                pendingCardErase_.push_back(oldCard->second.first);
                cachedCardEntries_.erase(oldCard);
            }
            pendingDeltaUpsert_.erase(id);
            pendingDeltaRemove_.insert(id);
            changed=true;
        }
    }
    libraryDirtyIds_.clear();
    if(changed)cachedFullValid_=false;
    return changed;
}
void WallpaperLibraryProjection::ApplyPendingCards(std::shared_ptr<CardFiles>& cardFiles) {
    if(pendingCardErase_.empty()&&pendingCardUpsert_.empty())return;
    if(!cardFiles)cardFiles=std::make_shared<CardFiles>();
    for(const auto& name:pendingCardErase_)cardFiles->erase(name);
    for(const auto& [name,bytes]:pendingCardUpsert_)(*cardFiles)[name]=bytes;
    pendingCardErase_.clear();pendingCardUpsert_.clear();
}
WallpaperLibraryProjection::Prepared WallpaperLibraryProjection::Prepare(bool active,bool fullPendingView,bool deltaPendingView) {
    Prepared prepared;
    if(pendingDeltaActive_&&!fullPendingView&&!deltaPendingView) {
        pendingDeltaActive_=false;
        pendingDeltaUpsert_.clear();pendingDeltaRemove_.clear();pendingDeltaFrom_=0;
    }
    if(!active)return prepared;
    if(libraryFullRequested_) {
        auto built=BuildFull();
        prepared.full=std::move(built.first);
        prepared.cards=std::move(built.second);
        librarySnapshotBuilt_=true;
        libraryFullRequested_=false;
        libraryPublishedRevision_=libraryRevision_;
        pendingDeltaActive_=false;pendingDeltaFrom_=0;
        pendingDeltaUpsert_.clear();pendingDeltaRemove_.clear();
        pendingCardErase_.clear();pendingCardUpsert_.clear();
        prepared.publishFull=true;
        return prepared;
    }
    if(!librarySnapshotBuilt_)return prepared;
    const bool changed=ProcessDirty();
    if(changed) {
        if(!pendingDeltaActive_) {
            pendingDeltaActive_=true;
            pendingDeltaFrom_=libraryPublishedRevision_;
        }
        ++libraryRevision_;
    }
    if(fullPendingView) {
        prepared.stateLibrary=SerializeCached();
        prepared.full=prepared.stateLibrary;
        prepared.publishFull=true;
        libraryPublishedRevision_=libraryRevision_;
        pendingDeltaActive_=false;pendingDeltaFrom_=0;
        pendingDeltaUpsert_.clear();pendingDeltaRemove_.clear();
    } else if(pendingDeltaActive_) {
        // Delta delivery only needs the changed records. Building the full
        // serialized table here would re-create several megabytes for a
        // ~261-byte update; it is materialized lazily when State() or a full
        // snapshot actually needs it.
        prepared.delta=SerializePendingDelta();
        prepared.publishDelta=true;
        libraryPublishedRevision_=libraryRevision_;
    }
    return prepared;
}
void WallpaperLibraryProjection::Reset() {
    librarySnapshotBuilt_=false;
    libraryFullRequested_=false;
    libraryDirtyIds_.clear();
    pendingDeltaActive_=false;pendingDeltaFrom_=0;
    pendingDeltaUpsert_.clear();pendingDeltaRemove_.clear();
    cachedLibraryRecords_.clear();cachedLibraryOrder_.clear();cachedCardEntries_.clear();
    pendingCardErase_.clear();pendingCardUpsert_.clear();
    libraryPublishedRevision_=libraryRevision_;
    cachedFull_.reset();
    cachedFullValid_=false;
}
}
