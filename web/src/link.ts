import type { Cell, LevelName } from './engine'

// A challenge holds the route itself, not a time: whoever opens it measures it again.
export interface Challenge { level: LevelName; towers: Cell[] }

export const writeRoute = (level: LevelName, towers: readonly Cell[]): string =>
  `${level === 'full' ? 'f' : 'a'}1.${towers.map((c) => `${c.col.toString(36)}-${c.row.toString(36)}`).join('.')}`

export function readRoute(text: string | null): Challenge | null {
  const parts = /^([af])1((?:\.[0-9a-z]{1,3}-[0-9a-z]{1,3}){1,40})$/.exec(text ?? '')
  if (!parts) return null
  const towers = (parts[2] ?? '').slice(1).split('.').map((p) => {
    const [col = 0, row = 0] = p.split('-').map((v) => parseInt(v, 36))
    return { col, row }
  })
  return { level: parts[1] === 'f' ? 'full' : 'alps', towers }
}
export const challengeUrl = (page: string, level: LevelName, towers: readonly Cell[]): string => {
  const url = new URL(page)
  url.hash = ''
  url.search = `?r=${writeRoute(level, towers)}`
  return url.href
}
