#include "platform/windows/webview_message_intake.h"
#include "core/ui/todo_board_page_protocol.h"
#include <cstdlib>
#include <iostream>
#include <string>

namespace {
using lume::platform::windows::WebViewMessageIntake;
using lume::ui::ReadTodoBoardEnvelope;
using lume::ui::TodoBoardMaxMessageUnits;
using lume::ui::TodoBoardMaxQueuedUnits;
using lume::ui::TodoBoardQueueCapacity;

void Check(bool value, const char* message) {
    if (value) return;
    std::cerr << "FAIL: " << message << '\n';
    std::exit(1);
}

void Pump() {
    MSG message{};
    while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
    }
}

// Builds a valid-looking to-do JSON text of exactly `total` UTF-16 units.
std::wstring TodoMessage(std::size_t total, std::uint32_t requestId) {
    const std::wstring prefix = L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":" +
        std::to_wstring(requestId) + L",\"title\":\"t\",\"date\":\"2026-11-12\",\"notes\":\"";
    const std::wstring suffix = L"\"}";
    if (total < prefix.size() + suffix.size()) return {};
    return prefix + std::wstring(total - prefix.size() - suffix.size(), L'a') + suffix;
}

std::wstring GenericMessage(std::size_t total) {
    const std::wstring prefix = L"{\"version\":1,\"scope\":\"app-settings\",\"action\":\"language\",\"value\":\"en\",\"pad\":\"";
    const std::wstring suffix = L"\"}";
    if (total < prefix.size() + suffix.size()) return {};
    return prefix + std::wstring(total - prefix.size() - suffix.size(), L'a') + suffix;
}

std::wstring TodoWithNotes(const std::wstring& escapedNotes, std::uint32_t requestId) {
    return L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":" +
        std::to_wstring(requestId) + L",\"notes\":\"" + escapedNotes + L"\"}";
}

void TestEnvelope() {
    auto envelope = ReadTodoBoardEnvelope(L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":42}");
    Check(envelope.isTodoBoard && envelope.hasRequestId && envelope.requestId == 42, "top-level scope and request id");

    envelope = ReadTodoBoardEnvelope(L"{ \"scope\" : \"todo-board\" , \"requestId\" : 7 , \"action\" : \"snapshot\" }");
    Check(envelope.isTodoBoard && envelope.hasRequestId && envelope.requestId == 7, "whitespace and field order");

    envelope = ReadTodoBoardEnvelope(L"{\"version\":1,\"scope\":\"app-settings\",\"action\":\"x\","
        L"\"notes\":\"\\\"scope\\\":\\\"todo-board\\\",\\\"requestId\\\":99\",\"requestId\":7}");
    Check(!envelope.isTodoBoard && envelope.hasRequestId && envelope.requestId == 7,
        "string contents cannot spoof the scope or request id");

    envelope = ReadTodoBoardEnvelope(L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"update\","
        L"\"subtasks\":[{\"requestId\":5,\"title\":\"x]}\"}],\"requestId\":77}");
    Check(envelope.isTodoBoard && envelope.hasRequestId && envelope.requestId == 77,
        "nested fields and brackets in strings are skipped");

    envelope = ReadTodoBoardEnvelope(L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":0}");
    Check(envelope.isTodoBoard && !envelope.hasRequestId, "zero is not a usable request id");

    envelope = ReadTodoBoardEnvelope(L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":-3}");
    Check(envelope.isTodoBoard && !envelope.hasRequestId, "negative request ids are not accepted");

    envelope = ReadTodoBoardEnvelope(L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":\"9\"}");
    Check(envelope.isTodoBoard && !envelope.hasRequestId, "quoted request ids are not accepted");
}

void TestChannels(const HWND window) {
    WebViewMessageIntake intake;
    WebViewMessageIntake::Ports ports;
    ports.hwnd = window;

    // The old 8,192-unit ceiling no longer applies to to-do edits.
    for (const std::size_t total : {std::size_t{8191}, std::size_t{8192}, std::size_t{8193}}) {
        const auto payload = TodoMessage(total, static_cast<std::uint32_t>(100 + total));
        Check(payload.size() == total, "boundary payload has the requested size");
        intake.Handle(payload, nullptr, ports);
        const auto taken = intake.TakeTodoBoard();
        Check(taken && *taken == payload, "to-do message at 8191/8192/8193 is queued on the long channel");
        Check(!intake.TakeApplication(), "to-do message is not put on the small application channel");
    }
    Pump();

    // Generic application messages keep their bounded channel.
    for (const std::size_t total : {std::size_t{8191}, std::size_t{8192}}) {
        const auto payload = GenericMessage(total);
        intake.Handle(payload, nullptr, ports);
        const auto taken = intake.TakeApplication();
        Check(taken && *taken == payload, "generic message up to 8,192 units stays on the small channel");
        Check(!intake.TakeTodoBoard(), "generic message does not enter the to-do channel");
    }
    intake.Handle(GenericMessage(8193), nullptr, ports);
    Check(!intake.TakeApplication() && !intake.TakeTodoBoard(), "generic message over 8,192 units is still ignored");
    Pump();

    // Non-canonical ordering and escaped content are measured by encoded size.
    std::wstring escaped;
    for (int i = 0; i < 120; ++i) escaped += L"中文😀\\n\\\\\\\"";
    const auto chineseAndEmoji = TodoWithNotes(escaped, 201);
    intake.Handle(chineseAndEmoji, nullptr, ports);
    auto taken = intake.TakeTodoBoard();
    Check(taken && *taken == chineseAndEmoji, "Chinese, emoji, newlines, backslashes and quotes are preserved");

    // Full sub-step list plus full notes on one edit.
    std::wstring subtasks = L"[";
    for (int index = 0; index < 100; ++index) {
        if (index) subtasks += L",";
        subtasks += L"{\"id\":\"s" + std::to_wstring(index) + L"\",\"title\":\"";
        for (int n = 0; n < 500; ++n) subtasks += L"\\\"";
        subtasks += L"\",\"completed\":false}";
    }
    subtasks += L"]";
    std::wstring notes;
    for (int n = 0; n < 3204; ++n) notes += L"中文😀";
    const auto fullEdit = L"{\"version\":1,\"scope\":\"todo-board\",\"action\":\"add\",\"requestId\":301,"
        L"\"title\":\"t\",\"date\":\"2026-11-12\",\"notes\":\"" + notes + L"\",\"subtasks\":" + subtasks + L"}";
    Check(fullEdit.size() > 8192 && fullEdit.size() < TodoBoardMaxMessageUnits, "full edit fits the long channel");
    intake.Handle(fullEdit, nullptr, ports);
    taken = intake.TakeTodoBoard();
    Check(taken && *taken == fullEdit, "full notes with 100 full sub-steps are queued");
    Pump();

    // Exact serialized length boundary.
    const auto atLimit = TodoMessage(TodoBoardMaxMessageUnits, 401);
    intake.Handle(atLimit, nullptr, ports);
    taken = intake.TakeTodoBoard();
    Check(taken && *taken == atLimit, "message at the long-channel limit is accepted");
    const auto overLimit = TodoMessage(TodoBoardMaxMessageUnits + 1, 402);
    intake.Handle(overLimit, nullptr, ports);
    Check(!intake.TakeTodoBoard(), "message over the long-channel limit is not queued");
    auto declined = intake.TakeDeclined();
    Check(declined && declined->requestId == 402 && declined->error == "too-large", "too-long request is declined by id");

    // A spoofed scope inside another message must not open the long channel.
    const auto decoy = L"{\"version\":1,\"scope\":\"app-settings\",\"action\":\"language\",\"value\":\"todo-board\",\"requestId\":403}";
    intake.Handle(decoy, nullptr, ports);
    Check(!intake.TakeTodoBoard(), "string value cannot route to the to-do channel");
    Check(intake.TakeApplication().has_value(), "message with another top-level scope stays on the small channel");
    Pump();
    intake.Clear();
}

void TestQueueBounds(const HWND window) {
    WebViewMessageIntake intake;
    WebViewMessageIntake::Ports ports;
    ports.hwnd = window;

    // 17 concurrent edits: the first 16 queue, the 17th is declined with its id.
    for (std::uint32_t id = 1; id <= TodoBoardQueueCapacity; ++id) {
        intake.Handle(TodoWithNotes(L"ok", id), nullptr, ports);
        Check(!intake.TakeDeclined(), "queued request is not declined");
    }
    const auto seventeenth = TodoWithNotes(L"ok", 17);
    intake.Handle(seventeenth, nullptr, ports);
    auto declined = intake.TakeDeclined();
    Check(declined && declined->requestId == 17 && declined->error == "busy", "17th concurrent request is declined busy");
    // Byte budget: 400,000 units per message; 5 fit in the 2 Mi-unit budget.
    intake.Clear();
    std::size_t accepted = 0;
    for (std::uint32_t id = 100; id < 110; ++id) {
        intake.Handle(TodoMessage(400000, id), nullptr, ports);
        if (intake.TakeDeclined()) break;
        ++accepted;
    }
    Check(accepted == TodoBoardMaxQueuedUnits / 400000, "queued byte budget caps concurrent large edits");
    std::size_t drained = 0;
    while (intake.TakeTodoBoard()) ++drained;
    Check(drained == accepted, "all accepted large edits drain in order");
    intake.Clear();

    // After draining, capacity is available again.
    for (std::uint32_t id = 1; id <= TodoBoardQueueCapacity; ++id)
        intake.Handle(TodoWithNotes(L"ok", id), nullptr, ports);
    Check(!intake.TakeDeclined(), "full queue accepts exactly its capacity");
    Pump();
    intake.Clear();
}

void TestDeliveryFailure() {
    WebViewMessageIntake intake;
    HWND dead = CreateWindowExW(0, L"STATIC", L"intake-dead", 0, 0, 0, 0, 0, HWND_MESSAGE,
        nullptr, GetModuleHandleW(nullptr), nullptr);
    Check(dead != nullptr, "dead test window created");
    DestroyWindow(dead);
    WebViewMessageIntake::Ports ports;
    ports.hwnd = dead;
    intake.Handle(TodoWithNotes(L"ok", 901), nullptr, ports);
    Check(!intake.TakeTodoBoard(), "failed delivery is not queued");
    const auto declined = intake.TakeDeclined();
    Check(declined && declined->requestId == 901 && declined->error == "unavailable",
        "failed delivery is declined by request id");
    intake.Clear();
}

}  // namespace

int main() {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    TestEnvelope();
    const HWND window = CreateWindowExW(0, L"STATIC", L"intake-test", 0, 0, 0, 0, 0, HWND_MESSAGE,
        nullptr, GetModuleHandleW(nullptr), nullptr);
    Check(window != nullptr, "test message window created");
    TestChannels(window);
    TestQueueBounds(window);
    TestDeliveryFailure();
    DestroyWindow(window);
    std::cout << "WEBVIEW_MESSAGE_INTAKE_PASS\n";
    return 0;
}
