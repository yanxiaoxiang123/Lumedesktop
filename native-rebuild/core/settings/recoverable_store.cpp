#include "core/settings/recoverable_store.h"

namespace lume::settings {
bool ReadStored(const IFileStore& files, const std::string& path, std::size_t limit, std::string& text) {
    return limit ? files.ReadBounded(path, limit, text) : files.Read(path, text);
}

bool IsolateCorrupt(IFileStore& files, const std::string& path) {
    for (unsigned i = 0; i < 1024; ++i) {
        const auto name = path + ".corrupt" + (i ? "." + std::to_string(i) : "");
        if (!files.Exists(name)) return files.Rename(path, name);
    }
    return false;
}

// A single writer per path. Never replace a good backup with a damaged primary.
bool SaveWithBackup(IFileStore& files, const std::string& path, std::size_t limit,
                    const std::string& encoded, const std::function<bool(const std::string&)>& valid) {
    if (path.empty()) return false;
    std::string original;
    bool backup = false;
    if (files.Exists(path)) {
        if (!ReadStored(files, path, limit, original)) return false;
        backup = valid(original);
        if (!backup && !IsolateCorrupt(files, path)) return false;
    }
    const auto temp = path + ".tmp";
    if (files.Write(temp, encoded)) {
        if (backup) {
            const auto staged = path + ".bak.tmp";
            if (!files.Write(staged, original) || !files.Rename(staged, path + ".bak")) {
                files.Remove(staged);
                files.Remove(temp);
                return false;
            }
        }
        if (files.Rename(temp, path)) return true;
    }
    files.Remove(temp);
    return false;
}
} // namespace lume::settings
