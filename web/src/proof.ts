import { palette, sheet } from './canvas'
import type { Land } from './engine'
import prints from '../public/fingerprints.txt?raw'

const EXPECTED = prints.trim().split('\n')
const COLUMNS = 40

/** One square per route: what the PC found against what this browser finds. */
export class Proof {
  private same: boolean[] = []
  private running = false
  constructor(private readonly canvas: HTMLCanvasElement, private readonly land: Land, private readonly said: (done: number, all: number, same: number, ms: number) => void) {
    new ResizeObserver(() => this.draw()).observe(canvas)
    addEventListener('repaint', () => this.draw())
  }
  run(): void {
    if (this.running) return
    this.running = true
    this.same = []
    let ms = 0
    const go = () => {
      const began = performance.now()
      for (let i = 0; i < COLUMNS && this.same.length < EXPECTED.length; i++) this.same.push(this.land.check(this.same.length) === EXPECTED[this.same.length])
      ms += performance.now() - began
      this.draw()
      this.said(this.same.length, EXPECTED.length, this.same.filter(Boolean).length, ms)
      if (this.same.length < EXPECTED.length) requestAnimationFrame(go)
      else this.running = false
    }
    go()
  }
  private draw(): void {
    const board = sheet(this.canvas)
    if (!board) return
    const { g, w, h } = board
    const c = palette()
    const [cw, ch] = [w / COLUMNS, h / (EXPECTED.length / COLUMNS)]
    g.clearRect(0, 0, w, h)
    EXPECTED.forEach((_, i) => {
      const ok = this.same[i]
      g.fillStyle = ok === undefined ? c.rule : ok ? c.accent : c.bad
      const [x, y] = [(i % COLUMNS) * cw, Math.floor(i / COLUMNS) * ch]
      const size = ok === undefined ? 0.25 : 0.72
      g.fillRect(x + (cw * (1 - size)) / 2, y + (ch * (1 - size)) / 2, cw * size, ch * size)
    })
  }
}
