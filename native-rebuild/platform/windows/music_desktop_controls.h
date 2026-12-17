#pragma once

#include "core/dynamic_island/island_model.h"
#include "platform/windows/widget_ui/native_widget_window.h"

#include <functional>
#include <memory>
#include <optional>
#include <string>

namespace lume::platform::windows {

// Only the current Windows media session is presented by the desktop widget.
struct MusicDesktopState {
    std::uint64_t session = 0;
    std::string trackId;
    std::wstring title, artist;
    double position = 0, duration = 0;
    bool playing = false, available = false;
};

struct MusicDesktopCommand {
    dynamic_island::Action action;
    std::uint64_t session;
    std::string id;
};

MusicDesktopState ProjectMusicDesktopState(const dynamic_island::Media&);

class MusicDesktopControls final {
public:
    using CommandHandler = std::function<void(const MusicDesktopCommand&)>;
    using WidgetHandler = std::function<void(WidgetAction, const widget::Preferences&)>;
    using MaterialHandler = std::function<void(WidgetAction, HWND source)>;
    static constexpr widget::Limits Limits{320, 152, 320, 152, 720, 720};

    // All public calls and destruction belong to the constructing UI thread.
    // The parent initializes COM, owns persistence and keeps callbacks short.
    // Callbacks may Update/Hide/Shutdown but must defer object destruction.
    // Construction/Update never shows a window.
    MusicDesktopControls(HINSTANCE, CommandHandler, WidgetHandler = {});
    ~MusicDesktopControls();
    MusicDesktopControls(const MusicDesktopControls&) = delete;
    MusicDesktopControls& operator=(const MusicDesktopControls&) = delete;

    void Update(const dynamic_island::Media&);
    bool Configure(const widget::Preferences&);
    void SetGlassScope(std::uint32_t);
    // Explicit native material choices are intents before local application.
    // Clearing the handler restores standalone/isolated controls behavior.
    void SetMaterialSelectionHandler(MaterialHandler);
    bool Show();
    void Hide(); // Releases widget/material/decoded cover.
    bool Visible() const;
    HWND Handle() const;
    widget::Preferences Bounds() const;
    widget::Preferences PreferredBounds() const;
    const MusicDesktopState& State() const;

    // Optional IsDialogMessage-equivalent for the widget's keyboard traversal.
    bool PreTranslateMessage(const MSG&);
    void Shutdown();

    // Production painter, also usable on an offscreen WidgetCanvas.
    void Draw(WidgetCanvas&, float width, float height);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

} // namespace lume::platform::windows
