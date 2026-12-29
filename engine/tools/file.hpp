#pragma once
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>

#include "fibre/terrain.hpp"
inline fibre::Terrain open_or_quit(const char* name) {
  std::ifstream in(name, std::ios::binary);
  const std::vector<std::uint8_t> file{std::istreambuf_iterator<char>(in), {}};
  auto t = fibre::Terrain::read(file);
  if (!t) { std::fprintf(stderr, "%s: no terrain here (unzip it first)\n", name); std::exit(1); }
  return *std::move(t);
}
