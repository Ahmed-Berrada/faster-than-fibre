# Contributing

How to build and check the game, and the rules that keep it correct. What it does is in the [README](README.md).

## Commands
- Engine: `cmake --preset gcc && cmake --build --preset gcc && ctest --preset gcc` (also `clang`, `sanitize`)
- Browser build: `scripts/build-wasm.sh`, then in `web/`: `npm run dev`, `npm test`, `npm run build && npm run e2e`
- Independent check: in `lab/`, `uv run pytest` (needs the gcc build)

## Rules
- The engine uses `+ - * /` and `sqrt` on doubles only, with `-ffp-contract=off`: every compiler and browser finds the same bits. No `sin`, `pow`, `fma`, no clock.
- `web/public/fingerprints.txt` is what g++ found on the Alps: rewrite it with `build/gcc/fibre_fingerprint` after any change to the physics or to `alps.bin`. The page checks it live and CI compares it.
- Levels, budgets and prices live in `engine/include/fibre/`. The page reads them from there.
- A challenge link holds the route, never a time. The page measures it again.
- Hints give the cheapest route: enough against the fibre, slower than the program. Following advice must not win everything.
- The map (`map.ts`) and the flight (`flight.ts`) are ours: no map or 3D library. The flight thins its own drawing when frames get slow. Lakes are found in the terrain itself (`water.ts`). Credits are made up, and the page says what is simplified. No company's network.
- Colours and fonts live in `web/src/theme.css` only, in light and dark: the identity of ahmedberrada.com. Every text exists in French and English.
- A host with a content policy must allow `'wasm-unsafe-eval'` in `script-src`.
