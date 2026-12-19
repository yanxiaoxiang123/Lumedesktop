#include "core/widget/widget_registry.h"
#include "core/widget/widget_service.h"

#include <cstdlib>
#include <iostream>
#include <memory>

namespace {
struct Counters { int starts=0,stops=0,suspends=0,resumes=0,disposes=0; };
class RecordingWidget final : public lume::widget::IWidget {
public:
    explicit RecordingWidget(std::shared_ptr<Counters> counters) : counters_(std::move(counters)) {}
    bool Start() override { ++counters_->starts; return !failStart; }
    void Stop() override { ++counters_->stops; }
    void Suspend() override { ++counters_->suspends; }
    void Resume() override { ++counters_->resumes; }
    void Dispose() override { ++counters_->disposes; }
    bool failStart=false;
private:
    std::shared_ptr<Counters> counters_;
};
void Expect(bool value, const char* message) { if (!value) { std::cerr << "FAIL: " << message << '\n'; std::exit(1); } }

void TestHiddenWidgetDoesNotStart() {
    lume::widget::WidgetRegistry registry;
    auto counters=std::make_shared<Counters>();
    bool failFirst=false;
    Expect(registry.Register("clock", [counters,&failFirst] {
        auto item = std::make_unique<RecordingWidget>(counters);
        item->failStart=failFirst;failFirst=false;
        return item;
    }), "register clock");
    lume::widget::WidgetService service(registry);
    Expect(service.Show("clock"), "show clock");
    Expect(counters->starts == 1, "start once");
    Expect(service.Hide("clock"), "hide clock");
    Expect(counters->stops == 1, "hide stops refresh owner");
    service.Hide("clock"); service.Dispose(); service.Dispose();
    Expect(counters->disposes == 1, "dispose once, even when called twice");
}
void TestServiceRestartAfterHide() {
    lume::widget::WidgetRegistry registry;
    auto counters=std::make_shared<Counters>();
    Expect(registry.Register("clock", [counters] { return std::make_unique<RecordingWidget>(counters); }), "register clock");
    lume::widget::WidgetService service(registry);
    Expect(service.Show("clock"), "show");
    service.Stop();
    Expect(service.Show("clock"), "show cached widget after service stop");
    service.Suspend();
    service.Resume();
    service.Stop();
    service.Dispose();
    Expect(counters->starts == 2 && counters->stops == 2 && counters->suspends == 1 &&
        counters->resumes == 1 && counters->disposes == 1, "cached show restores the service running state");
}
void TestUnknownWidgetIsIgnored() {
    lume::widget::WidgetService service;
    Expect(!service.Show("missing"), "unknown widget rejected");
}
}
int main() { TestHiddenWidgetDoesNotStart(); TestServiceRestartAfterHide(); TestUnknownWidgetIsIgnored(); return 0; }
