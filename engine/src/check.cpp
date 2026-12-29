#include "fibre/check.hpp"

#include <algorithm>
#include <bit>

namespace fibre {

std::vector<Cell> drawn(const Terrain& t, std::uint32_t number) {
  std::uint64_t state = number;
  const auto next = [&state](std::int32_t n) {  // splitmix64
    std::uint64_t z = (state += 0x9E3779B97F4A7C15ULL);
    z = (z ^ (z >> 30U)) * 0xBF58476D1CE4E5B9ULL;
    z = (z ^ (z >> 27U)) * 0x94D049BB133111EBULL;
    return static_cast<std::int32_t>((z ^ (z >> 31U)) % static_cast<std::uint64_t>(n));
  };
  std::vector<Cell> towers;
  const std::int32_t count = 4 + next(5);
  const std::int32_t span = (t.end().col - t.start().col) / (count + 1);
  for (std::int32_t i = 1; i <= count; ++i)
    towers.push_back(t.crest({t.start().col + i * span + next(span) - span / 2, t.rows() / 4 + next(t.rows() / 2)}, 8));
  std::sort(towers.begin(), towers.end(), [](Cell a, Cell b) { return a.col != b.col ? a.col < b.col : a.row < b.row; });
  return towers;
}

std::uint64_t fingerprint(const Terrain& t, std::uint32_t number, double longest) {
  std::uint64_t h = 0xCBF29CE484222325ULL;
  const auto eat = [&h](std::uint64_t v) {
    for (unsigned i = 0; i < 64; i += 8) h = (h ^ ((v >> i) & 0xFFU)) * 0x100000001B3ULL;
  };
  Cell at = t.start();
  const auto hop = [&](Cell to) {
    const Link l = link(t, at, to, longest);
    eat(std::bit_cast<std::uint64_t>(l.margin));
    eat(std::bit_cast<std::uint64_t>(l.worst));
    eat(std::bit_cast<std::uint64_t>(l.metres));
    eat(l.clear ? 1 : 0);
    at = to;
  };
  for (const Cell c : drawn(t, number)) hop(c);
  hop(t.end());
  return h;
}

}  // namespace fibre
