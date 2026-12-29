export type Lane = 'mine' | 'light' | 'fibre'

/** Three lanes of the same length: who is ahead, at a glance. */
export class Lanes {
  private readonly rows = new Map<Lane, { name: HTMLElement; track: HTMLElement; time: HTMLElement }>()
  constructor(box: HTMLElement) {
    for (const lane of ['mine', 'light', 'fibre'] as const) {
      const [row, name, track, time] = ['div', 'span', 'i', 'b'].map((tag) => document.createElement(tag)) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement]
      row.className = `lane ${lane}`
      row.append(name, track, time)
      box.append(row)
      this.rows.set(lane, { name, track, time })
    }
  }
  names(words: Record<Lane, string>): void { for (const [lane, r] of this.rows) r.name.textContent = words[lane] }
  /** Where each one is, 0 to 1, and its time once it has arrived. */
  set(at: Record<Lane, number>, times: Record<Lane, string>): void {
    for (const [lane, r] of this.rows) { r.track.style.setProperty('--at', String(at[lane])); r.time.textContent = at[lane] >= 1 ? times[lane] : '' }
  }
}
