#include <gtest/gtest.h>

#include <algorithm>
#include <cmath>
#include <functional>

#include "fibre/check.hpp"
#include "fibre/levels.hpp"

using namespace fibre;

namespace {
Terrain land(std::int32_t cols, std::int32_t rows, const std::function<int(int, int)>& height, std::int32_t cell = 180) {
  std::vector<std::int16_t> m;
  for (int r = 0; r < rows; ++r)
    for (int c = 0; c < cols; ++c) m.push_back(static_cast<std::int16_t>(height(c, r)));
  return Terrain(cols, rows, cell, std::move(m), {0, rows / 2}, {cols - 1, rows / 2});
}
// Hills that look random and are always the same.
int hills(int c, int r) {
  return static_cast<int>(600 + 500 * std::sin(c * 0.31) * std::cos(r * 0.23) + 300 * std::sin(c * 0.07 + r * 0.11));
}
}  // namespace

TEST(Radio, FlatGroundIsClearUntilTheEarthCurves) {
  const auto t = land(400, 3, [](int, int) { return 100; });
  // 50 m masts over a 6 GHz zone: about 40 km by hand, once the zone is taken off.
  EXPECT_TRUE(link(t, {0, 1}, {100, 1}, 90'000).clear);    // 18 km
  EXPECT_FALSE(link(t, {0, 1}, {300, 1}, 90'000).clear);   // 54 km: bulge 43 m, zone 31 m
  const Link l = link(t, {0, 1}, {200, 1}, 90'000);        // 36 km, middle
  EXPECT_NEAR(l.margin, 50 - 36'000.0 * 36'000 / (8 * kEarth) - 0.6 * std::sqrt(kWave * 36'000) / 2, 1e-9);
  EXPECT_NEAR(l.worst, 0.5, 1e-12);
}

TEST(Radio, AWallCutsTheBeamWhereItStands) {
  const auto t = land(201, 41, [](int c, int) { return c == 60 ? 900 : 100; });
  const Link l = link(t, {0, 20}, {200, 20}, 90'000);
  EXPECT_FALSE(l.clear);
  EXPECT_TRUE(l.near);
  EXPECT_NEAR(l.worst, 0.3, 1e-12);
  EXPECT_LT(l.margin, -750);
}

TEST(Radio, AWallCannotSlipBetweenTwoSteps) {
  // A diagonal wall one cell thick, crossed at every slope.
  const auto t = land(200, 200, [](int c, int r) { return c + r == 200 ? 2000 : 0; });
  for (int c = 0; c < 199; ++c) EXPECT_FALSE(sees(t, {c, 0}, {199, 199 - c / 2}, 90'000)) << c;
}

TEST(Radio, TooFarIsNotALinkEvenOnClearSight) {
  const auto t = land(301, 3, [](int c, int) { return c == 0 || c == 300 ? 3000 : 0; });
  const Link l = link(t, {0, 1}, {300, 1}, 45'000);
  EXPECT_FALSE(l.near);
  EXPECT_FALSE(l.clear);
  EXPECT_GT(l.margin, 0);
}

TEST(Radio, SameAnswerInBothDirectionsAndWithBothFunctions) {
  const auto t = land(260, 220, hills);
  int clear = 0;
  for (std::uint32_t i = 0; i < 400; ++i)
    for (const Cell a : drawn(t, i))
      for (const Cell b : drawn(t, i + 1)) {
        const Link there = link(t, a, b, 45'000);
        const Link back = link(t, b, a, 45'000);
        ASSERT_EQ(there.clear, sees(t, a, b, 45'000));
        ASSERT_EQ(there.metres, back.metres);
        if (std::abs(there.margin) > 1e-6) ASSERT_EQ(there.clear, back.clear);
        clear += there.clear;
      }
  EXPECT_GT(clear, 500);
}

TEST(Price, GrowsOnlyAboveAThousandMetres) {
  EXPECT_EQ(price(0), 10);
  EXPECT_EQ(price(1000), 10);
  EXPECT_EQ(price(2000), 22);
  EXPECT_EQ(price(3000), 58);
  for (int h = 0; h < 4800; ++h) ASSERT_LE(price(h), price(h + 1));
}

TEST(TerrainFile, ReadsWhatIsWrittenAndRefusesTheRest) {
  std::vector<std::uint8_t> file{'F', 'T', 'F', '1'};
  for (const std::uint8_t v : {3, 2, 180, 4, 0, 0, 2, 1}) file.insert(file.end(), {v, 0, 0, 0});
  // 4 8 1200 / 0 0 8 in units of 4 m, as differences along each row
  file.insert(file.end(), {1, 1, 298 & 0xFF, 0, 0, 2});
  file.insert(file.end(), {0, 0, 298 >> 8, 0, 0, 0});
  const auto t = Terrain::read(file);
  ASSERT_TRUE(t);
  EXPECT_EQ(t->height({0, 0}), 4);
  EXPECT_EQ(t->height({2, 0}), 1200);
  EXPECT_EQ(t->height({2, 1}), 8);
  EXPECT_EQ(t->crest({0, 1}, 2), (Cell{2, 0}));
  for (std::size_t n = 0; n < file.size(); ++n) EXPECT_FALSE(Terrain::read(std::span(file).first(n)));
  auto below = file;
  below[36] = 0xFF, below[42] = 0xFF;  // minus one at once
  EXPECT_FALSE(Terrain::read(below));
}

TEST(View, LightsExactlyTheBlocksInSight) {
  const auto t = land(120, 90, hills);
  const Cell from = t.crest({40, 40}, 5);
  const auto lit = in_view(t, from, 12'000, 3);
  ASSERT_EQ(lit.size(), 40U * 30U);
  for (int r = 0; r < 30; ++r)
    for (int c = 0; c < 40; ++c) {
      Cell top{c * 3, r * 3};
      for (int i = 0; i < 9; ++i)
        if (const Cell x{c * 3 + i % 3, r * 3 + i / 3}; t.height(x) > t.height(top)) top = x;
      ASSERT_EQ(lit[static_cast<std::size_t>(r * 40 + c)] == 1, sees(t, from, top, 12'000));
    }
}

TEST(Search, FindsNothingWorseThanTryingEverything) {
  const auto t = land(90, 24, [](int c, int r) { return hills(c * 3, r * 3) + (c == 44 ? 700 : 0); });
  const Rules rules{6'000, 60};
  const Search s = search(t, rules, 8, 2);
  ASSERT_FALSE(s.offers.empty());
  // The same high points, tried one after the other by hand.
  std::vector<Cell> all;
  for (int r0 = 0; r0 < 24; r0 += 8)
    for (int c0 = 0; c0 < 90; c0 += 8)
      for (const int roof : {1500, 2500, 9000}) {
        Cell best{-1, -1};
        int high = 0;
        for (int r = r0; r < r0 + 8; ++r)
          for (int c = c0; c < std::min(90, c0 + 8); ++c)
            if (const int h = t.height({c, r}); h > high && h < roof) { high = h; best = {c, r}; }
        if (best.col > 0 && best.col < 89 && std::find(all.begin(), all.end(), best) == all.end()) all.push_back(best);
      }
  std::vector<double> best(61, 1e18);
  std::vector<Cell> path;
  const std::function<void()> go = [&] {
    const Trip trip = travel(t, path, rules.longest);
    if (trip.credits > rules.budget) return;
    const Cell at = path.empty() ? t.start() : path.back();
    if (trip.joined) best[static_cast<std::size_t>(trip.credits)] = std::min(best[static_cast<std::size_t>(trip.credits)], trip.metres);
    for (const Cell c : all)
      if (c.col > at.col && sees(t, at, c, rules.longest)) {
        path.push_back(c);
        go();
        path.pop_back();
      }
  };
  go();
  double last = 1e18;
  std::size_t k = 0;
  for (std::size_t c = 0; c <= 60; ++c)
    if (best[c] < last - 1e-6) {
      last = best[c];
      ASSERT_LT(k, s.offers.size());
      EXPECT_EQ(s.offers[k].credits, static_cast<int>(c));
      EXPECT_NEAR(s.offers[k].metres, last, 1e-6);
      ++k;
    }
  EXPECT_EQ(k, s.offers.size());
}

TEST(Search, GoesOnFromATowerAlreadyPlanted) {
  const auto t = land(700, 200, hills);
  const Offer whole = search(t, kAlps.rules, 14, 1.2).offers.back();
  ASSERT_GT(whole.towers.size(), 1U);
  const Cell first = whole.towers.front();
  const std::int32_t left = whole.credits - price(t.height(first));
  const Search rest = search_from(t, first, {kAlps.rules.longest, left}, 14, 1.5);
  ASSERT_FALSE(rest.offers.empty());
  EXPECT_LE(rest.offers.back().metres + distance(t, t.start(), first), whole.metres + 1e-6);
  EXPECT_LE(rest.offers.back().credits, left);
  EXPECT_TRUE(search_from(t, first, {kAlps.rules.longest, 9}, 14, 1.5).offers.empty());
  EXPECT_TRUE(search_from(t, first, {kAlps.rules.longest, -5}, 14, 1.5).offers.empty());
}

TEST(Search, EveryOfferCanBePlayed) {
  const auto t = land(700, 200, hills);
  const Search s = search(t, kAlps.rules, 14, 1.2);
  ASSERT_FALSE(s.offers.empty());
  for (const Offer& o : s.offers) {
    const Trip trip = travel(t, o.towers, kAlps.rules.longest);
    EXPECT_TRUE(trip.joined);
    EXPECT_EQ(trip.credits, o.credits);
    EXPECT_NEAR(trip.metres, o.metres, 1e-6);
    EXPECT_LE(o.credits, kAlps.rules.budget);
  }
}
