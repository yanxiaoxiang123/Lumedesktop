#include "platform/windows/webview_page_window.h"
#include "vendor/nlohmann/json.hpp"
#include <iostream>
#include <string>

namespace {
lume::platform::windows::WebViewPageWindow* active = nullptr;
bool timedOut = false;
void CALLBACK Deadline(HWND, UINT, UINT_PTR timer, DWORD) {
    KillTimer(nullptr, timer);
    timedOut = true;
    if (active) active->RequestClose();
}
}

int main() {
    using namespace lume;
    platform::windows::WebViewPageWindow window;
    active = &window;
    int settings = 0, account = 0, todo = 0;
    bool valid = true;
    std::string mixed;
    for (int index = 0; index < 3000; ++index) mixed += u8"中😀";
    mixed += u8"\n\\\"";
    window.ConfigureApplicationCommands([&](std::wstring_view message) {
        const auto json = nlohmann::json::parse(message);
        const auto scope = json.value("scope", "");
        const auto action = json.value("action", "");
        // Ignore any fallback reads while testing the deferred message queue.
        if (action == "snapshot" && (scope == "app-settings" || scope == "account" || scope == "todo-board")) return;
        if (scope == "app-settings") {
            valid = valid && action == "language" && json.value("value", "") == "en";
            ++settings;
        } else if (scope == "account") {
            valid = valid && action == "login" && !json.contains("value");
            ++account;
        } else if (scope == "todo-board") {
            const auto requestId = json.value("requestId", 0u);
            const auto notes = json.value("notes", std::string{});
            if (requestId == 77) valid = valid && action == "add" && notes == std::string(9000, 'a');
            else if (requestId == 78) valid = valid && action == "add" && notes == std::string(4500, '"');
            else if (requestId == 79) valid = valid && action == "add" && notes == mixed;
            else valid = false;
            ++todo;
        } else valid = false;
        if (settings == 1 && account == 1 && todo == 3) window.RequestClose();
    });
    const auto timer = SetTimer(nullptr, 0, 12000, Deadline);
    const auto result = window.Run(GetModuleHandleW(nullptr), [](ui::PageCommand) {
        return std::wstring{};
    }, true, LR"JS(
        chrome.webview.postMessage({version:1,scope:"account",action:"login",value:"x".repeat(9000)});
        chrome.webview.postMessage({version:1,scope:"app-settings",action:"language",value:"en"});
        chrome.webview.postMessage({version:1,scope:"account",action:"login"});
        chrome.webview.postMessage({version:1,scope:"todo-board",action:"add",requestId:77,title:"long",date:"2026-11-12",notes:"a".repeat(9000)});
        chrome.webview.postMessage({version:1,scope:"todo-board",action:"add",requestId:78,title:"quotes",date:"2026-11-12",notes:"\"".repeat(4500)});
        chrome.webview.postMessage({version:1,scope:"todo-board",action:"add",requestId:79,title:"mixed",date:"2026-11-12",notes:"中😀".repeat(3000)+"\n\\\""});
    )JS");
    KillTimer(nullptr, timer);
    active = nullptr;
    if (result || timedOut || !valid || settings != 1 || account != 1 || todo != 3) {
        std::cerr << "FAIL: trusted bounded application messages were not deferred exactly once"
                  << " settings=" << settings << " account=" << account << " todo=" << todo
                  << " valid=" << valid << " timedOut=" << timedOut << " result=" << result << '\n';
        return 1;
    }
    std::cout << "PASS: real WebView2 dispatches bounded settings/account messages and long to-do edits outside COM events\n";
    return 0;
}
