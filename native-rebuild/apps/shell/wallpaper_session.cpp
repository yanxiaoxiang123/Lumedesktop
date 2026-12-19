#include "apps/shell/wallpaper_session.h"
#include "apps/shell/wallpaper_import_worker.h"
#include "apps/shell/wallpaper_library_projection.h"
#include "apps/shell/wallpaper_frame_index.h"
#include "apps/shell/wallpaper_resource_monitor.h"
#include "platform/windows/text_util.h"
#include "core/wallpaper/library.h"
#include "core/wallpaper/playback_preferences.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/mpv_process_controller.h"
#include "platform/windows/diagnostics/runtime_log.h"
#include "platform/windows/wallpaper/protected_media.h"
#include "platform/windows/wallpaper/media_server.h"
#include "platform/windows/wallpaper/static_image.h"
#include "platform/windows/wallpaper/system_wallpaper.h"
#include "vendor/nlohmann/json.hpp"
#include <shobjidl.h>
#include <wtsapi32.h>
#include <algorithm>
#include <atomic>
#include <cctype>
#include <charconv>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <filesystem>
#include <fstream>
#include <optional>
#include <memory>
#include <map>
#include <mutex>
#include <set>
#include <thread>
#include <unordered_set>
#include <unordered_map>
namespace lume::shell {
namespace {

class OwnedEvent final {
public:
    OwnedEvent()=default;
    ~OwnedEvent(){reset();}
    OwnedEvent(const OwnedEvent&)=delete;
    OwnedEvent& operator=(const OwnedEvent&)=delete;
    void reset(HANDLE value=nullptr)noexcept {if(value_)CloseHandle(value_);value_=value;}
    HANDLE get()const noexcept {return value_;}
    HANDLE* Put()noexcept {return &value_;}
    operator HANDLE()const noexcept {return value_;}
private:
    HANDLE value_=nullptr;
};
class OwnedPowerNotification final {
public:
    OwnedPowerNotification()=default;
    ~OwnedPowerNotification(){reset();}
    OwnedPowerNotification(const OwnedPowerNotification&)=delete;
    OwnedPowerNotification& operator=(const OwnedPowerNotification&)=delete;
    void reset(HPOWERNOTIFY value=nullptr)noexcept {if(value_)UnregisterPowerSettingNotification(value_);value_=value;}
    operator HPOWERNOTIFY()const noexcept {return value_;}
private:
    HPOWERNOTIFY value_=nullptr;
};
using Json=nlohmann::json;
using namespace platform::windows;
namespace net=platform::windows::wallpaper;
namespace fs=std::filesystem;
using Action=ui::WallpaperAction;
using PerformanceSettings=application_settings::Preferences::PerformanceSettings;
constexpr UINT NotifyMessage=WM_APP+111;
using lume::text::Wide;
using lume::text::Utf8;
std::string Kind(lume::wallpaper::MediaKind value) {
    return value==lume::wallpaper::MediaKind::Video?"video":"image";
}
std::string ChooseMedia(HWND owner) {
    IFileOpenDialog* dialog=nullptr;
    if(FAILED(CoCreateInstance(CLSID_FileOpenDialog,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&dialog))))return {};
    const COMDLG_FILTERSPEC filters[]={
        {L"壁纸视频和图片",L"*.mp4;*.webm;*.mkv;*.mov;*.avi;*.jpg;*.jpeg;*.png;*.webp;*.bmp"}
    };
    dialog->SetOptions(FOS_FILEMUSTEXIST|FOS_PATHMUSTEXIST|FOS_FORCEFILESYSTEM|FOS_DONTADDTORECENT);
    dialog->SetFileTypes(1,filters);dialog->SetTitle(L"导入本地壁纸");
    std::string result;
    if(SUCCEEDED(dialog->Show(owner))) {
        IShellItem* item=nullptr;
        if(SUCCEEDED(dialog->GetResult(&item))) {
            PWSTR path=nullptr;
            if(SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH,&path))){result=Utf8(path);CoTaskMemFree(path);}
            item->Release();
        }
    }
    dialog->Release();return result;
}
}
struct WallpaperSession::Impl {
    HINSTANCE instance;WallpaperSessionOptions options;Notify notify;
    HWND window=nullptr;
    OwnedEvent wake,actorFinished;
    OwnedPowerNotification power,energySaverPower;
    std::thread actor;
    WallpaperImportWorker importWorker;
    std::atomic<bool> stopping{false},work{false},locked{false},suspended{false},displayOff{false},
        energySaver{false},unlockedPending{false},rejected{false};
    std::atomic<std::uint64_t> resumeGeneration{0};
    std::atomic<std::uint64_t> gpuRefreshGeneration{0};
    std::atomic<bool> initializing{false};
    std::atomic<unsigned> pendingCommands{0};
    mutable std::mutex queueMutex,snapshotMutex;
    struct Job {std::uint64_t sequence;std::function<void()> run;};
    // `reliable` is the reserved cleanup lane (EndPreview): unlike page commands
    // it is never rejected when `jobs` reaches its capacity limit.
    std::deque<Job> jobs,completions,reliable;
    struct PerformanceRequest {
        std::mutex mutex;
        std::condition_variable ready;
        enum class Status {Queued,Running,Done};
        Status status=Status::Queued;
        bool result=false;
        const PerformanceSettings settings;
        const std::chrono::steady_clock::time_point deadline=
            std::chrono::steady_clock::now()+std::chrono::seconds(2);
        explicit PerformanceRequest(PerformanceSettings settings):settings(std::move(settings)){}
        void CancelPending() {
            std::lock_guard<std::mutex> lock(mutex);
            if(status==Status::Queued){status=Status::Done;ready.notify_all();}
        }
    };
    std::vector<std::shared_ptr<PerformanceRequest>> performanceRequests;
    PerformanceSettings performanceSettings;
    bool acceptingPerformance=false,performanceConfirmed=false;
    std::uint64_t nextJob=0;
    // Only the actor serializes state. Readers pin a consistent pair of
    // immutable buffers, never a mutable JSON tree or individually copied rows.
    using CardFiles=std::unordered_map<std::string,std::uint64_t>;
    std::shared_ptr<CardFiles> cardFiles;
    struct Published {
        std::shared_ptr<const std::string> metadata;
        // Latest complete serialized library for State()/diagnostics. Page
        // notifications only attach it after an explicit snapshot request.
        std::shared_ptr<const std::string> library;
        // Incremental replacement records for one contiguous revision range.
        std::shared_ptr<const std::string> delta;
        bool libraryFullPending=false;
        bool deltaPending=false;
        // True once a full library snapshot has been built for an active
        // manager. Deltas invalidate the serialized text but keep this flag so
        // State() can materialize the full text lazily, once per revision.
        bool libraryBuilt=false;
        bool libraryStale=false;
        bool librarySerializing=false;
        std::wstring Encode(bool includeLibrary,bool includeDelta) const {
            if(!metadata)return {};
            const bool full=includeLibrary&&library;
            const bool patch=!full&&includeDelta&&delta;
            if(!full&&!patch)return Wide(*metadata);
            std::string text;
            text.reserve(metadata->size()+(full?library->size():delta->size())+24);
            text.append(*metadata,0,metadata->size()-1);
            if(full) {
                text+=",\"library\":";
                text+=*library;
            } else {
                text+=",\"libraryDelta\":";
                text+=*delta;
            }
            text+='}';
            return Wide(text);
        }
    };
    Published published{nullptr,nullptr,nullptr,false,false,false,false,false};
    mutable std::condition_variable lazyCv;
    std::thread::id actorThreadId;
    // Manager-page snapshot state is independent from runtime playback state.
    // The UI thread updates these atomics; the actor builds/releases snapshots.
    std::atomic<bool> managerActive{true},managerReset{false};
    bool managerActiveApplied=true;
    bool notifyPending=false;
    std::unique_ptr<MpvProcessController> controller;
    WallpaperMediaServer media;
    LocalSettingsFileStore files;
    lume::wallpaper::PlaybackPreferencesStore preferencesStore{files};
    lume::wallpaper::PlaybackPreferences preferences;
    lume::wallpaper::Library library;
    std::vector<MpvDisplay> displays;
    std::map<std::uint64_t,std::string> errors;
    std::map<std::uint64_t,unsigned> retries;
    std::map<std::uint64_t,ULONGLONG> retryAfter;
    std::map<std::uint64_t,ULONGLONG> healthySince;
    std::map<std::uint64_t,ULONGLONG> systemPausedSince;
    std::map<std::uint64_t,ULONGLONG> lastPlayerRebuildAt;
    std::map<std::uint64_t,std::uint64_t> lastPlayerGpuGeneration;
    std::set<std::uint64_t> pendingGpuRefresh;
    std::set<std::uint64_t> lockSuppressed;
    std::uint64_t observedResumeGeneration=0;
    // Right after sign-in Lume can start before Explorer has a desktop to
    // attach to. Until this tick that case is retried every DesktopRetryMs and
    // does not count as one of the three retries for a failing player.
    ULONGLONG desktopWaitUntil=0;
    static constexpr ULONGLONG DesktopRetryMs=500,DesktopWaitMs=60000;
    static constexpr ULONGLONG RecoveryRetryMs=5000,RecoveryCooldownMs=30000,RecoveryHealthyMs=60000,
        ResumeCoalesceMs=3000;
    static constexpr std::uint64_t MpvSoftMemoryLimit=1024ull<<20,MpvHardMemoryLimit=2048ull<<20;
    static constexpr ULONGLONG HeartbeatMs=10*60*1000;
    ULONGLONG lastHeartbeat=0;
    std::unique_ptr<WallpaperResourceMonitor> resourceMonitor;
    WallpaperFrameIndex frameIndex;
    std::map<std::uint64_t,std::uint64_t> lastPrivate;
    HWND foregroundCacheWindow=nullptr;
    DWORD foregroundCachePid=0;
    bool foregroundCacheIsApplication=false;
    ULONGLONG foregroundCacheAt=0;
    bool ForegroundApplicationActive(const MpvDisplay* display=nullptr) {
        if(options.verification){
            if(!options.verificationParent)return false;
            if(display&&options.verificationForegroundApplicationOnDisplay)
                return options.verificationForegroundApplicationOnDisplay(display->id);
            return options.verificationForegroundApplication&&options.verificationForegroundApplication();
        }
        const HWND active=GetForegroundWindow();
        HWND foregroundWindow=active?GetAncestor(active,GA_ROOTOWNER):nullptr;
        if(!foregroundWindow)foregroundWindow=active;
        DWORD pid=0;if(foregroundWindow)GetWindowThreadProcessId(foregroundWindow,&pid);
        const auto now=GetTickCount64();
        const bool cached=foregroundWindow==foregroundCacheWindow&&pid==foregroundCachePid&&now-foregroundCacheAt<1000;
        if(!cached){
            foregroundCacheWindow=foregroundWindow;foregroundCachePid=pid;foregroundCacheAt=now;
            foregroundCacheIsApplication=detail::WallpaperExternalApplicationForegroundNative(active);
        }
        if(!foregroundCacheIsApplication)return false;
        if(!display)return true;
        RECT bounds{};
        return GetWindowRect(foregroundWindow,&bounds)&&
            detail::WallpaperForegroundWindowIntersectsDisplay(bounds,display->bounds);
    }

    bool Inactive()const{return locked.load()||suspended.load()||displayOff.load();}
    ULONGLONG Interval(ULONGLONG normal)const{
        if(options.verification&&options.verificationParent&&options.verificationRecoveryMilliseconds)
            return std::max<ULONGLONG>(1,normal*std::max(100u,options.verificationRecoveryMilliseconds)/RecoveryCooldownMs);
        return normal;
    }
    bool GridCovered(const MpvDisplay& display)const{
        if(options.verification)return options.verificationParent&&options.verificationFullscreen?
            options.verificationFullscreen(display.id):false;
        return detail::WallpaperDisplayGridCoveredNative(display.bounds);
    }
    bool FullscreenApplication(const MpvDisplay& display,bool foregroundOnly)const{
        if(options.verification)return options.verificationParent&&options.verificationFullscreen?
            options.verificationFullscreen(display.id):false;
        return detail::WallpaperFullscreenWindowNative(display.bounds,foregroundOnly);
    }
    bool OnBatteryPower()const{
        if(options.verification)return false;
        SYSTEM_POWER_STATUS status{};
        return GetSystemPowerStatus(&status)&&status.ACLineStatus==0;
    }
    bool PowerSaverActive()const{
        if(options.verification)return false;
        SYSTEM_POWER_STATUS status{};
        return energySaver.load()||(GetSystemPowerStatus(&status)&&status.SystemStatusFlag!=0);
    }
    bool RemoteDesktopActive()const{
        return !options.verification&&GetSystemMetrics(SM_REMOTESESSION)!=0;
    }
    bool PolicyPauseForDisplay(const MpvDisplay& display){
        bool fullscreen=false;
        if(performanceSettings.fullscreenBehavior=="pause") {
            if(performanceSettings.algorithm=="foreground")fullscreen=FullscreenApplication(display,true);
            else if(performanceSettings.algorithm=="all")fullscreen=FullscreenApplication(display,false);
            else if(performanceSettings.algorithm=="grid")fullscreen=GridCovered(display);
        }
        const bool focus=performanceSettings.focusBehavior=="pause"&&ForegroundApplicationActive(&display);
        return fullscreen||focus;
    }
    bool ShouldPause(const MpvDisplay& display){
        if(lockSuppressed.count(display.id)||Inactive()||
            (performanceSettings.batteryBehavior=="pause"&&OnBatteryPower())||
            (performanceSettings.powerSaverBehavior=="pause"&&PowerSaverActive())||
            (performanceSettings.remoteDesktopBehavior=="pause"&&RemoteDesktopActive()))return true;
        if(performanceSettings.displayPausePolicy!="all")return PolicyPauseForDisplay(display);
        for(const auto& candidate:displays)
            if(PolicyPauseForDisplay(candidate))return true;
        return false;
    }
    void ResetRecovery(std::uint64_t id,ULONGLONG now){
        retries[id]=0;retryAfter[id]=now;healthySince.erase(id);
    }
    void RecoveryAttempt(std::uint64_t id,ULONGLONG now){
        auto& count=retries[id];if(count<3)++count;
        retryAfter[id]=now+Interval(count>=3?RecoveryCooldownMs:RecoveryRetryMs);
        healthySince.erase(id);
    }
    bool WaitingForDesktop()const{
        if(GetTickCount64()>=desktopWaitUntil)return false;
        for(const auto& [id,failure]:errors)if(failure=="MPV_DESKTOP_NOT_READY")return true;
        return false;
    }
    std::set<std::uint64_t> automaticPause;
    std::map<std::string,std::string> mediaUrls;
    std::string previewId,loadStatus="fresh",error;
    bool writable=true,importInProgress=false,playerAvailable=false;
    std::uint64_t revision=0;
    // The library list is a page optimization, not playback state. A full
    // snapshot is built only when the page asks for it; later local changes
    // publish a revision-checked delta. Unchanged items are never re-stat'ed.
    WallpaperLibraryProjection libraryProjection;
    Impl(HINSTANCE instance,WallpaperSessionOptions options,Notify notify)
        :instance(instance),options(std::move(options)),notify(std::move(notify)),
        performanceSettings(this->options.performanceSettings),
        library(this->options.root),
        libraryProjection(library,[this](const auto& entry){return Url(entry);}),
        frameIndex(this->options.root,this->options.verification,this->options.verificationSystemWallpaperPaths){}
    std::string SettingsPath()const{return (fs::u8path(options.root)/"preferences.json").u8string();}
    void MigrateLegacyDisplayPreferences() {
        auto next = preferences;
        std::set<std::uint64_t> occupied;
        for (const auto& pref : next.displays) {
            if (std::any_of(displays.begin(), displays.end(), [&](const auto& display) {
                    return display.id == pref.display;
                })) occupied.insert(pref.display);
        }

        bool changed = false;
        for (auto& pref : next.displays) {
            if (occupied.count(pref.display)) continue;
            const MpvDisplay* match = nullptr;
            bool ambiguous = false;
            for (const auto& display : displays) {
                if (display.legacyId != pref.display) continue;
                if (match) {
                    ambiguous = true;
                    break;
                }
                match = &display;
            }
            if (!match || ambiguous || occupied.count(match->id)) continue;
            pref.display = match->id;
            occupied.insert(match->id);
            changed = true;
        }
        if (!changed) return;

        preferences = std::move(next);
        if (!writable || !preferencesStore.Save(SettingsPath(), preferences)) {
            error = "WALLPAPER_SAVE_FAILED";
            return;
        }
        loadStatus = "loaded";
    }
    static LRESULT CALLBACK WindowProc(HWND window,UINT message,WPARAM w,LPARAM l) {
        auto self=reinterpret_cast<Impl*>(GetWindowLongPtrW(window,GWLP_USERDATA));
        if(message==WM_NCCREATE) {
            self=static_cast<Impl*>(reinterpret_cast<CREATESTRUCTW*>(l)->lpCreateParams);
            SetWindowLongPtrW(window,GWLP_USERDATA,reinterpret_cast<LONG_PTR>(self));
        }
        if(!self)return DefWindowProcW(window,message,w,l);
        if(message==NotifyMessage) {
            Published ready;
            bool includeLibrary=false,includeDelta=false;
            {
                std::lock_guard<std::mutex> lock(self->snapshotMutex);
                ready=self->published;
                includeLibrary=ready.libraryFullPending;
                includeDelta=!includeLibrary&&ready.deltaPending;
                self->published.libraryFullPending=false;
                self->published.deltaPending=false;
                self->published.delta.reset();
                self->notifyPending=false;
            }
            if(!self->stopping&&self->notify)self->notify(ready.Encode(includeLibrary,includeDelta));
            return 0;
        }
        if(message==WM_WTSSESSION_CHANGE) {
            if(w==WTS_SESSION_LOCK)self->locked=true;
            if(w==WTS_SESSION_UNLOCK){
                const bool wasInactive=self->Inactive();
                self->locked=false;self->suspended=false;self->displayOff=false;
                self->unlockedPending=true;
                if(wasInactive)++self->gpuRefreshGeneration;
                ++self->resumeGeneration;
            }
            SetEvent(self->wake);return 0;
        }
        if(message==WM_POWERBROADCAST) {
            if(w==PBT_APMSUSPEND)self->suspended=true;
            if(w==PBT_APMRESUMEAUTOMATIC||w==PBT_APMRESUMESUSPEND){
                const bool wasSuspended=self->suspended.exchange(false);
                const bool wasDisplayOff=w==PBT_APMRESUMESUSPEND&&self->displayOff.exchange(false);
                if(wasSuspended||wasDisplayOff)++self->gpuRefreshGeneration;
                ++self->resumeGeneration;
            }
            if(w==PBT_POWERSETTINGCHANGE&&l) {
                const auto setting=reinterpret_cast<POWERBROADCAST_SETTING*>(l);
                if(setting->DataLength==sizeof(DWORD)&&IsEqualGUID(setting->PowerSetting,GUID_CONSOLE_DISPLAY_STATE)){
                    const bool off=*reinterpret_cast<const DWORD*>(setting->Data)==0;
                    if(self->displayOff.exchange(off)&&!off){++self->gpuRefreshGeneration;++self->resumeGeneration;}
                }else if(setting->DataLength==sizeof(DWORD)&&
                         IsEqualGUID(setting->PowerSetting,GUID_POWER_SAVING_STATUS)){
                    self->energySaver=*reinterpret_cast<const DWORD*>(setting->Data)!=0;
                }
            }
            SetEvent(self->wake);return TRUE;
        }
        if(message==WM_DISPLAYCHANGE){++self->gpuRefreshGeneration;++self->resumeGeneration;SetEvent(self->wake);return 0;}
        return DefWindowProcW(window,message,w,l);
    }
    bool Enqueue(std::function<void()> job) {
        std::lock_guard<std::mutex> lock(queueMutex);
        if(stopping||!wake)return false;
        if(jobs.size()>=64){rejected=true;SetEvent(wake);return false;}
        jobs.push_back({++nextJob,std::move(job)});++pendingCommands;SetEvent(wake);return true;
    }
    bool EnqueueReliable(std::function<void()> job) {
        std::lock_guard<std::mutex> lock(queueMutex);
        if(stopping||!wake)return false;
        // Reserved cleanup lane: EndPreview must not be dropped because page
        // commands have filled the bounded ordinary queue.
        reliable.push_back({++nextJob,std::move(job)});++pendingCommands;SetEvent(wake);return true;
    }
    void SetManagerActive(bool active) {
        managerActive.store(active,std::memory_order_release);
        if(!active) {
            // Release the manager-page-only serialized list and thumbnail index
            // immediately; runtime playback state is untouched.
            managerReset.store(true,std::memory_order_release);
            std::lock_guard<std::mutex> lock(snapshotMutex);
            published.library.reset();
            published.delta.reset();
            published.libraryFullPending=false;
            published.deltaPending=false;
            published.libraryBuilt=false;
            published.libraryStale=false;
            cardFiles.reset();
            lazyCv.notify_all();
        }
        if(wake)SetEvent(wake);
    }
    void ResetLibraryPresentation() {
        libraryProjection.Reset();
    }
    void ReactToPageState() {
        if(managerReset.exchange(false,std::memory_order_acq_rel))
            ResetLibraryPresentation();
        const bool active=managerActive.load(std::memory_order_acquire);
        if(active!=managerActiveApplied) {
            managerActiveApplied=active;
            if(!active)ResetLibraryPresentation();
        }
    }
    void FinishPreview() {
        error.clear();
        previewId.clear();
        ReleaseMedia();
        Publish();
    }
    void CancelPerformanceRequests() {
        // queueMutex also serializes admission with Restore/Shutdown.
        acceptingPerformance=false;
        for(const auto& request:performanceRequests)request->CancelPending();
    }
    void ConfirmUnchangedPerformanceRequests() {
        // queueMutex is held. Only the actor confirms a policy; startup file
        // I/O and first frames need not finish to acknowledge that same policy.
        if(stopping||!performanceConfirmed)return;
        for(const auto& request:performanceRequests) {
            std::lock_guard<std::mutex> lock(request->mutex);
            if(request->status==PerformanceRequest::Status::Done)continue;
            if(request->status!=PerformanceRequest::Status::Queued)break;
            if(std::chrono::steady_clock::now()<request->deadline) {
                // A later no-op cannot overtake an earlier actual mode change.
                if(request->settings!=performanceSettings)break;
                request->result=true;
            }
            request->status=PerformanceRequest::Status::Done;
            request->ready.notify_all();
        }
    }
    bool SetPerformanceSettings(const PerformanceSettings& settings) {
        if(!application_settings::IsValidPerformanceSettings(settings))return false;
        auto request=std::make_shared<PerformanceRequest>(settings);
        {
            std::lock_guard<std::mutex> lock(queueMutex);
            if(stopping||!acceptingPerformance)return false;
            if(performanceConfirmed&&performanceSettings==settings&&
                std::all_of(performanceRequests.begin(),performanceRequests.end(),[](const auto& pending) {
                    std::lock_guard<std::mutex> lock(pending->mutex);
                    return pending->status==PerformanceRequest::Status::Done;
                }))return true;
            if(jobs.size()>=64)return false;
            jobs.push_back({++nextJob,[this,request,settings] {
                {
                    std::lock_guard<std::mutex> lock(request->mutex);
                    if(request->status!=PerformanceRequest::Status::Queued)return;
                    if(stopping||std::chrono::steady_clock::now()>=request->deadline) {
                        request->status=PerformanceRequest::Status::Done;request->ready.notify_all();return;
                    }
                    request->status=PerformanceRequest::Status::Running;
                    request->ready.notify_all();
                }
                {
                    std::lock_guard<std::mutex> queueLock(queueMutex);
                    performanceSettings=settings;
                    performanceConfirmed=true;
                    {
                        std::lock_guard<std::mutex> lock(request->mutex);
                        request->result=true;request->status=PerformanceRequest::Status::Done;
                    }
                    ConfirmUnchangedPerformanceRequests();
                }
                Poll();
                request->ready.notify_all();
            }});
            performanceRequests.push_back(request);
            ++pendingCommands;SetEvent(wake);
        }
        bool result=false;
        {
            std::unique_lock<std::mutex> lock(request->mutex);
            request->ready.wait_until(lock,request->deadline,[&]{
            return request->status!=PerformanceRequest::Status::Queued;
            });
        if(request->status==PerformanceRequest::Status::Queued)
            request->status=PerformanceRequest::Status::Done;
            // Once claimed by the actor, only its bounded transaction may
            // decide the result. A caller timeout cannot race a late commit.
            request->ready.wait(lock,[&]{return request->status==PerformanceRequest::Status::Done;});
            result=request->result;
        }
        {
            std::lock_guard<std::mutex> lock(queueMutex);
            performanceRequests.erase(std::remove(performanceRequests.begin(),performanceRequests.end(),request),
                performanceRequests.end());
        }
        return result;
    }
    bool SetBalancedMode(bool enabled) {
        auto settings=performanceSettings;
        settings.fullscreenBehavior=enabled?"pause":"ignore";
        return SetPerformanceSettings(settings);
    }
    void Complete(std::function<void()> job) {
        std::lock_guard<std::mutex> lock(queueMutex);
        if(stopping||!wake)return;
        // Worker completions have a separate queue so page commands cannot
        // delay import completion.
        completions.push_back({++nextJob,std::move(job)});++pendingCommands;SetEvent(wake);
    }
    // Materializes the full serialized library on the actor thread when
    // State() is actually inspected after an incremental update. The page
    // notification path never calls this; it only sends the delta. Repeated
    // reads of the same revision reuse the cached immutable buffer.
    void EnsureLibrarySnapshot()const {
        auto* self=const_cast<Impl*>(this);
        std::unique_lock<std::mutex> lock(snapshotMutex);
        if(!published.libraryBuilt||!published.libraryStale||published.library)return;
        if(actorThreadId==std::this_thread::get_id()){
            auto full=const_cast<WallpaperLibraryProjection&>(libraryProjection).SerializeCached();
            published.library=std::move(full);
            published.libraryStale=false;
            return;
        }
        if(published.librarySerializing){
            lazyCv.wait(lock,[&]{return !published.libraryBuilt||!published.libraryStale||!published.librarySerializing;});
            return;
        }
        published.librarySerializing=true;
        lock.unlock();
        const bool queued=self->Enqueue([self]{
            auto full=self->libraryProjection.SerializeCached();
            {
                std::lock_guard<std::mutex> guard(self->snapshotMutex);
                if(self->published.libraryBuilt){
                    self->published.library=std::move(full);
                    self->published.libraryStale=false;
                }
                self->published.librarySerializing=false;
            }
            self->lazyCv.notify_all();
        });
        if(!queued){
            lock.lock();
            published.librarySerializing=false;
            lazyCv.notify_all();
            return;
        }
        lock.lock();
        lazyCv.wait(lock,[&]{return !published.libraryBuilt||!published.libraryStale||!published.librarySerializing;});
    }
    std::wstring Snapshot()const {
        const_cast<Impl*>(this)->EnsureLibrarySnapshot();
        Published ready;
        {
            std::lock_guard<std::mutex> lock(snapshotMutex);
            ready=published;
        }
        return ready.Encode(true,false);
    }
    std::wstring MetadataSnapshot()const {
        Published ready;
        {
            std::lock_guard<std::mutex> lock(snapshotMutex);
            ready=published;
        }
        return ready.metadata?Wide(*ready.metadata):std::wstring{};
    }
    bool NotificationPending()const {
        std::lock_guard<std::mutex> lock(snapshotMutex);
        return notifyPending;
    }
    std::string Url(const lume::wallpaper::LibraryEntry& entry)const {
        const auto found=mediaUrls.find(entry.item.id);
        if(found!=mediaUrls.end())return found->second;
        if(!entry.protectedMedia)return "https://lume-wallpaper.local/"+fs::u8path(entry.localPath).filename().u8string();
        return {};
    }
    lume::wallpaper::LibraryResult ResolveProtected(const lume::wallpaper::LibraryEntry& entry) {
        if(const auto it=mediaUrls.find(entry.item.id);it!=mediaUrls.end())return {true,entry.item.id,it->second,{}};
        std::string failure;
        auto reader=net::EncryptedMediaReader::Open(options.root,entry.localPath,failure);
        if(!reader)return {false,entry.item.id,{},failure};
        WallpaperMediaSource source;source.bytes=reader->Size();
        source.extension=entry.item.extension;
        if(!source.extension.empty()&&source.extension.front()=='.')source.extension.erase(0,1);
        if(source.extension=="jpg"||source.extension=="jpeg")source.contentType="image/jpeg";
        else if(source.extension=="png")source.contentType="image/png";
        else if(source.extension=="webp")source.contentType="image/webp";
        else if(source.extension=="bmp")source.contentType="image/bmp";
        else if(source.extension=="webm")source.contentType="video/webm";
        else if(source.extension=="mkv")source.contentType="video/x-matroska";
        else source.contentType="video/mp4";
        source.read=[reader](std::uint64_t offset,char* buffer,std::size_t capacity,std::size_t& read){
            return reader->Read(offset,buffer,capacity,read);
        };
        net::StaticImageSource staticSource{source.bytes,source.read};
        auto url=media.Register(entry.item.id,std::move(source));
        if(url.empty())return {false,entry.item.id,{},"WALLPAPER_MEDIA_SERVER"};
        if(entry.item.kind==lume::wallpaper::MediaKind::Image) {
            const auto slash=url.rfind('/');
            const auto prefix=slash==std::string::npos?std::string{}:url.substr(0,slash+1);
            if(!controller->AllowMediaUrlPrefix(prefix)||
                !controller->AllowStaticImageSource(url,std::move(staticSource))) {
                controller->RevokeMediaUrlPrefix(prefix);media.Remove(entry.item.id);
                return {false,entry.item.id,{},"WALLPAPER_MEDIA_CAPABILITY"};
            }
        }
        mediaUrls[entry.item.id]=url;MarkLibraryItemChanged(entry.item.id);
        return {true,entry.item.id,url,{}};
    }
    void ReleaseMedia() {
        std::set<std::string> retained;
        if(!previewId.empty())retained.insert(previewId);
        for(const auto& pref:preferences.displays)if(controller->IsRunning(pref.display))retained.insert(pref.wallpaperId);
        for(auto it=mediaUrls.begin();it!=mediaUrls.end();) {
            if(!retained.count(it->first)){
                const auto slash=it->second.rfind('/');
                if(slash!=std::string::npos)controller->RevokeMediaUrlPrefix(it->second.substr(0,slash+1));
                media.Remove(it->first);
                const auto id=it->first;
                it=mediaUrls.erase(it);
                MarkLibraryItemChanged(id);
            }
            else ++it;
        }
    }
    void MarkLibraryItemChanged(const std::string& id) {
        libraryProjection.MarkItemChanged(id);
    }
    void MarkLibraryContentsChanged() {
        libraryProjection.MarkContentsChanged();
    }
    void Publish() {
        UpdateResourceMonitor();
        if(managerReset.exchange(false,std::memory_order_acq_rel))ResetLibraryPresentation();
        const bool active=managerActive.load(std::memory_order_acquire);
        if(!active)ResetLibraryPresentation();
        bool fullPendingView=false,deltaPendingView=false;
        {
            std::lock_guard<std::mutex> lock(snapshotMutex);
            fullPendingView=published.libraryFullPending;
            deltaPendingView=published.deltaPending;
        }
        auto prepared=libraryProjection.Prepare(active,fullPendingView,deltaPendingView);
        const bool publishFull=prepared.publishFull,publishDelta=prepared.publishDelta;
        auto nextFull=std::move(prepared.full),nextDelta=std::move(prepared.delta);
        auto nextStateLibrary=std::move(prepared.stateLibrary);
        auto nextCards=std::move(prepared.cards);
        bool resetAfter=false;
        Json screens=Json::array();
        for(const auto& display:displays) {
            const auto pref=std::find_if(preferences.displays.begin(),preferences.displays.end(),[&](const auto& p){return p.display==display.id;});
            const bool has=pref!=preferences.displays.end(),running=controller&&controller->IsRunning(display.id);
            const bool paused=has&&(pref->paused||automaticPause.count(display.id));
            screens.push_back({{"id",std::to_string(display.id)},{"name",Utf8(display.name)},
                {"width",display.bounds.right-display.bounds.left},{"height",display.bounds.bottom-display.bounds.top},
                {"primary",display.primary},{"wallpaperId",has?pref->wallpaperId:""},
                {"state",!errors[display.id].empty()?"failed":running?(paused?"paused":"playing"):"stopped"},
                {"autoPaused",automaticPause.count(display.id)!=0},{"fit",!has||pref->cover?"cover":"contain"},
                {"volume",has?pref->volume:0},{"error",errors[display.id]}});
        }
        // A temporarily disconnected or cooling-down display still needs the
        // actor to recover it later, even when no player process exists.
        const bool recoveryPending=!preferences.displays.empty();
        work=importInProgress||recoveryPending||(controller&&!controller->ActiveDisplays().empty());
        Json update={{"version",1},{"type","wallpaper-state"},{"revision",++revision},
            {"libraryRevision",libraryProjection.Revision()},
            {"status",importInProgress?"busy":"idle"},{"error",error},{"loadStatus",loadStatus},
            {"playerAvailable",playerAvailable},
            {"displays",std::move(screens)},
            {"pauseFullscreen",preferences.pauseFullscreen}};
        auto metadata=std::make_shared<const std::string>(update.dump());
        bool post=false;
        {
            std::lock_guard<std::mutex> lock(snapshotMutex);
            published.metadata.swap(metadata);
            // Re-check after taking the mutex: SetManagerActive(false) may have
            // cleared the page snapshot while this update was being built.
            const bool activeNow=managerActive.load(std::memory_order_acquire);
            if(!active||!activeNow) {
                published.library.reset();
                published.delta.reset();
                published.libraryFullPending=false;
                published.deltaPending=false;
                published.libraryBuilt=false;
                published.libraryStale=false;
                cardFiles.reset();
                lazyCv.notify_all();
                resetAfter=true;
            } else {
                if(publishFull) {
                    published.library.swap(nextFull);
                    published.libraryBuilt=true;
                    published.libraryStale=false;
                    published.delta.reset();
                    published.libraryFullPending=true;
                    published.deltaPending=false;
                    if(nextCards)cardFiles=std::move(nextCards);
                    libraryProjection.ApplyPendingCards(cardFiles);
                } else if(publishDelta) {
                    // Do not swap a newly built full table here: the delta
                    // notification only needs the changed records, and State()
                    // materializes the full text lazily if it is read.
                    if(nextStateLibrary)published.library.swap(nextStateLibrary);
                    else if(published.libraryBuilt){published.library.reset();published.libraryStale=true;}
                    published.delta.swap(nextDelta);
                    published.libraryFullPending=false;
                    published.deltaPending=true;
                    libraryProjection.ApplyPendingCards(cardFiles);
                } else {
                    libraryProjection.ApplyPendingCards(cardFiles);
                }
                if(!notifyPending){notifyPending=true;post=true;}
            }
        }
        if(resetAfter&&!stopping)ResetLibraryPresentation();
        if(post&&window&&!stopping)PostMessageW(window,NotifyMessage,0,0);
    }
    bool StartPlayback(const lume::wallpaper::PlaybackPreference& pref,bool updateStill=true) {
        const bool started=StartPlaybackOnce(pref);
        if(started&&updateStill)ApplySignInStill(pref);
        diag::Log("wallpaper",started?"display "+std::to_string(pref.display)+" playing "+pref.wallpaperId:
            "display "+std::to_string(pref.display)+" failed to play "+pref.wallpaperId+": "+errors[pref.display]);
        return started;
    }
    bool StartPlaybackOnce(const lume::wallpaper::PlaybackPreference& pref) {
        const auto entry=library.Find(pref.wallpaperId);
        if(!entry){errors[pref.display]="WALLPAPER_LIBRARY_NOT_FOUND";return false;}
        if(!playerAvailable&&entry->item.kind==lume::wallpaper::MediaKind::Video) {
            errors[pref.display]="WALLPAPER_PLAYER_MISSING";return false;
        }
        if(options.verification&&!options.verificationParent){errors[pref.display]="WALLPAPER_SYSTEM_EFFECTS_DISABLED";return false;}
        auto resolved=library.ResolvePlayablePath(pref.wallpaperId);
        if(!resolved.ok){errors[pref.display]=resolved.error;return false;}
        if(resolved.path.find("http://127.0.0.1:")==0) {
            const auto slash=resolved.path.rfind('/');
            if(slash==std::string::npos||!controller->AllowMediaUrlPrefix(resolved.path.substr(0,slash+1))) {
                errors[pref.display]="WALLPAPER_MEDIA_CAPABILITY";return false;
            }
        }
        const auto monitor=std::find_if(displays.begin(),displays.end(),[&](const auto& d){return d.id==pref.display;});
        const bool autoPause=monitor!=displays.end()&&ShouldPause(*monitor);
        const auto previousPlayer=controller->PlayerIdentity(pref.display);
        const auto refreshGeneration=gpuRefreshGeneration.load();
        if(!controller->Start(pref.display,resolved.path)) {
            // Start either restores the previous media or stops its owned player.
            errors[pref.display]=controller->LastError();return false;
        }
        if(!controller->SetFit(pref.display,pref.cover)||
            !controller->SetVolume(pref.display,pref.volume)||
            !controller->Command(pref.display,(pref.paused||autoPause)?
                lume::wallpaper::MpvCommand::Pause:lume::wallpaper::MpvCommand::Resume)) {
            errors[pref.display]=controller->LastError();controller->Stop(pref.display);return false;
        }
        errors[pref.display].clear();
        const auto currentPlayer=controller->PlayerIdentity(pref.display);
        // Switching media may reuse the same mpv process. Only a newly created
        // player establishes that its GPU resources belong to this return.
        if(currentPlayer&&(!previousPlayer||currentPlayer->pid!=previousPlayer->pid||
            currentPlayer->createdFileTime!=previousPlayer->createdFileTime)){
            lastPlayerRebuildAt[pref.display]=GetTickCount64();
            lastPlayerGpuGeneration[pref.display]=refreshGeneration;
            pendingGpuRefresh.erase(pref.display);
        }else if(entry->item.kind!=lume::wallpaper::MediaKind::Video)pendingGpuRefresh.erase(pref.display);
        if(autoPause&&!pref.paused)automaticPause.insert(pref.display);else automaticPause.erase(pref.display);
        return true;
    }
    bool Save(const lume::wallpaper::PlaybackPreferences& next) {
        if(!writable||!preferencesStore.Save(SettingsPath(),next)){error="WALLPAPER_SAVE_FAILED";return false;}
        preferences=next;loadStatus="loaded";error.clear();return true;
    }
    void Control(const ui::WallpaperPageCommand& command) {
        error.clear();
        if(command.action==Action::PauseFullscreen) {
            // Older wallpaper pages can still send this field. Playback policy
            // is now owned by the application Performance settings.
            Publish();return;
        }
        if(command.action==Action::StopAll) {
            auto next=preferences;next.displays.clear();
            if(Save(next)) {
                for(auto id:controller->ActiveDisplays())controller->Stop(id);
                errors.clear();automaticPause.clear();lockSuppressed.clear();healthySince.clear();
                ReleaseMedia();RestoreSystemWallpaper();
            }
            Publish();return;
        }
        const auto display=std::find_if(displays.begin(),displays.end(),[&](const auto& d){return d.id==command.display;});
        if(display==displays.end()){error="WALLPAPER_DISPLAY_MISSING";Publish();return;}
        auto next=preferences;
        auto pref=std::find_if(next.displays.begin(),next.displays.end(),[&](const auto& p){return p.display==command.display;});
        if(command.action==Action::Apply) {
            if(!library.Find(command.id)){error="WALLPAPER_LIBRARY_NOT_FOUND";Publish();return;}
            const bool hadPrevious=pref!=next.displays.end();
            const bool wasLockSuppressed=lockSuppressed.erase(command.display)!=0;
            const auto previousFailure=errors[command.display];
            if(pref==next.displays.end()){next.displays.push_back({command.display,command.id,false,0,true});pref=next.displays.end()-1;}
            else {pref->wallpaperId=command.id;pref->paused=false;}
            if(!StartPlayback(*pref,false)){
                if(wasLockSuppressed)lockSuppressed.insert(command.display);
                error=errors[command.display];
                // A rejected candidate can leave the previous media restored
                // and verified by Start. Report that application failure at
                // page level without labelling the retained wallpaper failed.
                if(hadPrevious&&controller->IsRunning(command.display))errors[command.display]=previousFailure;
                ReleaseMedia();Publish();return;
            }
            if(!Save(next)) {
                if(wasLockSuppressed)lockSuppressed.insert(command.display);
                controller->Stop(command.display);
                for(const auto& previous:preferences.displays)if(previous.display==command.display)StartPlayback(previous);
            }else {ApplySignInStill(*pref);}
        } else if(pref==next.displays.end()){error="WALLPAPER_NOT_PLAYING";}
        else if(command.action==Action::Stop) {
            next.displays.erase(pref);
            if(Save(next)) {
                controller->Stop(command.display);
                errors.erase(command.display);automaticPause.erase(command.display);
                lockSuppressed.erase(command.display);healthySince.erase(command.display);
                RestoreSystemWallpaper(command.display);
            }
        } else {
            const auto original=*pref;bool applied=false;
            if(command.action==Action::Pause){pref->paused=true;applied=controller->Command(command.display,lume::wallpaper::MpvCommand::Pause);}
            else if(command.action==Action::Resume){pref->paused=false;applied=controller->Command(command.display,lume::wallpaper::MpvCommand::Resume);}
            else if(command.action==Action::Fit){pref->cover=command.flag;applied=controller->SetFit(command.display,command.flag);}
            else if(command.action==Action::Volume){pref->volume=command.volume;applied=controller->SetVolume(command.display,command.volume);}
            if(!applied)error=controller->LastError();
            else if(!Save(next)) {
                controller->SetFit(original.display,original.cover);controller->SetVolume(original.display,original.volume);
                controller->Command(original.display,(original.paused||automaticPause.count(original.display))?
                    lume::wallpaper::MpvCommand::Pause:lume::wallpaper::MpvCommand::Resume);
            }else if(command.action==Action::Pause||command.action==Action::Resume){
                automaticPause.erase(command.display);
                if(command.action==Action::Resume)lockSuppressed.erase(command.display);
            }
            else if(command.action==Action::Fit)ApplySignInStill(*pref);
        }
        ResetRecovery(command.display,GetTickCount64());
        ReleaseMedia();Publish();
    }
    void ApplyOnDisplays(const std::string& id,const std::vector<std::uint64_t>& targets) {
        std::string failure;
        for(const auto display:targets) {
            if(stopping)break;
            ui::WallpaperPageCommand command;command.action=Action::Apply;command.id=id;command.display=display;
            Control(command);
            if(!error.empty()&&failure.empty())failure=error;
        }
        if(!failure.empty()){error=failure;Publish();}
    }
    void RequestApply(const ui::WallpaperPageCommand& command) {
        if(!writable){error="WALLPAPER_SAVE_FAILED";Publish();return;}
        std::vector<std::uint64_t> targets;
        for(const auto& display:displays) {
            if(command.action==Action::ApplyAll||display.id==command.display)targets.push_back(display.id);
        }
        if(targets.empty()){error="WALLPAPER_DISPLAY_MISSING";Publish();return;}
        if(!library.Find(command.id)){error="WALLPAPER_LIBRARY_NOT_FOUND";Publish();return;}
        ApplyOnDisplays(command.id,targets);
    }
    void ImportFiles(std::vector<std::string> imported) {
        if (imported.empty()) return;
        if (importWorker.Busy()) { error="WALLPAPER_BUSY"; Publish(); return; }
        importInProgress=true; error.clear(); Publish();
        const auto started=importWorker.Start(options.root,std::move(imported),
            [this]{return stopping.load(std::memory_order_acquire);},
            [this](std::string failure){
                Complete([this,failure=std::move(failure)] {
                    importWorker.Join();
                    importInProgress=false;
                    const auto refreshed=library.Load();
                    error=!failure.empty()?failure:refreshed.ok?std::string{}:refreshed.error;
                    if (refreshed.ok) MarkLibraryContentsChanged();
                    Publish();
                });
            });
        if (started==WallpaperImportWorker::StartResult::Failed) {
            importInProgress=false;error="WALLPAPER_RUNTIME_FAILED";Publish();
        }
    }
    // The file picker returned nothing: acknowledge the page's import request
    // with a fresh idle revision so it leaves the saving state. A cancelled
    // selection is not an error.
    void CancelImport() {
        if(stopping)return;
        error.clear();
        Publish();
    }
    void Command(const ui::WallpaperPageCommand& command,const std::string& imported) {
        error.clear();
        switch(command.action) {
        case Action::Snapshot:
            if(managerActive.load(std::memory_order_acquire))libraryProjection.RequestFull();
            Publish();break;
        case Action::Apply:case Action::ApplyAll:RequestApply(command);break;
        case Action::Import: {
            if(imported.empty())break;
            ImportFiles({imported});
            break;
        }
        case Action::Preview: {
            previewId=command.id;
            if(const auto entry=library.Find(command.id);entry&&entry->protectedMedia) {
                const auto result=ResolveProtected(*entry);if(!result.ok)error=result.error;
            }
            ReleaseMedia();Publish();break;
        }
        case Action::EndPreview:FinishPreview();break;
        case Action::Remove: {
            if(importInProgress){error="WALLPAPER_BUSY";Publish();break;}
            const bool active=std::any_of(preferences.displays.begin(),preferences.displays.end(),[&](const auto& p){return p.wallpaperId==command.id;});
            if(active||previewId==command.id){error="WALLPAPER_MEDIA_IN_USE";Publish();break;}
            const auto result=library.Remove(command.id);if(!result.ok)error=result.error;
            else MarkLibraryItemChanged(command.id);
            Publish();break;
        }
        default:Control(command);break;
        }
    }
    void Poll() {
        const auto now=GetTickCount64();
        const bool unlocked=unlockedPending.exchange(false);
        const auto generation=resumeGeneration.load();
        const bool resumed=generation!=observedResumeGeneration;
        observedResumeGeneration=generation;
        auto current=EnumerateMpvDisplays();bool changed=current.size()!=displays.size();
        if(!changed)for(std::size_t i=0;i<current.size();++i)
            if(current[i].id!=displays[i].id||!EqualRect(&current[i].bounds,&displays[i].bounds)){changed=true;break;}
        displays=std::move(current);
        if(changed)MigrateLegacyDisplayPreferences();
        if(changed)++gpuRefreshGeneration;
        if(resumed||changed){
            desktopWaitUntil=now+DesktopWaitMs;
            for(const auto& pref:preferences.displays){
                ResetRecovery(pref.display,now);
                if(unlocked&&!performanceSettings.restartAfterLockScreen) {
                    lockSuppressed.insert(pref.display);
                    pendingGpuRefresh.erase(pref.display);
                }else {
                    if(unlocked)lockSuppressed.erase(pref.display);
                    pendingGpuRefresh.insert(pref.display);
                }
            }
            if(writable&&loadStatus=="loaded")RestoreSystemWallpaper();
            frameIndex.Schedule(5000);
        }
        for(const auto id:controller->ActiveDisplays()) {
            if(std::none_of(displays.begin(),displays.end(),[&](const auto& d){return d.id==id;})){
                controller->Stop(id);automaticPause.erase(id);changed=true;
            }
        }
        for(const auto& pref:preferences.displays) {
            const auto display=std::find_if(displays.begin(),displays.end(),[&](const auto& d){return d.id==pref.display;});
            if(display==displays.end())continue;
            const auto entry=library.Find(pref.wallpaperId);
            const bool shouldPause=ShouldPause(*display);
            auto& pausedSince=systemPausedSince[pref.display];
            if(shouldPause){if(!pausedSince)pausedSince=now;}else pausedSince=0;
            // A normal fullscreen/desktop transition only changes pause. Keep
            // the healthy player and its last frame attached; rebuilding here
            // exposes the static wallpaper on every return or taskbar switch.
            // Power/display notifications still request fresh GPU resources,
            // and EnsurePlayback below recovers a stalled or failed player.
            if(pendingGpuRefresh.count(pref.display)&&!shouldPause&&entry&&
                entry->item.kind==lume::wallpaper::MediaKind::Video&&controller->IsRunning(pref.display)){
                const auto previous=lastPlayerRebuildAt.find(pref.display);
                const auto builtGeneration=lastPlayerGpuGeneration.find(pref.display);
                if(previous!=lastPlayerRebuildAt.end()&&now-previous->second<ResumeCoalesceMs&&
                    builtGeneration!=lastPlayerGpuGeneration.end()&&builtGeneration->second==gpuRefreshGeneration.load()){
                    // Resume, unlock and display-on normally arrive together.
                    // A recent start from before a new return is not fresh:
                    // coalesce only a player built for this resource generation.
                    pendingGpuRefresh.erase(pref.display);
                }else{
                    RecoveryAttempt(pref.display,now);
                    controller->Stop(pref.display);
                    diag::Log("wallpaper","display "+std::to_string(pref.display)+" rebuilding GPU resources after desktop resume");
                    StartPlayback(pref);changed=true;continue;
                }
            }
            if(!controller->IsRunning(pref.display)) {
                if(errors[pref.display].empty()){
                    errors[pref.display]="WALLPAPER_PLAYER_EXITED";changed=true;
                    const auto code=controller->ExitCode(pref.display);
                    diag::Log("wallpaper","display "+std::to_string(pref.display)+" player exited, code "+
                        (code?diag::ExitCodeText(*code):std::string("unknown"))+", last private "+std::to_string(lastPrivate[pref.display]>>20)+" MB");
                }
                const bool desktop=errors[pref.display]=="MPV_DESKTOP_NOT_READY"&&GetTickCount64()<desktopWaitUntil;
                if(GetTickCount64()>=retryAfter[pref.display]) {
                    if(desktop)retryAfter[pref.display]=GetTickCount64()+DesktopRetryMs;
                    else RecoveryAttempt(pref.display,GetTickCount64());
                    StartPlayback(pref);changed=true;
                }
                continue;
            }
            if(!controller->EnsurePlayback(pref.display,pref.paused||shouldPause)) {
                errors[pref.display]=controller->LastError();changed=true;
                healthySince.erase(pref.display);
                if(GetTickCount64()>=retryAfter[pref.display]) {
                    RecoveryAttempt(pref.display,GetTickCount64());
                    diag::Log("wallpaper","display "+std::to_string(pref.display)+" playback recovery: "+errors[pref.display]);
                    controller->Stop(pref.display);StartPlayback(pref);
                }
                continue;
            }
            if(!errors[pref.display].empty()){errors[pref.display].clear();changed=true;}
            // Reconcile the actual player on every poll, even if a previous
            // pause write succeeded but its acknowledgement was lost. Intent
            // comes from the current manual/system policy, never an old edge.
            const bool wasAutomatic=automaticPause.count(pref.display)!=0;
            if(!pref.paused&&shouldPause)automaticPause.insert(pref.display);else automaticPause.erase(pref.display);
            changed=changed||(wasAutomatic!=(automaticPause.count(pref.display)!=0));
            auto& healthy=healthySince[pref.display];
            if(!healthy)healthy=now;
            if(retries[pref.display]&&now-healthy>=Interval(RecoveryHealthyMs)){
                retries[pref.display]=0;retryAfter[pref.display]=0;
            }
            // Some GPU drivers make mpv grow without bound over hours of looping
            // (users saw 15 GB overnight). Restart the player once it is clearly
            // past normal use: while hidden past the soft limit, at once past the
            // hard one. Start keeps media, pause, volume and fit.
            const auto bytes=options.verification&&options.verificationParent&&options.verificationPrivateBytes?
                options.verificationPrivateBytes(pref.display):controller->PrivateBytes(pref.display);
            if(bytes){
                lastPrivate[pref.display]=bytes;
                const bool hidden=Inactive()||pref.paused||automaticPause.count(pref.display);
                if(bytes>=(hidden?MpvSoftMemoryLimit:MpvHardMemoryLimit)){
                    diag::Log("wallpaper","display "+std::to_string(pref.display)+" player at "+std::to_string(bytes>>20)+
                        " MB private, restarting ("+(hidden?"hidden":"visible")+")");
                }
                if(bytes>=(hidden?MpvSoftMemoryLimit:MpvHardMemoryLimit)&&GetTickCount64()>=retryAfter[pref.display]){
                    RecoveryAttempt(pref.display,GetTickCount64());
                    // Recover preserves the player's pause state. Keep its automatic
                    // ownership too, so the next poll can resume it even when the
                    // covering app, lock or display-off condition ended mid-restart.
                    const auto refreshGeneration=gpuRefreshGeneration.load();
                    if(controller->Recover(pref.display)){
                        lastPlayerRebuildAt[pref.display]=GetTickCount64();
                        lastPlayerGpuGeneration[pref.display]=refreshGeneration;pendingGpuRefresh.erase(pref.display);
                    }else errors[pref.display]=controller->LastError();
                    changed=true;continue;
                }
            }
        }
        UpdateResourceMonitor();
        Heartbeat();
        ReleaseMedia();if(changed)Publish();
    }
    // Windows shows its own desktop wallpaper from sign-in until Lume starts.
    // Make that a still of the Lume wallpaper (a video's first frame), so the
    // desktop looks right at once and the live wallpaper simply takes over.
    // frames.json keeps which still each display has and the user's own
    // wallpaper, put back when the Lume wallpaper is removed.
    void ApplySignInStill(const lume::wallpaper::PlaybackPreference& pref){
        if(options.verification)return;
        const auto display=std::find_if(displays.begin(),displays.end(),[&](const auto& d){return d.id==pref.display;});
        if(display==displays.end())return;
        frameIndex.Load();
        if(!frameIndex.Loaded())return;
        auto& frames=frameIndex.Frames();
        const auto displayId=std::to_string(pref.display);
        const auto key=pref.wallpaperId+(pref.cover?"|cover":"|fit");
        auto entry=frames.value(displayId,Json::object());
        std::error_code fsError;
        const auto current=fs::u8path(entry.value("image",std::string{}));
        if(entry.value("key",std::string{})==key&&!current.empty()&&fs::is_regular_file(current,fsError))return;
        const auto directory=frameIndex.Directory();
        fs::create_directories(directory,fsError);
        if(fsError||!frameIndex.SafeDirectory())return;
        if(!entry.contains("original")) {
            const auto original=net::SystemWallpaper(display->bounds);
            if(!original)return;
            entry["original"]=frameIndex.IsManaged(fs::path(*original))?std::string{}:Utf8(*original);
            // Save the original before changing Windows, even on the first apply.
            auto next=frames;
            next[displayId]=entry;
            if(!frameIndex.Save(next))return;
            frames=std::move(next);
            frameIndex.MarkDirty(false);
        }
        // A new name per still: Windows keeps its cached copy for an unchanged path.
        ULONGLONG stamp=GetTickCount64();
        fs::path image;
        while(true) {
            image=directory/("display-"+displayId+"-"+std::to_string(stamp++)+".jpg");
            if(GetFileAttributesW(image.c_str())!=INVALID_FILE_ATTRIBUTES)continue;
            if(GetLastError()!=ERROR_FILE_NOT_FOUND)return;
            break;
        }
        frameIndex.Schedule();
        if(!controller->SaveFrame(pref.display,image.wstring())||!fs::is_regular_file(image,fsError)||
            fs::file_size(image,fsError)==0||fsError) {
            diag::Log("wallpaper","display "+std::to_string(pref.display)+" sign-in still not captured: "+controller->LastError());
            return;
        }
        if(!net::SetSystemWallpaper(display->bounds,image.wstring(),pref.cover)){
            diag::Log("wallpaper","display "+std::to_string(pref.display)+" sign-in still could not be set as the Windows wallpaper");
            return;
        }
        entry["key"]=key;entry["image"]=image.u8string();
        frames[displayId]=std::move(entry);
        frameIndex.MarkDirty(!frameIndex.Save(frames));
        if(frameIndex.Dirty())diag::Log("wallpaper","sign-in still index could not be saved");
        diag::Log("wallpaper","display "+std::to_string(pref.display)+" sign-in still set to "+pref.wallpaperId);
    }
    // Puts the user's own Windows wallpaper back (one display, or all of them).
    void RestoreSystemWallpaper(std::optional<std::uint64_t> only={}){
        if(options.verification)return;
        frameIndex.Load();
        if(!frameIndex.Loaded()||frameIndex.Frames().empty())return;
        auto& frames=frameIndex.Frames();
        auto next=frames;
        bool changed=false;
        for(auto item=next.begin();item!=next.end();) {
            std::uint64_t id=0;
            const auto& displayId=item.key();
            const auto end=displayId.data()+displayId.size();
            const auto parsed=std::from_chars(displayId.data(),end,id);
            if(parsed.ec!=std::errc{}||parsed.ptr!=end||(only&&*only!=id)||
                std::any_of(preferences.displays.begin(),preferences.displays.end(),
                    [id](const auto& pref){return pref.display==id;})) {++item;continue;}
            const auto display=std::find_if(displays.begin(),displays.end(),[&](const auto& d){return d.id==id;});
            if(display==displays.end()){++item;continue;}
            const auto system=net::SystemWallpaper(display->bounds);
            if(!system){++item;continue;}
            if(frameIndex.IsManaged(fs::path(*system),displayId)) {
                // A failed or interrupted restore must leave Windows' still available.
                const auto original=fs::u8path(item.value().value("original",std::string{}));
                std::error_code fsError;
                if(original.empty()||frameIndex.IsManaged(original)||!fs::is_regular_file(original,fsError)||
                    !net::SetSystemWallpaper(display->bounds,original.wstring(),true)) {++item;continue;}
            }
            item=next.erase(item);
            changed=true;
        }
        if(changed) {
            if(frameIndex.Save(next)) {
                frames=std::move(next);
                frameIndex.MarkDirty(false);
            }
            frameIndex.Schedule(5000);
        }
    }
    void UpdateResourceMonitor() {
        if(!resourceMonitor||!controller)return;
        Json context=Json::array();
        for(const auto& pref:preferences.displays){
            const auto identity=controller->PlayerIdentity(pref.display);
            const auto pausedAt=systemPausedSince.find(pref.display);
            const bool systemPaused=Inactive()||lockSuppressed.count(pref.display)!=0||
                (pausedAt!=systemPausedSince.end()&&pausedAt->second!=0);
            // A stable opaque grouping key, without local names or media URLs.
            std::uint64_t wallpaperKey=14695981039346656037ull;
            for(const unsigned char byte:pref.wallpaperId){wallpaperKey^=byte;wallpaperKey*=1099511628211ull;}
            const auto failure=errors.find(pref.display);
            const auto code=failure==errors.end()?std::string{}:failure->second;
            const bool running=controller->IsRunning(pref.display);
            context.push_back({{"displayId",std::to_string(pref.display)},
                {"wallpaperId",std::to_string(wallpaperKey)},
                {"pid",identity?identity->pid:DWORD{0}},
                {"createdFileTime",identity?std::to_string(identity->createdFileTime):"0"},
                {"state",!code.empty()?"failed":running?
                    (pref.paused||systemPaused?"paused":"playing"):"stopped"},
                {"manualPaused",pref.paused},{"systemPaused",systemPaused},
                {"parked",false},{"error",code}});
        }
        resourceMonitor->Update(std::move(context));
    }
    // One line every ten minutes, alongside the separate bounded minute history.
    void Heartbeat() {
        const auto now=GetTickCount64();
        if(lastHeartbeat&&now-lastHeartbeat<HeartbeatMs)return;
        lastHeartbeat=now;
        std::string line;
        for(const auto& pref:preferences.displays){
            line+=" display "+std::to_string(pref.display)+"="+pref.wallpaperId+" "+
                (controller->IsRunning(pref.display)?
                    std::to_string(controller->PrivateBytes(pref.display)>>20)+"MB "+controller->PlaybackDiagnostics(pref.display):std::string("stopped"))+
                (pref.paused||automaticPause.count(pref.display)?" paused":"");
        }
        if(!line.empty())diag::Log("wallpaper","heartbeat"+line+(locked?" locked":"")+
            (suspended?" suspended":"")+(displayOff?" display-off":""));
    }
    void StopWorkers() {
        importWorker.Cancel();
        importWorker.Join();
    }
    void RunActor() {
        actorThreadId=std::this_thread::get_id();
        const auto historyDirectory=!options.verification?diag::Directory():
            options.verificationParent?fs::u8path(options.verificationResourceHistoryDirectory):fs::path{};
        if(!historyDirectory.empty())try{resourceMonitor=std::make_unique<WallpaperResourceMonitor>(historyDirectory,
            options.verification?options.verificationResourceHistoryIntervalMilliseconds:60000);}catch(...){}
        controller=std::make_unique<MpvProcessController>(options.executable,options.verificationParent);
        controller->SetCancellation(&stopping);
        {
            std::lock_guard<std::mutex> lock(queueMutex);
            performanceConfirmed=true;
            ConfirmUnchangedPerformanceRequests();
        }
        std::error_code ec;playerAvailable=!options.executable.empty()&&fs::is_regular_file(options.executable,ec);
        managerActiveApplied=managerActive.load(std::memory_order_acquire);
        library.SetProtectedResolver([this](const auto& entry){return ResolveProtected(entry);});
        const auto loaded=library.Load();
        if(!loaded.ok){error=loaded.error;writable=false;loadStatus="failed";}
        const auto config=preferencesStore.Load(SettingsPath());
        preferences=config.value;writable=writable&&config.writable;
        loadStatus=writable?(library.Recovered()?"recovered":config.status):"failed";
        // Playback first: the saved wallpaper needs only the local library.
        displays=EnumerateMpvDisplays();desktopWaitUntil=GetTickCount64()+DesktopWaitMs;
        MigrateLegacyDisplayPreferences();
        for(const auto& pref:preferences.displays) {
            if(stopping)break;
            if(std::any_of(displays.begin(),displays.end(),[&](const auto& d){return d.id==pref.display;})) {
                StartPlayback(pref);
                retryAfter[pref.display]=GetTickCount64()+(errors[pref.display]=="MPV_DESKTOP_NOT_READY"?DesktopRetryMs:5000);
            }
        }
        if(options.verification&&options.verificationSystemWallpaperPaths)frameIndex.Sweep();
        else frameIndex.Schedule(5000);
        Publish();
        initializing=false;
        if(!work&&!NotificationPending())Publish();
        if(!stopping&&writable&&config.status=="loaded")RestoreSystemWallpaper();
        while(!stopping) {
            auto wait=preferences.displays.empty()?INFINITE:WaitingForDesktop()?static_cast<DWORD>(DesktopRetryMs):500;
            if(frameIndex.DueAt()) {
                const auto now=GetTickCount64();
                wait=std::min(wait,frameIndex.DueAt()<=now?0UL:static_cast<DWORD>(frameIndex.DueAt()-now));
            }
            MsgWaitForMultipleObjects(1,wake.Put(),FALSE,wait,QS_ALLINPUT);
            MSG message{};while(PeekMessageW(&message,nullptr,0,0,PM_REMOVE)){TranslateMessage(&message);DispatchMessageW(&message);}
            std::deque<Job> pending;
            {
                std::lock_guard<std::mutex> lock(queueMutex);
                // Terminal callbacks have reserved capacity, not priority:
                // earlier commands must precede a completed import. The
                // reliable cleanup lane shares sequence ordering but never
                // shares the ordinary queue's bounded admission.
                const auto nextSource=[&]() -> std::deque<Job>* {
                    std::deque<Job>* best=nullptr;
                    const auto consider=[&](std::deque<Job>& queue){
                        if(!queue.empty()&&(!best||queue.front().sequence<best->front().sequence))
                            best=&queue;
                    };
                    consider(jobs);consider(completions);consider(reliable);
                    return best;
                };
                while(auto* source=nextSource()) {
                    pending.push_back(std::move(source->front()));source->pop_front();
                }
            }
            for(auto& job:pending){if(stopping)break;job.run();--pendingCommands;}
            if(rejected.exchange(false)&&!stopping){error="WALLPAPER_BUSY";Publish();}
            if(!stopping) {
                ReactToPageState();
                Poll();
                if(frameIndex.DueAt()&&GetTickCount64()>=frameIndex.DueAt())frameIndex.Sweep();
            }
            // A page can close while a command is queued. Notify again after
            // the final command finishes so Shell can reevaluate keep-alive.
            if(!stopping&&!pending.empty()&&!pendingCommands&&!work&&!NotificationPending())Publish();
        }
        StopWorkers();
        for(auto id:controller->ActiveDisplays())controller->Stop(id);
        UpdateResourceMonitor();resourceMonitor.reset();
        media.Stop();mediaUrls.clear();controller.reset();work=false;pendingCommands=0;initializing=false;
    }
    bool Restore() {
        if(stopping)return false;
        if(actor.joinable())return true;
        if(options.root.empty())return false;
        std::error_code ec;fs::create_directories(fs::u8path(options.root)/"media",ec);if(ec)return false;
        wake.reset(CreateEventW(nullptr,FALSE,FALSE,nullptr));if(!wake)return false;
        actorFinished.reset(CreateEventW(nullptr,TRUE,FALSE,nullptr));
        if(!actorFinished){wake.reset();return false;}
        WNDCLASSEXW klass{};klass.cbSize=sizeof(klass);klass.hInstance=instance;klass.lpfnWndProc=WindowProc;
        klass.lpszClassName=L"LumeNativeWallpaperSession";
        if(!RegisterClassExW(&klass)&&GetLastError()!=ERROR_CLASS_ALREADY_EXISTS){
            wake.reset();actorFinished.reset();return false;
        }
        window=CreateWindowExW(0,klass.lpszClassName,L"",WS_POPUP,0,0,0,0,nullptr,nullptr,instance,this);
        if(!window){
            wake.reset();actorFinished.reset();return false;
        }
        if(!options.verification) {
            WTSRegisterSessionNotification(window,NOTIFY_FOR_THIS_SESSION);
            power.reset(RegisterPowerSettingNotification(window,&GUID_CONSOLE_DISPLAY_STATE,DEVICE_NOTIFY_WINDOW_HANDLE));
            energySaverPower.reset(RegisterPowerSettingNotification(window,&GUID_POWER_SAVING_STATUS,DEVICE_NOTIFY_WINDOW_HANDLE));
        }
        initializing=true;
        try{
            std::lock_guard<std::mutex> lock(queueMutex);
            acceptingPerformance=true;
            actor=std::thread([this] {
            try{RunActor();}catch(...){
                {
                    std::lock_guard<std::mutex> lock(queueMutex);
                    CancelPerformanceRequests();
                }
                StopWorkers();
                error="WALLPAPER_RUNTIME_FAILED";work=false;pendingCommands=0;initializing=false;
                if(controller){for(auto id:controller->ActiveDisplays())controller->Stop(id);}
                resourceMonitor.reset();
                media.Stop();mediaUrls.clear();
                try{Publish();}catch(...){}
                controller.reset();
            }
            {
                std::lock_guard<std::mutex> lock(queueMutex);
                CancelPerformanceRequests();
            }
            SetEvent(actorFinished);
        });}catch(...){Shutdown();return false;}
        return true;
    }
    void Shutdown() {
        {
            std::lock_guard<std::mutex> lock(queueMutex);
            stopping=true;importWorker.Cancel();CancelPerformanceRequests();if(wake)SetEvent(wake);
        }
        if(actor.joinable()) {
            // Destroying an actor-owned child can synchronously notify its
            // UI-thread parent. A plain join would block both threads.
            // Only service sent messages; do not reenter page/timer callbacks
            // or consume WM_QUIT while ownership is being torn down.
            while(MsgWaitForMultipleObjectsEx(1,actorFinished.Put(),INFINITE,QS_SENDMESSAGE,
                MWMO_INPUTAVAILABLE)!=WAIT_OBJECT_0) {
                MSG sent{};PeekMessageW(&sent,nullptr,0,0,PM_NOREMOVE|PM_QS_SENDMESSAGE);
            }
            actor.join();
        }
        StopWorkers();
        media.Stop();work=false;pendingCommands=0;initializing=false;
        power.reset();energySaverPower.reset();
        if(window){WTSUnRegisterSessionNotification(window);DestroyWindow(window);window=nullptr;}
        wake.reset();actorFinished.reset();
        std::lock_guard<std::mutex> lock(queueMutex);jobs.clear();completions.clear();reliable.clear();
    }
};
WallpaperSession::WallpaperSession(HINSTANCE instance,WallpaperSessionOptions options,Notify notify)
    :impl_(std::make_unique<Impl>(instance,std::move(options),std::move(notify))){}
WallpaperSession::~WallpaperSession(){Shutdown();}
bool WallpaperSession::Restore(){return impl_->Restore();}
void WallpaperSession::SetGameIdle(bool){}
bool WallpaperSession::SetPerformanceSettings(
    const application_settings::Preferences::PerformanceSettings& settings) {
    return impl_->SetPerformanceSettings(settings);
}
bool WallpaperSession::SetBalancedMode(bool enabled){return impl_->SetBalancedMode(enabled);}
void WallpaperSession::HandlePage(const ui::WallpaperPageCommand& command,HWND owner) {
    if(impl_->stopping)return;
    if(command.action==Action::EndPreview) {
        // Preview cleanup uses the reliable lane even when page commands fill
        // the bounded ordinary queue.
        impl_->EnqueueReliable([self=impl_.get()]{self->FinishPreview();});
        return;
    }
    std::string path;
    if(command.action==Action::Import){
        if(!impl_->options.verification)path=ChooseMedia(owner);
        if(path.empty()) {
            // Cancelling the picker produces no state of its own. Publish an
            // idle snapshot with a new revision so the page can leave "saving".
            impl_->Enqueue([self=impl_.get()]{self->CancelImport();});
            return;
        }
    }
    impl_->Enqueue([self=impl_.get(),command,path=std::move(path)]{
        self->Command(command,path);
    });
}
void WallpaperSession::HandleDroppedFiles(std::vector<std::wstring> paths) {
    if(impl_->stopping||paths.empty())return;
    std::vector<std::string> imported;
    imported.reserve(paths.size());
    for(const auto& path:paths) {
        // Keep invalid inputs in order so the worker reports the first error.
        imported.push_back(path.size()>32767?std::string{}:Utf8(path));
    }
    impl_->Enqueue([self=impl_.get(),imported=std::move(imported)]{
        self->ImportFiles(std::move(imported));
    });
}
void WallpaperSession::SetManagerActive(bool active) {
    if(impl_->stopping)return;
    impl_->SetManagerActive(active);
}
void WallpaperSession::EndPreview() {
    if(impl_->stopping)return;
    impl_->EnqueueReliable([self=impl_.get()]{self->FinishPreview();});
}
std::wstring WallpaperSession::State()const{return impl_->Snapshot();}
std::wstring WallpaperSession::DiagnosticState()const{return impl_->MetadataSnapshot();}
std::uint64_t WallpaperSession::ThumbnailBytes(const std::string& name)const {
    std::lock_guard<std::mutex> lock(impl_->snapshotMutex);
    if(!impl_->cardFiles)return 0;
    const auto found=impl_->cardFiles->find(name);
    return found==impl_->cardFiles->end()?0:found->second;
}
std::wstring WallpaperSession::MediaDirectory()const {
    return impl_->options.root.empty()?std::wstring{}:(fs::u8path(impl_->options.root)/"media").wstring();
}
bool WallpaperSession::HasWork()const{return impl_->work||impl_->initializing||impl_->pendingCommands!=0;}
void WallpaperSession::Shutdown(){impl_->Shutdown();}
}
