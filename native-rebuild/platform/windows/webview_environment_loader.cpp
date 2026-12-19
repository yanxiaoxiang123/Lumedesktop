#include "platform/windows/webview_environment_loader.h"
#include "platform/windows/webview_com_support.h"
#include <shlobj.h>
#include <cstring>
#include <utility>

namespace lume::platform::windows {
namespace {
using webview_detail::Handler;
constexpr wchar_t kBrowserArgumentsVariable[]=L"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
std::wstring ReadEnvironmentVariable(const wchar_t* name) {
    const auto length=GetEnvironmentVariableW(name,nullptr,0);
    if(!length)return {};
    std::wstring value(length,L'\0');
    const auto copied=GetEnvironmentVariableW(name,value.data(),length);
    if(!copied||copied>=length)return {};
    value.resize(copied);
    return value;
}
class ScopedBrowserArguments final {
public:
    ScopedBrowserArguments() {
        previous_=ReadEnvironmentVariable(kBrowserArgumentsVariable);
        hadPrevious_=!previous_.empty();
        std::wstring combined;
        if(previous_.find(L"--js-flags")==std::wstring::npos)
            combined=L"--js-flags=--max-old-space-size=32";
        if(!previous_.empty()) {
            if(!combined.empty())combined+=L' ';
            combined+=previous_;
        }
        installed_=SetEnvironmentVariableW(kBrowserArgumentsVariable,combined.c_str())!=FALSE;
    }
    ~ScopedBrowserArguments() {
        if(installed_)SetEnvironmentVariableW(kBrowserArgumentsVariable,
            hadPrevious_?previous_.c_str():nullptr);
    }
private:
    std::wstring previous_;
    bool hadPrevious_=false,installed_=false;
};
}
std::filesystem::path WebViewInstallDirectory() {
    std::wstring path(32768,L'\0');
    const auto length=GetModuleFileNameW(nullptr,path.data(),static_cast<DWORD>(path.size()));
    if(!length||length>=path.size())return {};
    path.resize(length);
    return std::filesystem::path(path).parent_path();
}
std::filesystem::path WebViewProfileDirectory(bool verification) {
    if(verification)return WebViewInstallDirectory()/L"test-webview-profile"/std::to_wstring(GetCurrentProcessId());
    PWSTR local=nullptr;
    if(FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local)))return {};
    const auto path=std::filesystem::path(local)/L"Lume"/L"WebView2";
    CoTaskMemFree(local);
    return path;
}
WebViewEnvironmentStart StartWebViewEnvironment(HMODULE& loader,
    const std::filesystem::path& installDirectory,const std::filesystem::path& profile,
    const std::function<void(HRESULT,ICoreWebView2Environment*)>& ready) {
    WebViewEnvironmentStart result;
    loader=LoadLibraryExW((installDirectory/L"WebView2Loader.dll").c_str(),nullptr,
        LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!loader){result.status=WebViewEnvironmentStart::Status::ModuleMissing;result.error=HRESULT_FROM_WIN32(GetLastError());return result;}
    using CreateEnvironment=HRESULT(STDAPICALLTYPE*)(PCWSTR,PCWSTR,ICoreWebView2EnvironmentOptions*,
        ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);
    const auto address=GetProcAddress(loader,"CreateCoreWebView2EnvironmentWithOptions");
    CreateEnvironment create=nullptr;static_assert(sizeof(create)==sizeof(address));
    std::memcpy(&create,&address,sizeof(create));
    if(!create){result.status=WebViewEnvironmentStart::Status::ExportMissing;result.error=E_NOINTERFACE;return result;}
    if(profile.empty()){result.status=WebViewEnvironmentStart::Status::ProfileMissing;return result;}
    auto handler=Handler<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,
        HRESULT,ICoreWebView2Environment*>(
        L"{4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d}",[ready](HRESULT hr,ICoreWebView2Environment* created) {
            if(ready)ready(hr,created);
            return S_OK;
        });
    ScopedBrowserArguments arguments;
    const auto hr=create(nullptr,profile.c_str(),nullptr,handler.Get());
    if(FAILED(hr)){result.status=WebViewEnvironmentStart::Status::CreateFailed;result.error=hr;return result;}
    result.status=WebViewEnvironmentStart::Status::Started;result.error=S_OK;
    return result;
}
}
