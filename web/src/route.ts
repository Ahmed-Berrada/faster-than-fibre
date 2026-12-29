import { micros, same, type Cell, type Hop } from './engine'

/** What the route needs to know about the ground. The tests give a made-up one. */
export interface Ground {
  readonly start: Cell; readonly end: Cell; readonly budget: number
  hop(a: Cell, b: Cell): Hop
  cost(c: Cell): number
}
export interface Leg extends Hop { a: Cell; b: Cell }

const order = (a: Cell, b: Cell): number => a.col - b.col || a.row - b.row

/** The player's towers. They are linked in the order of the route, whatever the order they were planted in. */
export class Route {
  private towers: Cell[] = []
  private past: Cell[][] = []
  legs: Leg[] = []
  credits = 0

  budget: number

  constructor(readonly ground: Ground) { this.budget = ground.budget; this.measure() }

  get all(): readonly Cell[] { return this.towers }
  get joined(): boolean { return this.legs.every((l) => l.clear) }
  get left(): number { return this.budget - this.credits }
  get ready(): boolean { return this.joined && this.left >= 0 }
  get metres(): number { return this.legs.reduce((sum, l) => sum + l.metres, 0) }
  get time(): number { return micros(this.metres) }
  get undoable(): boolean { return this.past.length > 0 }
  /** The last tower reached by the signal from the start, or the start. */
  get tip(): Cell { return this.legs.find((l) => !l.clear)?.a ?? this.ground.end }

  /** What is left once the chain is paid as far as the tip. */
  get leftAtTip(): number {
    let left = this.budget
    for (const l of this.legs) { if (!l.clear) break; if (!same(l.b, this.ground.end)) left -= this.ground.cost(l.b) }
    return left
  }

  allowed(c: Cell): boolean {
    return c.col > this.ground.start.col && c.col < this.ground.end.col && !this.towers.some((t) => same(t, c))
  }
  /** The legs as they would be with one more tower, or with `moved` in another place. */
  tried(c: Cell, moved: Cell | null = null): Leg[] {
    const towers = this.towers.filter((t) => !moved || !same(t, moved))
    const at = towers.findIndex((t) => order(c, t) < 0)
    const i = at < 0 ? towers.length : at
    const [a, b] = [towers[i - 1] ?? this.ground.start, towers[i] ?? this.ground.end]
    return [{ a, b: c, ...this.ground.hop(a, c) }, { a: c, b, ...this.ground.hop(c, b) }]
  }
  plant(c: Cell): boolean {
    if (!this.allowed(c)) return false
    this.change([...this.towers, c])
    return true
  }
  move(from: Cell, to: Cell): boolean {
    if (same(from, to) || !this.allowed(to)) return false
    this.change([...this.towers.filter((t) => !same(t, from)), to])
    return true
  }
  remove(c: Cell): void { this.change(this.towers.filter((t) => !same(t, c))) }
  clear(): void { if (this.towers.length) this.change([]) }
  undo(): void {
    const before = this.past.pop()
    if (before) { this.towers = before; this.measure() }
  }
  load(towers: readonly Cell[]): void { this.towers = [...towers].sort(order); this.past = []; this.measure() }

  private change(next: Cell[]): void {
    this.past.push(this.towers)
    this.towers = next.sort(order)
    this.measure()
  }
  private measure(): void {
    const stops = [this.ground.start, ...this.towers, this.ground.end]
    this.legs = stops.slice(1).map((b, i) => { const a = stops[i] as Cell; return { a, b, ...this.ground.hop(a, b) } })
    this.credits = this.towers.reduce((sum, c) => sum + this.ground.cost(c), 0)
  }
}
