#include "platform/windows/webview_message_intake.h"
#include "platform/windows/webview_com_support.h"
#include "core/ui/page_bridge.h"
#include "core/ui/page_lifecycle_protocol.h"
#include <filesystem>
#include <utility>

namespace lume::platform::windows {
using webview_detail::ComPtr;
using webview_detail::InterfaceId;
namespace {
constexpr UINT kMaxDroppedFiles=32;
constexpr std::size_t kMaxDeclined=32;
constexpr auto kMessageArgs2Id=L"{06fc7ab7-c90c-4297-9389-33ca01cf6d5e}";
constexpr auto kWebViewFileId=L"{f2c19559-6bc1-4583-a757-90021be9afec}";
}
void WebViewMessageIntake::QueueDrop(ICoreWebView2WebMessageReceivedEventArgs* args,HWND hwnd) {
    if(!dropZoneLocal_||drops_.size()>=4)return;
    ComPtr<ICoreWebView2WebMessageReceivedEventArgs2> extended;
    if(FAILED(args->QueryInterface(InterfaceId(kMessageArgs2Id),reinterpret_cast<void**>(extended.Put()))))return;
    ComPtr<ICoreWebView2ObjectCollectionView> objects;
    UINT count=0;
    if(FAILED(extended->get_AdditionalObjects(objects.Put()))||!objects||
        FAILED(objects->get_Count(&count))||!count||count>kMaxDroppedFiles)return;
    std::vector<std::wstring> paths;
    paths.reserve(count);
    for(UINT index=0;index<count;++index){
        ComPtr<IUnknown> object;
        ComPtr<ICoreWebView2File> file;
        if(FAILED(objects->GetValueAtIndex(index,object.Put()))||!object||
            FAILED(object->QueryInterface(InterfaceId(kWebViewFileId),reinterpret_cast<void**>(file.Put()))))return;
        LPWSTR path=nullptr;
        const auto pathResult=file->get_Path(&path);
        const auto length=path?wcsnlen(path,32768):0;
        if(FAILED(pathResult)||!length||length>32767){CoTaskMemFree(path);return;}
        paths.emplace_back(path,length);
        CoTaskMemFree(path);
        if(!std::filesystem::path(paths.back()).is_absolute())return;
    }
    drops_.push_back(std::move(paths));
    if(!PostMessageW(hwnd,kWebViewWallpaperDropMessage,0,0))drops_.pop_back();
}
void WebViewMessageIntake::Handle(std::wstring_view payload,
    ICoreWebView2WebMessageReceivedEventArgs* args,const Ports& ports) {
    if(ports.ready&&ports.thumbnail&&ports.thumbnail(payload,ports.hwnd,ports.mediaDirectory,
        *ports.thumbnailLookup,ports.view))return;
    auto* data=payload.data();
    const auto command=ui::ParsePageJson(data);
    // WebView2 forbids modal loops inside an event callback. Finish the COM
    // event before dispatching any native command.
    if(command==ui::PageCommand::WallpaperDropZoneLocal||command==ui::PageCommand::WallpaperDropZoneNone)
        SetDropZone(command);
    else if(command==ui::PageCommand::WallpaperDropFiles)QueueDrop(args,ports.hwnd);
    else if(command!=ui::PageCommand::Invalid)
        PostMessageW(ports.hwnd,kWebViewPageCommandMessage,static_cast<WPARAM>(command),0);
    else {
        bool handled=false;
        // Scope literals let non-matching JSON objects skip the full protocol
        // parse while every accepted shape still goes through exact validators.
        if(payload.find(L"lifecycle")!=std::wstring_view::npos) {
            if(const auto lifecycleCommand=ui::ParseLifecyclePageJson(data)) {
                handled=true;
                if(lifecycleCommand->action==ui::LifecycleAction::Cleanup &&
                    !PostMessageW(ports.hwnd,kWebViewLifecycleCleanupMessage,
                        lifecycleCommand->generation,0)) handled=false;
            }
        }
        if(wallpaper_.size()<32&&payload.find(L"wallpaper")!=std::wstring_view::npos) {
            if(!handled)if(const auto wallpaper=ui::ParseWallpaperPageJson(data)) {
                handled=true;
                wallpaper_.push_back(*wallpaper);
                if(!PostMessageW(ports.hwnd,kWebViewWallpaperCommandMessage,0,0))wallpaper_.pop_back();
            }
        }
        if(!handled) {
            const auto envelope=ui::ReadTodoBoardEnvelope(payload);
            if(envelope.isTodoBoard) {
                // Long to-do edits have their own bounded channel and error
                // replies keyed by request id.
                if(payload.size()>ui::TodoBoardMaxMessageUnits)
                    Decline(envelope,"too-large",ports.hwnd);
                else if(todoBoard_.size()>=ui::TodoBoardQueueCapacity||
                    payload.size()>ui::TodoBoardMaxQueuedUnits-todoBoardUnits_)
                    Decline(envelope,"busy",ports.hwnd);
                else {
                    todoBoard_.emplace_back(data,payload.size());
                    todoBoardUnits_+=payload.size();
                    if(!PostMessageW(ports.hwnd,kWebViewTodoBoardCommandMessage,0,0)) {
                        todoBoard_.pop_back();todoBoardUnits_-=payload.size();
                        Decline(envelope,"unavailable",ports.hwnd);
                    }
                }
            } else if(application_.size()<ui::ApplicationQueueCapacity&&payload.size()<=ui::ApplicationMaxMessageUnits) {
                application_.emplace_back(data,payload.size());
                if(!PostMessageW(ports.hwnd,kWebViewApplicationCommandMessage,0,0))application_.pop_back();
            }
        }
    }
}
void WebViewMessageIntake::Decline(const ui::TodoBoardEnvelope& envelope,std::string_view error,HWND hwnd) {
    if(!envelope.hasRequestId||!envelope.requestId)return;
    if(declined_.size()>=kMaxDeclined)declined_.pop_front();
    declined_.push_back({envelope.requestId,std::string(error)});
    if(hwnd)PostMessageW(hwnd,kWebViewDeclinedCommandMessage,0,0);
}
std::optional<ui::WallpaperPageCommand> WebViewMessageIntake::TakeWallpaper() {
    if(wallpaper_.empty())return std::nullopt;
    auto command=std::move(wallpaper_.front());wallpaper_.pop_front();
    return command;
}
std::optional<std::vector<std::wstring>> WebViewMessageIntake::TakeDrop() {
    if(drops_.empty())return std::nullopt;
    auto paths=std::move(drops_.front());drops_.pop_front();
    return paths;
}
std::optional<std::wstring> WebViewMessageIntake::TakeApplication() {
    if(application_.empty())return std::nullopt;
    auto message=std::move(application_.front());application_.pop_front();
    return message;
}
std::optional<std::wstring> WebViewMessageIntake::TakeTodoBoard() {
    if(todoBoard_.empty())return std::nullopt;
    todoBoardUnits_-=todoBoard_.front().size();
    auto message=std::move(todoBoard_.front());todoBoard_.pop_front();
    return message;
}
std::optional<WebViewMessageIntake::Declined> WebViewMessageIntake::TakeDeclined() {
    if(declined_.empty())return std::nullopt;
    auto declined=std::move(declined_.front());declined_.pop_front();
    return declined;
}
void WebViewMessageIntake::Clear()noexcept {
    wallpaper_.clear();drops_.clear();application_.clear();todoBoard_.clear();
    todoBoardUnits_=0;declined_.clear();
}
}
