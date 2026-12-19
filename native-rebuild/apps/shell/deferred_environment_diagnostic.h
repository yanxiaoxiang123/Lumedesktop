#pragma once
#include <condition_variable>
#include <functional>
#include <mutex>
#include <thread>

namespace lume::shell {
// Runs the diagnostic environment probe once after a short startup delay.
// Stop wakes the delay immediately and joins the worker before logging or
// static resources are torn down. The shell owns one instance for a run; it
// does not share the report/self-check job slot.
class DeferredEnvironmentDiagnostic final {
public:
    explicit DeferredEnvironmentDiagnostic(unsigned delayMilliseconds=3000);
    ~DeferredEnvironmentDiagnostic();
    DeferredEnvironmentDiagnostic(const DeferredEnvironmentDiagnostic&)=delete;
    DeferredEnvironmentDiagnostic& operator=(const DeferredEnvironmentDiagnostic&)=delete;
    void Start();
    void Stop();
private:
    void Run();
    unsigned delayMilliseconds_;
    std::mutex mutex_;
    std::condition_variable ready_;
    bool stopping_=false,started_=false;
    std::thread worker_;
};
}
