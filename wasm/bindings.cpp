// A small C surface for the page. One terrain at a time; every answer is
// written in one buffer of doubles, valid until the next call.
#include <emscripten/emscripten.h>

#include <memory>

#include "fibre/check.hpp"
#include "fibre/levels.hpp"

using namespace fibre;

namespace {
std::unique_ptr<Terrain> terrain;
Level level;
std::vector<double> out;
std::vector<std::uint8_t> lit;
Search found;
double num(std::int64_t v) { return static_cast<double>(v); }
}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE std::uint8_t* room(int bytes) { return new std::uint8_t[static_cast<std::size_t>(bytes)]; }

// Reads the unzipped file and frees it. cols, rows, cell, start, end, longest hop, budget, light and fibre in µs, first budget.
EMSCRIPTEN_KEEPALIVE const double* open(std::uint8_t* file, int bytes, int full) {
  auto t = Terrain::read({file, static_cast<std::size_t>(bytes)});
  delete[] file;
  if (!t) return nullptr;
  terrain = std::make_unique<Terrain>(*std::move(t));
  level = full ? kFull : kAlps;
  const Cell a = terrain->start();
  const Cell b = terrain->end();
  const double light = light_us(distance(*terrain, a, b));
  out = {num(terrain->cols()), num(terrain->rows()), terrain->cell(), num(a.col), num(a.row), num(b.col), num(b.row),
         level.rules.longest, num(level.rules.budget), light, light * kGlass, num(level.purse)};
  return out.data();
}
EMSCRIPTEN_KEEPALIVE const std::int16_t* heights() { return terrain->metres().data(); }
EMSCRIPTEN_KEEPALIVE int crest(int col, int row, int reach) {
  const Cell c = terrain->crest({col, row}, reach);
  return c.row * terrain->cols() + c.col;
}
EMSCRIPTEN_KEEPALIVE int cost(int height) { return price(height); }
// clear, near, metres, margin, worst place
EMSCRIPTEN_KEEPALIVE const double* hop(int c0, int r0, int c1, int r1) {
  const Link l = link(*terrain, {c0, r0}, {c1, r1}, level.rules.longest);
  out = {l.clear ? 1.0 : 0.0, l.near ? 1.0 : 0.0, l.metres, l.margin, l.worst};
  return out.data();
}
EMSCRIPTEN_KEEPALIVE const std::uint8_t* view(int col, int row, int block) {
  lit = in_view(*terrain, {col, row}, level.rules.longest, block);
  return lit.data();
}
// sites, pairs asked, links, number of offers; then for each: credits, metres, towers, col, row, col, row...
EMSCRIPTEN_KEEPALIVE const double* best() {
  found = search(*terrain, level.rules, level.block, level.detour);
  out = {num(found.sites), num(found.asked), num(found.links), num(static_cast<std::int64_t>(found.offers.size()))};
  for (const Offer& o : found.offers) {
    out.insert(out.end(), {num(o.credits), o.metres, num(static_cast<std::int64_t>(o.towers.size()))});
    for (const Cell c : o.towers) out.insert(out.end(), {num(c.col), num(c.row)});
  }
  return out.data();
}
// The next tower of the cheapest route from there: enough against the fibre, slower than the program.
// Answers col, row. Both -1 for the end itself, -2 if there is no route.
EMSCRIPTEN_KEEPALIVE const double* hint(int col, int row, int credits) {
  const Rules rest{level.rules.longest, credits};
  Search s = search_from(*terrain, {col, row}, rest, level.block, 1.25);
  if (s.offers.empty()) s = search_from(*terrain, {col, row}, rest, level.block / 2, 1.25); // a closer look, 16 times longer
  if (s.offers.empty()) out = {-2, -2};
  else if (s.offers.front().towers.empty()) out = {-1, -1};
  else out = {num(s.offers.front().towers.front().col), num(s.offers.front().towers.front().row)};
  return out.data();
}
// Two halves of the fingerprint of a drawn route.
EMSCRIPTEN_KEEPALIVE const double* check(int number) {
  const std::uint64_t h = fingerprint(*terrain, static_cast<std::uint32_t>(number), level.rules.longest);
  out = {num(static_cast<std::int64_t>(h >> 32U)), num(static_cast<std::int64_t>(h & 0xFFFFFFFFU))};
  return out.data();
}

}  // extern "C"
