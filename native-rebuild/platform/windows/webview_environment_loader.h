#pragma once
#include <windows.h>
#include <objbase.h>
#include <WebView2.h>
#include <filesystem>
#include <functional>
#include <string>

namespace lume::platform::windows {
std::filesystem::path WebViewInstallDirectory();
std::filesystem::path WebViewProfileDirectory(bool verification);

struct WebViewEnvironmentStart {
    enum class Status { Started, ModuleMissing, ExportMissing, ProfileMissing, CreateFailed };
    Status status=Status::CreateFailed;
    HRESULT error=E_FAIL;
};
// Loads WebView2Loader from the application directory, applies the JS heap
// argument for the synchronous environment creation call, and forwards the
// asynchronous completion without retaining any window or shell state.
WebViewEnvironmentStart StartWebViewEnvironment(HMODULE& loader,
    const std::filesystem::path& installDirectory,const std::filesystem::path& profile,
    const std::function<void(HRESULT,ICoreWebView2Environment*)>& ready);
}
