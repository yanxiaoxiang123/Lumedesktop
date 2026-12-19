#pragma once
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace lume::ui {
// Page messages arrive as WebView2 JSON text. Limits are counted in UTF-16
// code units (std::wstring::size(), the same unit as JSON.stringify().length)
// so escaping in the JSON text is included in the measurement.
//
// Generic application messages stay on the original small channel. To-do edits
// can carry 10,000-unit notes and 100 sub-steps of 500 units each, so they get
// their own bounded channel with a larger per-message and queued-byte budget.
inline constexpr std::size_t ApplicationMaxMessageUnits = 8192;
inline constexpr std::size_t ApplicationQueueCapacity = 16;
inline constexpr std::size_t ApplicationMaxQueuedUnits = ApplicationMaxMessageUnits * ApplicationQueueCapacity;

// A valid to-do command serializes to at most ~490,000 UTF-16 units even when
// every character needs a six-unit \uXXXX escape (10,000-unit notes, 100
// sub-steps with 200-unit ids and 500-unit titles, 500-unit task id/title).
// 512 Ki units leaves headroom for that worst case.
inline constexpr std::size_t TodoBoardMaxMessageUnits = 512 * 1024;
inline constexpr std::size_t TodoBoardQueueCapacity = 16;
inline constexpr std::size_t TodoBoardMaxQueuedUnits = 2 * 1024 * 1024;

// Board queries are answered with bounded pages. The host owns filtering,
// search, totals and stable ordering; the page only requests how many rows of
// each column/agenda it has loaded so far.
inline constexpr std::size_t TodoBoardOpenPageSize = 200;
inline constexpr std::size_t TodoBoardDonePageSize = 40;
inline constexpr std::size_t TodoBoardAgendaPageSize = 100;
inline constexpr std::size_t TodoBoardMaxLimit = 2000;
inline constexpr std::size_t TodoBoardMaxSearchUnits = 1000;
inline constexpr std::size_t TodoBoardMaxFocusIdUnits = 500;

struct TodoBoardEnvelope {
    bool isTodoBoard = false;
    bool hasRequestId = false;
    std::uint32_t requestId = 0;
};

// Reads the top-level "scope" and "requestId" fields of a JSON object without
// validating the rest of the message. String contents and nested objects are
// skipped; only an unsigned 32-bit non-zero integer counts as a request id.
TodoBoardEnvelope ReadTodoBoardEnvelope(std::wstring_view json) noexcept;
}  // namespace lume::ui
