#pragma once
#include "apps/shell/desktop_application.h"
#include <string>
#include <string_view>

namespace lume::shell {
// Resolves every per-user path and executable-relative resource once before a
// desktop application is constructed. platform dependencies stay out of State.
void ConfigureDesktopLaunchOptions(DesktopApplicationOptions& options,bool startHidden,
    std::string_view dataMoveError);

// Owns the single-instance mutex for the lifetime of the shell entry point.
class ShellSingleInstance final {
public:
    ShellSingleInstance()=default;
    ~ShellSingleInstance();
    ShellSingleInstance(const ShellSingleInstance&)=delete;
    ShellSingleInstance& operator=(const ShellSingleInstance&)=delete;
    enum class AcquireResult { Primary, AlreadyRunning, Failed };
    AcquireResult Acquire();
    // Asks a running shell to open its manager unless this launch is tray-only.
    void NotifyExisting(bool trayOnly) const;
private:
    void* mutex_=nullptr;
    bool owned_=false;
};
}
