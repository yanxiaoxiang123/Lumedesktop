#pragma once
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <functional>
#include <string>
#include <vector>

namespace lume::platform::windows {
struct UiIntegrityEntry {
    std::wstring relative;
    std::uint64_t bytes;
    std::string sha256;
};
struct UiIntegrityResult {
    std::filesystem::path directory;
    std::wstring failedFile;
    unsigned damaged=0;
    bool recovered=false;
    // Successful full-file hashes performed while obtaining this result.
    // A healthy staged check hashes each manifest entry exactly once.
    std::size_t filesChecked=0;
    bool cancelled=false;
};
// Expected digests are compiled into this executable, independent of loose files.
const std::vector<UiIntegrityEntry>& BuiltUiManifest();
const char* BuiltUiIdentity();
// A damaged installation uses its verified backup, or a verified per-user mirror.
// No user settings,
// running processes or administrator-owned installation files are changed.
UiIntegrityResult PrepareUiDirectory(const std::filesystem::path& ui,
    const std::filesystem::path& backup,const std::filesystem::path& cache,
    const std::vector<UiIntegrityEntry>& entries);
// Verifies the selected startup entries first, reports their usable directory
// through onBootReady while the remaining entries are still being checked, and
// then verifies only those remaining entries once. All paths are validated
// against the complete manifest before the callback. Any damage takes the same
// whole-tree recovery path as PrepareUiDirectory; partial mixes are never used.
UiIntegrityResult PrepareUiDirectoryStaged(const std::filesystem::path& ui,
    const std::filesystem::path& backup,const std::filesystem::path& cache,
    const std::vector<UiIntegrityEntry>& entries,const std::vector<std::size_t>& startup,
    const std::function<void(const UiIntegrityResult&)>& onBootReady,
    const std::atomic<bool>* cancel=nullptr);
}
