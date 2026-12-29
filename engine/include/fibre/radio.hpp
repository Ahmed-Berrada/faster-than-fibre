// Can two towers see each other? Straight rays over a round Earth.
//
// Only + - * / and sqrt on doubles, which every IEEE machine rounds the same
// way: a PC and a browser give the same margins to the last bit.
#pragma once
#include "fibre/terrain.hpp"

namespace fibre {

inline constexpr double kLight = 299'792'458.0;         // m/s
inline constexpr double kGlass = 1.468;                 // how much slower light goes in a fibre
inline constexpr double kEarth = 4.0 / 3.0 * 6'371'000;  // the usual larger radius, for a standard atmosphere
inline constexpr double kWave = kLight / 6e9;           // 6 GHz
inline constexpr double kFresnel = 0.6;                 // share of the first Fresnel zone to keep clear
inline constexpr double kMast = 50;                     // metres
inline constexpr double kNearby = 300;                  // metres around a mast where the ground is its own

struct Link {
  bool clear = false;    // near enough, and nothing in the way
  bool near = false;     // within the longest hop
  double metres = 0;     // length of the hop
  double margin = 0;     // metres between the beam's zone and the ground, at the worst place
  double worst = 0;      // where that place is, 0 to 1
};

[[nodiscard]] double distance(const Terrain& t, Cell a, Cell b);
// The whole story of a hop, for the player.
[[nodiscard]] Link link(const Terrain& t, Cell a, Cell b, double longest);
// The same answer as link().clear, stopping at the first obstacle.
[[nodiscard]] bool sees(const Terrain& t, Cell a, Cell b, double longest);

[[nodiscard]] inline double light_us(double metres) { return metres / kLight * 1e6; }

// Credits. A tower costs 10, and more and more above 1,000 m: roads, snow, power.
[[nodiscard]] constexpr std::int32_t price(std::int32_t height) {
  const std::int64_t above = height > 1000 ? height - 1000 : 0;
  return static_cast<std::int32_t>(10 + (12 * above * above + 500'000) / 1'000'000);
}

}  // namespace fibre
