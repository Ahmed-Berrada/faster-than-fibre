import { number, type Lang, type Text } from './i18n'
import type { Route } from './route'

/** One sentence: what to do now, from what the route looks like. */
export function advice(t: Text, lang: Lang, route: Route, names: { start: string; end: string }, longest: number, goal: string | null, closing: boolean, choices: number): { text: string; bad: boolean } {
  const n = (v: number, digits = 0) => number(lang, v, digits)
  const say = (text: string, bad = false) => ({ text, bad })
  if (route.joined) return route.left < 0 ? say(t.coachOver(n(-route.left)), true) : say(goal ? t.coachBack(goal) : t.coachReady)
  if (route.left < 0) return say(t.coachBroke(n(-route.left)), true)
  if (!route.all.length) return say(t.coachStart(names.start, names.end, n(longest / 1000)))
  const i = route.legs.findIndex((l) => !l.clear)
  const gap = route.legs[i]
  // The last leg is only the way still to go: nothing is wrong with it.
  if (i === route.legs.length - 1 && !closing && choices < 60) return say(t.coachLow, true)
  if (!gap || i === route.legs.length - 1) return say(closing ? t.coachClose(names.end) : route.all.length === 1 ? t.coachPrice(names.end) : t.coachNext(names.end))
  if (!gap.near) return say(t.coachFar(n(gap.metres / 1000), n(longest / 1000)), true)
  return say(t.coachBlocked(n(Math.max(1, (gap.metres * gap.worst) / 1000))), true)
}
