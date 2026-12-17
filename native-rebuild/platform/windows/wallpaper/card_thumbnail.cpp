#include "core/wallpaper/wallpaper_id_policy.h"
#include "platform/windows/wallpaper/card_thumbnail.h"
#include <windows.h>
#include <wincodec.h>
#include <wrl/client.h>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <string>

namespace lume::platform::windows {
using Microsoft::WRL::ComPtr;

bool IsCardFile(std::string_view name) noexcept {
    const auto dot = name.find('.');
    if (dot == name.npos || !wallpaper::IsLocalImportId(name.substr(0,dot))) return false;
    const auto ext = name.substr(dot);
    return ext == ".jpg" || ext == ".jpeg" || ext == ".png" || ext == ".bmp";
}

namespace {
struct File {
    HANDLE handle;
    ~File() { if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle); }
};
constexpr std::uint64_t MaxFile = 32ull * 1024 * 1024;
constexpr std::uint64_t MaxPixels = 32ull * 1024 * 1024;
constexpr unsigned MaxSide = 1536;

// WIC can report an animated PNG as a single frame. Leave animation, embedded
// colour transforms, high bit depth and EXIF orientation to the full browser decoder.
bool PlainPng(const std::vector<BYTE>& data) {
    if (data.size() < 33 || std::memcmp(data.data(), "\x89PNG\r\n\x1a\n",8) || data[24] > 8) return false;
    for (std::size_t offset=8; offset+12<=data.size();) {
        const auto* p = data.data()+offset;
        const auto size = (std::size_t(p[0])<<24) | (std::size_t(p[1])<<16) | (std::size_t(p[2])<<8) | p[3];
        if (size > data.size()-offset-12) return false;
        const std::string_view type(reinterpret_cast<const char*>(p+4),4);
        if (type == "IDAT") return true;
        if (type == "acTL" || type == "iCCP" || type == "eXIf" || type == "cICP" ||
            type == "gAMA" || type == "cHRM") return false;
        offset += size+12;
    }
    return false;
}
bool PlainJpeg(const std::vector<BYTE>& data) {
    if (data.size()<4 || data[0]!=0xff || data[1]!=0xd8) return false;
    for (std::size_t i=2; i+4<=data.size();) {
        if (data[i++]!=0xff) return false;
        while (i<data.size() && data[i]==0xff) ++i;
        if (i+3>data.size()) return false;
        const auto marker=data[i++];
        if (marker==0xda) return true;
        // APP1/2 can carry orientation, HDR gain maps or ICC profiles.
        if (marker==0xe1 || marker==0xe2 || marker==0xee) return false;
        const std::size_t length=(std::size_t(data[i])<<8)|data[i+1];
        if (length<2 || length>data.size()-i) return false;
        i+=length;
    }
    return false;
}
}

CardThumbnail ReadCardThumbnail(const std::filesystem::path& directory, const std::string& name,
    std::uint64_t expectedBytes, unsigned width, unsigned height, const std::atomic<bool>& cancelled) noexcept {
    try {
        if (!IsCardFile(name) || !directory.is_absolute() || !expectedBytes || expectedBytes>MaxFile ||
            !width || !height || width>MaxSide || height>MaxSide || cancelled) return {};
        const auto path = directory / name;
        const auto attributes = GetFileAttributesW(directory.c_str());
        if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & FILE_ATTRIBUTE_REPARSE_POINT)) return {};
        std::vector<BYTE> data;
        {
            File file{CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,
                FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_SEQUENTIAL_SCAN,nullptr)};
            BY_HANDLE_FILE_INFORMATION info{};
            if (file.handle == INVALID_HANDLE_VALUE || !GetFileInformationByHandle(file.handle,&info) ||
                (info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)) ||
                info.nNumberOfLinks!=1 || info.nFileSizeHigh || info.nFileSizeLow!=expectedBytes) return {};
            data.resize(info.nFileSizeLow);
            DWORD read = 0;
            if (!ReadFile(file.handle,data.data(),info.nFileSizeLow,&read,nullptr) ||
                read!=info.nFileSizeLow || cancelled) return {};
        }
        const auto ext = path.extension();
        const bool png = ext==L".png", bmp = ext==L".bmp";
        if (png ? !PlainPng(data) : bmp ? (data.size()<54 || data[0]!='B' || data[1]!='M' ||
            data[14]!=40 || data[15] || data[16] || data[17] || data[28]!=24) : !PlainJpeg(data)) return {};
        // Bind only the built-in codec for the declared type.
        ComPtr<IWICImagingFactory> factory;
        ComPtr<IWICStream> stream;
        ComPtr<IWICBitmapDecoder> decoder;
        ComPtr<IWICBitmapFrameDecode> frame;
        const auto& clsid = png ? CLSID_WICPngDecoder : bmp ? CLSID_WICBmpDecoder : CLSID_WICJpegDecoder;
        UINT count=0,w=0,h=0;
        if (FAILED(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&factory))) ||
            FAILED(factory->CreateStream(&stream)) ||
            FAILED(stream->InitializeFromMemory(data.data(),static_cast<DWORD>(data.size()))) ||
            FAILED(CoCreateInstance(clsid,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&decoder))) ||
            FAILED(decoder->Initialize(stream.Get(),WICDecodeMetadataCacheOnDemand)) ||
            FAILED(decoder->GetFrameCount(&count)) || count!=1 || FAILED(decoder->GetFrame(0,&frame)) ||
            FAILED(frame->GetSize(&w,&h)) || !w || !h || w>32768 || h>32768 || std::uint64_t(w)*h>MaxPixels)
            return {};
        // Retain the original aspect ratio. CSS object-fit still owns cropping.
        const double scale = std::max(double(width)/w,double(height)/h);
        if (scale>=1 || cancelled) return {};
        CardThumbnail image;
        image.width = static_cast<unsigned>(std::ceil(w*scale));
        image.height = static_cast<unsigned>(std::ceil(h*scale));
        if (image.width>MaxSide || image.height>MaxSide || image.width*image.height>1280u*1024u) return {};
        ComPtr<IWICFormatConverter> premultiplied,rgba;
        ComPtr<IWICBitmapScaler> scaler;
        if (FAILED(factory->CreateFormatConverter(&premultiplied)) ||
            FAILED(premultiplied->Initialize(frame.Get(),GUID_WICPixelFormat32bppPBGRA,WICBitmapDitherTypeNone,
                nullptr,0,WICBitmapPaletteTypeCustom)) || FAILED(factory->CreateBitmapScaler(&scaler)) ||
            FAILED(scaler->Initialize(premultiplied.Get(),image.width,image.height,WICBitmapInterpolationModeFant)) ||
            FAILED(factory->CreateFormatConverter(&rgba)) ||
            FAILED(rgba->Initialize(scaler.Get(),GUID_WICPixelFormat32bppRGBA,WICBitmapDitherTypeNone,
                nullptr,0,WICBitmapPaletteTypeCustom)) || cancelled) return {};
        image.rgba.resize(image.width*image.height*4);
        const auto stride=image.width*4;
        for (unsigned y=0; y<image.height; y+=64) {
            if (cancelled) return {};
            const auto lines=std::min(64u,image.height-y);
            const WICRect strip{0,static_cast<INT>(y),static_cast<INT>(image.width),static_cast<INT>(lines)};
            if (FAILED(rgba->CopyPixels(&strip,stride,stride*lines,image.rgba.data()+stride*y))) return {};
        }
        return image;
    } catch (...) { return {}; }
}
}
