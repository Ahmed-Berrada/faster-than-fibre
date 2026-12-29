// One line per drawn route: fibre_fingerprint alps.raw
#include <cinttypes>

#include "fibre/check.hpp"
#include "fibre/levels.hpp"
#include "file.hpp"
int main(int argc, char** argv) {
  if (argc != 2) return 2;
  const auto t = open_or_quit(argv[1]);
  for (std::uint32_t i = 0; i < 1000; ++i) std::printf("%016" PRIx64 "\n", fibre::fingerprint(t, i, fibre::kAlps.rules.longest));
}
