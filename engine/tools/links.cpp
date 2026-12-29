// Every hop of the drawn routes, for the check written in Python:
// from, to, near, clear, metres, margin.
#include "fibre/check.hpp"
#include "fibre/levels.hpp"
#include "file.hpp"
int main(int argc, char** argv) {
  if (argc != 2) return 2;
  const auto t = open_or_quit(argv[1]);
  for (std::uint32_t i = 0; i < 1000; ++i) {
    fibre::Cell at = t.start();
    auto towers = fibre::drawn(t, i);
    towers.push_back(t.end());
    for (const auto to : towers) {
      const auto l = fibre::link(t, at, to, fibre::kAlps.rules.longest);
      std::printf("%d %d %d %d %d %d %.17g %.17g\n", at.col, at.row, to.col, to.row, l.near, l.clear, l.metres, l.margin);
      at = to;
    }
  }
}
