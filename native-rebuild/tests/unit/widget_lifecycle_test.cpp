#include "apps/shell/music_widget_timer.h"
#include "apps/shell/widget_options.h"
#include "apps/shell/widget_session_common.h"
#include <cstdlib>
#include <iostream>

using namespace lume;
namespace {
void Check(bool ok, const char* what) {
    if (!ok) { std::cerr << what << '\n'; std::exit(1); }
}
constexpr widget::Limits limits{400,190,320,152,720,720};
struct Window {
    bool layer = false;
    bool PlacementFailed() const { return layer; }
    widget::Preferences PreferredBounds() {
        auto bounds = widget::Defaults(limits);
        bounds.x = 42;
        bounds.width = 721;
        return bounds;
    }
};
struct Store {
    bool fail = false;
    bool Save(const std::string&, const widget::Preferences&) const { return !fail; }
};
struct Session {
    bool stopped = false, applying = false, failStart = false, failRollback = false, running = false;
    Window window;
    Store store;
    std::string path;
    std::wstring error;
    widget::LoadedPreferences loaded;
    widget::Preferences prefs = widget::Defaults(limits);
    bool Runtime(const widget::Preferences& value) {
        Check(applying, "reentrant updates suppressed");
        if (value.enabled ? failStart : failRollback) return false;
        running = value.enabled;
        return true;
    }
    void StopRuntime() { running = false; }
};
void Lifecycle() {
    using namespace shell::widget_session;
    Session s;
    auto next = s.prefs;
    next.enabled = true;
    Check(RestoreWindow(s) && !s.running, "disabled restore");
    s.store.fail = true;
    Check(!ApplyWindow(s,next,limits) && !s.running && s.error == L"save" && !s.applying, "save rollback");
    s.failRollback = true;
    Check(!ApplyWindow(s,next,limits) && s.error == L"rollback", "rollback error");
    s.store.fail = false;
    s.failStart = true;
    Check(!ApplyWindow(s,next,limits,RuntimeError::KeepOriginal) && s.error == L"runtime", "performance failure policy");
    Check(!ApplyWindow(s,next,limits) && s.error == L"rollback", "todo and almanac failure policy");
    s.window.layer = true;
    Check(!ApplyWindow(s,next,limits) && s.error == L"layer", "placement error");
    s.failStart = s.failRollback = s.window.layer = false;
    Check(ApplyWindow(s,next,limits) && s.running && s.prefs.x == 42 && s.prefs.width == 720 &&
          s.loaded.state == widget::LoadState::Loaded && s.error.empty(), "commit preferred bounds");
    s.failStart = true;
    Check(!RestoreWindow(s) && !s.running && !s.applying, "restore failure cleanup");
    s.stopped = true;
    Check(!RestoreWindow(s) && !ApplyWindow(s,next,limits), "no restart after shutdown");
}
void Options() {
    namespace options = shell::widget_options;
    struct Files final : settings::IFileStore {
        std::string data, pending;
        bool failWrite = false, failRename = false;
        bool Read(const std::string& path, std::string& value) const override {
            if (!Exists(path)) return false;
            value=data;
            return true;
        }
        bool Exists(const std::string& path) const override { return path=="look" && !data.empty(); }
        bool Write(const std::string& path, const std::string& value) override {
            Check(path=="look.tmp","widget options written to staging");
            pending=value;
            return !failWrite;
        }
        bool Rename(const std::string& from, const std::string& to) override {
            Check(from=="look.tmp" && to=="look","replace correct option file");
            if (failRename) return false;
            data.swap(pending);
            pending.clear();
            return true;
        }
        bool Remove(const std::string& path) override {
            Check(path=="look.tmp","only clean staging");
            pending.clear();
            return true;
        }
    } files;
    const nlohmann::json values={{"style",2},{"alpha",256},{"enabled",true},{"invalid","true"},{"time",4.5}};
    Check(options::Save(files,"",values) && files.data.empty(),"settings without persistence");
    Check(options::Save(files,"look",values),"save additional widget options");
    const auto parsed=options::Read(files,"look",files.data.size());
    Check(parsed==values && !options::Read(files,"look",files.data.size()-1).is_object(),"bounds and round trip");
    int style=1,alpha=50;
    bool enabled=false;
    options::Integer(parsed,"style",1,2,style);
    options::Integer(parsed,"alpha",0,255,alpha);
    options::Integer(parsed,"time",0,255,alpha);
    options::Integer(parsed,"other",0,255,alpha);
    options::Boolean(parsed,"enabled",enabled);
    options::Boolean(parsed,"invalid",enabled);
    Check(style==2 && alpha==50 && enabled,"invalid fields keep existing defaults");
    files.failWrite=true;
    Check(!options::Save(files,"look",nullptr) && files.pending.empty(),"write failed");
    files.failWrite=false;
    files.failRename=true;
    Check(!options::Save(files,"look",nullptr) && files.pending.empty() && files.data==values.dump(),"rename failed");
    files.data="{";
    Check(!options::Read(files,"look",1024).is_object(),"malformed settings");
    const std::wstring title=L"\u65e5\"\\\n\U0001F680";
    Check(options::Quoted(title)==L"\"\u65e5\\\"\\\\\\u000a\U0001F680\"" &&
          options::Quoted(L"")==L"\"\"","quoted filenames and titles");
}
void Media() {
    int calls = 0;
    shell::MusicWidgetTimer timer([&]{ ++calls; });
    timer.Sync(false,false,false);
    Check(!timer.Active(), "idle desktop");
    timer.Sync(true,false,false);
    timer.Sync(true,false,false);
    Check(timer.Active(), "primary or extra starts one timer");
    MSG msg{};
    const auto until = GetTickCount64()+3500;
    while (!calls && GetTickCount64()<until) {
        if (PeekMessageW(&msg,nullptr,WM_TIMER,WM_TIMER,PM_REMOVE)) DispatchMessageW(&msg);
        else MsgWaitForMultipleObjects(0,nullptr,FALSE,50,QS_TIMER);
    }
    Check(calls == 1, "media tick dispatched");
    timer.Sync(true,true,false);
    Check(!timer.Active(), "game idle stops timer");
    DispatchMessageW(&msg);
    Check(calls == 1, "ignore stale callback");
    timer.Sync(true,false,false);
    Check(timer.Active(), "resume");
    timer.Sync(false,false,false);
    Check(!timer.Active(), "last widget closed");
    timer.Sync(true,false,false);
    timer.Sync(true,false,true);
    Check(!timer.Active(), "shutdown");
}
}
int main() {
    Options();
    Lifecycle();
    Media();
    std::cout << "isolated widget options, lifecycle and media timer passed\n";
}
