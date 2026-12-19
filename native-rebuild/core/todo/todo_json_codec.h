#pragma once
#include "core/todo/todo_state.h"
#include <cstddef>

namespace lume::todo {
class TodoJsonCodec {
  public:
    static constexpr std::size_t MaxBytes = 8 * 1024 * 1024;
    // Deleted-history archive is separate from the visible-task file and has
    // its own bounded budget.
    static constexpr std::size_t MaxHistoryBytes = 64 * 1024 * 1024;
    static constexpr int MaxDepth = 48;
    Error Decode(const std::string &text, TodoState &output, const ILocalTimePort &port) const;
    Error Encode(const TodoState &value, std::string &output) const;
    Error DecodeWithLimit(const std::string &text, TodoState &output, const ILocalTimePort &port, std::size_t limit) const;
    Error EncodeWithLimit(const TodoState &value, std::string &output, std::size_t limit) const;
    Error DecodeHistory(const std::string &text, TodoState &output, const ILocalTimePort &port) const {
        return DecodeWithLimit(text, output, port, MaxHistoryBytes);
    }
    Error EncodeHistory(const TodoState &value, std::string &output) const {
        return EncodeWithLimit(value, output, MaxHistoryBytes);
    }
    Error DecodeSidecar(const std::string &text, std::vector<std::string> &output,
                        std::vector<std::string> &ids) const;
    Error Operation(const TaskRecord &task, const std::string &id, bool deleted, Millis now,
                    std::string &output) const;
};
} // namespace lume::todo
