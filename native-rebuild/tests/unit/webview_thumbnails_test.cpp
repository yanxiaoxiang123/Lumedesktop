// Closing the manager must not wait for a thumbnail read blocked in the
// threadpool. A late decode also must not post to the old window.
#include "platform/windows/webview_thumbnails.h"
#include <winioctl.h>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>

namespace {
namespace fs = std::filesystem;
void Expect(bool ok, const char* message) { if (!ok) throw std::runtime_error(message); }
using lume::platform::windows::WebViewThumbnails;

// Hold a level-1 oplock on the fixture so the thumbnail worker's synchronous
// open blocks until Release() is called from another thread.
struct ReadGate {
    HANDLE file = INVALID_HANDLE_VALUE;
    OVERLAPPED operation{};
    bool outstanding = false;
    explicit ReadGate(const fs::path& path) {
        DWORD error = ERROR_SUCCESS;
        for (int attempt = 0; attempt < 20; ++attempt) {
            operation = {};
            operation.hEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
            Expect(operation.hEvent != nullptr, "create isolated file-read gate event");
            file = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                nullptr, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
            if (file != INVALID_HANDLE_VALUE) {
                DWORD returned = 0;
                const auto ok = DeviceIoControl(file, FSCTL_REQUEST_OPLOCK_LEVEL_1, nullptr, 0, nullptr, 0,
                    &returned, &operation);
                error = ok ? ERROR_SUCCESS : GetLastError();
                if (error == ERROR_IO_PENDING) { outstanding = true; return; }
            } else error = GetLastError();
            Release();
            if (error != ERROR_OPLOCK_NOT_GRANTED && error != ERROR_SHARING_VIOLATION) break;
            Sleep(20);
        }
        throw std::runtime_error("request isolated file-read oplock: " + std::to_string(error));
    }
    ~ReadGate() { Release(); }
    ReadGate(const ReadGate&) = delete;
    ReadGate& operator=(const ReadGate&) = delete;
    bool Blocked() const { return WaitForSingleObject(operation.hEvent, 0) == WAIT_OBJECT_0; }
    void Release() {
        if (file != INVALID_HANDLE_VALUE) {
            if (outstanding) {
                CancelIoEx(file, &operation);
                DWORD ignored = 0;
                GetOverlappedResult(file, &operation, &ignored, TRUE);
                outstanding = false;
            }
            CloseHandle(file);
            file = INVALID_HANDLE_VALUE;
        }
        if (operation.hEvent) { CloseHandle(operation.hEvent); operation.hEvent = nullptr; }
    }
};
bool PumpReady() {
    MSG message{};
    while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
        if (message.message == WebViewThumbnails::Ready) return true;
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return false;
}
}
int main() {
    const auto fixtureRoot = fs::absolute(fs::current_path() / "build-artifacts" / "fixtures");
    const auto root = fixtureRoot / ("lume-webview-thumbnails-test-" +
        std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    fs::create_directories(root);
    try {
        const auto file = root / "custom-100-1.jpg";
        { std::ofstream output(file, std::ios::binary); output << "abc"; }
        const HWND target = CreateWindowExW(0, L"STATIC", L"Thumbnail gate probe", 0, 0, 0, 0, 0,
            HWND_MESSAGE, 0, GetModuleHandleW(nullptr), nullptr);
        Expect(target != nullptr, "isolated message-only window");
        const auto request = LR"({"version":1,"scope":"wallpaper-card","action":"load","token":1,"file":"custom-100-1.jpg","width":256,"height":144})";
        {
            ReadGate gate(file);
            WebViewThumbnails thumbnails;
            Expect(thumbnails.Handle(request, target, root.wstring(), [](const auto&) { return 3; }, nullptr),
                "valid load request starts the worker");
            const auto deadline = GetTickCount64() + 3000;
            while (!gate.Blocked() && GetTickCount64() < deadline) Sleep(1);
            Expect(gate.Blocked(), "thumbnail worker blocks on the gated file");
            std::thread release([&] { Sleep(600); gate.Release(); });
            const auto started = GetTickCount64();
            thumbnails.Cancel();
            thumbnails.Stop();
            const auto elapsed = GetTickCount64() - started;
            release.join();
            Expect(elapsed < 300, "cancelling and stopping does not wait for blocked thumbnail I/O");
            // Let the background cleanup finish. A late decode must not post to
            // the detached window.
            Sleep(250);
            while (PumpReady()) {}
            Expect(!PumpReady(), "a late thumbnail decode does not notify the closed window");
        }
        {
            // Reopening while the previous cleanup is still finishing starts a
            // fresh instance without sharing its state.
            ReadGate gate(file);
            WebViewThumbnails first;
            Expect(first.Handle(request, target, root.wstring(), [](const auto&) { return 3; }, nullptr),
                "first instance starts before reopen");
            const auto deadline = GetTickCount64() + 3000;
            while (!gate.Blocked() && GetTickCount64() < deadline) Sleep(1);
            Expect(gate.Blocked(), "first instance blocks on the gated file");
            first.Stop();
            WebViewThumbnails second;
            std::thread release([&] { Sleep(200); gate.Release(); });
            const auto request2 = LR"({"version":1,"scope":"wallpaper-card","action":"load","token":2,"file":"custom-100-1.jpg","width":256,"height":144})";
            Expect(second.Handle(request2, target, root.wstring(), [](const auto&) { return 3; }, nullptr),
                "reopened instance accepts requests");
            bool ready = false;
            const auto readyDeadline = GetTickCount64() + 3000;
            while (!ready && GetTickCount64() < readyDeadline) { ready = PumpReady(); Sleep(1); }
            release.join();
            Expect(ready, "reopened instance still receives its completion notification");
            second.Deliver(nullptr, nullptr);
            second.Stop();
        }
        DestroyWindow(target);
    } catch (...) {
        std::error_code ignored;
        fs::remove_all(root, ignored);
        throw;
    }
    std::error_code ignored;
    fs::remove_all(root, ignored);
    std::cout << "webview thumbnails close tests passed\n";
    return 0;
}
