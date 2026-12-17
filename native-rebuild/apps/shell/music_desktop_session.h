#pragma once

#include "core/settings/file_store.h"
#include "platform/windows/music_desktop_controls.h"
#include "apps/shell/native_material_request.h"

#include <windows.h>

#include <functional>
#include <memory>
#include <optional>
#include <string>

namespace lume::shell {

struct MusicDesktopSessionOptions {
    // Explicit UTF-8 filename, normally <settings directory>/music-widget.json.
    // No default user-profile lookup or directory creation.
    std::string path;
    // Suppresses Show, even for saved enabled preferences.
    bool verification = false;
    // Optional test adapter, which must outlive the session.
    settings::IFileStore* files = nullptr;
    // UI-thread State() changes only, including native close/bounds and failures.
    // Posts a snapshot (result="snapshot", saved=false), not a command ACK.
    // No notification on destruction; call Shutdown explicitly while the parent lives.
    std::function<void(const std::wstring&)> notify = {};
    std::uint32_t glassScope = 0;
    // 新建音乐 in the widget's right-click menu.
    std::function<void()> create = {};
};

class MusicDesktopSession final {
public:
    using CommandHandler = std::function<void(const platform::windows::MusicDesktopCommand&)>;

    // UI-thread only; parent owns the COM apartment and ordinary message pump.
    // Callbacks may Update/Shutdown, but must defer destruction of this object.
    MusicDesktopSession(HINSTANCE, MusicDesktopSessionOptions, CommandHandler,
                        std::function<void()> openSettings);
    ~MusicDesktopSession();
    MusicDesktopSession(const MusicDesktopSession&) = delete;
    MusicDesktopSession& operator=(const MusicDesktopSession&) = delete;

    // Idempotent. State reports preference load and widget initialization failures.
    bool Restore();
    void SetMaterialSelectionHandler(NativeMaterialSelectionHandler);
    std::optional<std::wstring> HandleMaterialSelection(const NativeMaterialRequest&);
    void Update(const dynamic_island::Media&);
    // Strict version 1, scope "music-desktop", snapshot or setEnabled + bool value.
    // Invalid/unrelated messages return nullopt without side effects.
    // Call Restore before setEnabled. State/snapshot remain available after stop.
    std::optional<std::wstring> HandleMessage(const std::wstring&);
    std::wstring State() const;
    // Whether the saved preferences have the widget on the desktop.
    bool Enabled() const;
    bool Running() const;
    void Shutdown();

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

} // namespace lume::shell
