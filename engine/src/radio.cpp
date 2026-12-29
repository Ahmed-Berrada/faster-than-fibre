#include "fibre/radio.hpp"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <limits>

namespace fibre {
namespace {

// Walks the hop one cell at a time along its longer side, and reads the two
// cells it touches on the other side. `meet` gets (share of the way, margin)
// and returns false to stop.
template <class Meet>
void walk(const Terrain& t, Cell a, Cell b, double metres, Meet&& meet) {
  const std::int32_t dc = b.col - a.col;
  const std::int32_t dr = b.row - a.row;
  const bool along = std::abs(dc) >= std::abs(dr);
  const std::int32_t n = along ? std::abs(dc) : std::abs(dr);
  if (n == 0) return;
  const std::int32_t side = along ? dr : dc;
  const auto cols = static_cast<std::ptrdiff_t>(t.cols());
  const std::ptrdiff_t ahead = along ? (dc > 0 ? 1 : -1) : (dr > 0 ? cols : -cols);
  const std::ptrdiff_t across = along ? cols : 1;
  const std::int16_t* ground = t.metres().data() + static_cast<std::ptrdiff_t>(a.row) * cols + a.col;
  const double from = t.height(a) + kMast;
  const double rise = t.height(b) + kMast - from;
  const double step = 1.0 / n;
  const double bulge = metres * metres / (2 * kEarth);
  const double zone = kFresnel * std::sqrt(kWave * metres);
  const auto skip = std::max<std::int32_t>(1, static_cast<std::int32_t>(std::ceil(kNearby / metres * n)));
  for (std::int32_t k = skip; k <= n - skip; ++k) {
    // The exact place on the other side is k * side / n: whole part and remainder.
    const std::int32_t whole = (k * side >= 0 ? k * side : k * side - n + 1) / n;
    const bool between = k * side != whole * n;
    const std::int16_t* here = ground + k * ahead + whole * across;
    const std::int32_t top = between ? std::max(here[0], here[across]) : here[0];
    const double u = k * step;
    const double bend = u * (1 - u);
    const double room = from + rise * u - top - bulge * bend - zone * std::sqrt(bend);
    if (!meet(u, room)) return;
  }
}

}  // namespace

double distance(const Terrain& t, Cell a, Cell b) {
  const double dx = b.col - a.col;
  const double dy = b.row - a.row;
  return t.cell() * std::sqrt(dx * dx + dy * dy);
}

Link link(const Terrain& t, Cell a, Cell b, double longest) {
  Link l;
  l.metres = distance(t, a, b);
  l.near = l.metres <= longest && l.metres > 0;
  l.margin = std::numeric_limits<double>::infinity();
  if (l.metres > 0)
    walk(t, a, b, l.metres, [&](double u, double room) {
      if (room < l.margin) { l.margin = room; l.worst = u; }
      return true;
    });
  if (!std::isfinite(l.margin)) { l.margin = kMast; l.worst = 0.5; }  // side by side
  l.clear = l.near && l.margin >= 0;
  return l;
}

bool sees(const Terrain& t, Cell a, Cell b, double longest) {
  const double metres = distance(t, a, b);
  if (metres > longest || metres <= 0) return false;
  bool clear = true;
  walk(t, a, b, metres, [&](double, double room) { return clear = room >= 0; });
  return clear;
}

}  // namespace fibre
