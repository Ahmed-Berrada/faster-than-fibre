import { describe, expect, it } from 'vitest'
import type { Cell } from '../src/engine'
import { challengeUrl, readRoute, writeRoute } from '../src/link'
import { Route, type Ground } from '../src/route'

// Ten columns at most between two towers, and a wall between columns 14 and 15 below row 5.
const ground: Ground = {
  start: { col: 0, row: 5 }, end: { col: 30, row: 5 }, budget: 50,
  hop(a, b) {
    const metres = 1000 * Math.hypot(b.col - a.col, b.row - a.row)
    const wall = a.col < 15 && b.col >= 15 && (a.row < 5 || b.row < 5)
    return { near: metres <= 10_000, clear: metres <= 10_000 && !wall, metres, margin: wall ? -10 : 10, worst: 0.5 }
  },
  cost: () => 10,
}
const at = (col: number, row = 5): Cell => ({ col, row })

describe('route', () => {
  it('links the towers in the order of the route', () => {
    const r = new Route(ground)
    expect(r.joined).toBe(false)
    expect(r.tip).toEqual(at(0))
    r.plant(at(20)); r.plant(at(10))
    expect(r.all).toEqual([at(10), at(20)])
    expect(r.joined).toBe(true)
    expect(r.metres).toBe(30_000)
    expect(r.time).toBeCloseTo(30_000 / 299.792458)
    expect(r.credits).toBe(20)
    expect(r.ready).toBe(true)
  })
  it('stops the signal at the first broken leg', () => {
    const r = new Route(ground)
    r.plant(at(10)); r.plant(at(20, 4))
    expect(r.tip).toEqual(at(10))
    expect(r.legs.map((l) => l.clear)).toEqual([true, false, false])
    expect(r.move(at(20, 4), at(20))).toBe(true)
    expect(r.ready).toBe(true)
    r.undo()
    expect(r.ready).toBe(false)
  })
  it('refuses two towers in one place, and places outside the route', () => {
    const r = new Route(ground)
    expect(r.plant(at(10))).toBe(true)
    expect(r.plant(at(10))).toBe(false)
    expect(r.plant(at(0, 2))).toBe(false)
    expect(r.plant(at(30, 2))).toBe(false)
    expect(r.all).toHaveLength(1)
  })
  it('is not ready above the budget', () => {
    const r = new Route(ground)
    for (const c of [5, 10, 15, 20, 25]) r.plant(at(c))
    expect(r.ready).toBe(true)
    r.plant(at(22))
    expect(r.left).toBe(-10)
    expect(r.joined).toBe(true)
    expect(r.ready).toBe(false)
  })
  it('tries a place without keeping it', () => {
    const r = new Route(ground)
    r.plant(at(10)); r.plant(at(20))
    expect(r.tried(at(12)).map((l) => [l.a.col, l.b.col])).toEqual([[10, 12], [12, 20]])
    expect(r.tried(at(12), at(10)).map((l) => [l.a.col, l.b.col])).toEqual([[0, 12], [12, 20]])
    expect(r.all).toHaveLength(2)
  })
})

describe('challenge link', () => {
  it('comes back as it was sent', () => {
    const towers = [at(12, 300), at(1290, 7)]
    expect(readRoute(writeRoute('alps', towers))).toEqual({ level: 'alps', towers })
    expect(readRoute(new URL(challengeUrl('https://x.test/a/?z=1#made', 'full', towers)).searchParams.get('r'))).toEqual({ level: 'full', towers })
  })
  it('refuses anything else', () => {
    for (const bad of [null, '', 'a1', 'a1.', 'b1.1-1', 'a2.1-1', 'a1.1-1.', 'a1.12345-1', `a1${'.1-1'.repeat(41)}`]) expect(readRoute(bad)).toBeNull()
  })
})
