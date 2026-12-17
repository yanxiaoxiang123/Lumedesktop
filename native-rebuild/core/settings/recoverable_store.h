#pragma once
#include "core/settings/file_store.h"
#include <functional>

namespace lume::settings {
// The caller owns the schema and defaults. A zero limit preserves a store's
// original Read policy (including its handling of oversized corrupt files).
bool ReadStored(const IFileStore&, const std::string&, std::size_t limit, std::string&);
bool IsolateCorrupt(IFileStore&, const std::string& path);
bool SaveWithBackup(IFileStore&, const std::string& path, std::size_t limit,
                    const std::string& encoded, const std::function<bool(const std::string&)>& valid);

template<class Result, class Decoder>
Result LoadWithBackup(const IFileStore& files, const std::string& path, std::size_t limit,
                      Result result, Decoder decode) {
    using Status = decltype(result.state);
    if (path.empty()) {
        result.state = Status::Failed;
        return result;
    }
    std::string text;
    const auto read = [&](const std::string& name) {
        return ReadStored(files, name, limit, text) && decode(text, result.value);
    };
    if (files.Exists(path)) {
        result.state = read(path) ? Status::Loaded : Status::Failed;
        if (result.state == Status::Loaded) return result;
    }
    const auto backup = path + ".bak";
    if (files.Exists(backup)) result.state = read(backup) ? Status::Recovered : Status::Failed;
    return result;
}
} // namespace lume::settings
