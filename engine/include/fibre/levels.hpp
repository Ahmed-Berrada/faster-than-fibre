// The numbers of each level. The page reads them from here.
#pragma once
#include "fibre/route.hpp"

namespace fibre {
struct Level {
  Rules rules;
  std::int32_t block;  // the program looks at the high points of blocks this wide, in cells
  double detour;
};
inline constexpr Level kAlps{{45'000, 180}, 28, 1.08};
inline constexpr Level kFull{{100'000, 250}, 28, 1.05};
}  // namespace fibre
