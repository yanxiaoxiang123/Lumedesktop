// Exercise the widget renderer and input on an isolated Windows desktop.
#include "platform/windows/music_desktop_controls.cpp"

#include <fstream>
#include <iostream>
#include <limits>
#include <filesystem>

using namespace lume::platform::windows;
using lume::dynamic_island::Media;
using lume::dynamic_island::Action;

namespace {
void Expect(bool ok, const char* message) {
    if (!ok) { std::cerr << message << '\n'; std::exit(1); }
}
Media Sample() {
    Media media;
    media.session = 42;
    media.app = "fixture.exe";
    media.id = "native-track";
    media.title = L"\u4e2d\u6587 title";
    media.artist = L"Artist";
    media.available = media.playing = media.positionKnown = true;
    media.position = 25;
    media.duration = 180;
    return media;
}
void SaveBitmap(const WidgetBitmap& bitmap, const std::filesystem::path& path) {
    BITMAPFILEHEADER file{};
    BITMAPINFOHEADER info{};
    file.bfType = 0x4d42; file.bfOffBits = sizeof(file)+sizeof(info);
    file.bfSize = file.bfOffBits+static_cast<DWORD>(bitmap.pixels.size()*4);
    info.biSize = sizeof(info); info.biWidth = static_cast<LONG>(bitmap.width);
    info.biHeight = -static_cast<LONG>(bitmap.height); info.biPlanes = 1; info.biBitCount = 32;
    std::ofstream output(path, std::ios::binary);
    output.write(reinterpret_cast<const char*>(&file), sizeof(file));
    output.write(reinterpret_cast<const char*>(&info), sizeof(info));
    // Composite the production transparent foreground over a neutral dark
    // backdrop; this does not claim to verify live desktop glass.
    auto pixels = bitmap.pixels;
    for (auto& p : pixels) {
        const auto a = p >> 24;
        const auto background = 48*(255-a)/255;
        p = 0xff000000u | (std::min(255u, ((p>>16)&255)+background)<<16) |
            (std::min(255u, ((p>>8)&255)+background)<<8) | std::min(255u, (p&255)+background);
    }
    output.write(reinterpret_cast<const char*>(pixels.data()), static_cast<std::streamsize>(pixels.size()*4));
    Expect(output.good(), "离屏位图写入失败");
}

}

int main(int argc, char** argv) {
    const auto original = GetThreadDesktop(GetCurrentThreadId());
    const auto name = L"LumeMediaFixture-" + std::to_wstring(GetCurrentProcessId());
    const auto desktop = CreateDesktopW(name.c_str(), nullptr, nullptr, 0, GENERIC_ALL, nullptr);
    Expect(desktop && SetThreadDesktop(desktop), "isolated test desktop");
    Expect(SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)), "COM");
    {
        auto sample = Sample();
        const auto state = ProjectMusicDesktopState(sample);
        Expect(state.session == 42 && state.trackId == "native-track" && state.position == 25 &&
            state.duration == 180 && state.available && state.playing && state.artist == sample.artist,
            "Windows media state projection");
        Expect(state.title.find(L"\u4e2d\u6587") != std::wstring::npos, "中文元数据转换失败");
        sample.position = 300;
        Expect(ProjectMusicDesktopState(sample).position == 180, "clamp progress");
        sample.position = std::numeric_limits<double>::quiet_NaN();
        Expect(ProjectMusicDesktopState(sample).position == 0, "non-finite progress");
        sample.position = 90;
        sample.positionKnown = false;
        Expect(ProjectMusicDesktopState(sample).position == 0, "no invented timeline");
        sample.id.clear();
        Expect(!ProjectMusicDesktopState(sample).available, "missing track identity");
        sample = Sample(); sample.app.clear();
        Expect(!ProjectMusicDesktopState(sample).available, "missing Windows session");
        std::vector<MusicDesktopCommand> commands;
        MusicDesktopControls controls(GetModuleHandleW(nullptr),
            [&](const auto& value) { commands.push_back(value); });
        controls.Update(Sample());
        Expect(!controls.Handle() && !controls.Visible() && commands.empty(), "passive update");
        auto prefs = lume::widget::Defaults(MusicDesktopControls::Limits);
        prefs.enabled = true;
        Expect(controls.Configure(prefs) && controls.Show(), "show isolated widget");
        const auto hwnd = controls.Handle();
        const auto key = [&](WPARAM code) { SendMessageW(hwnd, WM_KEYDOWN, code, 0); };
        for (const auto action : {Action::Previous, Action::Toggle, Action::Next}) {
            const auto before = commands.size();
            key(VK_TAB); key(VK_RETURN);
            Expect(commands.size() == before + 1 && commands.back().action == action &&
                commands.back().id == "native-track" && commands.back().session == 42, "matching transport command");
        }
        sample = Sample(); sample.id = "different-track"; sample.session = 43;
        controls.Update(sample);
        key(VK_SPACE);
        Expect(commands.size() == 4 && commands.back().session == 43 && commands.back().id == sample.id,
            "current session identity");
        controls.Update({});
        key(VK_RETURN);
        Expect(commands.size() == 4 && !controls.State().available, "no control with no session");
        controls.Hide();
        Expect(ArtworkBytes("https://example.invalid/cover.png").empty() &&
            ArtworkBytes("file:///C:/private.png").empty() &&
            ArtworkBytes("data:image/png;base64,%%%%").empty(), "封面触发了越界资源读取");

        Expect(!DecodeCover({1, 2, 3, 4}), "坏图片未拒绝");
        const auto png = std::string("data:image/png;base64,") +
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
        Expect(!ArtworkBytes(png).empty(), "合法 base64 被拒绝");
        const auto image = DecodeCover(ArtworkBytes(png));
        Expect(image && image->width == 1, "内存 PNG 解码失败");

        const auto button = [&](bool playing) {
            WidgetCanvas canvas; WidgetBitmap bitmap;
            Expect(canvas.Begin(48, 48, 96), "button canvas");
            DrawTransportIcon(canvas, {0, 0, 48, 48}, 1, playing, true);
            Expect(canvas.Finish(bitmap), "button render");
            return bitmap;
        };
        const auto pausedButton = button(false), playingButton = button(true);
        const auto at = [](const WidgetBitmap& b, int x, int y) { return b.pixels[static_cast<std::size_t>(y)*48+x] >> 24; };
        Expect(at(pausedButton, 24, 4) == 0 && at(playingButton, 24, 4) == 0 &&
            at(pausedButton, 24, 45) == 0 && at(playingButton, 24, 45) == 0,
            "play/pause icon has a circular base or underline");
        Expect(pausedButton.pixels != playingButton.pixels, "play/pause icons did not switch");

        if (argc == 2) std::filesystem::create_directories(argv[1]);
        for (const int status : {0, 1, 2}) {
            sample = status ? Sample() : Media{};
            sample.playing = status == 1;
            if (status == 2) sample.artwork = png;
            controls.Update(sample);
            for (unsigned dpi : {96u, 144u, 192u}) {
                for (const auto size : {SIZE{320, 152}, SIZE{440, 230}, SIZE{600, 300}}) {
                    WidgetCanvas canvas; WidgetBitmap bitmap;
                    Expect(canvas.Begin(static_cast<float>(size.cx), static_cast<float>(size.cy), dpi), "离屏画布失败");
                    controls.Draw(canvas, static_cast<float>(size.cx), static_cast<float>(size.cy));
                    Expect(canvas.Finish(bitmap) && bitmap.width == static_cast<unsigned>(MulDiv(size.cx, dpi, 96)),
                        "离屏绘制或 DPI 尺寸错误");
                    const auto count = std::count_if(bitmap.pixels.begin(), bitmap.pixels.end(),
                        [](auto pixel) { return (pixel>>24) > 32; });
                    Expect(count > 300, "音乐画布为空");
                    Expect(!controls.Handle(), "离屏测试意外创建桌面组件");
                    if (argc == 2 && dpi == 96) SaveBitmap(bitmap, std::filesystem::path(argv[1]) /
                        ("music-"+std::to_string(static_cast<int>(status))+"-"+std::to_string(size.cx)+".bmp"));
                }
            }
        }
        controls.Shutdown(); controls.Shutdown(); controls.Update(Sample());
        Expect(!controls.Show() && !controls.Handle() && commands.size() == 4, "stopped widget is inert");
    }
    CoUninitialize();
    SetThreadDesktop(original);
    CloseDesktop(desktop);
    std::cout << "Windows media transport, artwork and desktop widget layout passed\n";
}
