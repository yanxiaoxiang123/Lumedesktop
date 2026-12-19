#include "apps/shell/todo_board.h"
#include "core/todo/todo_model.h"
#include "core/ui/todo_board_page_protocol.h"
#include "platform/windows/text_util.h"
#include "unique_test_directory.h"
#include "vendor/nlohmann/json.hpp"
#include <algorithm>
#include <filesystem>
#include <iostream>
#include <stdexcept>
using namespace lume;
using Json = nlohmann::json;
namespace {
void Check(bool v, const char* m) { if (!v) throw std::runtime_error(m); }
Json Parse(const std::optional<std::wstring>& reply) {
    Check(reply.has_value(), "board command is recognised");
    return Json::parse(text::Utf8(*reply));
}
std::wstring Command(const Json& value) { return text::Wide(value.dump()); }
const Json* Find(const Json& state, const std::string& title) {
    for (const auto& task : state["tasks"]) if (task["title"] == title) return &task;
    return nullptr;
}
}  // namespace
int main() {
    try {
        const auto root = UniqueTestDirectory(std::filesystem::u8path(TODO_TEST_ARTIFACT_ROOT));
        shell::TodoSession session((root / "calendar.json").u8string());
        std::string opened;
        shell::TodoBoard board(&session, [&](const std::string& id, calendar::Date) { opened = id; });
        Check(!board.Handle(L"{\"version\":1,\"scope\":\"music\",\"action\":\"snapshot\"}"), "other scopes are ignored");
        auto state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "snapshot"}})));
        Check(state["type"] == "todo-board-state" && state["writable"] && state["tasks"].empty() && state["today"].get<std::string>().size() == 10,
            "empty writable snapshot");
        const auto today = state["today"].get<std::string>();
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "add"}, {"title", u8"写周报"},
            {"date", today}, {"time", "16:30"}, {"color", "orange"}})));
        Check(state["result"] == "applied", "add applies");
        const auto* task = Find(state, u8"写周报");
        Check(task && (*task)["date"] == today && (*task)["time"] == "16:30" && (*task)["end"] == "17:30" && (*task)["color"] == "orange",
            "added task keeps date, time, one hour slot and colour");
        const auto id = (*task)["id"].get<std::string>();
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id}, {"date", "2030-01-15"}})));
        task = Find(state, u8"写周报");
        Check(state["result"] == "applied" && task && (*task)["date"] == "2030-01-15" && (*task)["time"] == "16:30" && (*task)["end"] == "17:30",
            "moving a day keeps its time and duration");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "complete"}, {"id", id}})));
        Check(Find(state, u8"写周报") && (*Find(state, u8"写周报"))["completed"] == true, "complete applies");
        Check(session.Read().tasks.front().completed, "the shared store sees the completion");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "restore"}, {"id", id}})));
        Check((*Find(state, u8"写周报"))["completed"] == false, "restore applies");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id}, {"time", "25:00"}})));
        Check(state["result"] == "error" && state["error"] == "invalid", "invalid time is rejected");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "add"}, {"title", "  "}, {"date", today}})));
        Check(state["result"] == "error", "blank titles are rejected");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id},
            {"date", "2030-01-15"}, {"allDay", true}, {"days", 3}, {"reminder", 1440}, {"frequency", "weekly"}})));
        task = Find(state, u8"写周报");
        Check(state["result"] == "applied" && task && (*task)["allDay"] == true && (*task)["days"] == 3 && (*task)["time"] == "" &&
            (*task)["endDate"] == "2030-01-17" && (*task)["reminder"] == 1440 && (*task)["frequency"] == "weekly" && (*task)["repeat"] == true,
            "all-day span, reminder and repeat round trip");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id},
            {"date", "2030-01-15"}, {"allDay", false}, {"days", 1}, {"time", "23:00"}, {"end", "01:00"}, {"reminder", -1}, {"frequency", "none"}})));
        task = Find(state, u8"写周报");
        Check(state["result"] == "applied" && (*task)["allDay"] == false && (*task)["time"] == "23:00" && (*task)["end"] == "01:00" &&
            (*task)["endDate"] == "2030-01-16" && (*task)["reminder"] == -1 && (*task)["frequency"] == "none",
            "a timed slot past midnight rolls to the next day; reminder and repeat clear");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id},
            {"date", "2030-01-15"}, {"allDay", true}, {"days", 0}})));
        Check(state["result"] == "error" && state["error"] == "invalid-time", "zero-day spans are rejected");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id},
            {"subtasks", Json::array({{{"id", "s1"}, {"title", u8"先做饭"}, {"completed", true}}, {{"id", "s2"}, {"title", u8" 再洗碗 "}, {"completed", false}}})}})));
        task = Find(state, u8"写周报");
        Check(state["result"] == "applied" && (*task)["subtasks"].size() == 2 && (*task)["subtasks"][0]["completed"] == true &&
            (*task)["subtasks"][1]["title"] == u8"再洗碗", "subtasks save, trim and keep their order");
        {
            shell::TodoSession reload((root / "calendar.json").u8string());
            Check(reload.Read().tasks.front().subtasks.size() == 2, "subtasks persist in the shared store");
        }
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "update"}, {"id", id},
            {"subtasks", Json::array({{{"id", "s1"}, {"title", "a"}, {"completed", false}}, {{"id", "s1"}, {"title", "b"}, {"completed", false}}})}})));
        Check(state["result"] == "error", "duplicate subtask ids are rejected");
        board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "open"}, {"id", id}}));
        Check(opened == id, "open hands the task to the native editor");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "delete"}, {"id", id}})));
        Check(state["result"] == "applied" && state["tasks"].empty(), "delete applies");
        state = Parse(board.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "complete"}, {"id", id}})));
        Check(state["result"] == "error" && state["error"] == "not-found", "deleted tasks report not-found");
        shell::TodoBoard missing(nullptr, {});
        state = Parse(missing.Handle(Command({{"version", 1}, {"scope", "todo-board"}, {"action", "snapshot"}})));
        Check(state["available"] == false && state["writable"] == false, "no store is reported as unavailable");

        // Long edits: the page's real JSON size for 9,000 ASCII letters.
        const auto repeat = [](const char* unit, std::size_t count) {
            std::string text;
            for (std::size_t i = 0; i < count; ++i) text += unit;
            return text;
        };
        {
            const std::string notes(9000, 'a');
            const Json add{{"version", 1}, {"scope", "todo-board"}, {"action", "add"}, {"requestId", 501},
                {"title", "long-9000"}, {"date", today}, {"notes", notes}};
            const auto wide = text::Wide(add.dump());
            Check(wide.size() > 9000 && wide.size() < 9200, "9,000-letter edit serializes past the old 8 KiB limit");
            state = Parse(board.Handle(wide));
            const auto* saved = Find(state, "long-9000");
            Check(state["result"] == "applied" && saved && (*saved)["notes"] == notes, "9,000-letter notes save");
        }
        // Maximum notes: 10,000 UTF-16 units in Chinese, emoji and escapes.
        {
            const std::string chinese = repeat(u8"中", 10000);
            const std::string emoji = repeat(u8"😀", 5000);
            const std::string escaped = repeat(u8"中", 9992) + "\n\\\"" + repeat(u8"中", 5);
            Check(todo::ValidUtf8Length(chinese, 10000) && todo::ValidUtf8Length(emoji, 10000) &&
                todo::ValidUtf8Length(escaped, 10000), "fixtures are full-length notes");
            int nextRequest = 510;
            for (const auto& [title, notes] : {std::pair{"notes-chinese", chinese}, std::pair{"notes-emoji", emoji},
                     std::pair{"notes-escaped", escaped}}) {
                Json add{{"version", 1}, {"scope", "todo-board"}, {"action", "add"}, {"requestId", nextRequest++},
                    {"title", title}, {"date", today}, {"notes", notes}};
                const auto wide = text::Wide(add.dump());
                Check(wide.size() > 10000, "escaped full notes serialize beyond the note length");
                state = Parse(board.Handle(wide));
                const auto* saved = Find(state, title);
                Check(state["result"] == "applied" && saved && (*saved)["notes"] == notes,
                    "full-length Chinese, emoji and escaped notes save");
            }
        }
        // Maximum sub-steps alongside full notes.
        {
            const std::string stepTitle = repeat(u8"中", 496) + "\n\\\"" + u8"中";
            const std::string notes = repeat(u8"中", 9992) + "\n\\\"" + repeat(u8"中", 5);
            Check(todo::ValidUtf8Length(stepTitle, 500) && todo::ValidUtf8Length(notes, 10000),
                "sub-step and notes fixtures are full length");
            Json steps = Json::array();
            for (int index = 0; index < 100; ++index)
                steps.push_back({{"id", "s" + std::to_string(index)}, {"title", stepTitle}, {"completed", index % 2 == 1}});
            Json add{{"version", 1}, {"scope", "todo-board"}, {"action", "add"}, {"requestId", 520},
                {"title", "full-subtasks"}, {"date", today}, {"notes", notes}, {"subtasks", steps}};
            const auto wide = text::Wide(add.dump());
            Check(wide.size() > 60000 && wide.size() <= ui::TodoBoardMaxMessageUnits,
                "full notes and 100 full sub-steps fit the long channel");
            state = Parse(board.Handle(wide));
            const auto* saved = Find(state, "full-subtasks");
            Check(state["result"] == "applied" && saved && (*saved)["notes"] == notes &&
                (*saved)["subtasks"].size() == 100 && (*saved)["subtasks"][99]["title"] == stepTitle,
                "100 full sub-steps save with full notes");
            shell::TodoSession reload((root / "calendar.json").u8string());
            const auto reloaded = reload.Read();
            const auto stored = std::find_if(reloaded.tasks.begin(), reloaded.tasks.end(),
                [](const auto& item) { return item.title == "full-subtasks"; });
            Check(stored != reloaded.tasks.end() && stored->subtasks.size() == 100,
                "full sub-steps persist in the shared store");
        }
        // Full message sizes around the former 8,192 limit.
        for (const std::size_t target : {std::size_t{8191}, std::size_t{8192}, std::size_t{8193}}) {
            const auto title = "boundary-" + std::to_string(target);
            Json message{{"version", 1}, {"scope", "todo-board"}, {"action", "add"},
                {"requestId", static_cast<std::uint32_t>(target)}, {"title", title}, {"date", today}, {"pad", ""}};
            auto wide = text::Wide(message.dump());
            Check(wide.size() < target, "boundary fixture base is smaller than the target");
            message["pad"] = std::string(target - wide.size(), 'a');
            wide = text::Wide(message.dump());
            Check(wide.size() == target, "boundary message has the exact serialized length");
            state = Parse(board.Handle(wide));
            Check(state["result"] == "applied" && Find(state, title), "message at 8191/8192/8193 saves");
        }
        // Native independent length check, even when Handle is called directly.
        {
            const auto before = session.Read().tasks.size();
            const std::wstring large = L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":777,"
                L"\"title\":\"too-large\",\"date\":\"" + text::Wide(today) + L"\",\"notes\":\"" +
                std::wstring(ui::TodoBoardMaxMessageUnits + 16, L'a') + L"\"}";
            state = Parse(board.Handle(large));
            Check(state["result"] == "error" && state["error"] == "too-large" && state["requestId"] == 777,
                "oversized direct message is rejected with its request id");
            Check(session.Read().tasks.size() == before, "oversized message does not write the store");
        }
        // A retried add reuses its request id and must not create a duplicate.
        {
            const auto before = session.Read().tasks.size();
            Json add{{"version", 1}, {"scope", "todo-board"}, {"action", "add"}, {"requestId", 4242},
                {"title", "retry-add"}, {"date", today}};
            state = Parse(board.Handle(Command(add)));
            Check(state["result"] == "applied" && session.Read().tasks.size() == before + 1, "first add applies");
            state = Parse(board.Handle(Command(add)));
            Check(state["result"] == "applied" && session.Read().tasks.size() == before + 1,
                "replayed request id is acknowledged without adding twice");
            add["requestId"] = 4243;
            state = Parse(board.Handle(Command(add)));
            Check(state["result"] == "applied" && session.Read().tasks.size() == before + 2,
                "a new request id adds normally");
        }
        std::cout << "TODO_BOARD_PASS\n";
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
