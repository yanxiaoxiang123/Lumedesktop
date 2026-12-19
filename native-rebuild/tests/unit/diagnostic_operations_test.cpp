#include "apps/shell/diagnostic_operations.h"
#include "apps/shell/desktop_state_summary.h"
#include <iostream>

using namespace lume;
namespace {
int failures = 0;
void Check(bool ok, const char* what) { if (!ok) { std::cerr << "FAIL: " << what << '\n'; ++failures; } }
}

int main() {
    using ui::PageCommand;
    const auto module = [](PageCommand c) { return shell::DiagnosticModule(c).value_or("-"); };
    Check(module(PageCommand::ClockEnable) == "clock" && module(PageCommand::ClockReset) == "clock", "clock range");
    Check(module(PageCommand::CalendarEnable) == "calendar", "calendar range");
    Check(module(PageCommand::CalendarTextColor) == "-" && module(PageCommand::CalendarHighlightColor) == "-" && module(PageCommand::CalendarPanelColor) == "-", "calendar colours excluded");
    Check(module(PageCommand::WeatherCityNanjing) == "weather" && module(PageCommand::WeatherLocationSettings) == "-", "weather");
    Check(module(PageCommand::DockLaunchpadIconScaleLast) == "dock" && module(PageCommand::TaskbarReset) == "taskbar", "dock, taskbar");
    Check(module(PageCommand::DockShowRunningOn) == "dock" && module(PageCommand::DockShowRunningOff) == "dock", "running section commands retain Dock diagnostics");
    Check(module(PageCommand::Ready) == "-" && module(PageCommand::Invalid) == "-", "non-module commands");
    Check(shell::DiagnosticModuleForMessage({{"type", "settings"}}) == "clock", "clock settings message");
    Check(shell::DiagnosticModuleForMessage({{"type", "calendar-settings"}}) == "calendar", "calendar settings message");
    Check(shell::DiagnosticModuleForMessage({{"type", "dock-state"}}) == "dock", "state suffix");
    Check(shell::DiagnosticModuleForMessage({{"type", "-state"}}) == "-state", "bare suffix kept");
    Check(shell::LatestEventIdentity(nlohmann::json::object()).empty(), "no events");
    Check(shell::LatestEventIdentity({{"events", {{{"module", "dock"}, {"kind", "error"}, {"firstAt", 5}, {"error", "x"}}}}}) ==
          "dock|error|5|x|1", "event identity");
    const auto summary=shell::SummarizeStateLog(
        L"{\"type\":\"dock-state\",\"nested\":{\"error\":\"nested\"},\"enabled\":true,\"error\":\"dock-not-running\"}");
    Check(summary && summary->type=="dock-state" && summary->signature==" error=dock-not-running enabled=true",
        "shallow state summary ignores nested health fields and preserves order");
    const auto ignored=shell::SummarizeStateLog(L"{\"type\":\"dock-state\",\"payload\":\"unterminated}");
    Check(!ignored,"malformed state messages are ignored without throwing");
    const auto nonState=shell::SummarizeStateLog(L"{\"type\":\"navigate\",\"error\":\"save\"}");
    Check(!nonState,"non-state messages do not enter the transition log");
    if (!failures) std::cout << "diagnostic operations passed\n";
    return failures ? 1 : 0;
}
