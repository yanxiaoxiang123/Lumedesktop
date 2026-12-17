#pragma once
#include "core/settings/file_store.h"
#include "vendor/nlohmann/json.hpp"
#include <cwchar>
#include <string_view>

// These optional settings are stored separately from window geometry. Retain
// their per-field defaults and legacy schemas, including the absence of a backup.
namespace lume::shell::widget_options {
inline nlohmann::json Read(const settings::IFileStore& files, const std::string& path, std::size_t limit) {
    std::string text;
    if (path.empty() || !files.ReadBounded(path,limit,text)) return nullptr;
    return nlohmann::json::parse(text,nullptr,false);
}

inline void Integer(const nlohmann::json& json, const char* key, int low, int high, int& out) {
    const auto found=json.find(key);
    if (found!=json.end() && found->is_number_integer() && *found>=low && *found<=high)
        out=found->get<int>();
}

inline void Boolean(const nlohmann::json& json, const char* key, bool& out) {
    const auto found=json.find(key);
    if (found!=json.end() && found->is_boolean()) out=found->get<bool>();
}

inline bool Save(settings::IFileStore& files, const std::string& path, const nlohmann::json& json) {
    if (path.empty()) return true;
    const auto pending=path+".tmp";
    if (files.Write(pending,json.dump()) && files.Rename(pending,path)) return true;
    files.Remove(pending);
    return false;
}

// Serialize UTF-16 page fields without changing the caller's UTF-8 policy.
inline std::wstring Quoted(std::wstring_view text) {
    std::wstring out;
    out.reserve(text.size()+2);
    out.push_back(L'"');
    for (wchar_t ch:text) {
        if (ch==L'"' || ch==L'\\') {
            out.push_back(L'\\');
            out.push_back(ch);
        } else if (ch<0x20) {
            wchar_t code[8]{};
            swprintf_s(code,L"\\u%04x",static_cast<unsigned>(ch));
            out+=code;
        } else out.push_back(ch);
    }
    out.push_back(L'"');
    return out;
}
} // namespace lume::shell::widget_options
