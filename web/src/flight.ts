import { clamp, palette, sheet, smooth } from './canvas'
import type { Cell, Land } from './engine'
import type { Route } from './route'
import { water } from './water'

const TALLER = 1.7 // heights are stretched, or the Alps would look flat
type Point = [number, number]

/** The ride: the terrain seen from just behind the signal, one engraved line after the other. */
export class Flight {
  /** How far the signal and the light are, 0 to 1. */
  at = { mine: 0, light: 0 }
  labels: { start: string; end: string; places: readonly (readonly [string, number, number])[] } = { start: '', end: '', places: [] }
  private readonly c = palette()
  private readonly wet: Uint8Array
  private stops: { col: number; row: number; y: number; from: number }[] = []
  private length = 1
  private rough = 0 // 0 to 4: fewer lines and points when the device cannot keep up
  private last = 0
  private slow = 0

  constructor(private readonly canvas: HTMLCanvasElement, private readonly land: Land) { this.wet = water(land) }

  private up(metres: number): number { return (metres * TALLER) / this.land.cell }

  follow(route: Route): void {
    let from = 0
    this.stops = [this.land.start, ...route.all, this.land.end].map((c: Cell, i) => {
      if (i) from += route.legs[i - 1]?.metres ?? 0
      return { col: c.col, row: c.row, y: this.up(this.land.height(c) + 50) + 3, from }
    })
    this.length = from
  }
  /** The place on the route after so many metres. */
  private along(metres: number): { col: number; row: number; y: number } {
    const m = clamp(metres, 0, this.length)
    for (let i = 1; i < this.stops.length; i++) {
      const [a, b] = [this.stops[i - 1], this.stops[i]]
      if (!a || !b || m > b.from) continue
      const k = b.from > a.from ? (m - a.from) / (b.from - a.from) : 0
      return { col: a.col + (b.col - a.col) * k, row: a.row + (b.row - a.row) * k, y: a.y + (b.y - a.y) * k }
    }
    return this.stops.at(-1) ?? { col: 0, row: 0, y: 0 }
  }

  /** Forty slow frames in a row, more or less, and the drawing gets lighter. */
  private pace(): void {
    const now = performance.now()
    const gap = now - this.last
    this.last = now
    if (gap > 200) return // it was not running
    this.slow = clamp(this.slow + (gap > 23 ? 1 : -1), 0, 40)
    if (this.slow > 12 && this.rough < 4) { this.rough++; this.slow = 0 }
  }

  draw(): void {
    this.pace()
    const board = sheet(this.canvas, this.rough > 1 ? 1 : this.rough ? 1.5 : 2)
    if (!board || !this.stops.length) return
    const { g, w, h } = board
    const { land, c, wet } = this
    const { cols, rows, heights, cell } = land
    const metres = this.at.mine * this.length
    const signal = this.along(metres)
    // The camera sees a smoothed route: it glides where the signal turns.
    const span = 90 * cell
    let [row, high, sum] = [0, 0, 0]
    for (let i = -6; i <= 6; i++) { const p = this.along(metres + (i / 6) * span); const k = 7 - Math.abs(i); row += p.row * k; high += p.y * k; sum += k }
    row /= sum
    const eye = high / sum + 25
    const back = 80
    const x0 = signal.col - back
    const f = Math.max(w * 0.56, h * 0.9)
    const sky = h * 0.2
    const spot = (col: number, r: number, y: number): Point => { const z = col - x0; return [w / 2 + ((r - row) * f) / z, sky + ((eye - y) * f) / z] }
    const [near, far] = [20, 560]

    g.fillStyle = c.paper
    g.fillRect(0, 0, w, h)
    g.lineJoin = 'round'
    const step = 4 + this.rough
    const n = Math.ceil(w / step)
    const ys = new Float32Array(n + 1)
    const kind = new Uint8Array(n + 1) // 0 nothing, 1 water, 2 plain, 3 mountain
    for (let col = Math.min(cols - 2, Math.floor(x0 + far)); col >= Math.max(1, x0 + near); col--) {
      const z = col - x0
      // Fewer lines far away. A line fades in as it comes closer, instead of appearing at once.
      const pitch = ((7 + this.rough * 2) * z * z) / (f * eye)
      const alone = Math.min(64, col & -col)
      const shown = clamp(Math.log2(alone / pitch) + 1)
      if (shown <= 0.02) continue
      const alpha = shown * smooth(clamp((far - z) / 260)) * clamp((z - near) / 16)
      if (alpha < 0.02) continue
      const per = z / f
      for (let i = 0; i <= n; i++) {
        const across = row + (i * step - w / 2) * per
        const r = Math.floor(across)
        if (r < 1 || r >= rows - 2) { kind[i] = 0; continue }
        const k = r * cols + col
        const m = (heights[k] ?? 0) + ((heights[k + cols] ?? 0) - (heights[k] ?? 0)) * (across - r)
        kind[i] = wet[k] ? 1 : m < 1100 ? 2 : 3
        ys[i] = sky + ((eye - this.up(m)) * f) / z
      }
      for (let i = 0; i <= n; i++) {
        if (!kind[i]) continue
        const first = i
        while (i <= n && kind[i]) i++
        // What is behind a slope is hidden by it.
        g.globalAlpha = shown * smooth(clamp((far - z) / 90))
        g.fillStyle = c.paper
        g.beginPath()
        g.moveTo(first * step, h + 9)
        for (let j = first; j < i; j++) g.lineTo(j * step, ys[j] ?? 0)
        g.lineTo((i - 1) * step, h + 9)
        g.fill()
      }
      for (const [tone, colour, width] of [[2, c.ridge, 1], [3, c.ink, clamp(130 / z, 0.7, 1.8)], [1, c.accent, clamp(260 / z, 1, 5)]] as const) {
        g.globalAlpha = alpha * (tone === 1 ? 0.5 : tone === 3 ? 0.8 : 1)
        g.strokeStyle = colour
        g.lineWidth = width
        g.beginPath()
        for (let i = 1; i <= n; i++) {
          if (kind[i] !== tone || !kind[i - 1]) continue
          g.moveTo((i - 1) * step, ys[i - 1] ?? 0)
          while (i <= n && kind[i] === tone) { g.lineTo(i * step, ys[i] ?? 0); i++ }
        }
        g.stroke()
      }
    }
    g.globalAlpha = 1

    const line = (a: { col: number; row: number; y: number }, b: { col: number; row: number; y: number }, colour: string, width: number, dash: number[] = []) => {
      const z = x0 + 14
      if (b.col <= z) return
      const k = a.col < z ? (z - a.col) / (b.col - a.col) : 0
      const p = spot(a.col + (b.col - a.col) * k, a.row + (b.row - a.row) * k, a.y + (b.y - a.y) * k)
      const q = spot(b.col, b.row, b.y)
      g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.setLineDash(dash); g.lineCap = 'round'
      g.strokeStyle = c.paper; g.lineWidth = width + 4; g.stroke()
      g.strokeStyle = colour; g.lineWidth = width; g.stroke(); g.setLineDash([])
    }
    const write = (words: string, x: number, y: number, size: number, weight: number, colour: string) => {
      g.font = `${weight} ${size}px ${c.font}`; g.textAlign = 'center'; g.textBaseline = 'middle'
      const half = g.measureText(words).width / 2 + 6
      const at = clamp(x, half, w - half)
      g.strokeStyle = c.paper; g.lineWidth = 5; g.strokeText(words, at, y); g.fillStyle = colour; g.fillText(words, at, y)
    }
    for (const [name, col, r] of this.labels.places) {
      const z = col - x0
      if (z < 45 || z > 330) continue
      const [x, y] = spot(col, r, this.up(land.height({ col, row: r })))
      if (x < 20 || x > w - 20 || y > h - 10) continue
      g.globalAlpha = smooth(clamp((330 - z) / 90)) * clamp((z - 45) / 25)
      g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fillStyle = c.soft; g.fill()
      write(name, x, y - 13, 13, 500, c.soft)
    }
    g.globalAlpha = 1

    // The far towers first, so that the near ones cover them.
    for (let i = this.stops.length - 1; i > 0; i--) {
      const [a, b] = [this.stops[i - 1], this.stops[i]]
      if (!a || !b || a.col - x0 > far) continue
      if (metres >= b.from) line(a, b, c.accent, 3)
      else if (metres > a.from) { line(signal, b, c.accent, 1.4, [2, 7]); line(a, signal, c.accent, 4) }
      else line(a, b, c.accent, 1.4, [2, 7])
    }
    for (let i = this.stops.length - 1; i >= 0; i--) {
      const s = this.stops[i]
      if (!s) continue
      const z = s.col - x0
      if (z < 16 || z > far) continue
      const city = i === 0 || i === this.stops.length - 1
      this.pylon(g, spot(s.col, s.row, s.y), f / z, city ? c.ink : c.accent)
      if (city && z > 30) { const [x, y] = spot(s.col, s.row, s.y); write(i ? this.labels.end : this.labels.start, x, y - 18, 16, 700, c.ink) }
    }
    const [x, y] = spot(signal.col, signal.row, signal.y)
    for (const [r, alpha] of [[26, 0.12], [17, 0.22]] as const) { g.globalAlpha = alpha; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = c.accent; g.fill() }
    g.globalAlpha = 1
    g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = c.accent; g.fill(); g.strokeStyle = c.paper; g.lineWidth = 3; g.stroke()
  }

  /** A lattice mast, its head at p. */
  private pylon(g: CanvasRenderingContext2D, [x, y]: Point, scale: number, colour: string): void {
    const [tall, wide] = [Math.max(9, scale * 7), Math.max(3, scale * 1.5)]
    const side = (k: number, s: number): Point => [x + s * wide * k, y + tall * k]
    g.beginPath()
    for (const s of [-1, 1]) { g.moveTo(x, y); g.lineTo(...side(1, s)); for (const k of [0.3, 0.55, 0.8]) { g.moveTo(...side(k, s)); g.lineTo(...side(Math.min(1, k + 0.25), -s)) } }
    g.lineCap = 'round'
    g.strokeStyle = this.c.paper; g.lineWidth = clamp(scale * 0.4, 1.2, 4) + 3; g.stroke()
    g.strokeStyle = colour; g.lineWidth = clamp(scale * 0.32, 1.2, 3.4); g.stroke()
    g.beginPath(); g.arc(x, y, clamp(scale * 0.7, 3, 9), 0, 7); g.fillStyle = this.c.paper; g.fill(); g.lineWidth = clamp(scale * 0.35, 1.6, 3.4); g.stroke()
  }
}
