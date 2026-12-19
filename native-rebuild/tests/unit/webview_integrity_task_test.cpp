#include "platform/windows/webview_integrity_task.h"
#include <windows.h>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <thread>

namespace {
namespace fs=std::filesystem;
using namespace lume::platform::windows;
void Expect(bool value,const char* message){if(!value)throw std::runtime_error(message);}
WebViewIntegritySnapshot WaitFor(WebViewIntegrityTask& task) {
    WebViewIntegritySnapshot snapshot;
    const auto deadline=std::chrono::steady_clock::now()+std::chrono::seconds(20);
    while(std::chrono::steady_clock::now()<deadline) {
        task.Snapshot(snapshot);
        if(snapshot.done)return snapshot;
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
    }
    throw std::runtime_error("integrity task did not finish");
}
}
int main() {
    wchar_t executable[32768]{};GetModuleFileNameW(nullptr,executable,32768);
    const auto ui=fs::path(executable).parent_path()/L"ui";
    try {
        auto first=WebViewIntegrityTask::Start(ui,ui.parent_path()/L"ui-recovery",{},false);
        Expect(first!=nullptr,"background verification starts");
        auto second=WebViewIntegrityTask::Start(ui,ui.parent_path()/L"ui-recovery",{},false);
        Expect(second!=nullptr,"second observer attaches to verification");
        if(!first->Done())Expect(first==second,"only an in-flight verification is shared");
        const auto snapshot=WaitFor(*first);
        Expect(snapshot.bootReady&&snapshot.boot.directory==ui,"startup files report a usable UI directory");
        Expect(snapshot.result.directory==ui&&!snapshot.result.recovered&&!snapshot.result.cancelled,
            "healthy verification completes without recovery");
        Expect(snapshot.result.filesChecked==BuiltUiManifest().size(),
            "healthy staged check hashes every manifest file exactly once");
        auto third=WebViewIntegrityTask::Start(ui,ui.parent_path()/L"ui-recovery",{},false);
        Expect(third!=nullptr&&third!=first,"a completed check is never reused across opens");
        third->Cancel();
        third.reset(); // destructor cancels and joins, never a detached worker
        std::cout << "webview integrity task lifecycle passed\n";
    } catch(const std::exception& error) {
        std::cerr<<"FAIL: "<<error.what()<<'\n';return 1;
    }
}
