import { clamp, palette, sheet, smooth } from './canvas'
import { same, type Cell, type Land, type Offer } from './engine'
import type { Leg, Route } from './route'
import { water } from './water'

const EARTH = (4 / 3) * 6_371_000
const MAST = 50
const HIGHEST = 4800

/** Where the ground goes on the screen. On a tall screen the route runs downwards. */
interface View { s: number; ox: number; oy: number; cam: number; px: number; ps: number }
export interface Labels { start: string; end: string; places: readonly (readonly [string, number, number])[]; price(credits: number, metres: number): string; away(metres: number): string; side: string }
export interface Race { mine: number; light: number; fibre: number } // how far each signal is, 0 to 1
type Point = [number, number]

/** The map and, along the same axis, the cut through the ground under the route. */
export class MapView {
  ghost: Cell | null = null
  selected: Cell | null = null
  hint: Cell | null = null
  race: Race | null = null
  program: Offer | null = null
  still = false
  /** Called when a place is asked for: a new tower, or a tower moved there. */
  onPlant: (c: Cell) => void = () => {}
  onMove: (from: Cell, to: Cell) => void = () => {}
  onSelect: (c: Cell | null) => void = () => {}
  onRefuse: () => void = () => {}
  labels: Labels = { start: '', end: '', places: [], price: () => '', away: () => '', side: '' }

  private live = false
  private tall = false
  private w = 0
  private h = 0
  private ratio = 1
  private view: View = { s: 1, ox: 0, oy: 0, cam: 0, px: 0, ps: 0 }
  private whole = 0 // 0: close to the last tower, 1: the whole route
  private wholeGoal = 0
  private cam = 0
  private camGoal = 0
  private held: { id: number; from: Cell | null; x: number; y: number; moved: boolean; cam: number; touch: boolean; grab: Point } | null = null
  private finger: Point | null = null
  private lit: { cell: Cell; end: boolean }[] = [] // where the next tower may go
  private dots: { x: number; y: number; cell: Cell; end: boolean }[] = [] // the same, on the screen
  private litFrom: Cell | null = null
  private seesEnd: Uint8Array | null = null
  private ground: HTMLCanvasElement = document.createElement('canvas')
  private groundKey = ''
  private frame = 0
  private readonly c = palette()

  constructor(private readonly canvas: HTMLCanvasElement, readonly land: Land, readonly route: Route) {
    new ResizeObserver(() => this.ask()).observe(canvas)
    addEventListener('repaint', () => { this.groundKey = ''; this.ask() })
    void document.fonts.ready.then(() => this.ask())
    canvas.addEventListener('pointerdown', (e) => this.down(e))
    canvas.addEventListener('pointermove', (e) => this.moved(e))
    canvas.addEventListener('pointerup', (e) => this.up(e))
    canvas.addEventListener('pointercancel', () => { this.held = null; this.finger = null; this.ghost = null; this.ask() })
    canvas.addEventListener('pointerleave', () => { if (!this.held) { this.ghost = null; this.ask() } })
    canvas.addEventListener('wheel', (e) => {
      if (!this.live || !this.pans) return
      e.preventDefault()
      this.camGoal = this.cam = this.capped(this.cam + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.view.s)
      this.ask()
    }, { passive: false })
  }

  /** Too long for one view: one plays close up, and the map slides. On a phone the Alps are too. */
  get pans(): boolean { return this.wide || (this.tall && this.lay(false).s > this.lay(true).s * 1.05) }
  private get wide(): boolean { return this.land.cols > 5 * this.land.rows }

  get element(): HTMLCanvasElement { return this.canvas }
  play(on: boolean): void { this.live = on; this.canvas.style.touchAction = on ? 'none' : ''; if (!on) { this.ghost = null; this.selected = null; this.hint = null }; this.ask() }
  /** Shows the whole route, or comes back near the last tower. */
  far(on: boolean, now = false): void { this.wholeGoal = on ? 1 : 0; if (now || this.still) this.whole = this.wholeGoal; this.follow(now); this.ask() }
  /** How many places the end of the chain can see. */
  get choices(): number { this.light(); return this.lit.length }
  /** One of them sees the end too: one tower more and the cities are joined. */
  get closes(): boolean { this.light(); return this.lit.some((l) => l.end) }
  follow(now = false): void {
    const at = this.selected ?? this.route.tip
    this.camGoal = this.capped((same(at, this.land.end) ? this.land.end.col : at.col) - (this.long / this.close().s) * 0.3)
    if (now || this.still) this.cam = this.camGoal
  }
  ask(): void { if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw() }) }

  // ---- Places -------------------------------------------------------------

  private get long(): number { return this.tall ? this.h : this.w }
  private capped(cam: number): number { return clamp(cam, 0, Math.max(0, this.land.cols - (this.long - 44) / this.close().s)) }

  private lay(fit: boolean): View {
    const { cols, rows } = this.land
    const [w, h] = [this.w, this.h]
    if (this.tall) {
      const [head, foot] = [30, 18]
      const s = Math.min((w * (fit ? 0.64 : 0.74)) / rows, fit ? (h - head - foot) / cols : Infinity)
      const cut = Math.min(w * (fit ? 0.33 : 0.22), 170)
      const left = Math.max(0, (w - rows * s - cut - 14) / 2)
      const px = left + rows * s + 14
      return { s, ox: left, oy: fit ? head + (h - head - foot - cols * s) / 2 : 22, cam: 0, px, ps: (Math.min(w - 8, px + cut) - px) / HIGHEST }
    }
    const cut = clamp(h * 0.24, 50, 170)
    const head = clamp(h * 0.07, 16, 40)
    const room = h - cut - head - 14
    const s = Math.min(room / rows, fit ? (w - 24) / cols : Infinity)
    return { s, ox: fit ? (w - cols * s) / 2 : 0, oy: head + (room - rows * s) / 2, cam: 0, px: h - 8, ps: cut / HIGHEST }
  }
  private close(): View { return this.lay(!this.pans) }
  private place(): void {
    if (!this.pans) { this.view = this.lay(true); return }
    const [near, all, k] = [this.lay(false), this.lay(true), smooth(this.whole)]
    const mix = (a: number, b: number) => a + (b - a) * k
    this.view = { s: mix(near.s, all.s), ox: mix(near.ox, all.ox), oy: mix(near.oy, all.oy), cam: mix(this.cam, 0), px: mix(near.px, all.px), ps: mix(near.ps, all.ps) }
  }
  private get lift(): number { return (this.view.s / this.land.cell) * (this.wide ? 5 : 2.9) }

  private at(col: number, row: number, height: number): Point {
    const v = this.view
    return this.tall
      ? [v.ox + (this.land.rows - 1 - row) * v.s, v.oy + (col - v.cam) * v.s - height * this.lift]
      : [v.ox + (col - v.cam) * v.s, v.oy + row * v.s - height * this.lift]
  }
  private top(c: Cell): Point { const [x, y] = this.at(c.col, c.row, this.land.height(c)); return [x, y - 7] }
  private inCut(col: number, height: number): Point {
    const v = this.view
    return this.tall ? [v.px + height * v.ps, v.oy + (col - v.cam) * v.s] : [v.ox + (col - v.cam) * v.s, v.px - height * v.ps]
  }

  /** The ground drawn under a point: the nearest line that covers it. */
  private under(x: number, y: number): Cell | null {
    const { land, view: v } = this
    const deep = Math.ceil((HIGHEST * this.lift) / v.s)
    if (this.tall) {
      const row = Math.round(land.rows - 1 - (x - v.ox) / v.s)
      const base = Math.round((y - v.oy) / v.s + v.cam)
      for (let col = Math.min(land.cols - 1, base + deep); col >= Math.max(0, base); col--)
        if (land.has({ col, row }) && this.at(col, row, land.height({ col, row }))[1] <= y) return { col, row }
      return null
    }
    const col = Math.round((x - v.ox) / v.s + v.cam)
    const base = Math.round((y - v.oy) / v.s)
    for (let row = Math.min(land.rows - 1, base + deep); row >= Math.max(0, base); row--)
      if (land.has({ col, row }) && this.at(col, row, land.height({ col, row }))[1] <= y) return { col, row }
    return null
  }
  /** The highest cell of a block, the one the engine was asked about. */
  private peak(bc: number, br: number): Cell {
    const { land } = this
    let best = { col: bc * land.block, row: br * land.block }
    for (let row = br * land.block; row < Math.min(land.rows, (br + 1) * land.block); row++)
      for (let col = bc * land.block; col < Math.min(land.cols, (bc + 1) * land.block); col++)
        if (land.height({ col, row }) > land.height(best)) best = { col, row }
    return best
  }
  /** Where a tower goes for a finger there: a lit place close by if there is one. */
  private aim(x: number, y: number, touch: boolean): Cell | null {
    // The dots are aimed at where they are drawn: a blue dot under the finger is the tower one gets.
    const reach = touch ? 16 : 8
    if (this.hint && this.route.allowed(this.hint)) { const [a, b] = this.top(this.hint); if (Math.hypot(a - x, b - y) < reach * 1.8) return this.hint }
    let [best, near]: [Cell | null, number] = [null, reach]
    for (const d of this.dots) { const far = Math.hypot(d.x - x, d.y - y) * (d.end ? 0.6 : 1); if (far < near) { best = d.cell; near = far } }
    if (best) return best
    const { land } = this
    const hit = this.under(x, y)
    if (!hit) return null
    const p = this.peak(Math.floor(hit.col / land.block), Math.floor(hit.row / land.block))
    return land.height(p) > 0 && this.route.allowed(p) ? p : null
  }
  private towerAt(x: number, y: number, touch: boolean): Cell | null {
    let [best, near]: [Cell | null, number] = [null, touch ? 20 : 10]
    for (const c of this.route.all) { const [a, b] = this.top(c); const d = Math.hypot(a - x, b - y); if (d < near) { best = c; near = d } }
    return best
  }

  // ---- Fingers and mice ---------------------------------------------------

  private spot(e: PointerEvent): Point { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  private down(e: PointerEvent): void {
    // A second finger is a pinch or a slip: it cancels the first, and nothing is planted.
    if (this.held) { this.held = null; this.finger = null; this.ghost = null; this.ask(); return }
    if (!this.live || e.button !== 0 || !e.isPrimary) return
    const [x, y] = this.spot(e)
    const touch = e.pointerType !== 'mouse'
    this.canvas.setPointerCapture(e.pointerId)
    this.held = { id: e.pointerId, from: this.towerAt(x, y, touch), x, y, moved: false, cam: this.cam, touch, grab: [x, y] }
    // A place that joins both cities, right beside a tower, wins over the tower.
    if (this.held.from) { const [a, b] = this.top(this.held.from); const d = Math.hypot(a - x, b - y); if (this.dots.some((o) => o.end && Math.hypot(o.x - x, o.y - y) < d * 0.8)) this.held.from = null; else this.held.grab = [a, b + 7] }
    if (this.held.from) { this.selected = this.held.from; this.ghost = null; this.onSelect(this.selected) }
    else { this.finger = touch && !this.pans ? [x, y] : null; this.ghost = this.aim(x, y, touch) }
    this.ask()
  }
  private moved(e: PointerEvent): void {
    if (!this.live) return
    const [x, y] = this.spot(e)
    const h = this.held
    if (h && h.id !== e.pointerId) return
    if (!h) { if (e.pointerType === 'mouse') { const over = this.towerAt(x, y, false); this.canvas.style.cursor = over ? 'grab' : 'crosshair'; this.ghost = over ? null : this.aim(x, y, false); this.ask() } return }
    if (!h.moved && Math.hypot(x - h.x, y - h.y) < (h.from ? 3 : h.touch ? 8 : 4)) return
    h.moved = true
    if (!h.from && this.pans) {
      this.ghost = null
      this.camGoal = this.cam = this.capped(h.cam - (this.tall ? y - h.y : x - h.x) / this.view.s)
    } else {
      if (h.touch) this.finger = [x, y]
      this.ghost = this.pull(x, y)
    }
    this.ask()
  }
  /** A tower follows the finger from where it was taken, not from under it. */
  private pull(x: number, y: number): Cell | null {
    const h = this.held
    if (!h?.from) return this.aim(x, y, h?.touch ?? false)
    return this.aim(h.grab[0] + x - h.x, h.grab[1] + y - h.y, false)
  }
  /** Holding a tower at the edge slides the map. */
  private edge(): void {
    const [x, y] = this.finger as Point
    const at = this.tall ? y : x
    const push = at > this.long - 36 ? 3 : at < 36 ? -3 : 0
    if (!push) return
    this.camGoal = this.cam = this.capped(this.cam + push / this.view.s)
    this.ghost = this.pull(x, y)
    this.ask()
  }
  private up(e: PointerEvent): void {
    if (this.held?.id !== e.pointerId) return
    const [h, ghost] = [this.held, this.ghost]
    this.held = null
    this.finger = null
    this.ghost = null
    if (!h || !this.live) return
    if (h.from) { if (h.moved && ghost) this.onMove(h.from, ghost) }
    else if (ghost) this.onPlant(ghost)
    else if (!h.moved) this.onRefuse()
    if (e.pointerType === 'mouse') this.canvas.style.cursor = 'crosshair'
    this.ask()
  }
  /** Keyboard: moves the sight by a few cells along the screen, and plants there. */
  nudge(dx: number, dy: number): void {
    const { land } = this
    const from = this.ghost ?? this.selected ?? this.route.tip
    const [col, row] = this.tall ? [from.col + dy, from.row - dx] : [from.col + dx, from.row + dy]
    const to = { col: clamp(col, land.start.col + 1, land.end.col - 1), row: clamp(row, 0, land.rows - 1) }
    this.ghost = this.peak(Math.floor(to.col / land.block), Math.floor(to.row / land.block))
    if (same(this.ghost, from)) this.ghost = to
    if (this.pans) this.camGoal = this.capped(clamp(this.cam, to.col - (this.long / this.view.s) * 0.8, to.col - (this.long / this.view.s) * 0.2))
    this.ask()
  }

  // ---- Drawing ------------------------------------------------------------

  /** Lights what the end of the chain can see. While a tower is dragged: what the one before it sees. */
  private light(): void {
    const { land, route } = this
    const drag = this.held?.from && this.held.moved ? this.held.from : null
    const from = !this.live ? null : drag ? (route.legs.find((l) => same(l.b, drag))?.a ?? null) : route.joined ? null : route.tip
    if (from && this.litFrom && same(from, this.litFrom)) return
    this.litFrom = from
    this.lit = []
    if (!from) return
    const seesEnd = (this.seesEnd ??= land.view(land.end))
    const wide = Math.ceil(land.cols / land.block)
    land.view(from).forEach((on, i) => {
      if (!on) return
      const cell = this.peak(i % wide, Math.floor(i / wide))
      if (cell.col > from.col && cell.col < land.end.col) this.lit.push({ cell, end: seesEnd[i] === 1 })
    })
  }

  /** One engraved line every few pixels, the near ones hiding the far ones. */
  private ridges(g: CanvasRenderingContext2D): void {
    const { land, c, view: v } = this
    const { cols, rows, heights } = land
    const pitch = this.tall ? 4 : clamp((rows * v.s) / 95, 3.6, 6.5)
    const lift = this.lift
    const step = 1.5
    const [across, deep] = this.tall ? [rows * v.s, cols * v.s] : [cols * v.s, rows * v.s]
    const zero = this.tall ? v.ox : v.ox - v.cam * v.s
    const base = this.tall ? v.oy - v.cam * v.s : v.oy
    const [from, to] = [Math.max(0, -zero), Math.min(across, this.w - zero)]
    if (to <= from) return
    const n = Math.floor((to - from) / step)
    const y = new Float32Array(n + 1)
    const kind = new Uint8Array(n + 1) // 0 water, 1 plain, 2 mountain
    const shade = new Uint8Array(n + 1) // the slopes turned away from the light, which comes from the top left
    const wet = water(land)
    const slant = land.cell / 60
    g.lineWidth = 0.9
    g.lineJoin = 'round'
    for (let d = pitch / 2; d < deep; d += pitch) {
      const yy = base + d
      if (yy < -10 || yy - HIGHEST * lift > this.h) continue
      for (let i = 0; i <= n; i++) {
        const a = (from + i * step) / v.s
        const col = this.tall ? d / v.s : a
        const row = this.tall ? rows - 1 - a : d / v.s
        const ci = clamp(Math.round(col), 1, cols - 2)
        const ri = clamp(Math.round(row), 1, rows - 2)
        const k = ri * cols + ci
        const near = this.tall ? 1 : cols
        const h = ((heights[k] ?? 0) * 2 + (heights[k - near] ?? 0) + (heights[k + near] ?? 0)) / 4
        kind[i] = wet[k] ? 0 : h < 1100 ? 1 : 2
        const away = ((heights[k - 2] ?? h) - (heights[k + 2] ?? h) + (heights[k - 2 * cols] ?? h) - (heights[k + 2 * cols] ?? h)) / (land.cell * 4)
        shade[i] = kind[i] !== 2 ? 0 : clamp(Math.floor((this.tall ? -away : away) * 5 * slant), 0, 4)
        y[i] = yy - h * lift
      }
      g.beginPath()
      g.moveTo(zero + from, yy + pitch)
      for (let i = 0; i <= n; i++) g.lineTo(zero + from + i * step, y[i] ?? 0)
      g.lineTo(zero + from + n * step, yy + pitch)
      g.fillStyle = c.paper
      g.fill()
      for (let level = d + pitch < deep ? 1 : 5; level <= 5; level++) { // 5: water
        g.beginPath()
        for (let i = 0; i < n; i++) {
          if (level === 5 ? kind[i] !== 0 : shade[i] !== level) continue
          const first = i
          while (i < n && (level === 5 ? kind[i] === 0 : shade[i] === level)) i++
          g.moveTo(zero + from + first * step, yy + pitch)
          for (let j = first; j <= i; j++) g.lineTo(zero + from + j * step, y[j] ?? 0)
          g.lineTo(zero + from + i * step, yy + pitch)
        }
        g.globalAlpha = level === 5 ? 0.34 : level * 0.045
        g.fillStyle = level === 5 ? c.accent : c.ink
        g.fill()
      }
      g.globalAlpha = 1
      for (const [tone, colour] of [[1, c.ridge], [2, c.peak]] as const) {
        g.beginPath()
        for (let i = 1; i <= n; i++) {
          if (kind[i] !== tone || !kind[i - 1]) continue
          g.moveTo(zero + from + (i - 1) * step, y[i - 1] ?? 0)
          while (i <= n && kind[i] === tone) { g.lineTo(zero + from + i * step, y[i] ?? 0); i++ }
        }
        g.strokeStyle = colour
        g.stroke()
      }
    }
  }

  /** A dot wherever the next tower would be in view. */
  private glow(g: CanvasRenderingContext2D): void {
    const { land, c, view: v } = this
    const size = Math.max(1.6, land.block * v.s)
    const [plain, both] = [new Path2D(), new Path2D()]
    for (const { x, y, end } of this.dots) {
      if (end) { const r = Math.max(3.6, size * 0.6); both.moveTo(x + r, y); both.arc(x, y, r, 0, 7) } else plain.rect(x - size * 0.42, y - size * 0.42, size * 0.84, size * 0.84)
    }
    g.fillStyle = c.accent
    g.fill(plain)
    g.strokeStyle = c.paper
    g.lineWidth = 2
    g.stroke(both)
    g.fillStyle = c.ink
    g.fill(both)
  }

  private stroke(g: CanvasRenderingContext2D, points: Point[], colour: string, width: number, dash: number[] = []): void {
    g.beginPath()
    for (const [x, y] of points) g.lineTo(x, y)
    g.strokeStyle = colour
    g.lineWidth = width
    g.lineCap = 'round'
    g.setLineDash(dash)
    g.stroke()
    g.setLineDash([])
  }
  private cross(g: CanvasRenderingContext2D, [x, y]: Point, r = 5): void {
    for (const [colour, width] of [[this.c.paper, 6], [this.c.bad, 2.6]] as const) {
      this.stroke(g, [[x - r, y - r], [x + r, y + r]], colour, width)
      this.stroke(g, [[x - r, y + r], [x + r, y - r]], colour, width)
    }
  }
  private leg(g: CanvasRenderingContext2D, l: Leg, faint = false): void {
    const [a, b] = [this.top(l.a), this.top(l.b)]
    const { c } = this
    if (l.clear) { this.stroke(g, [a, b], c.paper, 6); this.stroke(g, [a, b], c.accent, faint ? 2 : 3); return }
    if (!l.near) { this.stroke(g, [a, b], c.soft, 1.5, [1, 6]); return }
    const hit: Point = [a[0] + (b[0] - a[0]) * l.worst, a[1] + (b[1] - a[1]) * l.worst]
    this.stroke(g, [a, hit], c.bad, 2.4)
    this.stroke(g, [hit, b], c.bad, 1.6, [2, 6])
    this.cross(g, hit)
  }
  private mast(g: CanvasRenderingContext2D, c: Cell, how: 'plain' | 'held' | 'ghost' | 'end'): void {
    const [x, y] = this.top(c)
    const p = this.c
    const colour = how === 'end' ? p.ink : p.accent
    for (const [tint, width] of [[p.paper, 5], [colour, 1.8]] as const) { this.stroke(g, [[x - 5, y + 13], [x, y], [x + 5, y + 13]], tint, width); this.stroke(g, [[x - 3.4, y + 9], [x + 3.4, y + 9]], tint, width) }
    g.beginPath()
    g.arc(x, y, how === 'held' ? 7.5 : how === 'end' ? 6 : 5.5, 0, 7)
    g.fillStyle = how === 'end' ? p.ink : how === 'held' ? p.accent : p.paper
    g.fill()
    g.strokeStyle = how === 'end' ? p.ink : p.accent
    g.lineWidth = 2.4
    g.stroke()
  }
  private text(g: CanvasRenderingContext2D, words: string, x: number, y: number, size: number, weight: number, colour: string, align: CanvasTextAlign = 'left'): void {
    g.font = `${weight} ${size}px ${this.c.font}`
    const half = g.measureText(words).width
    const left = clamp(align === 'center' ? x - half / 2 : align === 'right' ? x - half : x, 4, Math.max(4, this.w - half - 4))
    g.textAlign = 'left'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    g.strokeStyle = this.c.paper
    g.lineWidth = 5
    g.strokeText(words, left, y)
    g.fillStyle = colour
    g.fillText(words, left, y)
  }

  /** Under the dots, so that none is hidden by a name. */
  private names(g: CanvasRenderingContext2D): void {
    const { land, c } = this
    for (const [name, col, row] of this.labels.places) {
      const [x, y] = this.at(col, row, land.height({ col, row }))
      g.font = `500 ${this.tall ? 11 : 13}px ${c.font}`
      const right = this.tall ? this.view.px - 4 : this.w - 4
      if (x < 10 || y < 14 || x + 6 + g.measureText(name).width > right || (!this.tall && y > this.h * 0.8)) continue
      g.beginPath(); g.arc(x, y, 2, 0, 7); g.fillStyle = c.soft; g.fill()
      this.text(g, name, x + 6, y, this.tall ? 11 : 13, 500, c.soft)
    }
  }

  private scene(g: CanvasRenderingContext2D, names: boolean): void {
    const { land, route, c, race } = this
    const tried = this.ghost && !race ? route.tried(this.ghost, this.held?.from ?? null) : null
    const [a, z] = [this.top(land.start), this.top(land.end)]
    this.stroke(g, [a, z], c.ink, 1, [2, 7])
    if (this.program) {
      const way = [a, ...this.program.towers.map((t) => this.top(t)), z]
      this.stroke(g, way, c.paper, 6)
      this.stroke(g, way, c.ink, 2, [7, 5])
      for (const t of this.program.towers) { const [x, y] = this.top(t); g.beginPath(); g.rect(x - 3.5, y - 3.5, 7, 7); g.fillStyle = c.paper; g.fill(); g.strokeStyle = c.ink; g.lineWidth = 2; g.stroke() }
    }
    const from = this.held?.from
    for (const l of route.legs) {
      const replaced = tried && ((from && (same(l.a, from) || same(l.b, from))) || (same(l.a, tried[0]?.a ?? l.b) && same(l.b, tried[1]?.b ?? l.a)))
      if (replaced) continue
      if (!l.near && same(l.b, land.end)) continue // the way still to go: the straight line is there already
      this.leg(g, l)
    }
    tried?.forEach((l, i) => { if (i === 0 || l.near) this.leg(g, l, true) })
    for (const t of route.all) if (!(from && this.ghost && same(t, from))) this.mast(g, t, this.selected && same(t, this.selected) ? 'held' : 'plain')
    if (this.ghost && !race) this.mast(g, this.ghost, 'ghost')
    if (this.hint && !race) {
      const [x, y] = this.top(this.hint)
      const beat = this.still ? 0.5 : (performance.now() / 1100) % 1
      this.mast(g, this.hint, 'ghost')
      g.beginPath(); g.arc(x, y, 9 + beat * 12, 0, 7); g.globalAlpha = 1 - beat * 0.8; g.strokeStyle = c.ink; g.lineWidth = 3; g.stroke(); g.globalAlpha = 1
      if (!this.still) this.ask()
    }
    this.mast(g, land.start, 'end')
    this.mast(g, land.end, 'end')
    if (names) {
      const [first, last] = this.tall ? [a[1], z[1]] : [a[0], z[0]]
      if (first > 0) this.text(g, this.labels.start, a[0], Math.max(11, a[1] - 17), 15, 700, c.ink, this.tall ? 'center' : 'left')
      if (last < this.long) this.text(g, this.labels.end, z[0], z[1] - 17, 15, 700, c.ink, this.tall ? 'center' : 'right')
      else { // not on the screen yet: which way, and how far
        const far = this.labels.away(Math.hypot(land.end.col - route.tip.col, land.end.row - route.tip.row) * land.cell)
        this.text(g, `${this.labels.end} ${this.tall ? '↓' : '→'}${route.joined ? '' : ` ${far}`}`, z[0], this.tall ? this.h - 13 : z[1] - 17, 15, 700, c.ink, this.tall ? 'center' : 'right')
      }
      const priced = race ? null : this.ghost ?? (this.live && !this.hint ? this.selected : null)
      if (priced && !this.finger) { const [x, y] = this.top(priced); this.text(g, this.labels.price(land.cost(priced), land.height(priced)), x, y - 19, this.tall ? 12 : 14, 600, c.ink, 'center') }
    }
    if (race) this.pulses(g, race, a, z)
  }

  private pulses(g: CanvasRenderingContext2D, race: Race, a: Point, z: Point): void {
    const { c, route } = this
    const straight = (k: number): Point => [a[0] + (z[0] - a[0]) * k, a[1] + (z[1] - a[1]) * k]
    let left = race.mine * route.metres
    let mine: Point = z
    for (const l of route.legs) {
      if (left <= l.metres) { const [p, q, k] = [this.top(l.a), this.top(l.b), left / l.metres]; mine = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; break }
      left -= l.metres
    }
    const dot = ([x, y]: Point, r: number, fill: string, edge: string) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = edge; g.lineWidth = 2.5; g.stroke() }
    if (!this.program) this.stroke(g, [a, straight(race.fibre)], c.soft, 4) // it would hide the program's route
    dot(straight(race.fibre), 7, c.soft, c.paper)
    dot(straight(race.light), 6, c.paper, c.ink)
    dot(mine, 9, c.accent, c.paper)
  }

  /** The cut: ground, Earth's curve included, and the beams over it. */
  private cut(g: CanvasRenderingContext2D): void {
    const { land, c, route } = this
    const tried = this.ghost && !this.race ? route.tried(this.ghost, this.held?.from ?? null) : null
    let legs: Leg[] = route.legs
    if (tried) {
      const stops = [land.start, ...route.all.filter((t) => !(this.held?.from && same(t, this.held.from))), land.end]
      const i = stops.findIndex((s) => same(s, tried[0]?.a ?? land.start))
      legs = []
      stops.slice(1).forEach((b, k) => { if (k === i) legs.push(...tried); else { const old = route.legs.find((l) => same(l.a, stops[k] as Cell) && same(l.b, b)); if (old) legs.push(old) } })
    }
    const ridge: Point[] = []
    for (const l of legs) {
      const n = Math.max(2, Math.ceil(((l.b.col - l.a.col) * this.view.s) / 1.5))
      for (let i = 0; i <= n; i++) {
        const u = i / n
        const [col, row] = [l.a.col + (l.b.col - l.a.col) * u, l.a.row + (l.b.row - l.a.row) * u]
        const curve = l.near ? (l.metres * l.metres * u * (1 - u)) / (2 * EARTH) : 0
        ridge.push(this.inCut(col, land.height({ col: Math.round(col), row: Math.round(row) }) + curve))
      }
    }
    const [first, last] = [this.inCut(land.start.col, 0), this.inCut(land.end.col, 0)]
    g.beginPath()
    for (const [x, y] of [first, ...ridge, last]) g.lineTo(x, y)
    g.fillStyle = c.lane
    g.fill()
    this.stroke(g, ridge, c.soft, 1)
    this.stroke(g, [first, last], c.rule, 1)
    for (const l of legs) {
      if (!l.near) continue
      const [p, q] = [this.inCut(l.a.col, land.height(l.a) + MAST), this.inCut(l.b.col, land.height(l.b) + MAST)]
      if (l.clear) this.stroke(g, [p, q], c.accent, 2.4)
      else {
        const hit: Point = [p[0] + (q[0] - p[0]) * l.worst, p[1] + (q[1] - p[1]) * l.worst]
        this.stroke(g, [p, hit], c.bad, 2)
        this.stroke(g, [hit, q], c.bad, 1.4, [2, 6])
        this.cross(g, hit, 4)
      }
    }
    this.text(g, this.labels.side, this.tall ? this.view.px : Math.max(12, this.view.ox), this.tall ? 11 : this.view.px - HIGHEST * this.view.ps + 8, 11, 500, c.soft)
    const points = [...route.all.filter((t) => !(tried && this.held?.from && same(t, this.held.from))), ...(tried && this.ghost ? [this.ghost] : [])]
    for (const t of points) { const [x, y] = this.inCut(t.col, land.height(t) + MAST); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fillStyle = c.accent; g.fill() }
  }

  /** Under a finger one sees nothing: the same drawing, larger, just above it. */
  private loupe(g: CanvasRenderingContext2D): void {
    if (!this.finger || !this.ghost) return
    const [fx, fy] = this.top(this.ghost)
    const [r, zoom] = [62, 2.6]
    const x = clamp(this.finger[0], r + 6, this.w - r - 6)
    const y = this.finger[1] - r - 46 < r ? this.finger[1] + r + 46 : this.finger[1] - r - 46
    g.save()
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = this.c.paper; g.fill(); g.clip()
    g.translate(x, y); g.scale(zoom, zoom); g.translate(-fx, -fy)
    g.drawImage(this.ground, 0, 0, this.w, this.h)
    this.glow(g)
    this.scene(g, false)
    g.restore()
    g.beginPath(); g.arc(x, y, r, 0, 7); g.strokeStyle = this.c.ink; g.lineWidth = 2; g.stroke()
    this.text(g, this.labels.price(this.land.cost(this.ghost), this.land.height(this.ghost)), x, y + r - 14, 13, 700, this.c.ink, 'center')
  }

  private draw(): void {
    const board = sheet(this.canvas)
    if (!board) return
    const { g } = board
    if (this.w !== board.w || this.h !== board.h) {
      this.w = board.w; this.h = board.h; this.ratio = board.ratio
      this.tall = this.h > this.w * 0.95
      this.follow(true)
    }
    if (Math.abs(this.camGoal - this.cam) > 0.5) { this.cam += (this.camGoal - this.cam) * 0.16; this.ask() } else this.cam = this.camGoal
    if (this.whole !== this.wholeGoal) { this.whole = clamp(this.whole + (this.wholeGoal > this.whole ? 0.035 : -0.035)); if (Math.abs(this.whole - this.wholeGoal) < 0.03) this.whole = this.wholeGoal; this.ask() }
    this.place()
    this.light()
    this.dots = this.lit.map(({ cell, end }) => { const [x, y] = this.at(cell.col, cell.row, this.land.height(cell)); return { x, y, cell, end } })
    const key = [this.w, this.h, ...Object.values(this.view)].join()
    if (key !== this.groundKey) {
      this.groundKey = key
      this.ground.width = this.canvas.width
      this.ground.height = this.canvas.height
      const under = this.ground.getContext('2d')
      if (under) { under.setTransform(this.ratio, 0, 0, this.ratio, 0, 0); this.ridges(under) }
    }
    g.fillStyle = this.c.paper
    g.fillRect(0, 0, this.w, this.h)
    g.drawImage(this.ground, 0, 0, this.w, this.h)
    if (this.held?.from && this.held.moved && this.finger && this.pans) this.edge()
    this.names(g)
    this.glow(g)
    this.scene(g, true)
    if (!this.tall) { g.fillStyle = this.c.paper; g.fillRect(0, this.view.px - HIGHEST * this.view.ps, this.w, this.h) }
    this.cut(g)
    this.loupe(g)
  }
}
