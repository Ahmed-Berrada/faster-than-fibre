#include "fibre/route.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>

namespace fibre {

Trip travel(const Terrain& t, const std::vector<Cell>& towers, double longest) {
  Trip trip;
  trip.joined = true;
  Cell at = t.start();
  const auto hop = [&](Cell to) {
    trip.metres += distance(t, at, to);
    trip.joined = trip.joined && sees(t, at, to, longest);
    at = to;
  };
  for (const Cell c : towers) {
    hop(c);
    trip.credits += price(t.height(c));
  }
  hop(t.end());
  return trip;
}

std::vector<std::uint8_t> in_view(const Terrain& t, Cell from, double longest, std::int32_t block) {
  const std::int32_t cols = (t.cols() + block - 1) / block;
  const std::int32_t rows = (t.rows() + block - 1) / block;
  std::vector<std::uint8_t> out(static_cast<std::size_t>(cols) * static_cast<std::size_t>(rows), 0);
  const auto reach = static_cast<std::int32_t>(longest / t.cell()) + block;
  for (std::int32_t r = std::max(0, (from.row - reach) / block); r <= std::min(rows - 1, (from.row + reach) / block); ++r)
    for (std::int32_t c = std::max(0, (from.col - reach) / block); c <= std::min(cols - 1, (from.col + reach) / block); ++c) {
      Cell top{c * block, r * block};
      for (std::int32_t i = r * block; i < std::min(t.rows(), (r + 1) * block); ++i)
        for (std::int32_t j = c * block; j < std::min(t.cols(), (c + 1) * block); ++j)
          if (t.height({j, i}) > t.height(top)) top = {j, i};
      if (t.height(top) > 0 && sees(t, from, top, longest))
        out[static_cast<std::size_t>(r) * static_cast<std::size_t>(cols) + static_cast<std::size_t>(c)] = 1;
    }
  return out;
}

namespace {

// In each block, the highest cell under each of three ceilings: peaks are
// fast but dear, so lower places must be on the list too.
std::vector<Cell> sites(const Terrain& t, Cell start, std::int32_t block, double detour) {
  constexpr std::array<std::int32_t, 3> kCeilings{1500, 2500, 9000};
  const double most = distance(t, start, t.end()) * detour;
  std::vector<Cell> found;
  for (std::int32_t r0 = 0; r0 < t.rows(); r0 += block)
    for (std::int32_t c0 = 0; c0 < t.cols(); c0 += block) {
      Cell last{-1, -1};
      for (const std::int32_t ceiling : kCeilings) {
        Cell best{-1, -1};
        std::int32_t high = 0;
        for (std::int32_t r = r0; r < std::min(t.rows(), r0 + block); ++r)
          for (std::int32_t c = c0; c < std::min(t.cols(), c0 + block); ++c)
            if (const std::int32_t h = t.height({c, r}); h > high && h < ceiling) { high = h; best = {c, r}; }
        if (best.col <= start.col || best.col >= t.end().col || best == last) continue;
        last = best;
        if (distance(t, start, best) + distance(t, best, t.end()) <= most) found.push_back(best);
      }
    }
  std::sort(found.begin(), found.end(), [](Cell a, Cell b) { return a.col != b.col ? a.col < b.col : a.row < b.row; });
  return found;
}

}  // namespace

Search search(const Terrain& t, const Rules& rules, std::int32_t block, double detour) {
  return search_from(t, t.start(), rules, block, detour);
}

Search search_from(const Terrain& t, Cell start, const Rules& rules, std::int32_t block, double detour) {
  Search s;
  if (rules.budget < 0 || start.col >= t.end().col) return s;
  std::vector<Cell> at = sites(t, start, block, detour);
  s.sites = static_cast<std::int32_t>(at.size());
  at.insert(at.begin(), start);
  at.push_back(t.end());
  const std::size_t n = at.size();
  const auto levels = static_cast<std::size_t>(rules.budget) + 1;
  constexpr double kNever = std::numeric_limits<double>::infinity();
  // best[i * levels + c]: the shortest way to place i for exactly c credits.
  std::vector<double> best(n * levels, kNever);
  std::vector<std::int32_t> from(n * levels, -1);
  best[0] = 0;
  // Places are in the order of the route: when one is reached, all that lead to it are settled.
  for (std::size_t j = 1; j < n; ++j) {
    const auto cost = static_cast<std::size_t>(j + 1 == n ? 0 : price(t.height(at[j])));
    for (std::size_t i = j; i-- > 0;) {
      const Cell a = at[i];
      const Cell b = at[j];
      if ((b.col - a.col) * t.cell() > rules.longest) break;
      if (a.col >= b.col) continue;
      const double metres = distance(t, a, b);
      if (metres > rules.longest) continue;
      const double* here = &best[i * levels];
      if (std::none_of(here, here + levels, [](double d) { return d < kNever; })) continue;
      ++s.asked;
      if (!sees(t, a, b, rules.longest)) continue;
      ++s.links;
      for (std::size_t c = 0; c + cost < levels; ++c)
        if (here[c] + metres < best[j * levels + c + cost]) {
          best[j * levels + c + cost] = here[c] + metres;
          from[j * levels + c + cost] = static_cast<std::int32_t>(i);
        }
    }
  }
  double last = kNever;
  for (std::size_t c = 0; c < levels; ++c) {
    const double metres = best[(n - 1) * levels + c];
    if (!(metres < last)) continue;
    last = metres;
    Offer o{static_cast<std::int32_t>(c), metres, {}};
    std::size_t k = n - 1;
    std::size_t left = c;
    while (true) {
      const auto before = static_cast<std::size_t>(from[k * levels + left]);
      if (k != n - 1) left -= static_cast<std::size_t>(price(t.height(at[k])));
      if (before == 0) break;
      o.towers.push_back(at[before]);
      k = before;
    }
    std::reverse(o.towers.begin(), o.towers.end());
    s.offers.push_back(std::move(o));
  }
  return s;
}

}  // namespace fibre
