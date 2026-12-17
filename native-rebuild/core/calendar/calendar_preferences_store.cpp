#include "core/settings/recoverable_store.h"
#include "core/calendar/calendar_preferences_store.h"
namespace lume::calendar {
PreferencesLoadResult CalendarPreferencesStore::Load(const std::string& path) const {
    PreferencesLoadResult result;
    if (path.empty()) {
        result.status = LoadStatus::Failed;
        result.error = LoadError::InvalidPath;
        return result;
    }
    if (files_.Exists(path)) {
        std::string text;
        if (!files_.ReadBounded(path,8192,text)) result.error = LoadError::MainRead;
        else if (codec_.Decode(text,result.value)) {
            result.source = PreferencesSource::Main;
            result.status = LoadStatus::Loaded;
            return result;
        } else {
            result.error = settings::IsolateCorrupt(files_, path) ? LoadError::MainInvalid : LoadError::Isolation;
        }
    }
    const auto backup = path + ".bak";
    if (files_.Exists(backup)) {
        std::string text;
        LoadError backupError = LoadError::None;
        if (!files_.ReadBounded(backup,8192,text)) backupError = LoadError::BackupRead;
        else if (!codec_.Decode(text,result.value)) backupError = LoadError::BackupInvalid;
        else {
            result.source = PreferencesSource::Backup;
            result.status = LoadStatus::RecoveredBackup;
            return result;
        }
        if (result.error == LoadError::None) result.error = backupError;
    }
    result.status = result.error == LoadError::None ? LoadStatus::Fresh : LoadStatus::Failed;
    return result;
}
bool CalendarPreferencesStore::Save(const std::string& path, const Preferences& value) {
    std::string text;
    return !path.empty() && codec_.Encode(value, text) &&
        settings::SaveWithBackup(files_, path, 8192, text, [this](const std::string& original) {
            Preferences previous;
            return codec_.Decode(original, previous);
        });
}
}
