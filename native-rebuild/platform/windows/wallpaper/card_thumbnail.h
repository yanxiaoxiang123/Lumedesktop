#pragma once
#include <atomic>
#include <cstdint>
#include <filesystem>
#include <string_view>
#include <vector>

namespace lume::platform::windows {
struct CardThumbnail {
    unsigned width = 0, height = 0;
    std::vector<std::uint8_t> rgba;
};
// Only a flat filename emitted by local import. Never a path or a media lease.
bool IsCardFile(std::string_view name) noexcept;
CardThumbnail ReadCardThumbnail(const std::filesystem::path& directory, const std::string& name,
    std::uint64_t expectedBytes, unsigned width, unsigned height, const std::atomic<bool>& cancelled) noexcept;
}
