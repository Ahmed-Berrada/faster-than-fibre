// The terrain of a level: one height per cell, on a plane whose x axis is the route.
#pragma once
#include <cstdint>
#include <optional>
#include <span>
#include <vector>

namespace fibre {

struct Cell {
  std::int32_t col = 0;
  std::int32_t row = 0;
  friend bool operator==(const Cell&, const Cell&) = default;
};

class Terrain {
 public:
  // The unzipped file written by lab/terrain.py. Nothing if it is damaged.
  static std::optional<Terrain> read(std::span<const std::uint8_t> file);
  // A made-up terrain, for the tests.
  Terrain(std::int32_t cols, std::int32_t rows, std::int32_t cell, std::vector<std::int16_t> metres, Cell start, Cell end);

  [[nodiscard]] std::int32_t cols() const { return cols_; }
  [[nodiscard]] std::int32_t rows() const { return rows_; }
  [[nodiscard]] double cell() const { return cell_; }
  [[nodiscard]] Cell start() const { return start_; }
  [[nodiscard]] Cell end() const { return end_; }
  [[nodiscard]] bool has(Cell c) const { return c.col >= 0 && c.row >= 0 && c.col < cols_ && c.row < rows_; }
  [[nodiscard]] std::int32_t height(Cell c) const { return metres_[index(c)]; }
  [[nodiscard]] std::span<const std::int16_t> metres() const { return metres_; }
  // The highest cell within `reach` cells: where one would build. The first one read wins a tie.
  [[nodiscard]] Cell crest(Cell near, std::int32_t reach) const;

 private:
  [[nodiscard]] std::size_t index(Cell c) const {
    return static_cast<std::size_t>(c.row) * static_cast<std::size_t>(cols_) + static_cast<std::size_t>(c.col);
  }
  std::int32_t cols_, rows_, cell_;
  Cell start_, end_;
  std::vector<std::int16_t> metres_;
};

}  // namespace fibre
