// What every drawing of the page shares.
const NAMES = ['paper', 'lane', 'ink', 'soft', 'rule', 'ridge', 'peak', 'accent', 'bad', 'font'] as const
export type Palette = Record<(typeof NAMES)[number], string>

const read = (): Palette => {
  const css = getComputedStyle(document.documentElement)
  return Object.fromEntries(NAMES.map((n) => [n, css.getPropertyValue(`--${n}`).trim()])) as Palette
}
// One palette for every drawing: a change of theme rewrites it in place.
let shared: Palette | null = null
export const palette = (): Palette => (shared ??= read())
export function repaint(): void { if (shared) Object.assign(shared, read()) }

export interface Sheet { g: CanvasRenderingContext2D; w: number; h: number; ratio: number }
// Matches the bitmap to the element. Reading the size is cheap, setting it is not.
export function sheet(canvas: HTMLCanvasElement, most = 2): Sheet | null {
  const g = canvas.getContext('2d')
  const [w, h] = [canvas.clientWidth, canvas.clientHeight]
  if (!g || w === 0 || h === 0) return null
  const ratio = Math.min(most, window.devicePixelRatio || 1)
  const [W, H] = [Math.round(w * ratio), Math.round(h * ratio)]
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  return { g, w, h, ratio }
}
export const clamp = (v: number, low = 0, high = 1): number => Math.max(low, Math.min(high, v))
export const smooth = (t: number): number => t * t * (3 - 2 * t)
