#include "apps/shell/wallpaper_frame_index.h"
#include "platform/windows/text_util.h"
#include "platform/windows/wallpaper/system_wallpaper.h"
#include <windows.h>
#include <algorithm>
#include <charconv>
#include <chrono>
#include <set>
#include <utility>

namespace lume::shell {
namespace {
namespace fs=std::filesystem;
using Json=nlohmann::json;
using lume::text::Utf8;
using lume::text::Wide;
struct ImportPathLess {
    bool operator()(const std::wstring& left,const std::wstring& right)const {
        return CompareStringOrdinal(left.data(),static_cast<int>(left.size()),
            right.data(),static_cast<int>(right.size()),TRUE)==CSTR_LESS_THAN;
    }
};
constexpr auto SignInFrameGrace=std::chrono::minutes(2);
constexpr DWORD SignInFrameGraceMs=static_cast<DWORD>(
    std::chrono::duration_cast<std::chrono::milliseconds>(SignInFrameGrace).count());
bool IsSignInFrameName(std::wstring_view name) {
    constexpr std::wstring_view prefix=L"display-",suffix=L".jpg";
    if(name.size()<=prefix.size()+suffix.size()||name.substr(0,prefix.size())!=prefix||
        name.substr(name.size()-suffix.size())!=suffix)return false;
    name.remove_prefix(prefix.size());
    name.remove_suffix(suffix.size());
    const auto hyphen=name.find(L'-');
    const auto digits=[](std::wstring_view part){
        return !part.empty()&&part.size()<=20&&std::all_of(part.begin(),part.end(),
            [](wchar_t ch){return ch>=L'0'&&ch<=L'9';});
    };
    return hyphen!=name.npos&&digits(name.substr(0,hyphen))&&digits(name.substr(hyphen+1));
}
std::wstring ReferencedFileName(const fs::path& path) {
    // Keep references through Windows short paths as well as ordinary paths.
    const auto name=path.filename().wstring();
    if(name.find(L'~')==name.npos)return name;
    wchar_t expanded[MAX_PATH]{};
    const auto length=GetLongPathNameW(path.c_str(),expanded,MAX_PATH);
    return length&&length<MAX_PATH?fs::path(expanded).filename().wstring():name;
}
bool SafeFrameDirectory(const fs::path& directory) {
    const auto attributes=GetFileAttributesW(directory.c_str());
    return attributes!=INVALID_FILE_ATTRIBUTES&&(attributes&FILE_ATTRIBUTE_DIRECTORY)&&
        !(attributes&FILE_ATTRIBUTE_REPARSE_POINT);
}
}
WallpaperFrameIndex::WallpaperFrameIndex(std::string libraryRoot,bool verification,SystemPathsProvider verificationPaths)
    : root_(std::move(libraryRoot)),verification_(verification),verificationPaths_(std::move(verificationPaths)) {
    sweepEnabled_=!verification_||static_cast<bool>(verificationPaths_);
}
bool WallpaperFrameIndex::SafeDirectory()const { return SafeFrameDirectory(Directory()); }
fs::path WallpaperFrameIndex::Directory()const {
    return fs::u8path(root_)/"frames";
}
void WallpaperFrameIndex::Load() {
    if(loaded_)return;
    // frames.json keeps which still each display has and the user's own
    // wallpaper, put back when the Lume wallpaper is removed.
    const auto directory=Directory();
    const auto directoryAttributes=GetFileAttributesW(directory.c_str());
    if(directoryAttributes!=INVALID_FILE_ATTRIBUTES&&!SafeFrameDirectory(directory))return;
    const auto file=directory/"frames.json";
    const auto attributes=GetFileAttributesW(file.c_str());
    if(attributes==INVALID_FILE_ATTRIBUTES) {
        const auto code=GetLastError();
        if(code==ERROR_FILE_NOT_FOUND||code==ERROR_PATH_NOT_FOUND) {
            frames_=Json::object();
            loaded_=true;
        }
        return;
    }
    if(attributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT))return;
    std::string contents;
    if(!files_.ReadBounded(file.u8string(),256*1024,contents))return;
    auto index=Json::parse(contents,nullptr,false);
    if(!index.is_object())return;
    for(const auto& entry:index) {
        if(!entry.is_object())return;
        for(const auto field:{"key","image","original"})
            if(entry.contains(field)&&!entry[field].is_string())return;
    }
    frames_=std::move(index);
    loaded_=true;
}
bool WallpaperFrameIndex::Save(const Json& index) {
    const auto directory=Directory();
    if(!SafeFrameDirectory(directory))return false;
    const auto path=directory/"frames.json",temp=directory/"frames.json.tmp";
    const auto attributes=GetFileAttributesW(temp.c_str());
    if(attributes!=INVALID_FILE_ATTRIBUTES&&(attributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))
        return false;
    return files_.Write(temp.u8string(),index.dump(2))&&files_.Rename(temp.u8string(),path.u8string());
}
void WallpaperFrameIndex::Schedule(std::uint32_t delayMilliseconds) {
    if(!sweepEnabled_)return;
    const auto due=GetTickCount64()+delayMilliseconds;
    if(!sweepAt_||due<sweepAt_)sweepAt_=due;
}
void WallpaperFrameIndex::Sweep() {
    sweepAt_=0;
    const auto directory=Directory();
    if(!SafeFrameDirectory(directory))return;
    if(dirty_) {
        if(!Save(frames_))return;
        dirty_=false;
    }
    // Check the durable index at the time of collection.
    loaded_=false;
    Load();
    if(!loaded_)return;
    std::set<std::wstring,ImportPathLess> referenced;
    for(const auto& entry:frames_) {
        for(const auto field:{"image","original"}) {
            const auto path=entry.value(field,std::string{});
            if(!path.empty())referenced.insert(ReferencedFileName(fs::u8path(path)));
        }
    }
    const auto now=fs::file_time_type::clock::now();
    std::vector<fs::path> candidates;
    std::error_code scanError;
    for(fs::directory_iterator item(directory,scanError),end;!scanError&&item!=end;item.increment(scanError)) {
        const auto& path=item->path();
        const auto name=path.filename().wstring();
        if(!IsSignInFrameName(name)||referenced.count(name))continue;
        const auto attributes=GetFileAttributesW(path.c_str());
        if(attributes==INVALID_FILE_ATTRIBUTES||(attributes&(FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))
            continue;
        std::error_code timeError;
        const auto modified=item->last_write_time(timeError);
        if(timeError)continue;
        if(modified<=now-SignInFrameGrace)candidates.push_back(path);
        else if(modified<=now)Schedule(0);
    }
    if(scanError||candidates.empty())return;
    const auto paths=verification_?verificationPaths_():lume::platform::windows::wallpaper::SystemWallpaperPaths();
    if(!paths)return;
    for(const auto& path:*paths)referenced.insert(ReferencedFileName(fs::path(path)));
    for(const auto& path:candidates) {
        if(!referenced.count(path.filename().wstring()))DeleteFileW(path.c_str());
    }
}
bool WallpaperFrameIndex::IsManaged(const fs::path& path,const std::string& displayId)const {
    if(path.empty())return false;
    const auto name=ReferencedFileName(path);
    if(!IsSignInFrameName(name))return false;
    if(!displayId.empty()&&name.rfind(L"display-"+Wide(displayId)+L"-",0)!=0)return false;
    std::error_code ec;
    return fs::equivalent(path.parent_path(),Directory(),ec);
}
}
