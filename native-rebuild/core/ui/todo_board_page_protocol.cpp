#include "core/ui/todo_board_page_protocol.h"

namespace lume::ui {
namespace {
constexpr int kMaxDepth = 64;

bool IsSpace(wchar_t c) noexcept { return c == L' ' || c == L'\t' || c == L'\n' || c == L'\r'; }

// Consumes one JSON string starting at json[pos] == '"'. `begin`/`end` bound
// the raw content between the quotes.
bool ScanString(std::wstring_view json, std::size_t& pos, std::size_t& begin, std::size_t& end) noexcept {
    if (pos >= json.size() || json[pos] != L'"') return false;
    begin = ++pos;
    while (pos < json.size()) {
        const wchar_t c = json[pos];
        if (c == L'"') {
            end = pos;
            ++pos;
            return true;
        }
        if (c == L'\\') {
            if (pos + 1 >= json.size()) return false;
            if (json[pos + 1] == L'u') {
                if (pos + 6 > json.size()) return false;
                for (std::size_t index = pos + 2; index < pos + 6; ++index) {
                    const wchar_t digit = json[index];
                    const bool hex = (digit >= L'0' && digit <= L'9') || (digit >= L'a' && digit <= L'f') ||
                                     (digit >= L'A' && digit <= L'F');
                    if (!hex) return false;
                }
                pos += 6;
            } else {
                pos += 2;
            }
            continue;
        }
        if (static_cast<unsigned int>(c) < 0x20) return false;
        ++pos;
    }
    return false;
}

bool SkipValue(std::wstring_view json, std::size_t& pos, int depth) noexcept {
    if (depth > kMaxDepth) return false;
    while (pos < json.size() && IsSpace(json[pos])) ++pos;
    if (pos >= json.size()) return false;
    const wchar_t c = json[pos];
    if (c == L'"') {
        std::size_t begin = 0, end = 0;
        return ScanString(json, pos, begin, end);
    }
    if (c == L'{' || c == L'[') {
        const wchar_t close = c == L'{' ? L'}' : L']';
        ++pos;
        while (true) {
            while (pos < json.size() && IsSpace(json[pos])) ++pos;
            if (pos >= json.size()) return false;
            if (json[pos] == close) {
                ++pos;
                return true;
            }
            if (c == L'{') {
                std::size_t begin = 0, end = 0;
                if (!ScanString(json, pos, begin, end)) return false;
                while (pos < json.size() && IsSpace(json[pos])) ++pos;
                if (pos >= json.size() || json[pos] != L':') return false;
                ++pos;
            }
            if (!SkipValue(json, pos, depth + 1)) return false;
            while (pos < json.size() && IsSpace(json[pos])) ++pos;
            if (pos < json.size() && json[pos] == L',') {
                ++pos;
                continue;
            }
            if (pos < json.size() && json[pos] == close) {
                ++pos;
                return true;
            }
            return false;
        }
    }
    const std::size_t start = pos;
    while (pos < json.size() && json[pos] != L',' && json[pos] != L'}' && json[pos] != L']' && !IsSpace(json[pos]))
        ++pos;
    return pos > start;
}
}  // namespace

TodoBoardEnvelope ReadTodoBoardEnvelope(std::wstring_view json) noexcept {
    TodoBoardEnvelope result;
    std::size_t pos = 0;
    while (pos < json.size() && IsSpace(json[pos])) ++pos;
    if (pos >= json.size() || json[pos] != L'{') return result;
    ++pos;
    while (pos < json.size()) {
        while (pos < json.size() && IsSpace(json[pos])) ++pos;
        if (pos >= json.size() || json[pos] == L'}') break;
        std::size_t keyBegin = 0, keyEnd = 0;
        if (!ScanString(json, pos, keyBegin, keyEnd)) break;
        const auto key = json.substr(keyBegin, keyEnd - keyBegin);
        while (pos < json.size() && IsSpace(json[pos])) ++pos;
        if (pos >= json.size() || json[pos] != L':') break;
        ++pos;
        while (pos < json.size() && IsSpace(json[pos])) ++pos;
        if (pos >= json.size()) break;
        if (key == L"scope") {
            std::size_t valueBegin = 0, valueEnd = 0;
            if (!ScanString(json, pos, valueBegin, valueEnd)) {
                if (!SkipValue(json, pos, 1)) break;
            } else {
                result.isTodoBoard = json.substr(valueBegin, valueEnd - valueBegin) == L"todo-board";
            }
        } else if (key == L"requestId") {
            const std::size_t start = pos;
            if (!SkipValue(json, pos, 1)) break;
            const auto token = json.substr(start, pos - start);
            bool digits = !token.empty();
            std::uint64_t value = 0;
            for (const wchar_t c : token) {
                if (c < L'0' || c > L'9') {
                    digits = false;
                    break;
                }
                value = value * 10 + static_cast<unsigned int>(c - L'0');
                if (value > 0xffffffffULL) {
                    digits = false;
                    break;
                }
            }
            if (digits && value > 0) {
                result.hasRequestId = true;
                result.requestId = static_cast<std::uint32_t>(value);
            }
        } else {
            if (!SkipValue(json, pos, 1)) break;
        }
        while (pos < json.size() && IsSpace(json[pos])) ++pos;
        if (pos < json.size() && json[pos] == L',') {
            ++pos;
            continue;
        }
        break;
    }
    return result;
}
}  // namespace lume::ui
