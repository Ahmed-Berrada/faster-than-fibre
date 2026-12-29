// The same drawn routes everywhere: what a PC finds, a browser must find.
#pragma once
#include <cstdint>

#include "fibre/route.hpp"

namespace fibre {
// A route drawn at random from `number`, as an ordinary player could have played it.
[[nodiscard]] std::vector<Cell> drawn(const Terrain& t, std::uint32_t number);
// FNV-1a over every margin and length of that route, to the last bit.
[[nodiscard]] std::uint64_t fingerprint(const Terrain& t, std::uint32_t number, double longest);
}  // namespace fibre
