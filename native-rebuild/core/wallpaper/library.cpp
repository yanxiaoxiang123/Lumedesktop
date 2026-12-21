#include "core/wallpaper/library.h"
#include "core/wallpaper/wallpaper_id_policy.h"
#include "core/settings/strict_json.h"

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <io.h>
#endif
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <memory>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <set>
#include <sstream>

namespace lume::wallpaper {
namespace {
namespace fs = std::filesystem;
using Json = nlohmann::json;
constexpr std::size_t kMaxImportFiles = 32;
constexpr auto kPendingImports = "library.import.pending";
constexpr auto kPendingType = "lume-local-import";

// A second reader may inspect the last committed library during a batch.
// It must never replay the active writer's journal. Windows removes this
// exclusive lease even when the importing process terminates unexpectedly.
struct JournalLease {
    bool busy = false;
#ifdef _WIN32
    HANDLE handle = INVALID_HANDLE_VALUE;
    bool Acquire(const fs::path& directory) {
        const auto file = directory/"library.import.lock";
        handle = CreateFileW(file.c_str(), GENERIC_WRITE|DELETE, 0, nullptr, CREATE_NEW,
            FILE_ATTRIBUTE_TEMPORARY|FILE_FLAG_DELETE_ON_CLOSE, nullptr);
        if (handle != INVALID_HANDLE_VALUE) return true;
        // Distinguish a live owner from an unrelated, readable sidecar.
        // Never truncate, delete or take ownership of an existing file.
        const auto probe = CreateFileW(file.c_str(), GENERIC_READ,
            FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE, nullptr, OPEN_EXISTING,
            FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
        if (probe != INVALID_HANDLE_VALUE) CloseHandle(probe);
        else {
            const auto reason = GetLastError();
            busy = reason==ERROR_SHARING_VIOLATION || reason==ERROR_ACCESS_DENIED ||
                   reason==ERROR_LOCK_VIOLATION;
        }
        return false;
    }
    ~JournalLease() { if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle); }
#else
    bool Acquire(const fs::path&) const { return true; }
#endif
};
constexpr std::size_t kMaxLibraryBytes = 32u * 1024u * 1024u;
std::atomic<std::uint64_t> sequence{0};
LibraryResult Error(const char* error) { return {false, {}, {}, error}; }
std::string Unique() {
    return std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) +
        "-" + std::to_string(++sequence);
}
bool Read(const fs::path& path, std::string& result) {
    std::ifstream file(path, std::ios::binary | std::ios::ate);
    if (!file) return false;
    const auto size = file.tellg();
    if (size < 0 || static_cast<std::uint64_t>(size) > kMaxLibraryBytes) return false;
    result.resize(static_cast<std::size_t>(size));
    file.seekg(0);
    return static_cast<bool>(file.read(result.data(), static_cast<std::streamsize>(result.size())));
}
bool AtomicReplace(const fs::path& from, const fs::path& to) {
#ifdef _WIN32
    return MoveFileExW(from.c_str(), to.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != FALSE;
#else
    std::error_code error; fs::rename(from, to, error); return !error;
#endif
}
bool WriteFlushed(const fs::path& path, const std::string& value) {
#ifdef _WIN32
    const auto file = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW,
        FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    const bool ok = value.size() <= MAXDWORD &&
        WriteFile(file, value.data(), static_cast<DWORD>(value.size()), &written, nullptr) &&
        written == value.size() && FlushFileBuffers(file);
    CloseHandle(file);
    if (!ok) DeleteFileW(path.c_str());
    return ok;
#else
    auto file = std::fopen(path.c_str(),"wbx");
    if (!file) return false;
    const bool ok = std::fwrite(value.data(),1,value.size(),file) == value.size();
    if (std::fclose(file)==0 && ok) return true;
    std::remove(path.c_str());
    return false;
#endif
}
// Replace the recovery copy only with a complete, validated manifest. The
// caller decides when it is safe to advertise new records here.
bool RefreshBackup(const fs::path& directory, const std::string& text) noexcept {
    fs::path staging;
    try {
        staging = directory / ("library.json.bak." + Unique() + ".tmp");
        if (!WriteFlushed(staging, text)) { std::error_code error; fs::remove(staging, error); return false; }
        if (!AtomicReplace(staging, directory / "library.json.bak")) {
            std::error_code error; fs::remove(staging, error); return false;
        }
        return true;
    } catch (...) {
        if (!staging.empty()) { std::error_code error; fs::remove(staging, error); }
        return false;
    }
}
std::string Lower(std::string value) {
    std::transform(value.begin(), value.end(), value.begin(),
        [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); }); return value;
}
bool Owned(const std::string& root, const fs::path& value, bool mustExist = true) {
    if (root.empty() || value.empty() || !value.is_absolute()) return false;
    std::error_code error;
    const auto media = fs::weakly_canonical(fs::u8path(root) / "media", error);
    if (error) return false;
    const auto resolved = fs::weakly_canonical(value, error);
    if (error || resolved.parent_path() != media) return false;
    const auto status = fs::symlink_status(value, error);
    if (status.type() == fs::file_type::not_found && !mustExist) return true;
    if (fs::is_symlink(status) || error) return false;
    return !mustExist || fs::is_regular_file(value, error);
}
bool Encrypted(const fs::path& path) {
    if (Lower(path.extension().u8string()) != ".apk") return false;
    std::ifstream input(path, std::ios::binary);
    std::array<char, 8> magic{};
    return input.read(magic.data(), magic.size()) &&
        std::string(magic.data(), magic.size()) == "LUMEWP02";
}
bool IsVideo(const std::string& extension) {
    return extension == ".mp4" || extension == ".webm" || extension == ".mov" ||
        extension == ".m4v" || extension == ".mkv" || extension == ".avi";
}
std::string MediaExtension(const fs::path& path) {
    const auto ext = Lower(path.extension().u8string());
    if (IsVideo(ext) || ext == ".jpg" || ext == ".jpeg" || ext == ".png" ||
        ext == ".webp" || ext == ".gif" || ext == ".bmp" || ext == ".avif") return ext;
    return {};
}
Json ItemJson(const LibraryEntry& entry) {
    if (entry.protectedMedia) return Json::parse(entry.legacyMetadata);
    const auto& item = entry.item;
    return {{"id", item.id}, {"title", item.title},
        {"kind", item.kind == MediaKind::Video ? "video" : "image"},
        {"width", item.width}, {"height", item.height}, {"sizeBytes", item.sizeBytes}};
}
Json ManifestRecord(const LibraryEntry& entry) {
    return {{"item", ItemJson(entry)}, {"file", fs::u8path(entry.localPath).filename().u8string()},
        {"imported", entry.imported}, {"protectedMedia", entry.protectedMedia}};
}
bool ReadItem(const Json& metadata, const fs::path& path, LibraryEntry& entry) {
    auto& item = entry.item;
    item.id = metadata.at("id").get<std::string>();
    item.title = metadata.at("title").get<std::string>();
    if (item.title.empty() || item.title.size() > 512 || item.title.find('\0') != std::string::npos)
        return false;
    const auto number = [&](const char* key, std::uint64_t max) -> std::uint64_t {
        const auto field = metadata.find(key);
        if (field == metadata.end()) return 0;
        if (!field->is_number_integer() || *field < 0 || field->get<std::uint64_t>() > max)
            throw std::invalid_argument("library field out of range");
        return field->get<std::uint64_t>();
    };
    item.sizeBytes = number("sizeBytes", kMaxWallpaperBytes);
    item.width = static_cast<std::uint32_t>(number("width", 32768));
    item.height = static_cast<std::uint32_t>(number("height", 32768));
    if (!item.sizeBytes) return false;
    if (entry.protectedMedia) {
        // The encrypted file has an .apk suffix. Only the original media extension
        // is needed for the local decoder. No URL is requested, exposed or opened.
        auto original = metadata.at("downloadUrl").get<std::string>();
        if (original.size() > 4096 || original.find('\0') != std::string::npos) return false;
        original = original.substr(0, original.find_first_of("?#"));
        const auto name = original.substr(original.find_last_of('/') + 1);
        if (name.find_first_of("\\:") != std::string::npos) return false;
        item.extension = MediaExtension(fs::u8path(name));
        const auto digest = metadata.at("sha256").get<std::string>();
        if (digest.size() != 64 || !std::all_of(digest.begin(), digest.end(),
            [](unsigned char c) { return std::isxdigit(c) != 0; })) return false;
        entry.legacyMetadata = metadata.dump();
    } else {
        item.extension = MediaExtension(path);
    }
    if (item.extension.empty()) return false;
    item.kind = IsVideo(item.extension) ? MediaKind::Video : MediaKind::Image;
    return metadata.at("kind") == (item.kind == MediaKind::Video ? "video" : "image");
}
const char* ParseRecord(const Json& record, const std::string& root, bool journal,
    std::set<std::string>& ids, std::set<std::string>& paths, LibraryEntry* output) {
    if (!record.is_object()) return "WALLPAPER_LIBRARY_ITEM";
    LibraryEntry entry;
    entry.imported = record.at("imported").get<bool>();
    entry.protectedMedia = record.at("protectedMedia").get<bool>();
    if (entry.imported == entry.protectedMedia) return "WALLPAPER_LIBRARY_PROTECTION";
    const auto name = record.at("file").get<std::string>();
    if (name.empty() || name.size() > 220 || name.find_first_of("/\\:\0", 0, 4) != std::string::npos ||
        name == "." || name == "..") return "WALLPAPER_LIBRARY_PATH";
    auto mediaPath = fs::u8path(root) / "media" / fs::u8path(name);
    if (!Owned(root, mediaPath, false)) return "WALLPAPER_LIBRARY_PATH";
    if (!paths.insert(Lower(mediaPath.filename().u8string())).second)
        return "WALLPAPER_LIBRARY_PATH";
    entry.localPath = mediaPath.u8string();
    if (entry.protectedMedia && mediaPath.extension() != ".apk")
        return "WALLPAPER_LIBRARY_PROTECTION";
    if (!ReadItem(record.at("item"), mediaPath, entry)) return "WALLPAPER_LIBRARY_MEDIA";
    if (!IsSafeWallpaperId(entry.item.id) || !ids.insert(Lower(entry.item.id)).second)
        return "WALLPAPER_LIBRARY_ID";
    if (journal && (!entry.imported || entry.protectedMedia || !IsLocalImportId(entry.item.id) ||
        name != entry.item.id + entry.item.extension)) return "WALLPAPER_LIBRARY_INVALID";
    if (output) *output = std::move(entry);
    return nullptr;
}
bool ManifestShape(const Json& value) {
    return value.is_object() && value.contains("version") &&
        value["version"].is_number_integer() && value["version"] == 1 &&
        value.contains("items") && value["items"].is_array() &&
        value["items"].size() <= kMaxLibraryItems;
}
} // namespace

Library::Library(std::string root) {
    try {
        if (!root.empty()) root_ = fs::absolute(fs::u8path(root)).lexically_normal().u8string();
    } catch (...) { root_.clear(); }
}

namespace {
enum class ManifestState { Missing, Valid, Unsupported, Invalid };
struct ManifestData {
    ManifestState state = ManifestState::Invalid;
    bool readable = false;
    std::string error = "WALLPAPER_LIBRARY_INVALID";
    std::string text;
    std::vector<LibraryEntry> items;
};
ManifestData ReadManifest(const std::string& root, const fs::path& path, bool journal=false) noexcept {
    ManifestData result;
    const auto fail = [&](const char* error) {
        result.error = error;
        return std::move(result);
    };
    try {
        if (!fs::exists(path)) {
            result.state = ManifestState::Missing; result.error.clear(); return result;
        }
        if (!Read(path, result.text)) return fail("WALLPAPER_LIBRARY_READ");
        result.readable = true;
        auto json = journal ? settings::ParseStrictJson<8>(result.text) : Json::parse(result.text, [](int depth, Json::parse_event_t, Json&) {
            if (depth > 24) throw std::invalid_argument("library depth");
            return true;
        });
        if (json.is_object() && json.contains("version") &&
            (!json["version"].is_number_integer() || json["version"] != 1)) {
            result.state = ManifestState::Unsupported;
            return fail("WALLPAPER_LIBRARY_SCHEMA");
        }
        if (!ManifestShape(json)) return fail("WALLPAPER_LIBRARY_SCHEMA");
        if (journal && (json.size()!=3 || json.at("type")!=kPendingType ||
            json["items"].empty() || json["items"].size()>kMaxImportFiles))
            return fail("WALLPAPER_LIBRARY_INVALID");
        std::vector<LibraryEntry> next;
        std::set<std::string> ids;
        std::set<std::string> paths;
        for (const auto& record : json["items"]) {
            LibraryEntry entry;
            if (const auto* error = ParseRecord(record, root, journal, ids, paths, &entry))
                return fail(error);
            next.push_back(std::move(entry));
        }
        result.items = std::move(next);
        result.state = ManifestState::Valid; result.error.clear();
        return result;
    } catch (...) { return fail("WALLPAPER_LIBRARY_INVALID"); }
}
}

namespace {
// Save-time validation only needs to know whether the old manifest is a safe
// recovery source and keep its raw bytes for the backup copy. Parse one record
// at a time with the exact same checks so a full JSON tree and entry vector do
// not coexist with the newly encoded manifest.
class ManifestSax final : public nlohmann::json_sax<Json> {
public:
    explicit ManifestSax(const std::string& root) : root_(root) {}
    bool null() override { return Primitive(Json(nullptr)); }
    bool boolean(bool value) override { return Primitive(Json(value)); }
    bool number_integer(number_integer_t value) override { return Primitive(Json(value)); }
    bool number_unsigned(number_unsigned_t value) override { return Primitive(Json(value)); }
    bool number_float(number_float_t value, const string_t&) override { return Primitive(Json(value)); }
    bool string(string_t& value) override { return Primitive(Json(std::move(value))); }
    bool binary(binary_t&) override { return false; }
    bool start_object(std::size_t) override {
        if (depth_ >= 24) return Fail("WALLPAPER_LIBRARY_INVALID");
        if (skip_ > 0) { ++skip_; ++depth_; return true; }
        if (depth_ == 0) { depth_ = 1; rootObject_ = true; return true; }
        if (depth_ == 2 && inItems_ && !inRecord_) {
            inRecord_ = true;
            frames_.clear();
            frames_.push_back(Frame{true, Json::object(), {}});
            ++depth_;
            return true;
        }
        if (inRecord_) { frames_.push_back(Frame{true, Json::object(), {}}); ++depth_; return true; }
        if (depth_ == 1) {
            if (pendingKey_ == "items") return Fail("WALLPAPER_LIBRARY_SCHEMA");
            ++depth_; skip_ = 1; return true;
        }
        return Fail("WALLPAPER_LIBRARY_SCHEMA");
    }
    bool end_object() override {
        if (skip_ > 0) { --skip_; --depth_; return true; }
        if (inRecord_) {
            auto done = std::move(frames_.back());frames_.pop_back();--depth_;
            if (frames_.empty()) {
                inRecord_ = false;
                if (++records_ > kMaxLibraryItems) return Fail("WALLPAPER_LIBRARY_SCHEMA");
                const auto* error = ParseRecord(done.value, root_, false, ids_, paths_, nullptr);
                if (error) return Fail(error);
                return true;
            }
            AddValue(std::move(done.value));
            return true;
        }
        if (depth_ == 1) { depth_ = 0; rootClosed_ = true; return true; }
        return Fail("WALLPAPER_LIBRARY_SCHEMA");
    }
    bool key(string_t& value) override {
        if (inRecord_) frames_.back().key = value;
        else pendingKey_ = value;
        return true;
    }
    bool start_array(std::size_t) override {
        if (depth_ >= 24) return Fail("WALLPAPER_LIBRARY_INVALID");
        if (skip_ > 0) { ++skip_; ++depth_; return true; }
        if (depth_ == 1 && pendingKey_ == "items" && !itemsSeen_) {
            itemsSeen_ = true; inItems_ = true; ++depth_; return true;
        }
        if (inRecord_) { frames_.push_back(Frame{false, Json::array(), {}}); ++depth_; return true; }
        if (depth_ == 1) { ++depth_; skip_ = 1; return true; }
        return Fail("WALLPAPER_LIBRARY_SCHEMA");
    }
    bool end_array() override {
        if (skip_ > 0) { --skip_; --depth_; return true; }
        if (inRecord_) {
            auto done = std::move(frames_.back());frames_.pop_back();--depth_;
            AddValue(std::move(done.value));
            return true;
        }
        if (depth_ == 2 && inItems_) { inItems_ = false; --depth_; return true; }
        return Fail("WALLPAPER_LIBRARY_SCHEMA");
    }
    bool parse_error(std::size_t, const std::string&, const nlohmann::detail::exception&) override {
        parseError_ = true;
        return false;
    }
    bool parseError() const noexcept { return parseError_; }
    bool versionBad() const noexcept { return versionBad_; }
    const char* error() const noexcept { return error_.empty() ? "WALLPAPER_LIBRARY_SCHEMA" : error_.c_str(); }
    bool valid() const noexcept {
        return !parseError_ && !versionBad_ && rootObject_ && rootClosed_ && versionSeen_ && versionOne_ &&
            itemsSeen_ && !itemsShapeBad_ && error_.empty();
    }
private:
    struct Frame { bool object = false; Json value = Json::object(); std::string key; };
    bool Primitive(Json value) {
        if (skip_ > 0) return true;
        if (inRecord_) { AddValue(std::move(value)); return true; }
        if (depth_ == 1) {
            if (pendingKey_ == "version") {
                versionSeen_ = true;
                if (!value.is_number_integer() || value.get<long long>() != 1) versionBad_ = true;
                else versionOne_ = true;
            } else if (pendingKey_ == "items") {
                itemsShapeBad_ = true;
            }
            return true;
        }
        if (inItems_) return Fail("WALLPAPER_LIBRARY_SCHEMA");
        if (!rootObject_) return Fail("WALLPAPER_LIBRARY_SCHEMA");
        return true;
    }
    void AddValue(Json value) {
        if (frames_.empty()) return;
        auto& parent = frames_.back();
        if (parent.object) parent.value[parent.key] = std::move(value);
        else parent.value.push_back(std::move(value));
    }
    bool Fail(const char* error) {
        if (error_.empty()) error_ = error;
        return false;
    }
    const std::string& root_;
    int depth_ = 0, skip_ = 0;
    std::size_t records_ = 0;
    bool rootObject_ = false, rootClosed_ = false, inItems_ = false, inRecord_ = false;
    bool versionSeen_ = false, versionOne_ = false, versionBad_ = false;
    bool itemsSeen_ = false, itemsShapeBad_ = false, parseError_ = false;
    std::string pendingKey_, error_;
    std::vector<Frame> frames_;
    std::set<std::string> ids_, paths_;
};
ManifestData ReadManifestForSave(const std::string& root, const fs::path& path) noexcept {
    ManifestData result;
    const auto fail = [&](const char* error) { result.error = error; return std::move(result); };
    try {
        if (!fs::exists(path)) { result.state = ManifestState::Missing; result.error.clear(); return result; }
        if (!Read(path, result.text)) return fail("WALLPAPER_LIBRARY_READ");
        result.readable = true;
        ManifestSax sax(root);
        Json::sax_parse(result.text, &sax);
        if (sax.parseError()) { result.state = ManifestState::Invalid; result.error = "WALLPAPER_LIBRARY_INVALID"; return result; }
        if (sax.versionBad()) { result.state = ManifestState::Unsupported; result.error = "WALLPAPER_LIBRARY_SCHEMA"; return result; }
        if (!sax.valid()) { result.state = ManifestState::Invalid; result.error = sax.error(); return result; }
        result.state = ManifestState::Valid; result.error.clear();
        return result;
    } catch (...) { return fail("WALLPAPER_LIBRARY_INVALID"); }
}
}

LibraryResult Library::Load() noexcept {
    try {
        if (root_.empty()) return Error("WALLPAPER_LIBRARY_ROOT");
        const auto directory = fs::u8path(root_);
        byId_.clear();
        auto primary = ReadManifest(root_, directory / "library.json");
        if (primary.state == ManifestState::Valid) {
            items_ = std::move(primary.items); recovered_ = false;
            return RecoverImports();
        }
        if (primary.state == ManifestState::Unsupported) return Error(primary.error.c_str());
        auto backup = ReadManifest(root_, directory / "library.json.bak");
        if (backup.state == ManifestState::Valid) {
            items_ = std::move(backup.items); recovered_ = true;
            return RecoverImports();
        }
        if (primary.state != ManifestState::Missing) return Error(primary.error.c_str());
        if (backup.state != ManifestState::Missing) return Error("WALLPAPER_LIBRARY_BACKUP_INVALID");
        items_.clear(); recovered_ = false;
        return RecoverImports();
    } catch (...) { return Error("WALLPAPER_LIBRARY_INVALID"); }
}

const char* Library::EncodeManifest(std::string& text) const noexcept {
    try {
        if (root_.empty() || items_.size() > kMaxLibraryItems) return "WALLPAPER_LIBRARY_ROOT";
        // Stream the pretty-printed manifest one record at a time instead of
        // materializing a 20k-element JSON array tree next to the output text.
        // The bytes match nlohmann's dump(2) layout exactly.
        std::string out = "{\n  \"items\": [";
        bool first = true;
        for (const auto& entry : items_) {
            const auto path = fs::u8path(entry.localPath);
            if (!Owned(root_, path, false)) return "WALLPAPER_LIBRARY_PATH";
            const auto encoded = ManifestRecord(entry).dump(2);
            if (!first) out.push_back(',');
            out.push_back('\n');
            bool lineStart = true;
            for (const char c : encoded) {
                if (lineStart) { out += "    "; lineStart = false; }
                out.push_back(c);
                if (c == '\n') lineStart = true;
            }
            first = false;
            if (out.size() > kMaxLibraryBytes) return "WALLPAPER_LIBRARY_SIZE";
        }
        out += first ? "],\n  \"version\": 1\n}" : "\n  ],\n  \"version\": 1\n}";
        if (out.size() > kMaxLibraryBytes) return "WALLPAPER_LIBRARY_SIZE";
        text = std::move(out);
        return nullptr;
    } catch (...) { return "WALLPAPER_LIBRARY_SAVE"; }
}

LibraryResult Library::Save() noexcept {
    try {
        JournalLease lease;
        if (!root_.empty() && !lease.Acquire(fs::u8path(root_)) && lease.busy) return Error("WALLPAPER_BUSY");
        return SaveManifest(false);
    } catch (...) { return Error("WALLPAPER_LIBRARY_SAVE"); }
}

LibraryResult Library::SaveManifest(bool initialBatch) noexcept {
    fs::path staging, backupStaging;
    const auto cleanup = [&] {
        std::error_code error;
        if (!staging.empty()) fs::remove(staging, error);
        if (!backupStaging.empty()) fs::remove(backupStaging, error);
    };
    backupFresh_ = false;
    primaryCommitted_ = false;
    try {
        std::string text;
        if (const auto* error = EncodeManifest(text)) return Error(error);
        const auto directory = fs::u8path(root_);
        fs::create_directories(directory / "media");
        const auto target = directory / "library.json";
        auto primary = ReadManifestForSave(root_, target);
        if (primary.state == ManifestState::Unsupported)
            return Error("WALLPAPER_LIBRARY_EXISTING_INVALID");
        if (primary.state != ManifestState::Valid) {
            const auto backup = ReadManifest(root_, directory / "library.json.bak");
            if (recovered_) {
                if (backup.state != ManifestState::Valid)
                    return Error("WALLPAPER_LIBRARY_BACKUP_INVALID");
                if (primary.state != ManifestState::Missing && !primary.readable)
                    return Error("WALLPAPER_LIBRARY_EXISTING_INVALID");
            } else if (primary.state != ManifestState::Missing || backup.state != ManifestState::Missing) {
                return Error("WALLPAPER_LIBRARY_EXISTING_INVALID");
            }
        }
        staging = directory / ("library.json." + Unique() + ".tmp");
        if (!WriteFlushed(staging, text)) {
            cleanup();
            return Error("WALLPAPER_LIBRARY_WRITE");
        }
        if (primary.state == ManifestState::Valid) {
            // Keep the previous good manifest as the backup before replacing
            // the primary. The recovery copy is advanced to the new manifest
            // only after that primary has been committed and verified.
            backupStaging = directory / ("library.json.bak." + Unique() + ".tmp");
            const bool created = WriteFlushed(backupStaging, primary.text);
            if (!created) backupStaging.clear();
            if (!created || !AtomicReplace(backupStaging, directory / "library.json.bak")) {
                cleanup();
                return Error("WALLPAPER_LIBRARY_BACKUP");
            }
            backupStaging.clear();
        } else if (primary.state == ManifestState::Invalid) {
            // Keep the damaged original for inspection without sacrificing the
            // validated backup used for recovery.
            const auto preserved = directory / ("library.json.corrupt." + Unique());
            if (!WriteFlushed(preserved, primary.text)) {
                cleanup();
                return Error("WALLPAPER_LIBRARY_RECOVERY_PRESERVE");
            }
        }
        // The old text is no longer needed after the recovery copy was staged
        // or preserved; release it before verifying the new manifest copy.
        if (primary.state == ManifestState::Valid) {
            primary.text.clear();
            primary.text.shrink_to_fit();
        }
        if (!AtomicReplace(staging, target)) {
            cleanup();
            return Error("WALLPAPER_LIBRARY_REPLACE");
        }
        staging.clear();
        primaryCommitted_ = true;
        // Confirm the committed bytes before advertising the same records in
        // the recovery copy. Callers keep their import journal if this fails.
        std::string written;
        if (!Read(target, written) || written != text)
            return Error("WALLPAPER_LIBRARY_VERIFY");
        const bool wasRecovered = recovered_;
        recovered_ = false;
        // The first save into an empty library has no earlier manifest to
        // recover from; only a multi-file first batch creates that copy.
        const bool recoveryCopy = primary.state != ManifestState::Missing || wasRecovered || initialBatch;
        backupFresh_ = recoveryCopy ? RefreshBackup(directory, text) : true;
        return {true, {}, {}, {}};
    } catch (...) {
        cleanup();
        return Error("WALLPAPER_LIBRARY_SAVE");
    }
}

LibraryResult Library::CopyLocal(const std::string& value, const std::atomic<bool>* cancel) noexcept {
    fs::path copied;
    try {
        const auto cancelled = [&] { return cancel && cancel->load(); };
        if (cancelled()) return Error("WALLPAPER_CANCELLED");
        if (root_.empty() || value.empty() || value.find('\0') != std::string::npos ||
            items_.size() >= kMaxLibraryItems) return Error("WALLPAPER_IMPORT_PATH");
        const auto source = fs::u8path(value);
        if (!fs::is_regular_file(source)) return Error("WALLPAPER_IMPORT_MISSING");
        const auto size = fs::file_size(source);
        if (!size || size > kMaxWallpaperBytes) return Error("WALLPAPER_IMPORT_SIZE");
        LibraryItem item;
        const auto ext = MediaExtension(source);
        if (ext.empty()) return Error("WALLPAPER_IMPORT_FORMAT");
        item.extension = ext;
        item.id = "custom-" + Unique();
        item.title = source.stem().u8string();
        if (item.title.empty() || item.title.size() > 512) return Error("WALLPAPER_IMPORT_TITLE");
        item.sizeBytes = size;
        item.kind = IsVideo(ext) ? MediaKind::Video : MediaKind::Image;
        const auto media = fs::u8path(root_) / "media";
        fs::create_directories(media);
        const auto destination = media / fs::u8path(item.id + ext);
        bool copiedOk = true;
        {
            std::ifstream input(source, std::ios::binary);
            // Exclusive creation prevents a collision from truncating (or
            // cleaning up) a file that belongs to another import.
#ifdef _WIN32
            std::FILE* stream = nullptr;
            _wfopen_s(&stream,destination.c_str(),L"wbx");
#else
            auto* stream = std::fopen(destination.c_str(),"wbx");
#endif
            if (!stream) return Error("WALLPAPER_IMPORT_COPY");
            std::unique_ptr<std::FILE,decltype(&std::fclose)> output(stream,&std::fclose);
            copied = destination;
            std::array<char, 64u * 1024u> buffer{};
            std::uint64_t copiedBytes = 0;
            while (input && !cancelled()) {
                input.read(buffer.data(), static_cast<std::streamsize>(buffer.size()));
                const auto count = input.gcount();
                if (!count) break;
                if (static_cast<std::uint64_t>(count) > size - copiedBytes) { copiedOk = false; break; }
                const auto length = static_cast<std::size_t>(count);
                if (std::fwrite(buffer.data(),1,length,stream)!=length) { copiedOk=false; break; }
                copiedBytes += length;
            }
#ifdef _WIN32
            // Make copied media durable before a write-through recovery record
            // can advertise it as a complete import.
            if (copiedOk && !cancelled() && (std::fflush(stream) || _commit(_fileno(stream)))) copiedOk=false;
#endif
            const bool closed = std::fclose(output.release())==0;
            copiedOk = copiedOk && input.eof() && closed && copiedBytes == size && !cancelled();
        }
        if (!copiedOk || fs::file_size(copied) != size) {
            std::error_code error; fs::remove(copied, error);
            return Error(cancelled() ? "WALLPAPER_CANCELLED" : "WALLPAPER_IMPORT_COPY");
        }
        if (cancelled()) {
            std::error_code error; fs::remove(copied, error); return Error("WALLPAPER_CANCELLED");
        }
        LibraryResult result{true, item.id, copied.u8string(), {}};
        items_.push_back({std::move(item), result.path, true, false});
        return result;
    } catch (...) {
        if (!copied.empty()) { std::error_code error; fs::remove(copied, error); }
        return Error("WALLPAPER_IMPORT_FAILED");
    }
}

LibraryResult Library::CommitCopies(std::size_t start,
    std::vector<std::pair<std::string,std::string>>* failures) noexcept {
    if (items_.size()==start) return {true,{},{},{}};
    const auto saved=SaveManifest(!start && items_.size()>1);
    if (saved.ok) return saved;
    if (primaryCommitted_) {
        // The new primary was replaced but could not be verified. Never roll
        // back or retry over it; report every copied item as uncommitted so
        // callers keep their recovery journal.
        if (failures) for (auto i=start;i<items_.size();++i)
            failures->emplace_back(items_[i].item.id, saved.error);
        return saved;
    }
    // When the group cannot be persisted, retry in source order. This keeps
    // successes if a short-lived lock or a manifest limit affects only part
    // of the batch. Never reread sources that might have changed in the meantime.
    if (items_.size()-start>1) {
        try {
            std::vector<LibraryEntry> copies;
            copies.reserve(items_.size()-start);
            for (auto i=start;i<items_.size();++i) copies.push_back(std::move(items_[i]));
            items_.resize(start);
            LibraryResult first{true,{},{},{}};
            for (auto& copy:copies) {
                items_.push_back(std::move(copy));
                auto one=CommitCopies(items_.size()-1,failures);
                if (!one.ok && first.ok) first=std::move(one);
            }
            return first;
        } catch (...) {} // Allocation failure falls through to owned cleanup.
    }
    while(items_.size()>start) {
        try {
            std::error_code ignored;
            const auto path=fs::u8path(items_.back().localPath);
            if (failures) failures->emplace_back(items_.back().item.id, saved.error);
            if(Owned(root_,path)) fs::remove(path,ignored);
        } catch(...) {}
        items_.pop_back();
    }
    return saved;
}

LibraryResult Library::ImportLocal(const std::string& path, const std::atomic<bool>* cancel) noexcept {
    try { return ImportLocalBatch({path},cancel); }
    catch (...) { return Error("WALLPAPER_IMPORT_FAILED"); }
}

LibraryResult Library::ImportOne(const std::string& path, const std::atomic<bool>* cancel) noexcept {
    const auto start=items_.size();
    auto result=CopyLocal(path,cancel);
    if (!result.ok) return result;
    auto saved=CommitCopies(start);
    return saved.ok ? result : saved;
}

// A tiny sidecar contains only *completed* copies, never source paths or
// protected media. Replaying after a successful primary replace is idempotent.
LibraryResult Library::RecoverImports() noexcept {
    const auto start=items_.size();
    try {
        const auto journal=fs::u8path(root_)/kPendingImports;
        std::error_code ec;
        if(!fs::is_regular_file(fs::symlink_status(journal,ec)) || ec ||
           fs::file_size(journal,ec)>128*1024 || ec) return {true,{},{},{}};
        JournalLease lease;
        if(!lease.Acquire(journal.parent_path())) return {true,{},{},{}};
        auto pending=ReadManifest(root_,journal,true);
        if(pending.state!=ManifestState::Valid) return {true,{},{},{}};
        std::set<std::string> ids,files;
        for(const auto& entry:items_) {
            ids.insert(Lower(entry.item.id));
            files.insert(Lower(entry.localPath));
        }
        for(const auto& entry:pending.items) {
            const auto& item=entry.item;
            const auto path=fs::u8path(entry.localPath);
            if(ids.count(Lower(item.id)) || files.count(Lower(entry.localPath)))continue;
            if(items_.size()>=kMaxLibraryItems || !Owned(root_,path) ||
               fs::file_size(path,ec)!=item.sizeBytes || ec)continue;
            items_.push_back(entry);
        }
        if(items_.size()!=start) {
            const auto saved=SaveManifest(!start && items_.size()>1);
            if(!saved.ok) { items_.resize(start); return saved; }
            // The new primary is committed; keep the journal until the
            // recovery copy advertises the same records.
            if(!backupFresh_) return {true,{},{},{}};
        } else {
            // The primary already lists every recorded copy (replay after a
            // completed replace). Advance the recovery copy before consuming
            // the journal so a later corruption still recovers the batch.
            std::string text;
            if(const auto* error=EncodeManifest(text)) return Error(error);
            if(!RefreshBackup(journal.parent_path(),text)) return {true,{},{},{}};
            backupFresh_=true;
        }
        fs::remove(journal,ec);
        return {true,{},{},{}};
    } catch(...) {
        items_.resize(start);
        return Error("WALLPAPER_LIBRARY_RECOVERY");
    }
}

LibraryResult Library::ImportLocalBatch(const std::vector<std::string>& paths,
                                         const std::atomic<bool>* cancel) noexcept {
    if(paths.empty())return {true,{},{},{}};
    std::size_t start=items_.size();
    // One outcome per source position. The earliest failing entry in source
    // order is reported, so a later copy error cannot hide that earlier
    // copies were never saved to the manifest.
    std::vector<std::string> outcomes(paths.size());
    const auto remember=[&](std::size_t index,const std::string& error){
        if(outcomes[index].empty())outcomes[index]=error;
    };
    // Copies awaiting the batch commit: source position and item id.
    std::vector<std::pair<std::size_t,std::string>> pending;
    LibraryResult saved{true,{},{},{}};
    const auto commit=[&]{
        std::vector<std::pair<std::string,std::string>> failures;
        saved=CommitCopies(start,&failures);
        for(const auto& entry:pending){
            const auto failed=std::find_if(failures.begin(),failures.end(),
                [&](const auto& item){return item.first==entry.second;});
            if(failed!=failures.end())remember(entry.first,failed->second);
            else if(!saved.ok&&primaryCommitted_)remember(entry.first,saved.error);
        }
        pending.clear();
        start=items_.size();
    };
    fs::path journal,staging;
    bool journalOwned=false,failed=false;
    JournalLease lease;
    std::error_code ignored;
    try {
        journal=fs::u8path(root_)/kPendingImports;
        if(!root_.empty())fs::create_directories(journal.parent_path(),ignored);
        const bool exclusive=!root_.empty() && lease.Acquire(journal.parent_path());
        if(lease.busy)return Error("WALLPAPER_BUSY");
        if(paths.size()==1)return ImportOne(paths.front(),cancel);
        bool batch=exclusive && fs::symlink_status(journal,ignored).type()==fs::file_type::not_found;
        Json pendingJournal={{"version",1},{"type",kPendingType},{"items",Json::array()}};
        std::size_t added=0;
        for(std::size_t index=0;index<paths.size();++index) {
            if(added>=kMaxImportFiles) {
                remember(index,"WALLPAPER_IMPORT_LIMIT");
                break;
            }
            const auto& path=paths[index];
            if(!batch) {
                const auto result=ImportOne(path,cancel);
                if(!result.ok) {
                    remember(index,result.error);
                    if(result.error=="WALLPAPER_CANCELLED")break;
                    continue;
                }
                ++added;
                start=items_.size();
                continue;
            }
            const auto result=CopyLocal(path,cancel);
            if(!result.ok) {
                remember(index,result.error);
                if(result.error=="WALLPAPER_CANCELLED")break;
                continue;
            }
            ++added;
            pending.emplace_back(index,items_.back().item.id);
            pendingJournal["items"].push_back(ManifestRecord(items_.back()));
            auto temporary=journal;
            temporary+="."+Unique()+".tmp";
            if(WriteFlushed(temporary,pendingJournal.dump())) {
                staging=std::move(temporary);
                if(AtomicReplace(staging,journal)) {
                    staging.clear();
                    journalOwned=true;
                    continue;
                }
                fs::remove(staging,ignored);
                staging.clear();
            }
            // If the sidecar cannot be written, commit current work before
            // proceeding with the original per-file durability policy.
            commit();
            if(!saved.ok)break;
            batch=false;
        }
    } catch(...) {
        if(!staging.empty())fs::remove(staging,ignored);
        failed=true;
    }
    if(!pending.empty())commit();
    if(failed&&std::none_of(outcomes.begin(),outcomes.end(),[](const auto& error){return !error.empty();}))
        return Error("WALLPAPER_IMPORT_FAILED");
    // Keep the journal while it is the only recoverable copy of the batch:
    // after a committed replace whose recovery copy could not be refreshed,
    // or when the replaced primary could not be verified.
    if(journalOwned&&(saved.ok?backupFresh_:!primaryCommitted_))
        fs::remove(journal,ignored);
    for(const auto& error:outcomes) if(!error.empty()) return Error(error.c_str());
    return saved.ok?saved:Error("WALLPAPER_IMPORT_FAILED");
}

std::optional<LibraryEntry> Library::Find(const std::string& id) const noexcept {
    try {
        if (byId_.size() != items_.size()) {
            byId_.clear();
            byId_.reserve(items_.size());
            for (std::size_t i=0; i<items_.size(); ++i) byId_.emplace(items_[i].item.id,i);
        }
        const auto found = byId_.find(id);
        if (found == byId_.end()) return {};
        return items_[found->second];
    } catch (...) { return {}; }
}

LibraryResult Library::ResolvePlayablePath(const std::string& id) const noexcept {
    try {
        const auto entry = Find(id);
        if (!entry) return Error("WALLPAPER_NOT_FOUND");
        if (!Owned(root_, fs::u8path(entry->localPath))) return Error("WALLPAPER_FILE_MISSING");
        if (entry->protectedMedia) {
            if (!Encrypted(fs::u8path(entry->localPath))) return Error("WALLPAPER_PROTECTED_FILE_INVALID");
            if (!protectedResolver_) return Error("WALLPAPER_PROTECTION_UNAVAILABLE");
            return protectedResolver_(*entry);
        }
        return {true, id, entry->localPath, {}};
    } catch (...) { return Error("WALLPAPER_RESOLVE_FAILED"); }
}

LibraryResult Library::Remove(const std::string& id) noexcept {
    try {
        const auto entry = Find(id);
        if (!entry) return Error("WALLPAPER_NOT_FOUND");
        if (!Owned(root_, fs::u8path(entry->localPath), false)) return Error("WALLPAPER_LIBRARY_PATH");
        JournalLease lease;
        if (!lease.Acquire(fs::u8path(root_)) && lease.busy) return Error("WALLPAPER_BUSY");
        const auto position = byId_.at(id);
        items_.erase(items_.begin()+static_cast<std::ptrdiff_t>(position));
        byId_.clear();
        const auto restore=[&] { items_.insert(items_.begin()+static_cast<std::ptrdiff_t>(position), *entry); };
        const auto saved = SaveManifest(false);
        if (!saved.ok) { restore(); return saved; }
        std::error_code error;
        fs::remove(fs::u8path(entry->localPath), error);
        if (error) {
            restore();
            const auto rollback = SaveManifest(false);
            return Error(rollback.ok ? "WALLPAPER_FILE_BUSY" : "WALLPAPER_LIBRARY_ROLLBACK");
        }
        return {true, id, {}, {}};
    } catch (...) { return Error("WALLPAPER_LIBRARY_REMOVE"); }
}

void Library::SetProtectedResolver(ProtectedResolver resolver) noexcept {
    try { protectedResolver_ = std::move(resolver); } catch (...) {}
}
} // namespace lume::wallpaper
