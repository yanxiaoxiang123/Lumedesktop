#include "core/wallpaper/library.h"
#include "vendor/nlohmann/json.hpp"

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif
#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>

namespace {
using namespace lume::wallpaper;
using Json = nlohmann::json;
void Expect(bool value, const char* reason) {
    if (!value) { std::cerr << "FAIL: " << reason << '\n'; std::exit(1); }
}
void LegacyLibrary(const std::filesystem::path& base) {
    const auto root = base / "legacy";
    std::filesystem::create_directories(root / "media");
    const auto path = root / "library.json";
    const Json item = {{"id", "forest-2"}, {"title", "Forest"}, {"kind", "video"},
        {"sizeBytes", 3}, {"sha256", std::string(64, 'a')}, {"width", 1920}, {"height", 1080},
        {"thumbnailUrl", "https://old.example/forest.jpg"}, {"homeOrder", 42},
        {"downloadUrl", "https://old.example/forest.MP4?version=2"}};
    const Json record = {{"file", "forest.apk"}, {"imported", false},
        {"protectedMedia", true}, {"item", item}};
    const auto put = [&](Json records) {
        std::ofstream output(path, std::ios::binary | std::ios::trunc);
        output << Json{{"version", 1}, {"items", records}};
        Expect(bool(output), "write legacy fixture");
    };
    Library library(root.u8string());
    put(Json::array({record}));
    Expect(library.Load().ok && library.Items().size() == 1, "load a saved protected record offline");
    const auto& saved = library.Items().front().item;
    Expect(saved.kind == MediaKind::Video && saved.extension == ".mp4" &&
        saved.width == 1920 && saved.height == 1080, "preserve local decoder information");
    Expect(!library.ResolvePlayablePath(saved.id).ok, "missing files never resolve to a remote URL");
    put(Json::array({record, record}));
    Expect(!library.Load().ok, "reject duplicate entries");
    for (const auto& field : {"id", "downloadUrl", "sha256", "kind", "sizeBytes", "width"}) {
        auto bad = record;
        bad["item"][field] = "../bad";
        put(Json::array({bad}));
        Expect(!library.Load().ok, "reject invalid legacy media metadata");
    }
    put(Json::array({record}));
    Expect(library.Load().ok && library.Save().ok, "save a mixed-version library");
    {
        std::ifstream input(path, std::ios::binary);
        Expect(Json::parse(input)["items"][0]["item"] == item, "preserve existing metadata during a local save");
    }
    const auto journal=root/"library.import.pending";
    const auto foreign=Json{{"type","lume-local-import"},{"version",1},{"items",Json::array({record})}}.dump();
    std::ofstream(journal,std::ios::binary)<<foreign;
    Expect(library.Load().ok && library.Items().size()==1 && std::filesystem::exists(journal),
        "protected imports cannot be replayed as new cleartext files");
    const auto a=base/"legacy-first.jpg",b=base/"legacy-second.png";
    std::ofstream(a,std::ios::binary)<<"a";
    std::ofstream(b,std::ios::binary)<<"b";
    Expect(library.ImportLocalBatch({a.u8string(),b.u8string()}).ok && library.Items().size()==3,
        "mixed-version library accepts new imports without replacing foreign journal");
    std::ifstream mixed(path,std::ios::binary);
    Expect(Json::parse(mixed)["items"][0]["item"]==item && std::filesystem::exists(journal),
        "batch round trip preserves protected metadata");
}
void LibraryLifecycle(const std::filesystem::path& base) {
    const auto root = base / "library";
    const auto source = base / std::filesystem::u8path(u8"我的视频.mp4");
    { std::ofstream out(source, std::ios::binary); out << "abc"; }
    Library library(root.u8string());
    Expect(library.Load().ok && library.Items().empty(), "empty library is valid");
    std::atomic<bool> cancelled{true};
    const auto cancelledImport = library.ImportLocal(source.u8string(), &cancelled);
    Expect(!cancelledImport.ok && cancelledImport.error == "WALLPAPER_CANCELLED" &&
        library.Items().empty(), "cancelled local import cannot copy or register");
    const auto imported = library.ImportLocal(source.u8string());
    Expect(imported.ok && !imported.id.empty(), "import UTF8 path");
    Expect(std::filesystem::exists(source), "import preserves source");
    Expect(library.Items().size() == 1 && library.Find(imported.id)->imported,
        "import registers a local entry");
    auto playable = library.ResolvePlayablePath(imported.id);
    Expect(playable.ok && playable.path == imported.path, "local import resolves owned file");
    Library restored(root.u8string());
    Expect(restored.Load().ok && restored.Items().size() == 1, "library reload restores media");
    Expect(restored.ResolvePlayablePath(imported.id).ok, "restored local entry resolves");
    const auto manifest = root / "library.json";
    const auto original = [&] { std::ifstream in(manifest); return std::string(
        std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()); }();
    { std::ofstream out(manifest); out << "{\"version\":999,\"items\":[]}"; }
    Expect(!restored.Load().ok && restored.Items().size() == 1,
        "unknown version leaves current snapshot intact");
    Expect(!restored.Save().ok, "saving refuses to replace an unknown-version manifest");
    { std::ofstream out(manifest); out << "{\"version\":1,\"items\":[{\"malformed\":true}]}"; }
    Expect(!restored.Save().ok, "saving refuses semantically corrupt existing manifest");
    auto invalid = Json::parse(original);
    invalid["version"] = 1.5;
    { std::ofstream out(manifest); out << invalid.dump(); }
    Expect(!restored.Load().ok && restored.Items().size() == 1,
        "fractional versions cannot be coerced into the supported library schema");
    invalid = Json::parse(original);
    auto alias = invalid["items"][0];
    alias["item"]["id"] = "different-id";
    invalid["items"].push_back(alias);
    { std::ofstream out(manifest); out << invalid.dump(); }
    Expect(!restored.Load().ok && restored.Items().size() == 1,
        "two library entries cannot own the same removable media file");
    invalid["items"][1]["file"] = "different-file.mp4";
    auto collidingId = imported.id;
    std::transform(collidingId.begin(), collidingId.end(), collidingId.begin(),
        [](unsigned char ch) { return static_cast<char>(std::toupper(ch)); });
    invalid["items"][1]["item"]["id"] = collidingId;
    { std::ofstream out(manifest); out << invalid.dump(); }
    Expect(!restored.Load().ok && restored.Items().size() == 1,
        "restored library IDs also reject Windows case aliases");
    { std::ofstream out(manifest); out << original; }
    std::filesystem::remove(std::filesystem::u8path(imported.path));
    Expect(restored.Load().ok && restored.Items().size() == 1 &&
        !restored.ResolvePlayablePath(imported.id).ok,
        "a missing media file does not discard unrelated library metadata");
    Expect(restored.Remove(imported.id).ok && restored.Items().empty(), "remove owned entry");
    Expect(std::filesystem::exists(source), "remove never deletes original import source");
    Expect(!restored.ResolvePlayablePath(imported.id).ok, "removed entry is not playable");
}
std::string FileText(const std::filesystem::path& path) {
    std::ifstream input(path, std::ios::binary);
    return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}
void WriteText(const std::filesystem::path& path, const std::string& value) {
    std::ofstream output(path, std::ios::binary | std::ios::trunc);
    output << value;
    Expect(bool(output), "write recovery fixture");
}
void LibraryBackupRecovery(const std::filesystem::path& base) {
    const auto root = base / "recovery";
    const auto source = base / "recovery-source.mp4";
    WriteText(source, "abc");
    Library initial(root.u8string());
    const auto imported = initial.ImportLocal(source.u8string());
    Expect(imported.ok && initial.Save().ok, "create valid primary and backup fixture");
    const auto primary = root / "library.json";
    const auto backup = root / "library.json.bak";
    const auto valid = FileText(primary);
    Expect(FileText(backup) == valid, "backup begins as a validated library snapshot");
    for (const auto& corrupt : {std::string("{"),
             std::string("{\"version\":1,\"items\":[{\"malformed\":true}]}")}) {
        WriteText(primary, corrupt);
        Library restored(root.u8string());
        Expect(restored.Load().ok && restored.Recovered() && restored.Items().size() == 1 &&
            restored.Find(imported.id).has_value(), "damaged primary recovers the valid backup");
        Expect(FileText(primary) == corrupt && FileText(backup) == valid,
            "recovery load is read-only and preserves both manifest files");
        Expect(restored.Save().ok && !restored.Recovered(),
            "recovered library can atomically restore a healthy primary");
        Expect(FileText(backup) == valid, "repair never replaces the valid backup with corrupt primary bytes");
        Library verified(root.u8string());
        Expect(verified.Load().ok && !verified.Recovered() && verified.Find(imported.id).has_value(),
            "repaired primary validates on a fresh load");
    }
    std::filesystem::remove(primary);
    Library missing(root.u8string());
    Expect(missing.Load().ok && missing.Recovered() && missing.Find(imported.id).has_value(),
        "missing primary recovers metadata from a valid backup");
    Expect(missing.Save().ok && !missing.Recovered() && FileText(backup) == valid,
        "missing-primary repair preserves the good backup");
    const auto unsupported = "{\"version\":999,\"items\":[]}";
    WriteText(primary, "{");
    Library blocked(root.u8string());
    Expect(blocked.Load().ok && blocked.Recovered(), "prepare recovered state before an external schema change");
    WriteText(primary, unsupported);
    Expect(!blocked.Load().ok && blocked.Items().size() == 1 &&
        !blocked.Save().ok && FileText(primary) == unsupported && FileText(backup) == valid,
        "explicit unknown primary schema never downgrades even after prior recovery");
    WriteText(primary, "{");
    WriteText(backup, "{");
    Library broken(root.u8string());
    Expect(!broken.Load().ok && !broken.Recovered() && broken.Items().empty(),
        "two damaged manifests cannot be reported as successful recovery");
    WriteText(backup, valid);
    Expect(blocked.Load().ok && blocked.Recovered(), "restore valid backup for save failure checks");
    WriteText(backup, "{");
    Expect(!blocked.Save().ok && blocked.Recovered() && FileText(primary) == "{",
        "a backup that becomes corrupt after recovery blocks repair without claiming success");
    WriteText(backup, valid);
#ifdef _WIN32
    const auto locked = CreateFileW(primary.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
        OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    Expect(locked != INVALID_HANDLE_VALUE, "lock primary against replacement");
    const auto refused = blocked.Save();
    CloseHandle(locked);
    Expect(!refused.ok && blocked.Recovered() && FileText(primary) == "{" &&
        FileText(backup) == valid, "failed atomic repair leaves the backup and recovered state intact");
    for (const auto& entry : std::filesystem::directory_iterator(root))
        Expect(entry.path().extension() != ".tmp", "failed repair cleans its owned temporary files");
#endif
    Expect(blocked.Save().ok && !blocked.Recovered(), "repair succeeds after the replacement obstruction is removed");
}
void BatchRecovery(const std::filesystem::path& base) {
    namespace fs = std::filesystem;
    const auto root=base/"batch-replay";
    fs::create_directories(root/"media");
    const auto a=base/"first.jpg", b=base/"second.png";
    std::ofstream(a,std::ios::binary)<<"aaa";
    std::ofstream(b,std::ios::binary)<<"bbbb";
    Library library(root.u8string());
    Expect(library.Load().ok && library.ImportLocalBatch({a.u8string(),b.u8string()}).ok,"batch commits");
    const auto ids=library.Items();
    Expect(ids.size()==2 && library.Find(ids[1].item.id)->item.title=="second","lookup after batch");
    const auto manifest=root/"library.json", journal=root/"library.import.pending";
    Expect(!fs::exists(journal),"successful batch consumes its journal");
    Expect(FileText(root/"library.json.bak")==FileText(manifest),
        "first batch leaves a valid backup even without a preexisting primary");
    auto pending=Json::parse(FileText(manifest));
    pending["type"]="lume-local-import";
    const auto committed=pending.dump();
    std::ofstream(journal,std::ios::binary)<<committed;
    std::ofstream(manifest,std::ios::binary)<<R"({"version":1,"items":[]})";
    Expect(library.Load().ok && library.Items().size()==2 && !fs::exists(journal),
        "replay interrupted import after copies but before manifest replace");
    std::ofstream(journal,std::ios::binary)<<committed;
    Expect(library.Load().ok && library.Items().size()==2 && !fs::exists(journal),
        "replay after replace cannot duplicate records");
    Expect(library.Remove(ids[0].item.id).ok && !library.Find(ids[0].item.id) &&
           library.Find(ids[1].item.id)->item.title=="second","erase invalidates shifted indices");
    std::ofstream(journal,std::ios::binary)<<committed;
    Expect(library.Load().ok && library.Items().size()==1 && !library.Find(ids[0].item.id),
        "missing copy cannot be replayed");
    std::atomic<bool> cancelled{true};
    Expect(!library.ImportLocalBatch({a.u8string(),b.u8string()},&cancelled).ok &&
        library.Items().size()==1 && !fs::exists(journal),"cancel before staging leaves no journal");
    const auto before=FileText(manifest);
    auto damaged=pending;
    damaged["items"][0]["file"]="../first.jpg";
    auto foreign=pending;
    foreign.erase("type");
    for (const auto& content:{std::string("{"),damaged.dump(),foreign.dump(),std::string(129*1024,'x')}) {
        WriteText(journal,content);
        Expect(library.Load().ok && library.Items().size()==1 && FileText(journal)==content &&
            FileText(manifest)==before,"unrecognized journal cannot mutate, overwrite or delete existing data");
    }
    Expect(library.ImportLocalBatch({b.u8string(),a.u8string()}).ok && library.Items().size()==3 &&
        FileText(journal)==std::string(129*1024,'x'),"foreign journal switches to individual commits");
    fs::remove(journal);
    const auto saved=FileText(manifest);
#ifdef _WIN32
    const auto leaseFile=root/"library.import.lock";
    const auto lease=CreateFileW(leaseFile.c_str(),GENERIC_WRITE|DELETE,0,nullptr,CREATE_NEW,
        FILE_ATTRIBUTE_TEMPORARY|FILE_FLAG_DELETE_ON_CLOSE,nullptr);
    Expect(lease!=INVALID_HANDLE_VALUE,"hold import writer lease");
    Library observer(root.u8string());
    Expect(observer.Load().ok && observer.Items().size()==3,"reader sees the last completed manifest");
    Expect(observer.ImportLocal(a.u8string()).error=="WALLPAPER_BUSY" &&
        observer.ImportLocalBatch({a.u8string(),b.u8string()}).error=="WALLPAPER_BUSY" &&
        observer.Remove(ids[1].item.id).error=="WALLPAPER_BUSY" && observer.Save().error=="WALLPAPER_BUSY" &&
        FileText(manifest)==saved && observer.Items().size()==3 && !fs::exists(journal) &&
        std::distance(fs::directory_iterator(root/"media"),fs::directory_iterator{})==3,
        "other writers cannot overwrite the active batch or remove its media");
    CloseHandle(lease);
    WriteText(leaseFile,"not a lease");
    Expect(observer.Save().ok && FileText(leaseFile)=="not a lease" && FileText(manifest)==saved,
        "unrelated readable file stays untouched and permits ordinary saves");
    fs::remove(leaseFile);
    const auto lock=CreateFileW(manifest.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,nullptr);
    Expect(lock!=INVALID_HANDLE_VALUE,"lock manifest");
    const auto refused=library.ImportLocalBatch({a.u8string(),b.u8string()});
    const auto refusedRemoval=library.Remove(ids[1].item.id);
    CloseHandle(lock);
    Expect(!refused.ok && !refusedRemoval.ok && library.Items().size()==3 &&
        library.Find(ids[1].item.id).has_value() && FileText(manifest)==saved &&
        std::distance(fs::directory_iterator(root/"media"),fs::directory_iterator{})==3 &&
        !fs::exists(journal),"save failure rolls back owned copies and preserves indices");
    WriteText(journal,committed);
    WriteText(manifest,R"({"version":1,"items":[]})");
    const auto held=CreateFileW(manifest.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,nullptr);
    Expect(held!=INVALID_HANDLE_VALUE,"lock interrupted batch");
    Library recovery(root.u8string());
    const auto retry=recovery.Load();
    CloseHandle(held);
    Expect(!retry.ok && recovery.Items().empty() && FileText(journal)==committed,
        "failed recovery retains completed copies and owned journal for a retry");
    Expect(recovery.Load().ok && recovery.Items().size()==1 && !fs::exists(journal),
        "recovery consumes only surviving copies once the lock clears");
    WriteText(manifest,saved);
#endif
    Expect(library.Load().ok && library.Items().size()==3 && FileText(a)=="aaa" && FileText(b)=="bbbb",
        "rollback and retries leave external originals unchanged");
    for (const auto& child:fs::directory_iterator(root))
        Expect(child.path().extension()!=".tmp" && child.path().extension()!=".lock",
            "batch never leaks owned staging files or the writer lease");
}
}
void BatchBackupSafety(const std::filesystem::path& base) {
    namespace fs = std::filesystem;
    const auto source = [&](const char* name, const char* content) {
        const auto path = base / name;
        WriteText(path, content);
        return path;
    };
    const auto seed = source("safety-seed.jpg", "s");
    const auto a = source("safety-a.jpg", "aa");
    const auto b = source("safety-b.png", "bbb");
    const auto bad = source("safety-bad.unknown", "cccc");
    // Non-empty library, consecutive batch imports, then a damaged primary.
    {
        const auto root = base / "consecutive";
        Library library(root.u8string());
        Expect(library.Load().ok && library.ImportLocal(seed.u8string()).ok, "seed non-empty library");
        Expect(library.ImportLocalBatch({a.u8string(), b.u8string()}).ok && library.Items().size() == 3,
            "first batch into a non-empty library");
        Expect(library.ImportLocalBatch({a.u8string(), b.u8string()}).ok && library.Items().size() == 5,
            "second batch into a non-empty library");
        Expect(FileText(root / "library.json.bak") == FileText(root / "library.json"),
            "backup tracks the latest committed manifest");
        WriteText(root / "library.json", "{");
        Library check(root.u8string());
        Expect(check.Load().ok && check.Recovered() && check.Items().size() == 5,
            "damaged primary recovers every imported record");
        Expect(std::distance(fs::directory_iterator(root / "media"), fs::directory_iterator{}) == 5,
            "media files remain for every record");
    }
    // A backup that cannot be replaced before the commit rolls the batch back.
    {
        const auto root = base / "backup-locked";
        Library library(root.u8string());
        Expect(library.Load().ok && library.ImportLocal(seed.u8string()).ok && library.Save().ok,
            "seed backup-locked library");
        const auto primaryText = FileText(root / "library.json");
        const auto backup = root / "library.json.bak";
        const auto lock = CreateFileW(backup.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
            OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        Expect(lock != INVALID_HANDLE_VALUE, "lock backup against replacement");
        const auto refused = library.ImportLocalBatch({a.u8string(), b.u8string()});
        CloseHandle(lock);
        Expect(!refused.ok && refused.error == "WALLPAPER_LIBRARY_BACKUP" && library.Items().size() == 1 &&
            FileText(root / "library.json") == primaryText && FileText(backup) == primaryText &&
            !fs::exists(root / "library.import.pending") &&
            std::distance(fs::directory_iterator(root / "media"), fs::directory_iterator{}) == 1,
            "backup failure before replace keeps the old primary and rolls back copies");
    }
    // A backup refresh failure after the commit retains the import journal.
    {
        const auto root = base / "backup-stale";
        Library library(root.u8string());
        Expect(library.Load().ok && library.ImportLocal(seed.u8string()).ok && library.Save().ok,
            "seed backup-stale library");
        WriteText(root / "library.json", "{");
        Library recovered(root.u8string());
        Expect(recovered.Load().ok && recovered.Recovered() && recovered.Items().size() == 1,
            "recover from backup before the stale-backup import");
        const auto backup = root / "library.json.bak";
        const auto lock = CreateFileW(backup.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
            OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        Expect(lock != INVALID_HANDLE_VALUE, "lock backup during commit");
        const auto imported = recovered.ImportLocalBatch({a.u8string(), b.u8string()});
        CloseHandle(lock);
        const auto journal = root / "library.import.pending";
        Expect(imported.ok && recovered.Items().size() == 3, "committed batch succeeds while backup is locked");
        Expect(fs::exists(journal) && FileText(root / "library.json.bak") != FileText(root / "library.json"),
            "journal is retained until the recovery copy matches the new primary");
        Library reopened(root.u8string());
        Expect(reopened.Load().ok && reopened.Items().size() == 3 && !fs::exists(journal) &&
            FileText(root / "library.json.bak") == FileText(root / "library.json"),
            "replay after the lock clears refreshes the backup and consumes the journal");
        WriteText(root / "library.json", "{");
        Library check(root.u8string());
        Expect(check.Load().ok && check.Recovered() && check.Items().size() == 3,
            "recovery copy contains the committed batch");
    }
    // The earliest source item decides the reported error.
    {
        const auto root = base / "error-order";
        Library library(root.u8string());
        Expect(library.Load().ok && library.ImportLocal(seed.u8string()).ok, "seed error-order library");
        const auto primary = root / "library.json";
        const auto hold = [&] {
            const auto handle = CreateFileW(primary.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
            Expect(handle != INVALID_HANDLE_VALUE, "lock primary manifest");
            return handle;
        };
        auto lock = hold();
        auto refused = library.ImportLocalBatch({a.u8string(), b.u8string(), bad.u8string()});
        CloseHandle(lock);
        Expect(!refused.ok && refused.error == "WALLPAPER_LIBRARY_REPLACE" && library.Items().size() == 1 &&
            !fs::exists(root / "library.import.pending"),
            "a trailing format error cannot hide an earlier save failure");
        lock = hold();
        refused = library.ImportLocalBatch({a.u8string(), b.u8string(), std::string{}});
        CloseHandle(lock);
        Expect(!refused.ok && refused.error == "WALLPAPER_LIBRARY_REPLACE" && library.Items().size() == 1,
            "a trailing empty path cannot hide an earlier save failure");
        lock = hold();
        refused = library.ImportLocalBatch({bad.u8string(), a.u8string()});
        CloseHandle(lock);
        Expect(!refused.ok && refused.error == "WALLPAPER_IMPORT_FORMAT" && library.Items().size() == 1,
            "an earlier format error stays the reported failure");
        const auto mixed = library.ImportLocalBatch({a.u8string(), b.u8string(), bad.u8string()});
        Expect(!mixed.ok && mixed.error == "WALLPAPER_IMPORT_FORMAT" && library.Items().size() == 3,
            "valid copies survive a later invalid entry and report its error");
    }
}
int main() {
    const auto fixtureRoot = std::filesystem::absolute(std::filesystem::current_path() / "build-artifacts" / "fixtures");
    const auto base = fixtureRoot /
        ("lume-wallpaper-library-test-" + std::to_string(
            std::chrono::steady_clock::now().time_since_epoch().count()));
    std::filesystem::create_directories(base);
    LegacyLibrary(base);
    LibraryLifecycle(base);
    LibraryBackupRecovery(base);
    BatchRecovery(base);
    BatchBackupSafety(base);
    // Only this test's uniquely created temporary directory is removed.
    Expect(std::filesystem::weakly_canonical(base).parent_path() ==
        std::filesystem::weakly_canonical(fixtureRoot), "fixture cleanup remains in explicitly owned directory");
    std::filesystem::remove_all(base);
    std::cout << "wallpaper library tests passed\n";
}
