#include "apps/shell/deferred_environment_diagnostic.h"
#include "apps/shell/diagnostic_report.h"
#include "platform/windows/diagnostics/runtime_log.h"
#include <chrono>
#include "vendor/nlohmann/json.hpp"
#include <utility>

namespace lume::shell {
DeferredEnvironmentDiagnostic::DeferredEnvironmentDiagnostic(unsigned delayMilliseconds)
    : delayMilliseconds_(delayMilliseconds) {}
DeferredEnvironmentDiagnostic::~DeferredEnvironmentDiagnostic(){Stop();}
void DeferredEnvironmentDiagnostic::Start() {
    std::lock_guard<std::mutex> lock(mutex_);
    if (started_||stopping_) return;
    started_=true;
    worker_=std::thread([this] { Run(); });
}
void DeferredEnvironmentDiagnostic::Stop() {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        stopping_=true;
    }
    ready_.notify_all();
    if (worker_.joinable()) worker_.join();
}
void DeferredEnvironmentDiagnostic::Run() {
    {
        std::unique_lock<std::mutex> lock(mutex_);
        if (ready_.wait_for(lock,std::chrono::milliseconds(delayMilliseconds_),
                [this] { return stopping_; })) return;
    }
    try {
        const auto system=DescribeSystem();
        {
            std::lock_guard<std::mutex> lock(mutex_);
            if (stopping_) return;
        }
        const nlohmann::json summary{{"windows",system["windows"]},
            {"gpus",system["hardware"]["gpus"]},{"displays",system["displays"]},
            {"appearance",system["appearance"]},{"shell",system["shell"]}};
        lume::platform::windows::diag::Log("app","environment "+
            summary.dump(-1,' ',false,nlohmann::json::error_handler_t::replace));
    } catch (...) {}
}
}
