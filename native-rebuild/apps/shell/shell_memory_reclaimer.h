#pragma once
#include <windows.h>
#include <cstdint>
#include <functional>

namespace lume::shell {

struct ProcessMemoryUsage {
    std::uint64_t workingSetBytes = 0;
    std::uint64_t privateBytes = 0;
    bool valid = false;
};

// Samples the current process only. GetCurrentProcess() returns a pseudo-handle
// numerically equal to -1 (INVALID_HANDLE_VALUE); it is still valid here.
ProcessMemoryUsage SampleCurrentProcessMemory() noexcept;

// Trims the current process' working set through its pseudo-handle. Returns
// whether SetProcessWorkingSetSize succeeded.
bool TrimCurrentProcessWorkingSet() noexcept;

enum class OwnedProcessTrimResult {
    Trimmed,
    NoOwnedProcess,
    IdentityChanged,
    OpenFailed,
    TrimFailed,
};

// Trims one owned external process after verifying its creation timestamp.
// The timestamp prevents a recycled PID from trimming an unrelated process.
// `error` receives the failing Win32 error for OpenFailed/TrimFailed.
OwnedProcessTrimResult TrimOwnedProcessWorkingSet(
    std::uint32_t processId, std::uint64_t createdAt, DWORD* error = nullptr) noexcept;

// RAII owner for one Windows thread timer. Windows can assign a different ID
// than a non-zero requested ID for thread timers (SetTimer with hWnd == NULL),
// so Schedule always requests 0, stores the returned ID, and Cancel/KillTimer
// operate on that actual ID. The destructor releases the timer automatically.
class ThreadTimer final {
public:
    ThreadTimer() noexcept = default;
    ~ThreadTimer();
    ThreadTimer(const ThreadTimer&) = delete;
    ThreadTimer& operator=(const ThreadTimer&) = delete;

    bool Schedule(UINT delayMs) noexcept;
    void Cancel() noexcept;
    // Returns true only for the active timer's actual message ID and consumes
    // the one-shot timer.
    bool Consume(WPARAM timerId) noexcept;
    bool Pending() const noexcept { return timerId_ != 0; }
    UINT_PTR Id() const noexcept { return timerId_; }

private:
    UINT_PTR timerId_ = 0;
};

// Owns the shell's background memory reclaim timer and decides whether a
// second reclaim is justified by actual memory pressure. There is no
// unconditional recurring trim: after the one delayed reclaim, a follow-up is
// scheduled only while the working set remains above the pressure threshold.
class ShellMemoryReclaimer final {
public:
    struct Options {
        UINT startupHiddenDelayMs = 3000;
        UINT managerCloseDelayMs = 1200;
        UINT pressureRecheckMs = 30000;
        UINT maxPressureRecheckMs = 300000;
        UINT inputIdleMs = 15000;
        // Releasing real caches happens first; skip a working-set trim when the
        // sampled process is already below this resident-memory floor.
        std::uint64_t trimBenefitThresholdBytes = 8ull << 20;
        std::uint64_t workingSetPressureBytes = 64ull << 20;
    };
    struct Callbacks {
        std::function<ProcessMemoryUsage()> sampleMemory;
        std::function<bool()> canReclaim;
        std::function<bool()> userIdle;
        std::function<void()> releaseCaches;
        std::function<bool()> trimWorkingSet;
    };

    ShellMemoryReclaimer(Callbacks callbacks = {}, Options options = {});
    ~ShellMemoryReclaimer();
    ShellMemoryReclaimer(const ShellMemoryReclaimer&) = delete;
    ShellMemoryReclaimer& operator=(const ShellMemoryReclaimer&) = delete;

    // Schedules the single delayed reclaim for a hidden startup.
    void OnStartupHidden();
    // Cancels any pending reclaim when the manager opens again.
    void OnManagerOpened();
    // Schedules exactly one delayed reclaim after the manager closes.
    void OnManagerClosed();
    // Returns true when the WM_TIMER message belongs to this reclaimer.
    bool HandleTimer(WPARAM timerId);
    // Kills any pending timer; safe to call repeatedly.
    void Shutdown();
    bool Pending() const noexcept { return timer_.Pending(); }

private:
    enum class Reason { None, StartupHidden, ManagerClose, Pressure };

    void Arm(UINT delayMs, Reason reason) noexcept;
    void Reclaim();
    void SchedulePressureRecheckIfNeeded();
    ProcessMemoryUsage Sample() const;
    bool CanReclaim() const;
    bool Idle() const;

    Callbacks callbacks_;
    Options options_;
    ThreadTimer timer_;
    Reason reason_ = Reason::None;
    UINT pressureDelayMs_ = 0;
};

}  // namespace lume::shell
