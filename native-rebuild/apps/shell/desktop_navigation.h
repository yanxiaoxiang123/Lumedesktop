#pragma once
#include "apps/shell/desktop_application.h"
#include <optional>
#include <string>

namespace lume::shell {
// Remembers a requested manager destination and its one-shot payload (island
// settings section or diagnostics entry) until MenuReady can deliver it.
class ManagerNavigationMessage final {
public:
    void Request(ManagerPage page);
    void SelectIslandSection(std::string section);
    void RequestDiagnostics();
    // Consumes the pending destination. An empty string means no message.
    std::wstring Consume(bool diagnosticsEnabled=true);
private:
    std::optional<ManagerPage> pending_;
    std::string islandSection_;
    bool openDiagnostics_=false;
};
}
