import type { Land } from './engine'

const made = new WeakMap<Land, Uint8Array>()

/** Where the water is: the sea, and the lakes. A lake is a wide patch where every height is the same. */
export function water(land: Land): Uint8Array {
  const old = made.get(land)
  if (old) return old
  const { cols, rows, heights: h } = land
  const wet = new Uint8Array(cols * rows)
  const flat = new Uint8Array(cols * rows)
  const around = [-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1]
  for (let row = 1; row < rows - 1; row++)
    for (let col = 1; col < cols - 1; col++) {
      const i = row * cols + col
      if ((h[i] ?? 0) < 1) wet[i] = 1
      else if ((h[i] ?? 0) > 150) flat[i] = around.every((d) => h[i + d] === h[i]) ? 1 : 0
    }
  for (let i = 0; i < flat.length; i++) {
    if (flat[i] !== 1) continue
    const patch = [i]
    flat[i] = 2
    for (let k = 0; k < patch.length; k++)
      for (const d of [-1, 1, -cols, cols]) {
        const j = (patch[k] as number) + d
        if (flat[j] === 1 && h[j] === h[i]) { flat[j] = 2; patch.push(j) }
      }
    // The shore is one cell further than the places that are flat all around.
    if (patch.length >= 72) for (const k of patch) { wet[k] = 1; for (const d of around) if (h[k + d] === h[i]) wet[k + d] = 1 }
  }
  made.set(land, wet)
  return wet
}
