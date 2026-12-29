#include "fibre/terrain.hpp"

#include <algorithm>
#include <array>
#include <cstring>
#include <utility>

namespace fibre {

Terrain::Terrain(std::int32_t cols, std::int32_t rows, std::int32_t cell, std::vector<std::int16_t> metres, Cell start, Cell end)
    : cols_(cols), rows_(rows), cell_(cell), start_(start), end_(end), metres_(std::move(metres)) {}

std::optional<Terrain> Terrain::read(std::span<const std::uint8_t> file) {
  constexpr std::size_t kHead = 4 + 8 * 4;
  if (file.size() < kHead || std::memcmp(file.data(), "FTF1", 4) != 0) return std::nullopt;
  std::array<std::int32_t, 8> head{};
  for (std::size_t i = 0; i < head.size(); ++i) {
    std::uint32_t v = 0;
    for (std::size_t b = 0; b < 4; ++b) v |= static_cast<std::uint32_t>(file[4 + 4 * i + b]) << (8 * b);
    head[i] = static_cast<std::int32_t>(v);
  }
  const auto [cols, rows, cell, step, c0, r0, c1, r1] = head;
  if (cols < 1 || rows < 1 || cols > 8192 || rows > 8192 || cell < 1 || cell > 10'000 || step < 1 || step > 16) return std::nullopt;
  const auto n = static_cast<std::size_t>(cols) * static_cast<std::size_t>(rows);
  if (file.size() != kHead + 2 * n) return std::nullopt;
  std::vector<std::int16_t> metres(n);
  const auto low = file.subspan(kHead, n);
  const auto high = file.subspan(kHead + n, n);
  for (std::size_t r = 0, i = 0; r < static_cast<std::size_t>(rows); ++r) {
    std::int32_t h = 0;
    for (std::int32_t c = 0; c < cols; ++c, ++i) {
      h += static_cast<std::int16_t>(static_cast<std::uint16_t>(low[i] | (high[i] << 8)));
      if (h < 0 || h * step > 9000) return std::nullopt;
      metres[i] = static_cast<std::int16_t>(h * step);
    }
  }
  Terrain t(cols, rows, cell, std::move(metres), {c0, r0}, {c1, r1});
  if (!t.has(t.start_) || !t.has(t.end_) || c0 >= c1) return std::nullopt;
  return t;
}

Cell Terrain::crest(Cell near, std::int32_t reach) const {
  near = {std::clamp(near.col, 0, cols_ - 1), std::clamp(near.row, 0, rows_ - 1)};
  Cell best = near;
  for (std::int32_t r = std::max(0, near.row - reach); r <= std::min(rows_ - 1, near.row + reach); ++r)
    for (std::int32_t c = std::max(0, near.col - reach); c <= std::min(cols_ - 1, near.col + reach); ++c)
      if (height({c, r}) > height(best)) best = {c, r};
  return best;
}

}  // namespace fibre
