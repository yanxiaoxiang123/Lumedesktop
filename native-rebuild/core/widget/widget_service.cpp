#include "core/widget/widget_service.h"

namespace lume::widget {

bool WidgetService::Start() { if (running_) return true; running_ = true; return true; }

void WidgetService::Stop() {
    for (const auto& id : runningWidgets_) {
        const auto found = active_.find(id);
        if (found != active_.end()) found->second->Stop();
    }
    runningWidgets_.clear();
    running_ = false;
}

void WidgetService::Suspend() { for (const auto& id : runningWidgets_) if (active_.count(id)) active_.at(id)->Suspend(); }
void WidgetService::Resume() { for (const auto& id : runningWidgets_) if (active_.count(id)) active_.at(id)->Resume(); }

void WidgetService::Dispose() {
    Stop();
    for (auto& item : active_) item.second->Dispose();
    active_.clear();
    runningWidgets_.clear();
}

bool WidgetService::Show(const std::string& id) {
    if (!registry_) return false;
    if (active_.count(id) != 0) {
        if (runningWidgets_.count(id) == 0) {
            if (!active_.at(id)->Start()) return false;
            runningWidgets_.insert(id);
        }
        // A cached widget can be re-shown after the service itself was
        // stopped; successfully starting/keeping it running also marks the
        // service as running so Suspend/Resume/Stop act on it.
        running_ = true;
        return true;
    }
    const auto* factory = registry_->Find(id);
    if (!factory) return false;
    auto widget = (*factory)();
    if (!widget || !widget->Start()) return false;
    active_.emplace(id, std::move(widget));
    runningWidgets_.insert(id);
    running_ = true;
    return true;
}

bool WidgetService::Hide(const std::string& id) {
    const auto it = active_.find(id);
    if (it == active_.end()) return false;
    if (runningWidgets_.erase(id) != 0) it->second->Stop();
    return true;
}

}  // namespace lume::widget
