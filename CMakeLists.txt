cmake_minimum_required(VERSION 3.25)
project(faster_than_fibre LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE STREQUAL "RelWithDebInfo")
  set(CMAKE_CXX_FLAGS_RELEASE "-O3")
endif()

add_library(fibre STATIC engine/src/terrain.cpp engine/src/radio.cpp engine/src/route.cpp engine/src/check.cpp)
target_include_directories(fibre PUBLIC engine/include)
# Without -ffp-contract=off a compiler may merge a product and a sum, and round once instead of twice.
target_compile_options(fibre PRIVATE -Wall -Wextra -Wconversion -Wshadow -Werror -ffp-contract=off)

if(EMSCRIPTEN)
  add_executable(engine wasm/bindings.cpp)
  target_link_libraries(engine PRIVATE fibre)
  target_link_options(engine PRIVATE
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=1
    -sEXPORTED_RUNTIME_METHODS=HEAPF64,HEAPU8,HEAP16 --no-entry)
  return()
endif()

foreach(tool fingerprint links routes)
  add_executable(fibre_${tool} engine/tools/${tool}.cpp)
  target_link_libraries(fibre_${tool} PRIVATE fibre)
endforeach()

option(FIBRE_BENCH "Build the benchmarks" OFF)
include(FetchContent)
FetchContent_Declare(googletest URL https://github.com/google/googletest/archive/refs/tags/v1.17.0.tar.gz)
FetchContent_MakeAvailable(googletest)
enable_testing()
include(GoogleTest)
add_executable(fibre_tests engine/tests/fibre_test.cpp)
target_link_libraries(fibre_tests PRIVATE fibre GTest::gtest_main)
gtest_discover_tests(fibre_tests)

if(FIBRE_BENCH)
  set(BENCHMARK_ENABLE_TESTING OFF)
  FetchContent_Declare(benchmark URL https://github.com/google/benchmark/archive/refs/tags/v1.9.4.tar.gz)
  FetchContent_MakeAvailable(benchmark)
  add_executable(fibre_bench engine/bench/bench.cpp)
  target_link_libraries(fibre_bench PRIVATE fibre benchmark::benchmark)
endif()
