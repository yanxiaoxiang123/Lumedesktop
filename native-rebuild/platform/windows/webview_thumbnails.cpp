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
    // Guards every field below and the hand-off between UI and worker. The
    // worker publishes its result, generation and busy state in one critical
    // section before it notifies; Detach and Stop use the same lock so a late
    // callback can never post to an old window or overwrite a newer task.
    std::mutex mutex;
    HWND window;
    std::filesystem::path directory;
    PTP_WORK task;
    std::deque<Request> pending;
    Request current;
    unsigned long long generation=0;
    bool working=false, ready=false, cancelCurrent=false;
    std::atomic<bool> cancelFlag{false};
    std::condition_variable completion;
    CardThumbnail result;

    Work(HWND hwnd, const std::wstring& path) : window(hwnd), directory(path),
        task(CreateThreadpoolWork(Decode,this,nullptr)) {}
    ~Work() {
        cancelFlag=true;
        if (task) {
            WaitForThreadpoolWorkCallbacks(task,TRUE);
            CloseThreadpoolWork(task);
        }
    }
    // Called on the UI thread when the window stops using these thumbnails.
    // After this returns a late decode cannot post to the old window.
    void Detach() {
        std::lock_guard<std::mutex> lock(mutex);
        pending.clear();
        window=nullptr;
        if (current.token) {
            cancelFlag=true;
            cancelCurrent=true;
        }
    }
    void CancelAll() {
        std::lock_guard<std::mutex> lock(mutex);
        pending.clear();
        if (current.token) {
            cancelFlag=true;
            cancelCurrent=true;
        }
    }
    void CancelToken(unsigned token) {
        std::lock_guard<std::mutex> lock(mutex);
        if (current.token==token) {
            cancelFlag=true;
            cancelCurrent=true;
        }
        pending.erase(std::remove_if(pending.begin(),pending.end(),[&](const auto& job){
            return job.token==token;
        }),pending.end());
    }
    bool Enqueue(Request request) {
        std::lock_guard<std::mutex> lock(mutex);
        if (!task || pending.size()>=3) return false;
        pending.push_back(std::move(request));
        return true;
    }
    // One active decode, no private idle thread, no COM pointers in the queue.
    static void CALLBACK Decode(PTP_CALLBACK_INSTANCE, void* context, PTP_WORK) {
        auto& work=*static_cast<Work*>(context);
        const auto initialized=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
        for (;;) {
            Request job;
            unsigned long long generation=0;
            {
                std::lock_guard<std::mutex> lock(work.mutex);
                if (!work.working || !work.current.token) break;
                job=work.current;
                generation=work.generation;
            }
            CardThumbnail decoded;
            if (SUCCEEDED(initialized))
                decoded=ReadCardThumbnail(work.directory,job.file,job.bytes,job.width,job.height,work.cancelFlag);
            bool advance=false;
            {
                std::lock_guard<std::mutex> lock(work.mutex);
                if (work.working && work.generation==generation && work.current.token==job.token) {
                    work.result=std::move(decoded);
                    work.ready=true;
                    if (work.window && PostMessageW(work.window,Ready,0,0)) {
                        // Notified after every shared write in this lock.
                    } else if (work.window) {
                        // Posting failed: the UI will never see this result.
                        // Drop it and move the next queued task forward instead
                        // of stalling behind a dead token.
                        work.ready=false;
                        work.result=CardThumbnail{};
                        work.current={};
                        if (!work.pending.empty()) {
                            work.current=std::move(work.pending.front());
                            work.pending.pop_front();
                            ++work.generation;
                            work.cancelFlag=false;
                            work.cancelCurrent=false;
                            advance=true;
                        }
                    }
                    // With no attached window (Detach) the result stays
                    // unpublished and the retirement path owns the object.
                }
                if (!advance) work.working=false;
            }
            if (!advance) break;
        }
        if (SUCCEEDED(initialized)) CoUninitialize();
        work.completion.notify_all();
    }
    void Start() {
        std::lock_guard<std::mutex> lock(mutex);
        if (current.token || pending.empty() || !task) return;
        current=std::move(pending.front());
        pending.pop_front();
        ++generation;
        cancelFlag=false;
        cancelCurrent=false;
        ready=false;
        result=CardThumbnail{};
        working=true;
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
                work->completion.wait(lock,[&] { return !work->working; });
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
    work_->CancelAll();
}
bool WebViewThumbnails::Handle(std::wstring_view message, HWND window, const std::wstring& directory,
                               const Lookup& lookup, ICoreWebView2* view) {
    Request request;
    try {
        if (!Parse(message,request)) return false;
        if (request.file.empty()) {
            if (work_) work_->CancelToken(request.token);
            return true;
        }
        if (lookup && !directory.empty() && window) request.bytes=lookup(request.file);
        if (request.bytes) {
            if (!work_) work_=std::make_shared<Work>(window,directory);
            if (work_->Enqueue(std::move(request))) {
                work_->Start();
                return true;
            }
        }
    } catch (...) { if (!request.token) return false; }
    Fallback(view,request.token);
    return true;
}
void WebViewThumbnails::Deliver(ICoreWebView2Environment* environment, ICoreWebView2* view) {
    if (!work_) return;
    auto& work=*work_;
    Request job;
    bool cancelled=false;
    CardThumbnail pixels;
    {
        std::lock_guard<std::mutex> lock(work.mutex);
        if (!work.ready) return;
        work.ready=false;
        job=work.current;
        cancelled=work.cancelCurrent||work.cancelFlag.load();
        pixels=std::move(work.result);
        work.result=CardThumbnail{};
        work.current={};
        work.cancelCurrent=false;
    }
    // Advance the queue before sharing so a failed or slow presentation cannot
    // stall the next request.
    work.Start();
    if (job.token && !cancelled) {
        if (!Share(environment,view,job.token,pixels)) Fallback(view,job.token);
    }
}
}
