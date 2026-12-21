#include "platform/windows/webview_environment_loader.h"
#include "platform/windows/webview_com_support.h"
#include "vendor/nlohmann/json.hpp"
#include <WebView2.h>
#include <windows.h>
#include <objbase.h>
#include <algorithm>
#include <cwctype>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>

namespace {
using lume::platform::windows::StartWebViewEnvironment;
using lume::platform::windows::WebViewInstallDirectory;
using lume::platform::windows::webview_detail::ComPtr;
using lume::platform::windows::webview_detail::Handler;
using Json = nlohmann::json;
namespace fs = std::filesystem;
constexpr UINT kTimeout = 1;
constexpr UINT_PTR kDwellTimer = 2;
constexpr DWORD kDwellMilliseconds = 24000;
constexpr LPARAM kReadyMessage = 1;

std::string Utf8(const std::wstring& value) {
    if (value.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(),
        static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) return {};
    std::string result(static_cast<std::size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()),
        result.data(), size, nullptr, nullptr);
    return result;
}
std::wstring Wide(const std::string& value) {
    if (value.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(),
        static_cast<int>(value.size()), nullptr, 0);
    if (size <= 0) return {};
    std::wstring result(static_cast<std::size_t>(size), L'\0');
    MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()),
        result.data(), size);
    return result;
}
std::string ReadFile(const fs::path& path) {
    std::ifstream input(path, std::ios::binary);
    return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}
bool WritePhase(const fs::path& path, const char* phase, const std::string& mode, DWORD started, const std::string& error = {}) {
    const auto temporary = fs::path(path.wstring() + L".tmp");
    {
        std::ofstream output(temporary, std::ios::binary | std::ios::trunc);
        output << Json{{"phase", phase}, {"round", 1}, {"pid", GetCurrentProcessId()}, {"tickMs", GetTickCount64()},
                       {"mode", mode}, {"elapsedMs", GetTickCount64() - started}, {"dwellMs", kDwellMilliseconds},
                       {"error", error}}.dump();
        output.close();
        if (!output) return false;
    }
    return MoveFileExW(temporary.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != FALSE;
}

struct Probe {
    HWND window = nullptr;
    fs::path phase;
    fs::path profile;
    fs::path ui;
    std::string mode;
    DWORD started = static_cast<DWORD>(GetTickCount64());
    HMODULE loader = nullptr;
    ComPtr<ICoreWebView2Environment> environment;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;
    ComPtr<ICoreWebView2_3> lifecycleView;
    EventRegistrationToken messageToken{};
    bool messageRegistered = false;
    bool opened = false;
    bool ready = false;
    bool navigating = false;
    bool finished = false;
    std::string error;

    void Fail(const std::string& reason) {
        if (finished) return;
        error = reason;
        std::cerr << "FAIL " << reason << '\n';
        finished = true;
        WritePhase(phase, "failed", mode, started, error);
        PostQuitMessage(1);
    }
    void Ready() {
        if (ready || finished) return;
        ready = true;
        WritePhase(phase, "ready", mode, started);
        if (!SetTimer(window, kDwellTimer, kDwellMilliseconds, nullptr)) { Fail("dwell timer"); return; }
    }
    void Navigate() {
        if (navigating || finished || !view || !environment) return;
        navigating = true;
        wchar_t* version = nullptr;
        if (SUCCEEDED(environment->get_BrowserVersionString(&version)) && version) {
            std::cout << "BrowserVersion=" << Utf8(version) << std::endl;
            CoTaskMemFree(version);
        }
        const auto mapping = lifecycleView->SetVirtualHostNameToFolderMapping(L"lume.local", ui.c_str(),
            COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS);
        if (FAILED(mapping)) { Fail("virtual host mapping"); return; }
        const HRESULT navigation = view->Navigate(L"https://lume.local/index.html");
        if (FAILED(navigation)) { Fail("navigate"); return; }
        SetTimer(window, kTimeout, 25000, nullptr);
    }
    void Message(const std::wstring& raw) {
        const auto parsed = Json::parse(raw, nullptr, false);
        if (!parsed.is_string()) return;
        const auto text = parsed.get<std::string>();
        std::cout << "PAGE " << text << std::endl;
        if (text == "ready:" + mode) Ready();
        else if (text.rfind("error:", 0) == 0) Fail(text);
    }
    void Close() {
        if (!finished) { finished = true; WritePhase(phase, "complete", mode, started); }
        if (messageRegistered && view) view->remove_WebMessageReceived(messageToken);
        messageRegistered = false;
        lifecycleView.Reset();
        view.Reset();
        controller.Reset();
        environment.Reset();
        if (loader) { FreeLibrary(loader); loader = nullptr; }
    }
};

LRESULT CALLBACK WindowProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    auto* probe = reinterpret_cast<Probe*>(GetWindowLongPtrW(window, GWLP_USERDATA));
    if (message == WM_NCCREATE) {
        probe = static_cast<Probe*>(reinterpret_cast<CREATESTRUCTW*>(lparam)->lpCreateParams);
        SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(probe));
    }
    if (!probe) return DefWindowProcW(window, message, wparam, lparam);
    if (message == WM_TIMER && wparam == kTimeout) { probe->Fail("timeout waiting for ready"); return 0; }
    if (message == WM_TIMER && wparam == kDwellTimer) {
        KillTimer(window, kDwellTimer);
        std::cout << "Ready dwell complete" << std::endl;
        probe->finished = true;
        WritePhase(probe->phase, "complete", probe->mode, probe->started);
        PostQuitMessage(0);
        return 0;
    }
    if (message == WM_APP) { probe->Ready(); return 0; }
    if (message == WM_DESTROY) { KillTimer(window, kTimeout); KillTimer(window, kDwellTimer); PostQuitMessage(0); }
    return DefWindowProcW(window, message, wparam, lparam);
}

int Run(const fs::path& ui, const fs::path& profile, const fs::path& phase, const std::string& mode, const fs::path& fixtureScript) {
    fs::create_directories(profile);
    fs::create_directories(phase.parent_path());
    fs::remove_all(profile);
    fs::create_directories(profile);
    std::error_code ignored; fs::remove(phase, ignored);
    const auto scriptText = ReadFile(fixtureScript);
    if (scriptText.empty()) { std::cerr << "Missing fixture script\n"; return 2; }
    const auto fullScript = Wide("window.__resourceProbeMode = " + Json(mode).dump() + ";\n" + scriptText);
    if (fullScript.empty()) return 2;
    const auto className = L"SilkdeskWebViewRoleProbe" + std::to_wstring(GetCurrentProcessId());
    WNDCLASSEXW cls{sizeof(cls)};
    cls.lpfnWndProc = WindowProc; cls.hInstance = GetModuleHandleW(nullptr); cls.lpszClassName = className.c_str();
    if (!RegisterClassExW(&cls)) return 3;
    Probe probe; probe.phase = phase; probe.profile = profile; probe.mode = mode; probe.ui = ui;
    probe.window = CreateWindowExW(WS_EX_NOACTIVATE, className.c_str(), L"WebView2 role resource probe",
        WS_OVERLAPPEDWINDOW | WS_VISIBLE, 60, 60, 960, 680, nullptr, nullptr, cls.hInstance, &probe);
    if (!probe.window) return 3;
    ShowWindow(probe.window, SW_SHOWNOACTIVATE);
    WritePhase(phase, "starting", mode, probe.started);
    fs::path loaderDirectory = WebViewInstallDirectory();
    const auto environmentStart = StartWebViewEnvironment(probe.loader, loaderDirectory, profile,
        [&probe, fullScript](HRESULT hr, ICoreWebView2Environment* created) {
            if (FAILED(hr) || !created) { probe.Fail("environment"); return; }
            probe.environment.CopyFrom(created);
            auto completed = Handler<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler, HRESULT, ICoreWebView2Controller*>(
                L"{6c4819f3-c9b7-4260-8127-c9f5bde7f68c}", [&probe, fullScript](HRESULT result, ICoreWebView2Controller* controller) {
                    if (FAILED(result) || !controller) { probe.Fail("controller"); return S_OK; }
                    probe.controller.CopyFrom(controller);
                    RECT bounds{48, 48, 912, 632};
                    probe.controller->put_Bounds(bounds);
                    if (FAILED(probe.controller->get_CoreWebView2(probe.view.Put())) || !probe.view) { probe.Fail("core webview"); return S_OK; }
                    if (FAILED(probe.view->QueryInterface(
                            lume::platform::windows::webview_detail::InterfaceId(L"{A0D6DF20-3B92-416D-AA0C-437A9C727857}"),
                            reinterpret_cast<void**>(probe.lifecycleView.Put())))) { probe.Fail("lifecycle mapping interface"); return S_OK; }
                    probe.controller->put_IsVisible(TRUE);
                    auto received = Handler<ICoreWebView2WebMessageReceivedEventHandler, ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs*>(
                        L"{57213f19-00e6-49fa-8e07-898ea01ecbd2}", [&probe](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) {
                            LPWSTR source = nullptr, data = nullptr;
                            if (SUCCEEDED(args->get_Source(&source)) && source &&
                                std::wstring(source).rfind(L"https://lume.local/", 0) == 0 &&
                                SUCCEEDED(args->get_WebMessageAsJson(&data)) && data) probe.Message(data);
                            CoTaskMemFree(source); CoTaskMemFree(data); return S_OK;
                        });
                    if (FAILED(probe.view->add_WebMessageReceived(received.Get(), &probe.messageToken))) { probe.Fail("message handler"); return S_OK; }
                    probe.messageRegistered = true;
                    auto script = Handler<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler, HRESULT, LPCWSTR>(
                        L"{b99369f3-9b11-47b5-bc6f-8e7895fcea17}", [&probe](HRESULT scriptHr, LPCWSTR) {
                            if (FAILED(scriptHr)) { probe.Fail("fixture script"); return S_OK; }
                            probe.Navigate(); return S_OK; });
                    const HRESULT added = probe.view->AddScriptToExecuteOnDocumentCreated(fullScript.c_str(), script.Get());
                    if (FAILED(added)) probe.Fail("register fixture script");
                    return S_OK;
                });
            const HRESULT createdController = probe.environment->CreateCoreWebView2Controller(probe.window, completed.Get());
            if (FAILED(createdController)) probe.Fail("start controller");
        });
    if (environmentStart.status != lume::platform::windows::WebViewEnvironmentStart::Status::Started) {
        std::cerr << "Environment start failed\n"; return 4;
    }
    MSG message{};
    while (GetMessageW(&message, nullptr, 0, 0) > 0) { TranslateMessage(&message); DispatchMessageW(&message); }
    probe.Close();
    DestroyWindow(probe.window);
    return probe.error.empty() ? 0 : 1;
}
}
int main(int argc, char** argv) {
    if (argc != 6) {
        std::cerr << "Usage: webview-role-resource-probe ui-directory profile-directory phase-file mode fixture-script\n";
        return 2;
    }
    const std::string mode = argv[4];
    if (mode != "blank" && mode != "about" && mode != "todo" && mode != "wallpaper") return 2;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    const auto com = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(com)) return 1;
    const int result = Run(fs::u8path(argv[1]), fs::u8path(argv[2]), fs::u8path(argv[3]), mode, fs::u8path(argv[5]));
    CoUninitialize();
    return result;
}
