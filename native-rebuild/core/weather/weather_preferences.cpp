#include "core/settings/recoverable_store.h"
#include "core/weather/weather_preferences.h"
#include "core/settings/strict_json.h"
namespace lume::weather {
bool DecodePreferences(const std::string& text,Preferences& out){
    if(text.empty()||text.size()>8192)return false;
    try{
        const auto value = settings::ParseStrictJson<4>(text);
        Preferences p;
        // "style" is absent in files written before the styles existed.
        const bool styled=value.is_object()&&value.contains("style");
        if(!value.is_object()||value.size()!=(styled?3u:2u)||!value.contains("city")||!value["city"].is_string()||
            !value.contains("window"))return false;
        if(styled){
            if(!value["style"].is_number_integer())return false;
            const auto style=value["style"].get<long long>();
            if(style<1||style>4)return false;
            p.style=static_cast<int>(style);
        }
        p.city=value["city"].get<std::string>();
        if(!ValidCity(p.city)||!widget::Decode(value["window"].dump(),p.window,WindowLimits))return false;
        out=std::move(p);return true;
    }catch(...){return false;}
}
bool EncodePreferences(const Preferences& p,std::string& out){
    std::string window;
    if(!ValidCity(p.city)||p.style<1||p.style>4||!widget::Encode(p.window,window,WindowLimits))return false;
    out="{\"city\":\""+p.city+"\",\"style\":"+std::to_string(p.style)+",\"window\":"+window+"}";return true;
}
LoadedPreferences PreferencesStore::Load(const std::string& path) const {
    return settings::LoadWithBackup(files_, path, 8192, LoadedPreferences{},
        DecodePreferences);
}
bool PreferencesStore::Save(const std::string& path, const Preferences& value) {
    std::string text;
    return !path.empty() && EncodePreferences(value, text) &&
        settings::SaveWithBackup(files_, path, 8192, text, [](const std::string& original) {
            Preferences previous;
            return DecodePreferences(original, previous);
        });
}
}
