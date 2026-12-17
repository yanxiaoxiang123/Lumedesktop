#pragma once
#include "vendor/nlohmann/json.hpp"
#include <array>
#include <set>
#include <stdexcept>
#include <string_view>

namespace lume::settings {
// The caller checks the byte limit and schema. Reject ambiguous keys before
// the JSON library can silently overwrite them, including inside array items.
template<std::size_t Depth>
nlohmann::json ParseStrictJson(std::string_view text) {
    using Json = nlohmann::json;
    std::array<std::set<std::string>, Depth> keys;
    return Json::parse(text.begin(), text.end(), [&](int depth, Json::parse_event_t event, Json& value) {
        if (depth < 0 || static_cast<std::size_t>(depth) >= Depth)
            throw std::runtime_error("invalid JSON depth");
        const auto level = static_cast<std::size_t>(depth);
        if (event == Json::parse_event_t::object_start) keys[level].clear();
        if (event == Json::parse_event_t::key &&
            (!level || !keys[level - 1].insert(value.get_ref<const std::string&>()).second))
            throw std::runtime_error("duplicate JSON key");
        return true;
    });
}
} // namespace lume::settings
