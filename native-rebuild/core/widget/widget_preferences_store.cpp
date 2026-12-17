#include "core/settings/recoverable_store.h"
#include "core/widget/widget_preferences_store.h"
namespace lume::widget {
LoadedPreferences PreferencesStore::Load(const std::string& path) const {
    return settings::LoadWithBackup(files_, path, 0, LoadedPreferences{Defaults(limits_), LoadState::Fresh},
        [this](const auto& text, auto& value) { return Decode(text, value, limits_); });
}
bool PreferencesStore::Save(const std::string& path, const Preferences& value) {
    std::string text;
    return !path.empty() && Encode(value, text, limits_) &&
        settings::SaveWithBackup(files_, path, 0, text, [this](const std::string& original) {
            Preferences previous;
            return Decode(original, previous, limits_);
        });
}
}
