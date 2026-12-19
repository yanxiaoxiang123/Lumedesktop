#include "platform/windows/webview_thumbnails.h"
#include "platform/windows/webview_com_support.h"
#include "platform/windows/wallpaper/card_thumbnail.h"
#include "core/settings/strict_json.h"
#include <algorithm>
#include <cstring>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <thread>

namespace lume::platform::windows {
using webview_detail::ComPtr;
using webview_detail::InterfaceId;
namespace {
struct Request {
    unsigned token = 0, width = 0, height = 0;
    std::string file;
    std::uint64_t bytes = 0;
};
bool Parse(std::wstring_view message, Request& request) {
    if (message.size()>384 || message.find(L"wallpaper-card")==message.npos) return false;
    std::string text;
    text.reserve(message.size());
    for (const auto c:message) {
        if (c>127) return false;
        text.push_back(static_cast<char>(c));
    }
    const auto value=settings::ParseStrictJson<2>(text);
    const auto number=[&](const char* key, unsigned limit, unsigned& out) {
        const auto it=value.find(key);
        if (it==value.end() || !it->is_number_unsigned() || *it<1 || *it>limit) return false;
        out=it->get<unsigned>();
        return true;
    };
    if (!value.is_object() || value.at("scope")!="wallpaper-card" ||
        !value.at("version").is_number_unsigned() || value.at("version")!=1 ||
        !number("token",0x7fffffff,request.token)) return false;
    if (value.at("action")=="cancel") return value.size()==4;
    if (value.size()!=7 || value.at("action")!="load" ||
        !number("width",1536,request.width) || !number("height",1536,request.height)) return false;
    request.file=value.at("file").get<std::string>();
    return IsCardFile(request.file);
}
void Fallback(ICoreWebView2* view, unsigned token) {
    if (!view) return;
    const auto message=LR"({"version":1,"type":"card-fallback","token":)"+std::to_wstring(token)+L"}";
    view->PostWebMessageAsJson(message.c_str());
}
bool Share(ICoreWebView2Environment* environment, ICoreWebView2* view,
           unsigned token, const CardThumbnail& result) {
    if (!environment || !view || result.rgba.empty()) return false;
    ComPtr<ICoreWebView2Environment12> factory;
    ComPtr<ICoreWebView2_17> target;
    ComPtr<ICoreWebView2SharedBuffer> buffer;
    BYTE* pixels=nullptr;
    if (FAILED(environment->QueryInterface(InterfaceId(L"{f503db9b-739f-48dd-b151-fdfcf253f54e}"),
                reinterpret_cast<void**>(factory.Put()))) ||
        FAILED(view->QueryInterface(InterfaceId(L"{702e75d4-fd44-434d-9d70-1a68a6b1192a}"),
                reinterpret_cast<void**>(target.Put()))) ||
        FAILED(factory->CreateSharedBuffer(result.rgba.size(),buffer.Put())) ||
        FAILED(buffer->get_Buffer(&pixels)) || !pixels) return false;
    std::memcpy(pixels,result.rgba.data(),result.rgba.size());
    const auto extra=LR"({"type":"wallpaper-card","token":)"+std::to_wstring(token)+
        LR"(,"width":)"+std::to_wstring(result.width)+LR"(,"height":)"+std::to_wstring(result.height)+L"}";
    return SUCCEEDED(target->PostSharedBufferToScript(buffer.Get(),
        COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,extra.c_str()));
}
}

struct WebViewThumbnails::Work {
    // Guards window: the decode callback only posts while it is attached, and
    // detaching waits for any post already in flight to finish.
    std::mutex mutex;
    HWND window;
    std::filesystem::path directory;
    PTP_WORK task;
    std::deque<Request> pending;
    Request current;
    std::atomic<bool> cancelled{false}, done{false}, active{false};
    std::condition_variable completion;
    CardThumbnail result;

    Work(HWND hwnd, const std::wstring& path) : window(hwnd), directory(path),
        task(CreateThreadpoolWork(Decode,this,nullptr)) {}
    ~Work() {
        cancelled=true;
        if (task) {
            WaitForThreadpoolWorkCallbacks(task,TRUE);
            CloseThreadpoolWork(task);
        }
    }
    // Called on the UI thread when the window stops using these thumbnails.
    // After this returns a late decode cannot post to the old window.
    void Detach() {
        cancelled=true;
        pending.clear();
        std::lock_guard<std::mutex> lock(mutex);
        window=nullptr;
    }
    void NotifyReady() {
        std::lock_guard<std::mutex> lock(mutex);
        if (window) PostMessageW(window,Ready,0,0);
    }
    // One active decode, no private idle thread, no COM pointers in the queue.
    static void CALLBACK Decode(PTP_CALLBACK_INSTANCE, void* context, PTP_WORK) {
        auto& work=*static_cast<Work*>(context);
        const auto& job=work.current;
        const auto initialized=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
        if (SUCCEEDED(initialized)) {
            work.result=ReadCardThumbnail(work.directory,job.file,job.bytes,job.width,job.height,work.cancelled);
            CoUninitialize();
        }
        work.NotifyReady();
        work.done=true;
        work.active=false;
        // Wake the retirement worker after the callback no longer uses the
        // window. Its destructor still joins this threadpool callback before
        // closing the work handle.
        work.completion.notify_all();
    }
    void Start() {
        if (current.token || pending.empty() || !task) return;
        current=std::move(pending.front());
        pending.pop_front();
        cancelled=false;
        done=false;
        active=true;
        SubmitThreadpoolWork(task);
    }
};

// Finished or cancelled thumbnail work can outlive its window while a
// synchronous file read is blocked. One process-owned worker retires those
// objects and is joined at process shutdown; closing a manager only detaches
// and hands the work over, so it never stalls the UI thread or creates an
// untracked detached thread for every close.
struct WebViewThumbnails::Cleanup final {
    ~Cleanup() {
        {
            std::lock_guard<std::mutex> lock(mutex_);
            stopping_=true;
        }
        ready_.notify_all();
        if (worker_.joinable()) worker_.join();
    }
    void Retire(std::shared_ptr<Work> work) {
        {
            std::lock_guard<std::mutex> lock(mutex_);
            waiting_.push_back(std::move(work));
            if (!worker_.joinable()) worker_=std::thread([this] { Run(); });
        }
        ready_.notify_all();
    }
private:
    void Run() {
        for (;;) {
            std::shared_ptr<Work> work;
            {
                std::unique_lock<std::mutex> lock(mutex_);
                ready_.wait(lock,[this] { return stopping_||!waiting_.empty(); });
                if (waiting_.empty()) return;
                work=std::move(waiting_.front());
                waiting_.pop_front();
            }
            {
                std::unique_lock<std::mutex> lock(work->mutex);
                work->completion.wait(lock,[&] { return !work->active.load(); });
            }
            work.reset(); // waits for the callback to return, then closes its work item
        }
    }
    std::mutex mutex_;
    std::condition_variable ready_;
    std::deque<std::shared_ptr<Work>> waiting_;
    bool stopping_=false;
    std::thread worker_;
};
WebViewThumbnails::Cleanup& WebViewThumbnails::Cleaner() {
    static Cleanup cleanup;
    return cleanup;
}
WebViewThumbnails::WebViewThumbnails()=default;
WebViewThumbnails::~WebViewThumbnails(){Stop();}
void WebViewThumbnails::Stop() {
    if (!work_) return;
    auto work=std::move(work_);
    work->Detach();
    // Ownership leaves the window before Retire starts the shared cleaner.
    Cleaner().Retire(std::move(work));
}
void WebViewThumbnails::Cancel() {
    if (!work_) return;
    work_->cancelled=true;
    work_->pending.clear();
}
bool WebViewThumbnails::Handle(std::wstring_view message, HWND window, const std::wstring& directory,
                               const Lookup& lookup, ICoreWebView2* view) {
    Request request;
    try {
        if (!Parse(message,request)) return false;
        if (request.file.empty()) {
            if (work_) {
                if (request.token==work_->current.token) work_->cancelled=true;
                auto& queue=work_->pending;
                queue.erase(std::remove_if(queue.begin(),queue.end(),[&](const auto& job){
                    return job.token==request.token;
                }),queue.end());
            }
            return true;
        }
        if (lookup && !directory.empty() && window) request.bytes=lookup(request.file);
        if (request.bytes) {
            if (!work_) work_=std::make_shared<Work>(window,directory);
            if (work_->task && work_->pending.size()<3) {
                work_->pending.push_back(std::move(request));
                work_->Start();
                return true;
            }
        }
    } catch (...) { if (!request.token) return false; }
    Fallback(view,request.token);
    return true;
}
void WebViewThumbnails::Deliver(ICoreWebView2Environment* environment, ICoreWebView2* view) {
    if (!work_ || !work_->done.exchange(false)) return;
    auto& work=*work_;
    const auto token=work.current.token;
    const bool cancelled=work.cancelled;
    auto pixels=std::move(work.result);
    work.current={};
    work.Start();
    if (!cancelled && !Share(environment,view,token,pixels)) Fallback(view,token);
}
}
