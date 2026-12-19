#include "apps/shell/shell_memory_reclaimer.h"
#include <psapi.h>
#include <algorithm>
#include <utility>

namespace lume::shell {
namespace {
std::uint64_t Ticks(const FILETIME& value) noexcept {
    return (static_cast<std::uint64_t>(value.dwHighDateTime) << 32) | value.dwLowDateTime;
}
UINT NextPressureDelay(UINT current, UINT maximum) noexcept {
    const auto ceiling = std::max(current, maximum);
    if (current > ceiling / 2) return ceiling;
    return std::min(ceiling, std::max<UINT>(1, current * 2));
}
}
ProcessMemoryUsage SampleCurrentProcessMemory() noexcept {
    PROCESS_MEMORY_COUNTERS_EX counters{};
    counters.cb = sizeof(counters);
    if (!GetProcessMemoryInfo(GetCurrentProcess(),
            reinterpret_cast<PROCESS_MEMORY_COUNTERS*>(&counters), sizeof(counters))) return {};
    return {counters.WorkingSetSize, counters.PrivateUsage, true};
}
bool TrimCurrentProcessWorkingSet() noexcept {
    // GetCurrentProcess() returns (HANDLE)-1, which equals INVALID_HANDLE_VALUE
    // numerically, but it is a valid pseudo-handle for SetProcessWorkingSetSize.
    // Never filter the current process through the INVALID_HANDLE_VALUE check;
    // only external handles need the real-handle validation below.
    return SetProcessWorkingSetSize(GetCurrentProcess(),
        static_cast<SIZE_T>(-1), static_cast<SIZE_T>(-1)) != FALSE;
}
OwnedProcessTrimResult TrimOwnedProcessWorkingSet(
    std::uint32_t processId, std::uint64_t createdAt, DWORD* error) noexcept {
    if (!processId) return OwnedProcessTrimResult::NoOwnedProcess;
    if (error) *error = ERROR_SUCCESS;
    if (!createdAt) return OwnedProcessTrimResult::IdentityChanged;
    const HANDLE process = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_SET_QUOTA, FALSE, processId);
    if (!process) {
        const DWORD code = GetLastError();
        if (error) *error = code;
        // The owned helper can exit between identity sampling and OpenProcess.
        return code == ERROR_INVALID_PARAMETER ? OwnedProcessTrimResult::NoOwnedProcess
                                               : OwnedProcessTrimResult::OpenFailed;
    }
    FILETIME created{}, exited{}, kernel{}, user{};
    const bool known = GetProcessTimes(process, &created, &exited, &kernel, &user) != FALSE;
    if (!known || Ticks(created) != createdAt) {
        CloseHandle(process);
        return OwnedProcessTrimResult::IdentityChanged;
    }
    const bool trimmed = SetProcessWorkingSetSize(process,
        static_cast<SIZE_T>(-1), static_cast<SIZE_T>(-1)) != FALSE;
    const DWORD code = trimmed ? ERROR_SUCCESS : GetLastError();
    CloseHandle(process);
    if (!trimmed) {
        if (error) *error = code;
        return OwnedProcessTrimResult::TrimFailed;
    }
    return OwnedProcessTrimResult::Trimmed;
}
ThreadTimer::~ThreadTimer() { Cancel(); }
bool ThreadTimer::Schedule(UINT delayMs) noexcept {
    Cancel();
    if (!delayMs) delayMs = 1;
    // Requesting ID 0 lets Windows choose an ID. Always store and use the
    // returned value: Windows may ignore a non-zero requested thread-timer ID
    // and generate a different one, which would make both WM_TIMER matching and
    // KillTimer fail.
    const auto id = SetTimer(nullptr, 0, delayMs, nullptr);
    if (!id) return false;
    timerId_ = id;
    return true;
}
void ThreadTimer::Cancel() noexcept {
    if (!timerId_) return;
    KillTimer(nullptr, timerId_);
    timerId_ = 0;
}
bool ThreadTimer::Consume(WPARAM timerId) noexcept {
    if (!timerId_ || timerId != timerId_) return false;
    KillTimer(nullptr, timerId_);
    timerId_ = 0;
    return true;
}
ShellMemoryReclaimer::ShellMemoryReclaimer(Callbacks callbacks, Options options)
    : callbacks_(std::move(callbacks)), options_(options),
      pressureDelayMs_(std::max<UINT>(1, options.pressureRecheckMs)) {}
ShellMemoryReclaimer::~ShellMemoryReclaimer() { Shutdown(); }
void ShellMemoryReclaimer::OnStartupHidden() {
    pressureDelayMs_ = std::max<UINT>(1, options_.pressureRecheckMs);
    Arm(options_.startupHiddenDelayMs, Reason::StartupHidden);
}
void ShellMemoryReclaimer::OnManagerOpened() { Shutdown(); }
void ShellMemoryReclaimer::OnManagerClosed() {
    pressureDelayMs_ = std::max<UINT>(1, options_.pressureRecheckMs);
    Arm(options_.managerCloseDelayMs, Reason::ManagerClose);
}
void ShellMemoryReclaimer::Arm(UINT delayMs, Reason reason) noexcept {
    reason_ = reason;
    if (!timer_.Schedule(std::max<UINT>(1, delayMs))) reason_ = Reason::None;
}
void ShellMemoryReclaimer::Shutdown() {
    timer_.Cancel();
    reason_ = Reason::None;
}
ProcessMemoryUsage ShellMemoryReclaimer::Sample() const {
    return callbacks_.sampleMemory ? callbacks_.sampleMemory() : ProcessMemoryUsage{};
}
bool ShellMemoryReclaimer::CanReclaim() const {
    return !callbacks_.canReclaim || callbacks_.canReclaim();
}
bool ShellMemoryReclaimer::Idle() const {
    return !callbacks_.userIdle || callbacks_.userIdle();
}
void ShellMemoryReclaimer::Reclaim() {
    // Release actual caches/images/temporary data before spending a working-set
    // trim, then evaluate whether trimming has meaningful resident pages to
    // release.
    if (callbacks_.releaseCaches) callbacks_.releaseCaches();
    const auto before = Sample();
    if (before.valid && before.workingSetBytes < options_.trimBenefitThresholdBytes) return;
    if (callbacks_.trimWorkingSet) callbacks_.trimWorkingSet();
}
void ShellMemoryReclaimer::SchedulePressureRecheckIfNeeded() {
    if (reason_ != Reason::None) return;
    const auto sample = Sample();
    if (!sample.valid || sample.workingSetBytes < options_.workingSetPressureBytes) return;
    const UINT delay = std::max<UINT>(1, pressureDelayMs_);
    reason_ = Reason::Pressure;
    if (!timer_.Schedule(delay)) {
        reason_ = Reason::None;
        return;
    }
    pressureDelayMs_ = NextPressureDelay(delay, options_.maxPressureRecheckMs);
}
bool ShellMemoryReclaimer::HandleTimer(WPARAM timerId) {
    if (!timer_.Consume(timerId)) return false;
    const auto reason = std::exchange(reason_, Reason::None);
    if (reason == Reason::None) return true;
    if (!CanReclaim()) return true;
    if (reason == Reason::Pressure) {
        const auto sample = Sample();
        if (!sample.valid || sample.workingSetBytes < options_.workingSetPressureBytes) return true;
        // Under real pressure but the user is active: do not trim now. Check
        // again later with backoff instead of running an unconditional trim.
        if (!Idle()) {
            SchedulePressureRecheckIfNeeded();
            return true;
        }
        Reclaim();
        SchedulePressureRecheckIfNeeded();
        return true;
    }
    Reclaim();
    SchedulePressureRecheckIfNeeded();
    return true;
}

}  // namespace lume::shell
