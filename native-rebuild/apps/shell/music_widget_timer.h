#pragma once
#include <windows.h>
#include <functional>
#include <utility>

namespace lume::shell {
// One desktop-media group per UI thread, shared by the primary and its extras.
// KillTimer does not retract an already queued WM_TIMER. Ignore obsolete IDs.
class MusicWidgetTimer final {
public:
    explicit MusicWidgetTimer(std::function<void()> refresh) : refresh_(std::move(refresh)) {}
    ~MusicWidgetTimer() { Stop(); }
    MusicWidgetTimer(const MusicWidgetTimer&) = delete;
    MusicWidgetTimer& operator=(const MusicWidgetTimer&) = delete;

    void Sync(bool hasWidgets, bool idle, bool stopping) {
        if (!hasWidgets || idle || stopping) { Stop(); return; }
        if (id_ || owner_) return;
        id_ = SetTimer(nullptr, 0, 1000, Tick);
        if (id_) owner_ = this;
    }
    bool Active() const { return id_ != 0; }
    void Stop() {
        if (!id_) return;
        owner_ = nullptr;
        KillTimer(nullptr, id_);
        id_ = 0;
    }

private:
    static void CALLBACK Tick(HWND, UINT, UINT_PTR id, DWORD) {
        if (owner_ && owner_->id_ == id) owner_->refresh_();
    }
    inline static thread_local MusicWidgetTimer* owner_ = nullptr;
    std::function<void()> refresh_;
    UINT_PTR id_ = 0;
};
}
