// Measured on the real terrain: FIBRE_TERRAIN=alps.raw fibre_bench
#include <benchmark/benchmark.h>

#include "../tools/file.hpp"
#include "fibre/check.hpp"
#include "fibre/levels.hpp"
namespace {
const fibre::Terrain& terrain() {
  static const auto t = open_or_quit(std::getenv("FIBRE_TERRAIN"));
  return t;
}
void Link(benchmark::State& state) {
  const auto& t = terrain();
  std::vector<std::pair<fibre::Cell, fibre::Cell>> hops;
  for (std::uint32_t i = 0; i < 200; ++i) {
    const auto r = fibre::drawn(t, i);
    for (std::size_t k = 1; k < r.size(); ++k) hops.emplace_back(r[k - 1], r[k]);
  }
  std::size_t k = 0;
  for (auto _ : state) {
    const auto& [a, b] = hops[k++ % hops.size()];
    benchmark::DoNotOptimize(fibre::link(t, a, b, 45'000));
  }
}
void View(benchmark::State& state) {
  for (auto _ : state) benchmark::DoNotOptimize(fibre::in_view(terrain(), {532, 303}, 45'000, 3));
}
void Search(benchmark::State& state) {
  for (auto _ : state) benchmark::DoNotOptimize(fibre::search(terrain(), fibre::kAlps.rules, fibre::kAlps.block, fibre::kAlps.detour));
}
BENCHMARK(Link)->Unit(benchmark::kNanosecond);
BENCHMARK(View)->Unit(benchmark::kMillisecond);
BENCHMARK(Search)->Unit(benchmark::kMillisecond);
}  // namespace
BENCHMARK_MAIN();
