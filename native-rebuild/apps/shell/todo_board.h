#pragma once
#include "apps/shell/todo_session.h"
#include "core/ui/todo_board_page_protocol.h"
#include <cstdint>
#include <deque>
#include <functional>
#include <optional>
#include <string>
#include <string_view>

namespace lume::shell {
// Page protocol for the shared to-do board shown in the island and to-do list
// settings pages. Every page reads and writes the same TodoSession, so the
// calendar, the desktop list, the island and these pages always agree.
//
// Page -> host: {"version":1,"scope":"todo-board","action":...}
//   snapshot{filter?,search?,day?,todayLimit?,laterLimit?,doneLimit?,agendaLimit?,focusId?}
//   add{title,date,time?,color?} | update{id,title?,date?,time?,color?,notes?}
//   complete{id} | restore{id} | delete{id} | open{id}
// Host -> page: {"version":1,"type":"todo-board-state",...}
// The host filters/searches the full store and answers with totals, stable
// pages (open columns sorted by date/time/title/id, done by updatedAt/id), the
// calendar day summary and the selected day's agenda, all from one snapshot.
// Mutation replies echo an optional requestId. Add replies also carry
// addedId/added; an applied requestId is acknowledged again without writing
// the store a second time.
class TodoBoard final {
public:
    using Open = std::function<void(const std::string& id, calendar::Date day)>;
    struct View {
        std::string filter = "all";
        std::string search;
        std::string day;
        std::size_t todayLimit = ui::TodoBoardOpenPageSize;
        std::size_t laterLimit = ui::TodoBoardOpenPageSize;
        std::size_t doneLimit = ui::TodoBoardDonePageSize;
        std::size_t agendaLimit = ui::TodoBoardAgendaPageSize;
        std::string focusId;
    };
    TodoBoard(TodoSession* todos, Open open) : todos_(todos), open_(std::move(open)) {}
    std::wstring State(std::string_view result = "snapshot", std::string_view error = {}, std::uint32_t requestId = 0) const;
    // Empty when the message is not a to-do board command.
    std::optional<std::wstring> Handle(std::wstring_view message);
private:
    struct AppliedRequest {
        std::uint32_t requestId = 0;
        std::string addedId;
    };
    std::wstring BuildState(const todo::RepositorySnapshot& snapshot, std::string_view result,
        std::string_view error, std::uint32_t requestId, std::string_view addedId,
        std::string_view focusId) const;
    const AppliedRequest* Applied(std::uint32_t requestId) const;
    void RememberApplied(std::uint32_t requestId, std::string addedId);
    TodoSession* todos_;
    Open open_;
    View view_;
    std::deque<AppliedRequest> appliedRequests_;
};
}  // namespace lume::shell
