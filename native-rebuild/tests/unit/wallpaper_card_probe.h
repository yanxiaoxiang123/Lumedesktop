#pragma once
#include "platform/windows/webview_page_window.h"
#include "platform/windows/wallpaper/card_thumbnail.h"
#include "vendor/nlohmann/json.hpp"
#include <filesystem>
#include <iostream>

// Opt-in with LUME_TEST_CARD=1 and --handshake-only in an isolated staged UI.
// test-thumbnails/ contains a 3840x2160 blue JPEG, a half-transparent red
// PNG, an EXIF JPEG, and an unlisted copy, all named custom-1234567-<n>.*.
namespace card_probe {
using namespace lume::platform::windows;
inline std::filesystem::path Directory() {
    wchar_t path[32768]{};
    GetModuleFileNameW(nullptr,path,32768);
    return std::filesystem::path(path).parent_path()/L"test-thumbnails";
}
inline std::string Name(int i) {
    return "custom-1234567-"+std::to_string(i)+(i==2?".png":".jpg");
}
inline bool Configure(WebViewPageWindow& window) {
    const auto media=Directory();
    for (int i=1;i<=4;++i) if (!std::filesystem::is_regular_file(media/Name(i))) {
        std::cerr<<"Missing thumbnail fixture "<<i<<'\n';return false;
    }
    for (const auto* bad:{"../custom-1-1.png","custom-1-2.png:x","custom-1-2.gif","custom--1.jpg",
                           "custom-0-0.jpg.png","custom-1-2-3.bmp","custom-1-/1.jpg","custom-1-2.apk"})
        if (IsCardFile(bad))return false;
    const auto size=std::filesystem::file_size(media/Name(1));
    if (!IsCardFile(Name(1)) || !IsCardFile(Name(2)) || !IsCardFile("custom-0-0.bmp") ||
        !ReadCardThumbnail(media,Name(1),size+1,256,144,false).rgba.empty() ||
        !ReadCardThumbnail(media,Name(1),size,1537,30,false).rgba.empty() ||
        !ReadCardThumbnail(media,Name(1),size,256,144,true).rgba.empty() ||
        !ReadCardThumbnail(media,Name(1),33ull<<20,256,144,false).rgba.empty())return false;
    window.ConfigureWallpaper({},media.wstring());
    window.ConfigureThumbnails([media](const std::string& name)->std::uint64_t{
        for(int i=1;i<=3;++i)if (name==Name(i))return std::filesystem::file_size(media/name);
        return 0;
    });
    return true;
}
inline std::wstring State() {
    nlohmann::json library=nlohmann::json::array();
    for(int i=1;i<=36;++i) {
        const auto name=Name(i);
        library.push_back({{"id",name.substr(0,name.find('.'))},{"title",name},
            {"kind",i<=4?"image":"video"},{"thumbnail",""},
            {"url",i<=4?"https://lume-wallpaper.local/"+name:""},
            {"bytes",i<=4?std::filesystem::file_size(Directory()/name):1},{"missing",false}});
    }
    const nlohmann::json snapshot={{"version",1},{"type","wallpaper-state"},{"revision",1},
        {"status","idle"},{"error",""},{"loadStatus","loaded"},{"playerAvailable",false},
        {"pauseFullscreen",true},{"displays",nlohmann::json::array()},{"library",library}};
    const auto text=snapshot.dump();
    return {text.begin(),text.end()};
}
constexpr auto Script=LR"JS(
(async()=>{
    const send=fields=>chrome.webview.postMessage({scope:"thumb-probe",...fields});
    const wait=async(condition,label)=>{
        for(let n=0;n<180;++n){
            if(condition())return;
            await new Promise(resolve=>setTimeout(resolve,16));
        }
        throw Error(label);
    };
    const report={};
    try {
        await new Promise(resolve=>chrome.webview.addEventListener("message",event=>{
            if(event.data?.type==="wallpaper-state")resolve();
        }));
        document.querySelector('.lume-tabs [data-view="wallpaperLocal"]').click();
        const card=i=>document.querySelector('[data-wallpaper-id="custom-1234567-'+i+'"]');
        const image=i=>card(i)?.querySelector("img");
        const canvas=i=>card(i)?.querySelector("canvas");

        const drawn=i=>canvas(i)?.width>0 && card(i).querySelector("[data-wallpaper-poster-fallback]").hidden;
        await wait(()=>drawn(1)&&drawn(2),"paint");
        for(const i of [1,2]){
            const c=canvas(i),rect=c.getBoundingClientRect();
            const pixel=Array.from(c.getContext("2d").getImageData(1,1,1,1).data);
            report[i]=[c.width,c.height,pixel];
            if(c.width<rect.width*devicePixelRatio || c.height<rect.height*devicePixelRatio ||
                c.width>=3840 || getComputedStyle(c).objectFit!=="cover")throw Error("density");
            if(i===1?(pixel[2]<245||pixel[0]>10||pixel[3]!==255):
                (pixel[0]<245||pixel[2]>10||Math.abs(pixel[3]-128)>1))throw Error("color");
        }
        await wait(()=>image(3)?.naturalWidth>0&&image(4)?.naturalWidth>0,"original fallback");
        report.fallback=true;
        const grid=canvas(1).closest(".wallpaper-grid");
        grid.scrollTo({top:grid.scrollHeight,behavior:"instant"});
        report.scroll=[grid.scrollTop,grid.scrollHeight,grid.clientHeight,canvas(1).getBoundingClientRect().top,
            getComputedStyle(grid).overflowY,document.querySelectorAll(".wallpaper-card").length];
        await wait(()=>canvas(1)?.width===0,"scroll release");
        grid.scrollTop=0;
        await wait(()=>drawn(1),"scroll restore");
        send({visible:false});
        await wait(()=>canvas(1)?.width===0,"hide");
        send({visible:true});
        await wait(()=>drawn(1),"show");
        report.release=true;
        card(1).click();
        await wait(()=>document.querySelector(".wallpaper-detail-poster")?.naturalWidth===3840,"full detail");
        send({...report,passed:true});
    } catch(error){
        send({...report,passed:false,error:String(error),
            top:document.querySelector(".wallpaper-grid")?.scrollTop,y:document.querySelector("canvas")?.getBoundingClientRect().y,content:document.querySelector("#content")?.innerHTML.slice(0,180),
            cards:Array.from(document.querySelectorAll(".wallpaper-card")).slice(0,5).map(c=>
               [c.querySelector("canvas")?.width,c.querySelector("img")?.naturalWidth])});
    }
})();
)JS";
}
