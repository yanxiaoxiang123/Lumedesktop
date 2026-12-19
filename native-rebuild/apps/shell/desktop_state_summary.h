#pragma once
#include <optional>
#include <string>
#include <string_view>

namespace lume::shell {
struct StateLogSummary {
    std::string type;
    std::string signature;
};
// Extracts only the top-level health fields used by the state transition log.
// It walks the JSON object without building a DOM, decoding values, or
// serialising anything, so large module snapshots stay cheap to observe.
std::optional<StateLogSummary> SummarizeStateLog(std::wstring_view message);
}
