// Routes: a player's, and the best ones the program finds.
#pragma once
#include <vector>

#include "fibre/radio.hpp"

namespace fibre {

struct Rules {
  double longest = 45'000;    // metres, the longest hop
  std::int32_t budget = 200;  // credits
};

struct Trip {
  double metres = 0;
  std::int32_t credits = 0;
  bool joined = false;  // every hop is clear
};
// Start, the towers in the given order, end.
[[nodiscard]] Trip travel(const Terrain& t, const std::vector<Cell>& towers, double longest);

// Every place a 50 m tower would be in view of `from`, one answer per block of
// `block` x `block` cells, asked for the highest cell of the block.
[[nodiscard]] std::vector<std::uint8_t> in_view(const Terrain& t, Cell from, double longest, std::int32_t block);

struct Offer {
  std::int32_t credits = 0;
  double metres = 0;
  std::vector<Cell> towers;
};
struct Search {
  std::int32_t sites = 0;      // places considered
  std::int64_t asked = 0;      // pairs of places checked
  std::int64_t links = 0;      // pairs in view
  std::vector<Offer> offers;   // cheapest first; each one is faster than all before it
};
// The fastest route for every price up to the budget, among the high points of
// blocks of `block` cells, whose detour stays under `detour` (1.08: 8 %).
// Hops only go forwards, as the player's do.
[[nodiscard]] Search search(const Terrain& t, const Rules& rules, std::int32_t block, double detour);
// The same from a tower already planted, with the credits left.
[[nodiscard]] Search search_from(const Terrain& t, Cell from, const Rules& rules, std::int32_t block, double detour);

}  // namespace fibre
