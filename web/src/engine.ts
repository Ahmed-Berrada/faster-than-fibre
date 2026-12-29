import createEngine from './engine/engine.js'
import wasmUrl from './engine/engine.wasm?url'

export interface Cell { readonly col: number; readonly row: number }
export interface Hop { clear: boolean; near: boolean; metres: number; margin: number; worst: number }
export interface Offer { credits: number; metres: number; towers: Cell[] }
export interface Found { sites: number; asked: number; links: number; offers: Offer[]; ms: number }
export type LevelName = 'alps' | 'full'

interface Raw {
  HEAPF64: Float64Array; HEAPU8: Uint8Array; HEAP16: Int16Array
  _room(bytes: number): number
  _open(file: number, bytes: number, full: number): number
  _heights(): number
  _crest(col: number, row: number, reach: number): number
  _cost(height: number): number
  _hop(c0: number, r0: number, c1: number, r1: number): number
  _view(col: number, row: number, block: number): number
  _best(): number
  _hint(col: number, row: number, credits: number): number
  _check(number: number): number
}

const LIGHT = 299.792458 // metres in a microsecond
export const micros = (metres: number): number => metres / LIGHT
export const same = (a: Cell, b: Cell): boolean => a.col === b.col && a.row === b.row

/** A level: its terrain, and every question one may ask the engine about it. */
export class Land {
  readonly cols: number; readonly rows: number; readonly cell: number
  readonly start: Cell; readonly end: Cell
  readonly longest: number
  readonly budget: number // against the program, which has the same
  readonly purse: number // against the fibre
  readonly light: number; readonly fibre: number // microseconds
  readonly heights: Int16Array
  /** Width of a block of view(), in cells. */
  readonly block = 3
  private found: Found | null = null

  private constructor(private readonly raw: Raw, at: number) {
    const v = raw.HEAPF64.subarray(at / 8, at / 8 + 12)
    const n = (i: number) => v[i] ?? 0
    this.cols = n(0); this.rows = n(1); this.cell = n(2)
    this.start = { col: n(3), row: n(4) }; this.end = { col: n(5), row: n(6) }
    this.longest = n(7); this.budget = n(8); this.light = n(9); this.fibre = n(10); this.purse = n(11)
    // A copy: the engine's memory moves when it grows.
    const h = raw._heights() / 2
    this.heights = raw.HEAP16.slice(h, h + this.cols * this.rows)
  }

  static async load(name: LevelName): Promise<Land> {
    const [raw, file] = await Promise.all([
      createEngine({ locateFile: () => wasmUrl }) as unknown as Promise<Raw>,
      fetch(`./${name}.bin`).then(async (r) => {
        if (!r.ok || !r.body) throw new Error(`${name}.bin: ${r.status}`)
        return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
      }),
    ])
    const at = raw._room(file.length)
    raw.HEAPU8.set(file, at)
    const answer = raw._open(at, file.length, name === 'full' ? 1 : 0)
    if (!answer) throw new Error(`${name}.bin is damaged`)
    return new Land(raw, answer)
  }

  has(c: Cell): boolean { return c.col >= 0 && c.row >= 0 && c.col < this.cols && c.row < this.rows }
  height(c: Cell): number { return this.heights[c.row * this.cols + c.col] ?? 0 }
  crest(c: Cell, reach: number): Cell {
    const i = this.raw._crest(c.col, c.row, reach)
    return { col: i % this.cols, row: Math.floor(i / this.cols) }
  }
  cost(c: Cell): number { return this.raw._cost(this.height(c)) }
  hop(a: Cell, b: Cell): Hop {
    const p = this.raw._hop(a.col, a.row, b.col, b.row) / 8
    const [clear = 0, near = 0, metres = 0, margin = 0, worst = 0] = this.raw.HEAPF64.subarray(p, p + 5)
    return { clear: clear === 1, near: near === 1, metres, margin, worst }
  }
  view(from: Cell): Uint8Array {
    const p = this.raw._view(from.col, from.row, this.block)
    return this.raw.HEAPU8.slice(p, p + Math.ceil(this.cols / this.block) * Math.ceil(this.rows / this.block))
  }
  /** The program's routes, cheapest first. Computed once. */
  best(): Found {
    if (this.found) return this.found
    const began = performance.now()
    let p = this.raw._best() / 8
    const ms = performance.now() - began
    const next = () => this.raw.HEAPF64[p++] ?? 0
    const [sites, asked, links, n] = [next(), next(), next(), next()]
    const offers: Offer[] = []
    for (let i = 0; i < n; i++) {
      const [credits, metres, towers] = [next(), next(), next()]
      offers.push({ credits, metres, towers: Array.from({ length: towers }, () => ({ col: next(), row: next() })) })
    }
    return (this.found = { sites, asked, links, offers, ms })
  }
  /** The next tower of a good route from there. 'end': the end is in view. Null: no route with these credits. */
  hint(from: Cell, credits: number): Cell | 'end' | null {
    const p = this.raw._hint(from.col, from.row, credits) / 8
    const [col = -2, row = -2] = this.raw.HEAPF64.subarray(p, p + 2)
    return col === -2 ? null : col === -1 ? 'end' : { col, row }
  }
  check(number: number): string {
    const p = this.raw._check(number) / 8
    const half = (v = 0) => v.toString(16).padStart(8, '0')
    return half(this.raw.HEAPF64[p]) + half(this.raw.HEAPF64[p + 1])
  }
}
