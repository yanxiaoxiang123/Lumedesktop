#pragma once
#include "platform/windows/taskbar/taskbar_runtime.h"
#include <windows.h>
#include <cstdint>
#include <functional>
#include <memory>

namespace lume::shell {
class TaskbarSession final {
public:
    using Notify = std::function<void(const std::wstring&, bool)>;
    TaskbarSession(HINSTANCE, platform::windows::TaskbarPaths, Notify,
                   settings::IFileStore* = nullptr,
                   platform::windows::TaskbarRuntime::PortFactory = {});
    ~TaskbarSession();
    bool Restore();
    bool Apply(taskbar::Preferences);
    bool RevealForTray();
    taskbar::Preferences Preferences() const;
    std::wstring State() const;
    std::uint64_t Revision() const;
    bool Running() const;
    bool HasWork() const;
    bool HasRecovery() const;
    bool Shutdown();
    // Identity of the taskbar helper owned by this shell instance; zero when
    // the helper is not running or verification uses an injected port.
    taskbar::CoreProcessIdentity OwnedCoreProcess() const;
private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
}  // namespace lume::shell
