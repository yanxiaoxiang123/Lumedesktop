#include "platform/windows/music_desktop_controls.h"
#include "platform/windows/widget_ui/window_layer_policy.h"
#include "platform/windows/widget_ui/direct_write_tooltip.h"

#include <windowsx.h>
#include <wrl/client.h>
#include <wincodec.h>
#include <wincrypt.h>
#include <commctrl.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <string_view>
#include <utility>
#include <vector>

namespace lume::platform::windows {
namespace music_desktop_detail {
using Microsoft::WRL::ComPtr;
using Action = dynamic_island::Action;
constexpr std::size_t kArtworkLimit = 2800000;
std::wstring Time(double seconds) {
    const auto total = static_cast<unsigned>(std::clamp(seconds, 0.0, 1e9));
    const auto tail = total % 60;
    return std::to_wstring(total / 60) + L":" + (tail < 10 ? L"0" : L"") + std::to_wstring(tail);
}

struct Layout {
    WidgetRect artwork, title, artist, elapsed, remaining, timeline, buttons[3];
    float titleSize, artistSize, timeSize;
};

Layout Arrange(float w, float h) {
    const int tier = w >= 560 && h >= 280 ? 2 : w >= 400 && h >= 220 ? 1 : 0;
    const float px[] = {18, 26, 36}, py[] = {14, 22, 30}, pb[] = {10, 16, 24};
    const float cover[] = {48, 64, 88}, gap[] = {6, 12, 16};
    const float row[] = {24, 28, 32}, button[] = {40, 48, 64}, spacing[] = {28, 38, 54};
    const float metaGap[] = {12, 16, 20};
    const float titleSize[] = {16, 20, 25}, artistSize[] = {13, 15, 19}, timeSize[] = {11, 12, 14};
    const float x = px[tier], y = py[tier], b = button[tier], content = w - 2*x;
    const float by = h - pb[tier] - b, sy = by - gap[tier] - row[tier];
    const float cy = y + (sy - gap[tier] - y - cover[tier]) / 2;
    const float tx = x + cover[tier] + metaGap[tier], tw = w - x - tx - 16;
    const float timeWidth = tier == 2 ? 64.f : 54.f;
    Layout result{{x, cy, cover[tier], cover[tier]}, {tx, cy, tw, cover[tier]/2},
        {tx, cy+cover[tier]/2, tw, cover[tier]/2},
        {x, sy, timeWidth, row[tier]}, {w-x-timeWidth, sy, timeWidth, row[tier]},
        {x+timeWidth+9, sy, content-2*timeWidth-18, row[tier]}, {},
        titleSize[tier], artistSize[tier], timeSize[tier]};
    for (int i = 0; i < 3; ++i)
        result.buttons[i] = {w/2-b/2+(i-1)*(b+spacing[tier]), by, b, b};
    return result;
}

bool Contains(WidgetRect r, float x, float y) {
    return x >= r.x && y >= r.y && x < r.x+r.width && y < r.y+r.height;
}

void Ellipsis(WidgetCanvas& canvas, const std::wstring& text, WidgetRect rect,
              float size, float alpha, bool bold = false) {
    auto value = text;
    if (canvas.MeasureText(value, size, bold) > rect.width) {
        std::size_t low = 0, high = value.size();
        while (low < high) {
            const auto mid = (low+high+1)/2;
            if (canvas.MeasureText(value.substr(0, mid)+L"\u2026", size, bold) <= rect.width) low = mid;
            else high = mid-1;
        }
        if (low && value[low-1] >= 0xd800 && value[low-1] <= 0xdbff) --low;
        value = value.substr(0, low)+L"\u2026";
    }
    canvas.Text(value, rect, size, 0xffffff, alpha, bold);
}

void Triangle(WidgetCanvas& canvas, float cx, float cy, float width, float height,
              bool left, float alpha) {
    const float w = width-2, h = height-2;
    const float tip = cx+(left ? -w/2 : w/2), base = cx+(left ? w/2 : -w/2);
    canvas.Polygon({base, cy-h/2, tip, cy, base, cy+h/2}, 0xffffff, alpha, 2);
}

void DrawTransportIcon(WidgetCanvas& canvas, WidgetRect r,
                       int index, bool playing, bool enabled) {
    const float alpha = enabled ? 1.f : .3f;
    const float cx = r.x+r.width/2, cy = r.y+r.height/2, scale = r.width/40.f;
    if (index == 1 && playing) {
        canvas.Rounded({cx-7*scale, cy-10*scale, 5*scale, 20*scale}, 2*scale, 0xffffff, alpha);
        canvas.Rounded({cx+2*scale, cy-10*scale, 5*scale, 20*scale}, 2*scale, 0xffffff, alpha);
    } else if (index == 1) {
        Triangle(canvas, cx+scale, cy, 18*scale, 22*scale, false, alpha);
    } else {
        const bool left = index == 0;
        Triangle(canvas, cx-(left ? 6.f : -6.f)*scale, cy, 10*scale, 15*scale, left, alpha);
        Triangle(canvas, cx+(left ? 6.f : -6.f)*scale, cy, 10*scale, 15*scale, left, alpha);
    }
}

// Only in-memory PNG/JPEG data is accepted. No source-path, URL or account I/O.
std::vector<BYTE> ArtworkBytes(const std::string& value) {
    const std::string png = "data:image/png;base64,", jpeg = "data:image/jpeg;base64,";
    const auto prefix = value.compare(0, png.size(), png) == 0 ? png.size() :
        value.compare(0, jpeg.size(), jpeg) == 0 ? jpeg.size() : 0;
    if (!prefix || value.size() > kArtworkLimit || value.size() <= prefix) return {};
    if (value.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=", prefix)
        != std::string::npos) return {};
    DWORD length = 0;
    const auto count = static_cast<DWORD>(value.size()-prefix);
    if (!CryptStringToBinaryA(value.data()+prefix, count, CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT,
        nullptr, &length, nullptr, nullptr) || !length || length > 2*1024*1024) return {};
    std::vector<BYTE> bytes(length);
    if (!CryptStringToBinaryA(value.data()+prefix, count, CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT,
        bytes.data(), &length, nullptr, nullptr)) return {};
    bytes.resize(length);
    return bytes;
}

std::shared_ptr<const WidgetBitmap> DecodeCover(const std::vector<BYTE>& bytes) {
    if (bytes.empty()) return {};
    ComPtr<IWICImagingFactory> factory;
    ComPtr<IWICStream> stream;
    ComPtr<IWICBitmapDecoder> decoder;
    ComPtr<IWICBitmapFrameDecode> frame;
    ComPtr<IWICBitmapClipper> clip;
    ComPtr<IWICBitmapScaler> scale;
    ComPtr<IWICFormatConverter> convert;
    UINT w = 0, h = 0;
    GUID format{};
    if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
        IID_PPV_ARGS(factory.GetAddressOf()))) ||
        FAILED(factory->CreateStream(&stream)) ||
        FAILED(stream->InitializeFromMemory(const_cast<BYTE*>(bytes.data()), static_cast<DWORD>(bytes.size()))) ||
        FAILED(factory->CreateDecoderFromStream(stream.Get(), nullptr, WICDecodeMetadataCacheOnDemand, &decoder)) ||
        FAILED(decoder->GetContainerFormat(&format)) ||
        (format != GUID_ContainerFormatPng && format != GUID_ContainerFormatJpeg) ||
        FAILED(decoder->GetFrame(0, &frame)) || FAILED(frame->GetSize(&w, &h)) ||
        !w || !h || w > 2048 || h > 2048) return {};
    const auto side = std::min(w, h);
    WICRect crop{static_cast<INT>((w-side)/2), static_cast<INT>((h-side)/2),
                 static_cast<INT>(side), static_cast<INT>(side)};
    const auto output = std::min(256u, side);
    if (FAILED(factory->CreateBitmapClipper(&clip)) || FAILED(clip->Initialize(frame.Get(), &crop)) ||
        FAILED(factory->CreateBitmapScaler(&scale)) ||
        FAILED(scale->Initialize(clip.Get(), output, output, WICBitmapInterpolationModeFant)) ||
        FAILED(factory->CreateFormatConverter(&convert)) ||
        FAILED(convert->Initialize(scale.Get(), GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone,
            nullptr, 0, WICBitmapPaletteTypeCustom))) return {};
    auto bitmap = std::make_shared<WidgetBitmap>();
    bitmap->width = bitmap->height = output;
    bitmap->pixels.resize(static_cast<std::size_t>(output)*output);
    if (FAILED(convert->CopyPixels(nullptr, output*4, output*output*4,
        reinterpret_cast<BYTE*>(bitmap->pixels.data())))) return {};
    return bitmap;
}

} // namespace music_desktop_detail
using namespace music_desktop_detail;

MusicDesktopState ProjectMusicDesktopState(const dynamic_island::Media& media) {
    MusicDesktopState state;
    if (!media.available || !media.session || media.app.empty() || media.id.empty() ||
        media.id.size() > 128 || media.id.find('\0') != std::string::npos) return state;
    state.session = media.session;
    state.trackId = media.id;
    auto label = [](const std::wstring& text) {
        auto value = text.substr(0, 1024);
        for (auto& ch : value) if (ch < L' ' || ch == 0x7f) ch = L' ';
        return value;
    };
    state.title = label(media.title);
    state.artist = label(media.artist);
    state.duration = std::isfinite(media.duration) && media.duration > 0 && media.duration <= 1e9 ?
        media.duration : 0;
    if (media.positionKnown && std::isfinite(media.position))
        state.position = std::clamp(media.position, 0.0, state.duration);
    state.available = true;
    state.playing = media.playing;
    return state;
}
struct MusicDesktopControls::Impl {
    Impl(HINSTANCE instance, CommandHandler handler, WidgetHandler widgetHandler)
        : instance(instance), handler(std::move(handler)), widgetHandler(std::move(widgetHandler)) {
        WidgetWindowPorts ports;
        ports.glassScope = lume::platform::windows::glass_scope::Music;
        ports.supportsNoMaterial = false;
        ports.createLabel = L"新建音乐";  // Sends WidgetAction::Create.
        ports.draw = [this](WidgetCanvas& canvas, float w, float h) { Draw(canvas, w, h); };
        ports.interactiveAt = [this](float x, float y) { return Hit(x, y) >= 0; };
        ports.event = [this](HWND hwnd, UINT msg, WPARAM w, LPARAM l) { return Input(hwnd, msg, w, l); };
        ports.action = [this](WidgetAction action, const widget::Preferences& bounds) {
            const auto request = materialHandler;
            if (request && (action == WidgetAction::Liquid || action == WidgetAction::Frosted || action == WidgetAction::Acrylic)) {
                try { request(action, window->Handle()); } catch (...) {}
                return;
            }
            prefs = bounds;
            switch (action) {
            case WidgetAction::Close: Hide(); break;
            case WidgetAction::Lock: prefs.locked = !prefs.locked; window->Configure(prefs); break;
            case WidgetAction::Liquid: case WidgetAction::Frosted: case WidgetAction::Acrylic:
                prefs.frosted = action == WidgetAction::Frosted;
                prefs.acrylic = action == WidgetAction::Acrylic;
                window->Configure(prefs);
                break;
            case WidgetAction::Reset:
                prefs = widget::Defaults(MusicDesktopControls::Limits);
                prefs.enabled = true; window->Configure(prefs); break;
            default: break;
            }
            const auto callback = this->widgetHandler;
            if (callback) {
                try { callback(action, prefs); } catch (...) {}
            }
        };
        window = std::make_unique<NativeWidgetWindow>(instance, L"Silkdesk Music",
            MusicDesktopControls::Limits, std::move(ports));
    }
    ~Impl() { Shutdown(); }

    static LRESULT CALLBACK WidgetProc(HWND hwnd, UINT msg, WPARAM w, LPARAM l,
                                      UINT_PTR id, DWORD_PTR context) {
        auto* self = reinterpret_cast<Impl*>(context);
        if (msg == WM_NCDESTROY) RemoveWindowSubclass(hwnd, WidgetProc, id);
        if (msg == WM_CANCELMODE) { self->CancelGesture(); self->window->Paint(); }
        return DefSubclassProc(hwnd, msg, w, l);
    }
    void Dispatch(Action action) {
        if (stopped || !state.available || !handler) return;
        const auto callback = handler;
        try { callback({action, state.session, state.trackId}); } catch (...) {}
    }

    void Update(const dynamic_island::Media& snapshot) {
        if (stopped) return;
        auto next = ProjectMusicDesktopState(snapshot);
        const bool changedTrack = next.session != state.session || next.trackId != state.trackId;
        const bool changedTooltip = next.title != state.title || next.artist != state.artist ||
            next.playing != state.playing || next.available != state.available;
        const bool changedState = changedTrack || changedTooltip || next.duration != state.duration ||
            next.position != state.position;
        if (changedTrack) {
            ++generation;
            CancelGesture();
        }
        state = std::move(next);
        bool changedCover = false;
        const std::string* artwork = state.available ? &snapshot.artwork : nullptr;
        const bool accepted = artwork && artwork->size() <= kArtworkLimit &&
            (artwork->compare(0, 22, "data:image/png;base64,") == 0 ||
             artwork->compare(0, 23, "data:image/jpeg;base64,") == 0);
        const std::string_view nextArtwork = accepted ? std::string_view(*artwork) : std::string_view{};
        if (nextArtwork != artworkData) {
            changedCover=true;
            artworkData = nextArtwork;
            cover.reset(); coverAttempted = false;
        }
        if (window->ContentVisible()) {
            if(changedTooltip)UpdateTooltips();
            if(changedState||changedCover)window->Paint();
        }
    }
    bool Show() {
        if (stopped) return false;
        prefs.enabled = true;
        if (!window->Configure(prefs) || !window->Start()) { prefs.enabled = false; return false; }
        if (!SetWindowSubclass(window->Handle(), WidgetProc, 1, reinterpret_cast<DWORD_PTR>(this))) {
            Hide(); return false;
        }
        if (!tooltip) {
            INITCOMMONCONTROLSEX common{sizeof(common), ICC_WIN95_CLASSES};
            InitCommonControlsEx(&common);
            tooltip = CreateWindowExW(WS_EX_TOPMOST | WS_EX_NOACTIVATE, TOOLTIPS_CLASSW, nullptr,
                WS_POPUP | TTS_ALWAYSTIP | TTS_NOPREFIX, 0, 0, 0, 0, window->Handle(), nullptr, instance, nullptr);
            if (tooltip && !direct_write_tooltip::Attach(tooltip)) { DestroyWindow(tooltip); tooltip = nullptr; }
            if (tooltip) {
                window_layer::Register(tooltip,window_layer::Kind::Popup,window->Handle());
                SendMessageW(tooltip, TTM_SETMAXTIPWIDTH, 0, 420);
                for (UINT_PTR id = 1; id <= 5; ++id) {
                    TOOLINFOW tool{}; tool.cbSize = sizeof(tool); tool.hwnd = window->Handle();
                    tool.uId = id; tool.uFlags = TTF_SUBCLASS; tool.lpszText = const_cast<wchar_t*>(L"");
                    SendMessageW(tooltip, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&tool));
                }
            }
        }
        UpdateTooltips();
        return true;
    }
    void UpdateTooltips() {
        if (!tooltip || !window->Handle()) return;
        const auto layout = Geometry();
        const auto dpi = GetDpiForWindow(window->Handle());
        tooltipText = {
            L"\u4e0a\u4e00\u9996", state.playing ? L"\u6682\u505c" : L"\u64ad\u653e",
            L"\u4e0b\u4e00\u9996", L"\u64ad\u653e\u8fdb\u5ea6",
            state.title + L"\n" + state.artist};
        SetWindowTextW(window->Handle(), (L"Silkdesk Music: "+state.title).c_str());
        for (UINT_PTR id = 1; id <= 5; ++id) {
            const auto r = id <= 3 ? layout.buttons[id-1] : id == 4 ? layout.timeline :
                WidgetRect{layout.title.x, layout.title.y, layout.title.width,
                    layout.title.height+layout.artist.height};
            TOOLINFOW tool{}; tool.cbSize = sizeof(tool); tool.hwnd = window->Handle(); tool.uId = id;
            tool.rect = {static_cast<LONG>(r.x*dpi/96), static_cast<LONG>(r.y*dpi/96),
                static_cast<LONG>((r.x+r.width)*dpi/96), static_cast<LONG>((r.y+r.height)*dpi/96)};
            tool.lpszText = tooltipText[id-1].data();
            SendMessageW(tooltip, TTM_NEWTOOLRECTW, 0, reinterpret_cast<LPARAM>(&tool));
            SendMessageW(tooltip, TTM_UPDATETIPTEXTW, 0, reinterpret_cast<LPARAM>(&tool));
        }
    }
    void CancelGesture() {
        pressed = -1;
        if (window && window->Handle() && GetCapture() == window->Handle()) ReleaseCapture();
    }
    void Hide() {
        CancelGesture();
        if (window->Handle()) prefs = window->PreferredBounds();
        prefs.enabled = false;
        if (tooltip) { DestroyWindow(tooltip); tooltip = nullptr; }
        if (window->Handle()) RemoveWindowSubclass(window->Handle(), WidgetProc, 1);
        window->Stop();
        cover.reset(); coverAttempted = false; focus = -1; hover = -1;
    }
    void Shutdown() {
        if (stopped) return;
        stopped = true;
        Hide();
        artworkData.clear(); handler = {}; widgetHandler = {}; state = {};
    }
    Layout Geometry() const {
        RECT rect{}; const auto hwnd = window->Handle();
        GetClientRect(hwnd, &rect);
        const auto dpi = hwnd ? GetDpiForWindow(hwnd) : 96;
        return Arrange(static_cast<float>(rect.right)*96/std::max(1u, dpi),
            static_cast<float>(rect.bottom)*96/std::max(1u, dpi));
    }
    bool Enabled(int control) const { return state.available && control >= 0 && control < 3; }
    int Hit(float x, float y) const {
        const auto layout = Geometry();
        for (int i = 0; i < 3; ++i) if (Contains(layout.buttons[i], x, y)) return i;
        return -1;
    }
    void Activate(int control) {
        if (control >= 0 && control < 3) Dispatch(control == 0 ? Action::Previous :
            control == 1 ? Action::Toggle : Action::Next);
    }
    std::optional<LRESULT> Input(HWND hwnd, UINT msg, WPARAM w, LPARAM l) {
        if (msg == WM_SIZE || msg == WM_DPICHANGED) { UpdateTooltips(); return {}; }
        const auto dpi = std::max(1u, GetDpiForWindow(hwnd));
        const float x = static_cast<float>(GET_X_LPARAM(l))*96/dpi;
        const float y = static_cast<float>(GET_Y_LPARAM(l))*96/dpi;
        if (msg == WM_LBUTTONDOWN || msg == WM_LBUTTONDBLCLK) {
            const auto hit = Hit(x, y);
            if (hit < 0) return {};
            if (!Enabled(hit)) return 0;
            SetFocus(hwnd); focus = pressed = hit; gestureGeneration = generation;
            SetCapture(hwnd);
            window->Paint(); return 0;
        }
        if (msg == WM_MOUSEMOVE) {
            const int hit = Hit(x, y);
            if (hover != hit) { hover = hit; window->Paint(); }
            return {};
        }
        if (msg == WM_MOUSELEAVE) { hover = -1; window->Paint(); return {}; }
        if (msg == WM_LBUTTONUP && pressed >= 0) {
            const int control = pressed;
            const bool accept = gestureGeneration == generation && Enabled(control) &&
                Hit(x, y) == control;
            CancelGesture(); window->Paint();
            if (accept) Activate(control);
            return 0;
        }
        if (msg == WM_CAPTURECHANGED || msg == WM_KILLFOCUS) {
            CancelGesture();
            if (msg == WM_KILLFOCUS) focus = -1;
            window->Paint(); return {};
        }
        if (msg == WM_KEYDOWN) {
            if (w == VK_ESCAPE) { CancelGesture(); window->Paint(); return 0; }
            if (w == VK_TAB) {
                const int step = GetKeyState(VK_SHIFT) < 0 ? -1 : 1;
                if (focus < 0 && step < 0) focus = 0;
                for (int i = 0; i < 3; ++i) {
                    focus = (focus+step+3)%3;
                    if (Enabled(focus)) break;
                }
                window->Paint(); return 0;
            }
            if ((l & (1LL << 30)) != 0) return 0;
            if ((w == VK_SPACE || w == VK_RETURN)) {
                Activate(focus < 0 ? 1 : focus); return 0;
            }
        }
        return {};
    }
    void Draw(WidgetCanvas& canvas, float w, float h) {
        if (stopped || !std::isfinite(w) || !std::isfinite(h) || w < 320 || h < 152) return;
        const auto layout = Arrange(w, h);
        if (!coverAttempted) {
            cover = DecodeCover(ArtworkBytes(artworkData));
            coverAttempted = true;
        }
        const auto art = layout.artwork;
        canvas.Rounded(art, 6, 0xffffff, .08f);
        if (cover) canvas.ImageBitmap(cover, art);
        else {
            const float x = art.x+art.width*.45f, y = art.y+art.height*.28f;
            canvas.Line(x, y, x, y+art.height*.4f, 0xffffff, .5f, 2);
            canvas.Line(x, y, x+art.width*.22f, y+art.height*.1f, 0xffffff, .5f, 2);
            canvas.Rounded({x-8, y+art.height*.35f, 9, 6}, 3, 0xffffff, .5f);
        }
        Ellipsis(canvas, state.title.empty() ? L"\u6682\u65e0\u64ad\u653e" : state.title,
            layout.title, layout.titleSize, 1, true);
        Ellipsis(canvas, state.artist,
            layout.artist, layout.artistSize, .7f);
        const bool hasTimeline = state.duration > 0;
        const auto position = hasTimeline ? std::clamp(state.position, 0.0, state.duration) : 0.0;
        const auto elapsed = hasTimeline ? Time(position) : L"--:--";
        const auto remaining = hasTimeline ? L"-"+Time(state.duration-position) : L"--:--";
        const auto textWidth = std::max(canvas.MeasureText(elapsed, layout.timeSize),
            canvas.MeasureText(remaining, layout.timeSize));
        const float timeSize = layout.timeSize*std::min(1.f, layout.elapsed.width/std::max(1.f, textWidth));
        canvas.Text(elapsed, layout.elapsed, timeSize, 0xffffff, .72f);
        canvas.Text(remaining, layout.remaining, timeSize, 0xffffff, .72f, false, WidgetTextAlign::Right);
        const auto timeline = layout.timeline;
        const float progress = hasTimeline ? static_cast<float>(position/state.duration) : 0;
        canvas.Rounded({timeline.x, timeline.y+timeline.height/2-3, timeline.width, 6}, 3, 0xffffff, .34f);
        if (progress > 0) canvas.Rounded({timeline.x, timeline.y+timeline.height/2-3, timeline.width*progress, 6}, 3, 0xffffff);
        if (hasTimeline) canvas.Rounded({timeline.x+timeline.width*progress-5, timeline.y+timeline.height/2-5, 10, 10}, 5, 0xffffff);
        for (int i = 0; i < 3; ++i) {
            const auto& button = layout.buttons[i];
            if (Enabled(i) && (hover == i || pressed == i || focus == i)) {
                const float highlight = pressed == i ? .18f : .11f;
                canvas.Rounded({button.x+2, button.y+2, button.width-4, button.height-4},
                    (button.height-4)/2, 0xffffff, highlight);
            }
            DrawTransportIcon(canvas, layout.buttons[i], i, state.playing, Enabled(i));
        }
    }

    HINSTANCE instance;
    CommandHandler handler;
    WidgetHandler widgetHandler;
    MaterialHandler materialHandler;
    std::unique_ptr<NativeWidgetWindow> window;
    widget::Preferences prefs = widget::Defaults(MusicDesktopControls::Limits);
    MusicDesktopState state;
    std::string artworkData;
    std::shared_ptr<const WidgetBitmap> cover;
    std::array<std::wstring, 5> tooltipText;
    bool coverAttempted = false, stopped = false;
    int pressed = -1, hover = -1, focus = -1;
    std::uint64_t generation = 0, gestureGeneration = 0;
    HWND tooltip = nullptr;
};

MusicDesktopControls::MusicDesktopControls(HINSTANCE instance, CommandHandler callback,
                                            WidgetHandler widgetCallback)
    : impl_(std::make_unique<Impl>(instance, std::move(callback), std::move(widgetCallback))) {}
MusicDesktopControls::~MusicDesktopControls() = default;
void MusicDesktopControls::Update(const dynamic_island::Media& snapshot) { impl_->Update(snapshot); }
bool MusicDesktopControls::Configure(const widget::Preferences& prefs) {
    if (impl_->stopped || !impl_->window->Configure(prefs)) return false;
    impl_->prefs = prefs; return true;
}
void MusicDesktopControls::SetMaterialSelectionHandler(MaterialHandler handler) { impl_->materialHandler = std::move(handler); }
void MusicDesktopControls::SetGlassScope(std::uint32_t scope) { impl_->window->SetGlassScope(scope); }
bool MusicDesktopControls::Show() { return impl_->Show(); }
void MusicDesktopControls::Hide() { impl_->Hide(); }
bool MusicDesktopControls::Visible() const { return impl_->window->Handle() != nullptr; }
HWND MusicDesktopControls::Handle() const { return impl_->window->Handle(); }
widget::Preferences MusicDesktopControls::Bounds() const {
    return Handle() ? impl_->window->Bounds() : impl_->prefs;
}
widget::Preferences MusicDesktopControls::PreferredBounds() const {
    return Handle() ? impl_->window->PreferredBounds() : impl_->prefs;
}
const MusicDesktopState& MusicDesktopControls::State() const { return impl_->state; }
void MusicDesktopControls::Shutdown() { impl_->Shutdown(); }
void MusicDesktopControls::Draw(WidgetCanvas& canvas, float w, float h) { impl_->Draw(canvas, w, h); }
bool MusicDesktopControls::PreTranslateMessage(const MSG& msg) {
    if (!Handle() || msg.hwnd != Handle() || msg.message != WM_KEYDOWN || msg.wParam != VK_TAB) return false;
    return impl_->Input(msg.hwnd, msg.message, msg.wParam, msg.lParam).has_value();
}

} // namespace lume::platform::windows
