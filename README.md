# Faster than Fibre

[![CI](https://github.com/Ahmed-Berrada/faster-than-fibre/actions/workflows/ci.yml/badge.svg)](https://github.com/Ahmed-Berrada/faster-than-fibre/actions/workflows/ci.yml)

**[Play](https://ahmed-berrada.github.io/faster-than-fibre/)** · in French or English, on a phone or a computer, nothing to install.

Between stock exchanges, a message sent by radio arrives before the fibre: in glass, light goes a third slower than in air. But every tower must see the next one, and the Alps are in the way. Plant your towers, stay within budget, and beat the fibre. Then beat the program.

Behind it, a C++20 engine reads the real terrain and follows each radio beam in your browser. No server, no map library, no 3D library.

![The flight behind the signal: the Alps in engraved lines, the next towers ahead, and three lanes to compare radio, light and fibre](web/public/share.png)

![A linked route across the Alps, on the map and in profile](docs/game.png)

The terrain is real. The network, its prices and its budget are made up.

## Three things worth a look

**The same bits everywhere.** The engine works on doubles but only uses the operations IEEE 754 defines exactly (`+ - * /` and `sqrt`), with contraction turned off. 1,000 random routes give the same fingerprints with g++, clang and the sanitizers, or CI fails. The page “How it is made” checks your own browser against [what g++ found](web/public/fingerprints.txt).

**A second opinion.** [`test_engine.py`](lab/test_engine.py) computes the room under every beam of those routes again, in Python, from the formulas and not from the C++.

**A best route for every price.** [`route.cpp`](engine/src/route.cpp) takes the high point of each block of terrain near the straight line, finds which ones see each other, and keeps the routes that no other beats on both time and credits. It is the best among those places, not the best there is: aim better and you beat it.

## The two levels

| | Jura to Bergamo | London to Bergamo |
|---|---|---|
| Light in a straight line | 764.9 µs | 3,305.9 µs |
| Light in a straight fibre | 1,122.9 µs | 4,853.0 µs |
| The program, on its budget | 770.2 µs, 7 towers | 3,332.1 µs, 17 towers |
| Longest hop | 45 km | 100 km |
| Terrain sent to the page | 0.64 MB | 0.85 MB |

The fibre is given its best chance: a straight line of glass, index 1.468. A real cable takes detours.

## When does a beam pass?

A mast is 50 m high. The Earth curves away under the beam, a little less than in reality because air bends radio waves (the usual 4/3 radius). The beam also needs room around it: 60 % of the first Fresnel zone at 6 GHz. The engine checks this in every cell it crosses, except within 300 m of a mast.

## What is inside

| Part | Tools | What it does |
|---|---|---|
| `engine/` | C++20, no dependency | Terrain, line of sight, places in view, best routes |
| `wasm/` | Emscripten 5.0.7 | The same engine in the browser |
| `web/` | strict TypeScript, Vite, Canvas 2D | The page and its map, no framework and no server |
| `lab/` | Python 3.12, NumPy, rasterio | Prepares the terrain, checks the engine from the outside |

## Speed

| Measure | Result |
|---|---|
| One beam across the Alps | 0.7 µs |
| Every place a tower can see | 3.9 ms |
| The program's routes: 1,318 places, 234,766 pairs | 60 ms |

Ryzen 7 7735HS, Ubuntu 24.04 under WSL2, g++ 13.3 `-O3`. Run it with `cmake --preset bench && cmake --build --preset bench && gunzip -c < web/public/alps.bin > alps.raw && FIBRE_TERRAIN=alps.raw build/bench/fibre_bench`.

## Limits

- No rain, no rent, no licence. The time spent inside each tower is not counted.
- Each cell keeps the highest point of the ground it covers, 180 m wide in the Alps and 360 m on the long route. The source is a satellite surface model with one height every 90 m: it includes trees and buildings, and flattens sharp peaks (the Finsteraarhorn is 200 m too low).
- A real network is planned with finer terrain and a visit to each site.

## Run it

```bash
cmake --preset gcc && cmake --build --preset gcc && ctest --preset gcc
```

```bash
scripts/build-wasm.sh && cd web && npm ci && npm run dev
```

The first needs CMake, Ninja and g++ 13; the second Emscripten 5.0.7 (`EMSDK` set) and Node 22. The terrain files are in the repository; `lab/terrain.py` makes them again.

All the checks, and the rules to follow before changing the code, are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Designed by [Ahmed Berrada](https://github.com/Ahmed-Berrada). Terrain: produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Font: Figtree, SIL OFL.

## License

© 2026 Ahmed Berrada. All rights reserved. See [LICENSE](LICENSE).
