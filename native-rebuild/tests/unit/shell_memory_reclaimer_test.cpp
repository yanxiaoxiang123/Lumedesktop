#include "apps/shell/shell_memory_reclaimer.h"
#include <windows.h>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <functional>
#include <iostream>
#include <mutex>
#include <string>
#include <vector>

namespace {
using namespace lume::shell;
bool passed = true;
void Check(bool ok, const char* reason) {
    if (!ok) {
        passed = false;
        std::cerr << "FAIL: " << reason << '\n';
    }
}
void Pump(ShellMemoryReclaimer* reclaimer, DWORD millis) {
    const auto until = GetTickCount64() + millis;
    do {
        MSG message{};
        while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
            if (message.message == WM_TIMER && !message.hwnd && reclaimer &&
                reclaimer->HandleTimer(message.wParam)) continue;
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        Sleep(2);
    } while (GetTickCount64() < until);
}
bool WaitFor(ShellMemoryReclaimer& reclaimer, const std::function<bool()>& condition, DWORD timeout = 1500) {
    const auto until = GetTickCount64() + timeout;
    do {
        Pump(&reclaimer, 1);
        if (condition()) return true;
    } while (GetTickCount64() < until);
    return false;
}
void TimerIdentity() {
    MSG queue{};
    PeekMessageW(&queue, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
    {
        ThreadTimer timer;
        Check(timer.Schedule(30), "thread timer schedules with OS-assigned id");
        const auto actual = timer.Id();
        Check(actual != 0 && timer.Pending(), "thread timer stores the returned id");
        UINT_PTR delivered = 0;
        const auto until = GetTickCount64() + 500;
        while (!delivered && GetTickCount64() < until) {
            MSG message{};
            while (PeekMessageW(&message, nullptr, WM_TIMER, WM_TIMER, PM_REMOVE)) {
                if (!message.hwnd) { delivered = message.wParam; break; }
                DispatchMessageW(&message);
            }
            Sleep(2);
        }
        Check(delivered == actual, "WM_TIMER carries the actual OS-assigned id, not a requested constant");
        Check(timer.Consume(delivered), "timer consumes its actual id");
        Check(!timer.Pending(), "one-shot timer stops after consuming its message");
    }
    {
        // A pending timer must be destroyed with its RAII owner.
        {
            ThreadTimer timer;
            Check(timer.Schedule(40), "schedule timer for destructor cancellation");
        }
        bool stale = false;
        const auto until = GetTickCount64() + 120;
        while (GetTickCount64() < until) {
            MSG message{};
            while (PeekMessageW(&message, nullptr, WM_TIMER, WM_TIMER, PM_REMOVE)) {
                if (!message.hwnd) stale = true;
                else DispatchMessageW(&message);
            }
            Sleep(2);
        }
        Check(!stale, "timer destructor kills the pending thread timer");
    }
}
void MemoryHelpers() {
    Check(SampleCurrentProcessMemory().valid, "current process memory sample is readable");
    const auto usage = SampleCurrentProcessMemory();
    Check(usage.valid && usage.workingSetBytes > 0 && usage.privateBytes > 0,
          "current process memory sample reports working set and private bytes");
    Check(TrimCurrentProcessWorkingSet(), "current process pseudo-handle trims without INVALID_HANDLE_VALUE filtering");
    Check(TrimOwnedProcessWorkingSet(0, 1) == OwnedProcessTrimResult::NoOwnedProcess,
          "missing owned helper identity is a no-op");
    FILETIME created{}, exited{}, kernel{}, user{};
    Check(GetProcessTimes(GetCurrentProcess(), &created, &exited, &kernel, &user) != FALSE,
          "read own creation timestamp");
    const std::uint64_t createdAt =
        (static_cast<std::uint64_t>(created.dwHighDateTime) << 32) | created.dwLowDateTime;
    Check(TrimOwnedProcessWorkingSet(GetCurrentProcessId(), createdAt + 1) ==
              OwnedProcessTrimResult::IdentityChanged,
          "a mismatched creation timestamp never trims a recycled pid");
    Check(TrimOwnedProcessWorkingSet(GetCurrentProcessId(), createdAt) == OwnedProcessTrimResult::Trimmed,
          "matching owned process identity trims the target process");
}
struct FakeReclaimer {
    mutable std::mutex mutex;
    ProcessMemoryUsage sample{200ull << 20, 80ull << 20, true};
    bool canReclaim = true, idle = true;
    int releases = 0, trims = 0;
    std::vector<std::string> events;
    ShellMemoryReclaimer::Callbacks Callbacks() {
        return {
            [this] {
                std::lock_guard<std::mutex> lock(mutex);
                return sample;
            },
            [this] {
                std::lock_guard<std::mutex> lock(mutex);
                return canReclaim;
            },
            [this] {
                std::lock_guard<std::mutex> lock(mutex);
                return idle;
            },
            [this] {
                std::lock_guard<std::mutex> lock(mutex);
                ++releases;
                events.push_back("release");
            },
            [this] {
                std::lock_guard<std::mutex> lock(mutex);
                ++trims;
                events.push_back("trim");
                if (sample.workingSetBytes > sample.privateBytes)
                    sample.workingSetBytes = 30ull << 20; // trim helped
                return true;
            },
        };
    }
    int Releases() { std::lock_guard<std::mutex> lock(mutex); return releases; }
    int Trims() { std::lock_guard<std::mutex> lock(mutex); return trims; }
    void SetMemory(std::uint64_t workingSet) {
        std::lock_guard<std::mutex> lock(mutex);
        sample.workingSetBytes = workingSet;
    }
    void SetIdle(bool value) { std::lock_guard<std::mutex> lock(mutex); idle = value; }
    void SetCanReclaim(bool value) { std::lock_guard<std::mutex> lock(mutex); canReclaim = value; }
    std::vector<std::string> Events() { std::lock_guard<std::mutex> lock(mutex); return events; }
};
ShellMemoryReclaimer::Options FastOptions() {
    ShellMemoryReclaimer::Options options;
    options.startupHiddenDelayMs = 15;
    options.managerCloseDelayMs = 15;
    options.pressureRecheckMs = 25;
    options.maxPressureRecheckMs = 60;
    options.trimBenefitThresholdBytes = 0;
    options.workingSetPressureBytes = 64ull << 20;
    return options;
}
void ReclaimerLifecycle() {
    {
        FakeReclaimer fake;
        ShellMemoryReclaimer reclaimer(fake.Callbacks(), FastOptions());
        reclaimer.OnStartupHidden();
        Check(reclaimer.Pending(), "hidden startup arms one delayed reclaim");
        Check(WaitFor(reclaimer, [&] { return fake.Trims() == 1; }),
              "hidden startup performs one delayed reclaim");
        Check(fake.Releases() == 1, "reclaim releases actual caches once");
        const auto events = fake.Events();
        Check(events.size() == 2 && events[0] == "release" && events[1] == "trim",
              "real caches are released before working-set trimming");
        Pump(&reclaimer, 90);
        Check(fake.Trims() == 1 && !reclaimer.Pending(),
              "low pressure after reclaim schedules no recurring trim");
        reclaimer.OnManagerClosed();
        Check(WaitFor(reclaimer, [&] { return fake.Trims() == 2; }),
              "manager close performs one delayed reclaim");
        reclaimer.OnManagerClosed();
        reclaimer.OnManagerClosed(); // reschedules, never stacks a second timer
        Check(WaitFor(reclaimer, [&] { return fake.Trims() == 3; }, 500),
              "repeated close performs one reclaim for the replaced timer");
        Pump(&reclaimer, 80);
        Check(fake.Trims() == 3, "repeated close replaces the pending reclaim instead of stacking timers");
        reclaimer.OnManagerClosed();
        Check(reclaimer.Pending(), "close has a pending reclaim before reopen");
        reclaimer.OnManagerOpened();
        Check(!reclaimer.Pending(), "reopening cancels the pending reclaim");
        Pump(&reclaimer, 80);
        Check(fake.Trims() == 3, "cancelled reopen reclaim never executes");
        reclaimer.OnManagerClosed();
        reclaimer.Shutdown();
        Check(!reclaimer.Pending(), "shutdown cancels the pending timer");
        Pump(&reclaimer, 80);
        Check(fake.Trims() == 3, "shutdown leaves no timer to fire later");
    }
    {
        FakeReclaimer fake;
        {
            std::lock_guard<std::mutex> lock(fake.mutex);
            fake.sample.workingSetBytes = 1ull << 20; // tiny working set
        }
        ShellMemoryReclaimer::Options options = FastOptions();
        options.trimBenefitThresholdBytes = 8ull << 20;
        ShellMemoryReclaimer reclaimer(fake.Callbacks(), options);
        reclaimer.OnManagerClosed();
        Check(WaitFor(reclaimer, [&] { return fake.Releases() == 1; }),
              "cache release still runs below the trim benefit floor");
        Pump(&reclaimer, 60);
        Check(fake.Trims() == 0 && !reclaimer.Pending(),
              "working-set trim is skipped when its benefit is negligible");
    }
    {
        FakeReclaimer fake;
        ShellMemoryReclaimer reclaimer(fake.Callbacks(), FastOptions());
        fake.SetCanReclaim(false);
        reclaimer.OnManagerClosed();
        Pump(&reclaimer, 80);
        Check(fake.Releases() == 0 && fake.Trims() == 0 && !reclaimer.Pending(),
              "timer firing while visible/opening does not reclaim");
    }
}
void PressureFollowUp() {
    {
        FakeReclaimer fake;
        auto callbacks = fake.Callbacks();
        // Keep the memory sample high even after trimming: real pressure
        // remains, so the reclaimer may schedule bounded follow-up checks.
        callbacks.trimWorkingSet = [&fake] {
            std::lock_guard<std::mutex> lock(fake.mutex);
            ++fake.trims;
            fake.events.push_back("trim");
            return true;
        };
        ShellMemoryReclaimer reclaimer(std::move(callbacks), FastOptions());
        reclaimer.OnManagerClosed();
        Check(WaitFor(reclaimer, [&] { return fake.Trims() >= 3; }),
              "sustained working-set pressure schedules further reclaims");
        fake.SetIdle(false);
        const auto before = fake.Trims();
        Pump(&reclaimer, 140);
        Check(fake.Trims() == before,
              "active user input prevents repeated background trimming under pressure");
        Check(reclaimer.Pending(), "pressure check remains armed while the user is active");
        fake.SetIdle(true);
        Check(WaitFor(reclaimer, [&] { return fake.Trims() > before; }),
              "trimming resumes once the user is idle and pressure is still real");
        fake.SetMemory(30ull << 20);
        const auto settled = fake.Trims();
        Pump(&reclaimer, 160);
        Check(fake.Trims() == settled && !reclaimer.Pending(),
              "follow-up checks stop when measured memory pressure clears");
    }
}
}

int main() {
    TimerIdentity();
    MemoryHelpers();
    ReclaimerLifecycle();
    PressureFollowUp();
    if (passed) std::cout << "shell memory reclaimer tests passed\n";
    return passed ? 0 : 1;
}
