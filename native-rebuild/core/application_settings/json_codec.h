#pragma once
#include "core/application_settings/application_settings.h"
#include "core/settings/strict_json.h"
#include <type_traits>

namespace lume::application_settings::detail {
inline nlohmann::json ParseObject(std::string_view text) {
    if (text.empty() || text.size() > 65536) throw std::runtime_error("size");
    auto value = settings::ParseStrictJson<9>(text);
    if (!value.is_object()) throw std::runtime_error("object");
    return value;
}

// The file format and the WebView command accept exactly the same eight fields.
inline bool DecodePerformanceSettings(const nlohmann::json& value, Preferences::PerformanceSettings& out) {
    if (!value.is_object() || value.size() != 8) return false;
    Preferences::PerformanceSettings next;
    const auto read = [&](const char* key, auto& field) {
        const auto it = value.find(key);
        if (it == value.end()) return false;
        if constexpr (std::is_same_v<std::decay_t<decltype(field)>, bool>) {
            if (!it->is_boolean()) return false;
        } else if (!it->is_string()) return false;
        it->get_to(field);
        return true;
    };
    if (!read("fullscreenBehavior", next.fullscreenBehavior) ||
        !read("focusBehavior", next.focusBehavior) ||
        !read("batteryBehavior", next.batteryBehavior) ||
        !read("powerSaverBehavior", next.powerSaverBehavior) ||
        !read("remoteDesktopBehavior", next.remoteDesktopBehavior) ||
        !read("restartAfterLockScreen", next.restartAfterLockScreen) ||
        !read("displayPausePolicy", next.displayPausePolicy) ||
        !read("algorithm", next.algorithm) || !IsValidPerformanceSettings(next)) return false;
    out = std::move(next);
    return true;
}
}
