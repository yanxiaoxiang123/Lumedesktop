#include "apps/shell/todo_board.h"
#include "core/todo/todo_model.h"
#include "core/todo/todo_sheet.h"
#include "core/ui/todo_board_page_protocol.h"
#include "platform/windows/text_util.h"
#include "vendor/nlohmann/json.hpp"
#include <algorithm>
#include <array>
#include <cstdio>
#include <limits>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace lume::shell {
namespace {
using Json = nlohmann::json;
using platform::windows::WindowsLocalTime;
constexpr std::size_t MaxAppliedRequests = 64;

std::string DateText(calendar::Date date) {
    char text[16]{};
    std::snprintf(text, sizeof(text), "%04d-%02d-%02d", date.year, date.month, date.day);
    return text;
}
std::string ClockText(const todo::LocalDateTime& value) {
    char text[8]{};
    std::snprintf(text, sizeof(text), "%02d:%02d", value.hour, value.minute);
    return text;
}
std::optional<calendar::Date> ParseBoardDay(std::string_view input) {
    const std::string text(input);
    calendar::Date date{};
    char tail = 0;
    if (text.size() != 10 || std::sscanf(text.c_str(), "%4d-%2d-%2d%c", &date.year, &date.month, &date.day, &tail) != 3)
        return std::nullopt;
    return calendar::IsValidDate(date) ? std::optional<calendar::Date>(date) : std::nullopt;
}
bool Midnight(const todo::LocalDateTime& value) {
    return !value.hour && !value.minute && !value.second && !value.millisecond;
}
long long DayNumber(calendar::Date date) {
    const int y = date.year - (date.month <= 2 ? 1 : 0), era = (y >= 0 ? y : y - 399) / 400;
    const int yoe = y - era * 400;
    const int doy = (153 * (date.month + (date.month > 2 ? -3 : 9)) + 2) / 5 + date.day - 1;
    return static_cast<long long>(era) * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy;
}
const char* ColorName(todo::Color color) {
    static constexpr std::array<const char*, 6> names{"none", "red", "orange", "yellow", "green", "blue"};
    const auto index = static_cast<std::size_t>(color);
    return index < names.size() ? names[index] : "none";
}
std::string FoldedSearch(std::string_view input) {
    auto space = [](unsigned char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v'; };
    std::size_t begin = 0, end = input.size();
    while (begin < end && space(static_cast<unsigned char>(input[begin]))) ++begin;
    while (end > begin && space(static_cast<unsigned char>(input[end - 1]))) --end;
    std::string result;
    result.reserve(end - begin);
    for (std::size_t index = begin; index < end; ++index) {
        char c = input[index];
        if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
        result.push_back(c);
    }
    return result;
}
bool ContainsFolded(std::string_view haystack, std::string_view foldedNeedle) {
    if (foldedNeedle.empty()) return true;
    if (foldedNeedle.size() > haystack.size()) return false;
    const auto fold = [](char c) -> unsigned char {
        return c >= 'A' && c <= 'Z' ? static_cast<unsigned char>(c - 'A' + 'a') : static_cast<unsigned char>(c);
    };
    for (std::size_t start = 0; start + foldedNeedle.size() <= haystack.size(); ++start) {
        std::size_t offset = 0;
        while (offset < foldedNeedle.size() &&
               fold(haystack[start + offset]) == static_cast<unsigned char>(foldedNeedle[offset]))
            ++offset;
        if (offset == foldedNeedle.size()) return true;
    }
    return false;
}

struct BoardRow {
    const todo::TaskView* task = nullptr;
    std::string_view id, title, notes;
    std::string date, time;
    bool completed = false;
    todo::Millis updatedAt = 0;
    todo::Color color = todo::Color::None;
};
BoardRow MakeRow(const todo::TaskView& task, const todo::ILocalTimePort& port) {
    BoardRow row;
    row.task = &task;
    row.id = std::string_view(task.id.data(), task.id.size());
    row.title = std::string_view(task.title.data(), task.title.size());
    row.notes = std::string_view(task.notes.data(), task.notes.size());
    row.completed = task.completed;row.updatedAt = task.updatedAt;row.color = task.color;
    if (task.schedule) {
        const auto start = port.ToLocal(task.schedule->startAt);
        const auto end = port.ToLocal(task.schedule->endAt);
        if (start) {
            row.date = DateText(start->date);
            row.time = ClockText(*start);
        }
        if (start && end) {
            const bool allDay = Midnight(*start) && Midnight(*end) && DayNumber(end->date) > DayNumber(start->date);
            if (allDay) row.time.clear();
        }
    } else if (task.day) {
        row.date = DateText(*task.day);
    }
    return row;
}
struct QueryContext {
    std::string filter, search, today, weekStart, weekEnd;
};
bool MatchesSearch(const BoardRow& row, const QueryContext& context) {
    return context.search.empty() || ContainsFolded(row.title, context.search) ||
        ContainsFolded(row.notes, context.search);
}
bool MatchesFilter(const BoardRow& row, const QueryContext& context) {
    if (context.filter == "today") {
        if (!context.today.empty() && row.date == context.today) return true;
        return !row.completed && !row.date.empty() && !context.today.empty() && row.date < context.today;
    }
    if (context.filter == "week")
        return !context.weekStart.empty() && !row.date.empty() && row.date >= context.weekStart &&
            row.date <= context.weekEnd;
    if (context.filter == "overdue")
        return !row.completed && !row.date.empty() && !context.today.empty() && row.date < context.today;
    return true;
}
std::string ColumnOf(const BoardRow& row, const std::string& today) {
    if (row.completed) return "done";
    if (row.date.empty() || (!today.empty() && row.date <= today)) return "today";
    return "later";
}
bool OpenLess(const BoardRow* a, const BoardRow* b) {
    const std::string_view ad = a->date.empty() ? std::string_view("9999") : std::string_view(a->date);
    const std::string_view bd = b->date.empty() ? std::string_view("9999") : std::string_view(b->date);
    if (ad != bd) return ad < bd;
    const std::string_view at = a->time.empty() ? std::string_view("99") : std::string_view(a->time);
    const std::string_view bt = b->time.empty() ? std::string_view("99") : std::string_view(b->time);
    if (at != bt) return at < bt;
    if (a->title != b->title) return a->title < b->title;
    return a->id < b->id;
}
bool DoneLess(const BoardRow* a, const BoardRow* b) {
    if (a->updatedAt != b->updatedAt) return a->updatedAt > b->updatedAt;
    return a->id < b->id;
}
bool AgendaLess(const BoardRow* a, const BoardRow* b) {
    if (a->completed != b->completed) return !a->completed;
    const std::string_view at = a->time.empty() ? std::string_view("99") : std::string_view(a->time);
    const std::string_view bt = b->time.empty() ? std::string_view("99") : std::string_view(b->time);
    if (at != bt) return at < bt;
    if (a->title != b->title) return a->title < b->title;
    return a->id < b->id;
}
}  // namespace

std::wstring TodoBoard::State(std::string_view result, std::string_view error, std::uint32_t requestId) const {
    return BuildState(todos_ ? todos_->Read() : todo::RepositorySnapshot{}, result, error, requestId, {}, {});
}

std::wstring TodoBoard::BuildState(const todo::RepositorySnapshot& snapshot, std::string_view result,
    std::string_view error, std::uint32_t requestId, std::string_view addedId, std::string_view focusId) const {
    const bool available = todos_ != nullptr;
    const todo::ILocalTimePort* port = todos_ ? &todos_->Time() : nullptr;
    std::string today, weekStart, weekEnd;
    if (port) {
        const auto local = port->ToLocal(WindowsLocalTime::NowMillis());
        if (local) {
            today = DateText(local->date);
            const int weekday = calendar::Weekday(local->date);
            if (weekday >= 0) {
                const int offset = (weekday + 6) % 7;
                if (const auto start = calendar::AddDays(local->date, -offset)) {
                    weekStart = DateText(*start);
                    if (const auto end = calendar::AddDays(*start, 6)) weekEnd = DateText(*end);
                }
            }
        }
    }
    QueryContext context;
    context.filter = view_.filter;
    context.search = FoldedSearch(view_.search);
    context.today = today;
    context.weekStart = weekStart;
    context.weekEnd = weekEnd;

    std::vector<BoardRow> rows;
    if (port) {
        rows.reserve(snapshot.tasks.size());
        for (const auto& task : snapshot.tasks) {
            if (task.deletedAt || task.projected) continue;
            rows.push_back(MakeRow(task, *port));
        }
    }

    std::size_t openCount = 0, completedCount = 0, todayCount = 0, weekCount = 0, overdueCount = 0;
    struct DayBucket {
        std::size_t total = 0, open = 0, completed = 0;
        std::vector<std::string> dots;
    };
    std::map<std::string, DayBucket> dayMap;
    for (const auto& row : rows) {
        if (!row.date.empty()) {
            auto& bucket = dayMap[row.date];
            ++bucket.total;
            if (row.completed) ++bucket.completed;
            else {
                ++bucket.open;
                if (bucket.dots.size() < 3) bucket.dots.emplace_back(ColorName(row.color));
            }
        }
        if (row.completed) {
            ++completedCount;
            continue;
        }
        ++openCount;
        if (!row.date.empty() && !today.empty()) {
            if (row.date <= today) ++todayCount;
            if (row.date < today) ++overdueCount;
        }
        if (!row.date.empty() && !weekStart.empty() && row.date >= weekStart && row.date <= weekEnd) ++weekCount;
    }

    std::vector<const BoardRow*> matched;
    matched.reserve(rows.size());
    for (const auto& row : rows)
        if (MatchesSearch(row, context) && MatchesFilter(row, context)) matched.push_back(&row);

    std::vector<const BoardRow*> todayRows, laterRows, doneRows;
    for (const auto* row : matched) {
        const auto column = ColumnOf(*row, today);
        if (column == "done") doneRows.push_back(row);
        else if (column == "later") laterRows.push_back(row);
        else todayRows.push_back(row);
    }
    std::sort(todayRows.begin(), todayRows.end(), OpenLess);
    std::sort(laterRows.begin(), laterRows.end(), OpenLess);
    std::sort(doneRows.begin(), doneRows.end(), DoneLess);

    const auto makePage = [&](const std::vector<const BoardRow*>& list, std::size_t limit) -> Json {
        const std::size_t total = list.size();
        const std::size_t prefix = std::min(limit, total);
        Json items = Json::array();
        if (port) for (std::size_t index = 0; index < prefix; ++index)
            items.push_back(todo::SheetRow(*list[index]->task, *port));
        if (port && !focusId.empty()) {
            for (std::size_t index = prefix; index < total; ++index)
                if (list[index]->id == focusId) {
                    items.push_back(todo::SheetRow(*list[index]->task, *port));
                    break;
                }
        }
        return Json{{"total", total}, {"shown", items.size()}, {"hasMore", total > prefix}, {"items", std::move(items)}};
    };

    Json columns = Json::object();
    columns["today"] = makePage(todayRows, view_.todayLimit);
    columns["later"] = makePage(laterRows, view_.laterLimit);
    columns["done"] = makePage(doneRows, view_.doneLimit);

    const std::string day = view_.day.empty() ? today : view_.day;
    std::vector<const BoardRow*> agendaRows;
    if (!day.empty()) {
        for (const auto& row : rows) if (row.date == day) agendaRows.push_back(&row);
        std::sort(agendaRows.begin(), agendaRows.end(), AgendaLess);
    }
    std::size_t agendaOpen = 0;
    for (const auto* row : agendaRows) if (!row->completed) ++agendaOpen;
    Json agenda = makePage(agendaRows, view_.agendaLimit);
    agenda["date"] = day;
    agenda["open"] = agendaOpen;
    agenda["completed"] = agendaRows.size() - agendaOpen;

    Json days = Json::object();
    for (const auto& [date, bucket] : dayMap) {
        Json dots = Json::array();
        for (const auto& color : bucket.dots) dots.push_back(color);
        days[date] = Json{{"total", bucket.total}, {"open", bucket.open}, {"completed", bucket.completed}, {"dots", std::move(dots)}};
    }

    Json tasks = Json::array();
    for (const char* column : {"today", "later", "done"})
        for (const auto& item : columns[column]["items"]) tasks.push_back(item);

    Json message{{"version", 1}, {"type", "todo-board-state"}, {"result", std::string(result)}, {"error", std::string(error)}};
    if (requestId) message["requestId"] = requestId;
    message["available"] = available;
    message["writable"] = available && snapshot.writable;
    message["today"] = today;
    message["revision"] = snapshot.revision;
    message["query"] = Json{{"filter", view_.filter}, {"search", view_.search}, {"day", day},
        {"todayLimit", view_.todayLimit}, {"laterLimit", view_.laterLimit}, {"doneLimit", view_.doneLimit},
        {"agendaLimit", view_.agendaLimit}, {"focusId", std::string(focusId)}};
    message["counts"] = Json{{"total", rows.size()}, {"open", openCount}, {"completed", completedCount},
        {"all", openCount}, {"today", todayCount}, {"week", weekCount}, {"overdue", overdueCount},
        {"matching", matched.size()}};
    message["columns"] = std::move(columns);
    message["days"] = std::move(days);
    message["agenda"] = std::move(agenda);
    message["tasks"] = std::move(tasks);

    if (!addedId.empty()) {
        message["addedId"] = std::string(addedId);
        bool visible = false;
        std::string conflict, column;
        const auto found = std::find_if(rows.begin(), rows.end(), [&](const BoardRow& row) { return row.id == addedId; });
        if (found != rows.end()) {
            const bool searchOk = MatchesSearch(*found, context);
            const bool filterOk = MatchesFilter(*found, context);
            visible = searchOk && filterOk;
            if (!visible) conflict = searchOk ? "filter" : "search";
            else column = ColumnOf(*found, today);
        }
        message["added"] = Json{{"id", std::string(addedId)}, {"visible", visible}, {"conflict", conflict}, {"column", column}};
    }

    const auto encoded = message.dump(-1, ' ', false, Json::error_handler_t::replace);
    return text::Wide(encoded);
}

const TodoBoard::AppliedRequest* TodoBoard::Applied(std::uint32_t requestId) const {
    if (!requestId) return nullptr;
    const auto found = std::find_if(appliedRequests_.begin(), appliedRequests_.end(),
        [&](const AppliedRequest& item) { return item.requestId == requestId; });
    return found == appliedRequests_.end() ? nullptr : &*found;
}
void TodoBoard::RememberApplied(std::uint32_t requestId, std::string addedId) {
    if (!requestId) return;
    for (auto& item : appliedRequests_) {
        if (item.requestId != requestId) continue;
        if (!addedId.empty()) item.addedId = std::move(addedId);
        return;
    }
    if (appliedRequests_.size() >= MaxAppliedRequests) appliedRequests_.pop_front();
    appliedRequests_.push_back({requestId, std::move(addedId)});
}
std::optional<std::wstring> TodoBoard::Handle(std::wstring_view raw) {
    if (raw.find(L"todo-board") == std::wstring_view::npos) return std::nullopt;
    // Native-side bound independent of the page: WebView2 JSON length in
    // UTF-16 units, checked before parsing the full message.
    const auto envelope = ui::ReadTodoBoardEnvelope(raw);
    if (envelope.isTodoBoard && raw.size() > ui::TodoBoardMaxMessageUnits)
        return State("error", "too-large", envelope.hasRequestId ? envelope.requestId : 0);
    const auto message = Json::parse(text::Utf8(raw), nullptr, false);
    if (!message.is_object() || message.value("version", 0) != 1 || message.value("scope", std::string{}) != "todo-board")
        return std::nullopt;
    std::uint32_t declaredRequestId = 0;
    if (const auto request = message.find("requestId");
        request != message.end() && request->is_number_unsigned()) {
        const auto value = request->get<std::uint64_t>();
        if (value && value <= std::numeric_limits<std::uint32_t>::max())
            declaredRequestId = static_cast<std::uint32_t>(value);
    }
    if (raw.size() > ui::TodoBoardMaxMessageUnits)
        return State("error", "too-large", declaredRequestId);
    const auto action = message.value("action", std::string{});

    if (action == "snapshot") {
        View next = view_;
        for (auto it = message.begin(); it != message.end(); ++it) {
            const auto& key = it.key();
            if (key == "version" || key == "scope" || key == "action") continue;
            const auto& value = it.value();
            if (key == "filter") {
                if (!value.is_string()) return State("error", "invalid");
                const auto textValue = value.get<std::string>();
                if (textValue != "all" && textValue != "today" && textValue != "week" && textValue != "overdue")
                    return State("error", "invalid");
                next.filter = textValue;
            } else if (key == "search") {
                if (!value.is_string() || !todo::ValidUtf8Length(value.get<std::string>(), ui::TodoBoardMaxSearchUnits))
                    return State("error", "invalid");
                next.search = value.get<std::string>();
            } else if (key == "day") {
                if (!value.is_string()) return State("error", "invalid");
                const auto textValue = value.get<std::string>();
                if (!textValue.empty() && !ParseBoardDay(textValue)) return State("error", "invalid");
                next.day = textValue;
            } else if (key == "todayLimit" || key == "laterLimit" || key == "doneLimit" || key == "agendaLimit") {
                if (!value.is_number_unsigned()) return State("error", "invalid");
                const auto number = value.get<std::uint64_t>();
                if (number > ui::TodoBoardMaxLimit) return State("error", "invalid");
                if (key == "todayLimit") next.todayLimit = static_cast<std::size_t>(number);
                else if (key == "laterLimit") next.laterLimit = static_cast<std::size_t>(number);
                else if (key == "doneLimit") next.doneLimit = static_cast<std::size_t>(number);
                else next.agendaLimit = static_cast<std::size_t>(number);
            } else if (key == "focusId") {
                if (!value.is_string() || !todo::ValidUtf8Length(value.get<std::string>(), ui::TodoBoardMaxFocusIdUnits))
                    return State("error", "invalid");
                next.focusId = value.get<std::string>();
            } else {
                return State("error", "invalid");
            }
        }
        view_ = next;
        // A focus request is one-shot: it pins the located row in this reply
        // without disturbing later pages or unsolicited snapshots.
        const std::string focus = view_.focusId;
        view_.focusId.clear();
        return BuildState(todos_ ? todos_->Read() : todo::RepositorySnapshot{}, "snapshot", {}, 0, {}, focus);
    }

    std::uint32_t requestId = 0;
    if (const auto request = message.find("requestId"); request != message.end()) {
        if (!request->is_number_unsigned()) return State("error", "invalid");
        const auto value = request->get<std::uint64_t>();
        if (!value || value > std::numeric_limits<std::uint32_t>::max()) return State("error", "invalid");
        requestId = static_cast<std::uint32_t>(value);
    }
    const auto reject = [&](std::string_view error) { return State("error", error, requestId); };
    // Retries reuse the original request id. Acknowledging an applied request
    // again leaves the store untouched, so an add is never duplicated. Check
    // this before looking up a task that an earlier request may have changed.
    if (action != "open") {
        if (const auto* applied = Applied(requestId))
            return BuildState(todos_ ? todos_->Read() : todo::RepositorySnapshot{}, "applied", {}, requestId,
                applied->addedId, applied->addedId);
    }
    if (!todos_) return reject("read-only");
    const auto snapshot = todos_->Read();
    if (!snapshot.writable) return reject("read-only");
    const auto& time = todos_->Time();
    const auto now = WindowsLocalTime::NowMillis();
    todo::Command command;command.scope = snapshot.scope;
    const todo::TaskView* existing = nullptr;
    if (action != "add") {
        const auto id = message.find("id");
        if (id == message.end() || !id->is_string()) return reject("invalid");
        const auto found = std::find_if(snapshot.tasks.begin(), snapshot.tasks.end(),
            [&](const auto& task) { return task.id == id->get<std::string>() && !task.deletedAt; });
        if (found == snapshot.tasks.end()) return reject("not-found");
        existing = &*found;command.id = found->id;
    }
    if (action == "open") {
        if (!open_) return reject("invalid");
        const auto start = existing->schedule ? time.ToLocal(existing->schedule->startAt) : std::nullopt;
        open_(existing->id, start ? start->date : existing->day.value_or(calendar::Date{}));
        return State();
    }
    if (action == "complete" || action == "restore" || action == "delete") {
        command.type = action == "complete" ? todo::CommandType::Complete :
            action == "restore" ? todo::CommandType::Restore : todo::CommandType::Delete;
    } else if (action == "add" || action == "update") {
        command.type = action == "add" ? todo::CommandType::Add : todo::CommandType::Update;
        if (const auto error = todo::ReadSheetPatch(message, existing, action == "add", time, now, command.patch); !error.empty())
            return reject(error);
    } else return reject("invalid");
    const auto result = todos_->Dispatch(command);
    if (!result.ok) return reject(todo::SheetErrorName(result.error));
    std::string addedId;
    if (action == "add") {
        for (const auto& task : result.snapshot.tasks) {
            if (task.deletedAt || task.projected) continue;
            const bool existed = std::any_of(snapshot.tasks.begin(), snapshot.tasks.end(),
                [&](const auto& older) { return older.id == task.id; });
            if (!existed) {
                addedId = task.id;
                break;
            }
        }
    }
    RememberApplied(requestId, addedId);
    return BuildState(result.snapshot, "applied", {}, requestId, addedId,
        action == "add" ? std::string_view(addedId.data(), addedId.size()) : std::string_view{});
}
}  // namespace lume::shell
