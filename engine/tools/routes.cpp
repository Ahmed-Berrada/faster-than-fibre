// Prints the best routes of a level: fibre_routes alps.raw longest budget block [detour]
#include <chrono>

#include "fibre/route.hpp"
#include "file.hpp"
int main(int argc, char** argv) {
  if (argc < 5) return 2;
  const auto t = open_or_quit(argv[1]);
  const fibre::Rules rules{std::atof(argv[2]), std::atoi(argv[3])};
  const auto began = std::chrono::steady_clock::now();
  const auto s = fibre::search(t, rules, std::atoi(argv[4]), argc > 5 ? std::atof(argv[5]) : 1.08);
  const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - began).count();
  const double d = fibre::distance(t, t.start(), t.end());
  std::printf("%d sites, %lld pairs, %lld links, %.0f ms; light %.1f us, fibre %.1f us\n", s.sites, static_cast<long long>(s.asked),
              static_cast<long long>(s.links), ms, fibre::light_us(d), fibre::light_us(d) * fibre::kGlass);
  for (const auto& o : s.offers) {
    std::printf("%4d credits  %8.2f us  %2zu towers:", o.credits, fibre::light_us(o.metres), o.towers.size());
    for (const auto c : o.towers) std::printf(" %d,%d(%d)", c.col, c.row, t.height(c));
    std::puts("");
  }
}
