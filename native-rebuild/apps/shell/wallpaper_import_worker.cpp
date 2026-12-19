#include "apps/shell/wallpaper_import_worker.h"
#include "core/wallpaper/library.h"
#include "platform/windows/text_util.h"
#include <windows.h>
#include <filesystem>
#include <set>
#include <utility>

namespace lume::shell {
namespace {
namespace fs=std::filesystem;
struct ImportPathLess {
    bool operator()(const std::wstring& left,const std::wstring& right)const {
        return CompareStringOrdinal(left.data(),static_cast<int>(left.size()),
            right.data(),static_cast<int>(right.size()),TRUE)==CSTR_LESS_THAN;
    }
};
}
WallpaperImportWorker::~WallpaperImportWorker() {
    Cancel();
    Join();
}
void WallpaperImportWorker::Join() {
    if(worker_.joinable())worker_.join();
}
WallpaperImportWorker::StartResult WallpaperImportWorker::Start(std::string libraryRoot,
    std::vector<std::string> imported,StopRequested stop,Completion completion) {
    if(busy_.load(std::memory_order_acquire))return StartResult::Busy;
    Join();
    busy_.store(true,std::memory_order_release);
    cancel_.store(false,std::memory_order_release);
    try {
        worker_=std::thread([this,root=std::move(libraryRoot),imported=std::move(imported),
                stop=std::move(stop),completion=std::move(completion)]() mutable {
            lume::wallpaper::Library isolated(root);
            std::string failure;
            const auto remember=[&](const std::string& value){if(failure.empty())failure=value;};
            const auto cancelled=[&]{
                if(cancel_.load(std::memory_order_acquire)||(stop&&stop())) {
                    if(failure.empty())failure="WALLPAPER_CANCELLED";
                    cancel_.store(true,std::memory_order_release);
                    return true;
                }
                return false;
            };
            if(!cancelled()) {
                const auto loaded=isolated.Load();
                if(!loaded.ok)remember(loaded.error);
                std::set<std::wstring,ImportPathLess> seen;
                std::vector<std::string> paths;
                for(const auto& path:imported) {
                    if(!loaded.ok||cancelled())break;
                    try {
                        if(!path.empty()&&path.find('\0')==std::string::npos) {
                            const auto source=fs::absolute(fs::u8path(path)).lexically_normal().make_preferred();
                            if(source.native().size()<=32767) {
                                if(seen.insert(source.native()).second)paths.push_back(source.u8string());
                                continue;
                            }
                        }
                    } catch(...) {}
                    paths.emplace_back(); // Preserve the first input error in order.
                }
                if(!paths.empty()&&!cancelled()) {
                    const auto result=isolated.ImportLocalBatch(paths,&cancel_);
                    if(!result.ok)remember(result.error);
                }
            }
            busy_.store(false,std::memory_order_release);
            if(completion)completion(std::move(failure));
        });
    } catch(...) {
        busy_.store(false,std::memory_order_release);
        return StartResult::Failed;
    }
    return StartResult::Started;
}
}
