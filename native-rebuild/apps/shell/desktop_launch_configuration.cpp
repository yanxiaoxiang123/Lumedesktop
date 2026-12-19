#include "apps/shell/desktop_launch_configuration.h"
#include "core/application_settings/application_settings.h"
#include "platform/windows/lume_window_ids.h"
#include "platform/windows/local_settings_file_store.h"
#include <windows.h>
#include <filesystem>
#include <utility>

namespace lume::shell {
ShellSingleInstance::~ShellSingleInstance() {
    if (mutex_) {
        if (owned_) ReleaseMutex(static_cast<HANDLE>(mutex_));
        CloseHandle(static_cast<HANDLE>(mutex_));
    }
}
ShellSingleInstance::AcquireResult ShellSingleInstance::Acquire() {
    if (mutex_) return AcquireResult::Failed;
    HANDLE mutex=CreateMutexW(nullptr,TRUE,L"Local\\LumeNativeShell1021");
    if (!mutex) return AcquireResult::Failed;
    mutex_=mutex;
    owned_=GetLastError()!=ERROR_ALREADY_EXISTS;
    return owned_?AcquireResult::Primary:AcquireResult::AlreadyRunning;
}
void ShellSingleInstance::NotifyExisting(bool trayOnly) const {
    if (trayOnly) return;
    if (HWND existing=FindWindowW(lume::window_ids::TrayClass,nullptr))
        PostMessageW(existing,lume::window_ids::TrayOpenMessage,0,0);
}
void ConfigureDesktopLaunchOptions(DesktopApplicationOptions& options,bool startHidden,
    std::string_view dataMoveError) {
    namespace windows=lume::platform::windows;
    options.startHidden=startHidden;
    options.applicationSettings.preferencesPath=windows::GetApplicationSettingsPath();
    // The settings page only displays these; resolved here so the session stays
    // free of platform dependencies.
    options.applicationSettings.dataDirectory=windows::GetUserDataRootPath();
    options.applicationSettings.pendingDataDirectory=windows::PendingDataDirectory();
    options.applicationSettings.dataDirectoryError=std::string(dataMoveError);
    options.applicationSettings.setDataDirectory=windows::SetDataDirectoryChoice;
    options.applicationSettings.wallpaperDirectory=[](const std::string& preferred){
        return windows::GetWallpaperRootPath(preferred);
    };
    options.diagnosticsPath=windows::GetDiagnosticsPath();
    if(!options.applicationSettings.preferencesPath.empty())
        options.glassSettingsPath=(std::filesystem::u8path(options.applicationSettings.preferencesPath).parent_path()/L"glass-settings.json").u8string();
    options.clockPreferencesPath=windows::GetUiPreferencesPath();
    options.calendarPreferencesPath=windows::GetCalendarPreferencesPath();
    options.performancePreferencesPath=windows::GetPerformancePreferencesPath();
    options.pomodoroPreferencesPath=windows::GetPomodoroPreferencesPath();
    options.countdownPreferencesPath=windows::GetCountdownPreferencesPath();
    options.momentsPreferencesPath=windows::GetMomentsPreferencesPath();
    options.spectrumPreferencesPath=windows::GetSpectrumPreferencesPath();
    options.almanacPreferencesPath=windows::GetAlmanacPreferencesPath();
    options.todayTodoPreferencesPath=windows::GetTodayTodoPreferencesPath();
    options.weatherPreferencesPath=windows::GetWeatherPreferencesPath();
    options.organizerPreferencesPath=windows::GetOrganizerPreferencesPath();
    options.dock.preferencesPath=windows::GetDockPreferencesPath();
    options.dynamicIslandPreferencesPath=windows::GetDynamicIslandPreferencesPath();
    options.desktopIconsPreferencesPath=windows::GetDesktopIconsPreferencesPath();
    options.taskbarPaths.stateFile=windows::GetTaskbarPreferencesPath();
    if(!options.taskbarPaths.stateFile.empty())
        options.taskbarPaths.cacheRoot=std::filesystem::u8path(options.taskbarPaths.stateFile).parent_path()/L"native-taskbar-runtime";
    std::wstring executable(32768,L'\0');
    const auto executableLength=GetModuleFileNameW(nullptr,executable.data(),static_cast<DWORD>(executable.size()));
    if(executableLength&&executableLength<executable.size()) {
        executable.resize(executableLength);
        options.taskbarPaths.payloadRoot=std::filesystem::path(executable).parent_path()/L"taskbar-runtime";
        options.wallpaperOptions.executable=(std::filesystem::path(executable).parent_path()/L"wallpaper-runtime"/L"mpv.exe").wstring();
    }
    options.taskbarPaths.allowSystemEffects=true;
    const auto dataRoot=windows::GetUserDataRootPath();
    if(!dataRoot.empty()) {
        const auto directory=std::filesystem::u8path(dataRoot);
        options.musicDesktop.path=(directory/L"music-widget.json").u8string();
    }
    // The wallpaper folder is resolved once, before any window exists: an
    // explicit choice from Settings wins, otherwise it follows the program.
    std::string wallpaperDirectory;
    if(!options.applicationSettings.preferencesPath.empty()){
        windows::LocalSettingsFileStore settingsFile;
        std::string bytes;
        if(settingsFile.Read(options.applicationSettings.preferencesPath,bytes)){
            const auto decoded=lume::application_settings::DecodePreferences(bytes);
            if(decoded.error.empty())wallpaperDirectory=decoded.preferences.wallpaperDirectory;
        }
    }
    options.wallpaperOptions.root=windows::GetWallpaperRootPath(wallpaperDirectory);
}
}
