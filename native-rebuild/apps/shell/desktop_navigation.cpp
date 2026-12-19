#include "apps/shell/desktop_navigation.h"
#include "platform/windows/text_util.h"
#include <utility>

namespace lume::shell {
void ManagerNavigationMessage::Request(ManagerPage page) { pending_=page; }
void ManagerNavigationMessage::SelectIslandSection(std::string section) {
    islandSection_=std::move(section);
}
void ManagerNavigationMessage::RequestDiagnostics() { openDiagnostics_=true; }
std::wstring ManagerNavigationMessage::Consume(bool diagnosticsEnabled) {
    if (!pending_) return {};
    const auto page=*std::exchange(pending_,std::nullopt);
    if (page==ManagerPage::Default) return {};
    if (page==ManagerPage::DynamicIsland) {
        const auto section=std::exchange(islandSection_,{});
        return L"{\"version\":1,\"type\":\"navigate\",\"page\":\"dynamicIsland\",\"section\":\""+
            lume::text::Wide(section)+L"\"}";
    }
    if (page==ManagerPage::ApplicationSettings||page==ManagerPage::About) {
        const auto section=page==ManagerPage::About?L"about":
            openDiagnostics_?(diagnosticsEnabled?L"diagnostics":L"support"):L"general";
        openDiagnostics_=false;
        return L"{\"version\":1,\"type\":\"navigate\",\"page\":\"applicationSettings\",\"section\":\""+
            std::wstring(section)+L"\"}";
    }
    const wchar_t* name=L"clock";
    switch (page) {
    case ManagerPage::TodayTodo: name=L"todayTodo"; break;
    case ManagerPage::Calendar: name=L"calendar"; break;
    case ManagerPage::Performance: name=L"performance"; break;
    case ManagerPage::Pomodoro: name=L"pomodoro"; break;
    case ManagerPage::Countdown: name=L"countdown"; break;
    case ManagerPage::Moments: name=L"moments"; break;
    case ManagerPage::Spectrum: name=L"spectrum"; break;
    case ManagerPage::Almanac: name=L"almanac"; break;
    case ManagerPage::Weather: name=L"weather"; break;
    case ManagerPage::Organizer: name=L"organizer"; break;
    case ManagerPage::Icons: name=L"icons"; break;
    case ManagerPage::Taskbar: name=L"taskbar"; break;
    case ManagerPage::MusicDesktop: name=L"musicDesktop"; break;
    case ManagerPage::Dock: name=L"dock"; break;
    case ManagerPage::Clock: name=L"clock"; break;
    default: break;
    }
    return L"{\"version\":1,\"type\":\"navigate\",\"page\":\""+std::wstring(name)+L"\"}";
}
}
