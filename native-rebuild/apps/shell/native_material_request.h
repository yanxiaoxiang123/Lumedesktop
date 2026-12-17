#pragma once
#include <windows.h>
#include <functional>

namespace lume::shell {
// UI-thread intent, never a complete preference snapshot. The host owns consent
// and source-window lifetime; the target reads current preferences on replay.
struct NativeMaterialRequest {
    bool frosted = false;
    HWND source = nullptr;
    bool acrylic = false;
};
using NativeMaterialSelectionHandler = std::function<void(NativeMaterialRequest)>;
}
