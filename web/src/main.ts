import '@fontsource-variable/figtree/wght.css'
import './theme.css'
import './layout.css'
import { palette, repaint } from './canvas'
import { advice } from './coach'
import { Flight } from './flight'
import { Lanes } from './lanes'
import { Land, micros, type Cell, type LevelName, type Offer } from './engine'
import { LANGS, TEXTS, city, from, micro, number, pickLang, type Lang, type Text } from './i18n'
import { challengeUrl, readRoute } from './link'
import { MapView } from './map'
import places from './places.json'
import { Proof } from './proof'
import { Route } from './route'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing #${id}`)
  return el as T
}
const store = {
  get(key: string): string | null { try { return localStorage.getItem(`fibre.${key}`) } catch { return null } },
  set(key: string, value: string): void { try { localStorage.setItem(`fibre.${key}`, value) } catch { /* private mode */ } },
}
// The portfolio, in the language of the page.
const SITE = { fr: 'https://www.ahmedberrada.com/fr', en: 'https://www.ahmedberrada.com/' }
const ENDS: Record<LevelName, readonly [string, string]> = { alps: ['Jura', 'Bergamo'], full: ['London', 'Bergamo'] }
const RACE = { alps: 8000, full: 11_000 } // milliseconds for the fibre to arrive
const TOUR = 15_000 // the same, on the home page

let lang: Lang = pickLang(store.get('lang'), navigator.languages)
let t: Text = TEXTS[lang]
const still = matchMedia('(prefers-reduced-motion: reduce)')
const us = (v: number) => micro(lang, v)
const n = (v: number, digits = 0) => number(lang, v, digits)
// The gap between two times as they are written, so that the reader finds the same.
const gap = (a: number, b: number) => us(Math.round(a * 10) / 10 - Math.round(b * 10) / 10)

interface Game { name: LevelName; land: Land; route: Route; map: MapView; beaten: boolean; friend: { time: number; dear: boolean } | null }

async function boot(): Promise<void> {
  document.body.dataset.phase = 'build'
  let game: Game | null = null
  let hero: { flight: Flight; route: Route } | null = null
  const [lanes, tour] = [new Lanes($('lanes')), new Lanes($('hero-lanes'))]
  const flights = new Map<LevelName, Flight>()
  let proof: Proof | null = null
  let last: { time: number; offer: Offer; sites: number; first: boolean; fair: boolean } | null = null
  let said: [number, number, number, number] | null = null
  let refused = false
  let opening = 0
  let frame = 0
  let heroFrame = 0

  // ---- Words --------------------------------------------------------------
  const labels = (name: LevelName) => ({
    start: city(lang, ENDS[name][0]), end: city(lang, ENDS[name][1]),
    places: places[name].places.map((p) => [city(lang, p[0] as string), p[1] as number, p[2] as number] as const),
    price: (credits: number, metres: number) => t.price(n(credits), n(metres)), away: (metres: number) => t.away(n(metres / 1000)), side: t.side,
  })
  function translate(): void {
    t = TEXTS[lang]
    document.documentElement.lang = lang
    document.title = t.title
    document.querySelector('meta[name=description]')?.setAttribute('content', t.description)
    for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) {
      const words = t[el.dataset.t as keyof Text]
      if (typeof words === 'string') el.textContent = words
    }
    for (const b of document.querySelectorAll('[data-lang-toggle]')) {
      b.replaceChildren(...LANGS.flatMap((l, i) => { const el = document.createElement(l === lang ? 'b' : 'span'); el.textContent = l.toUpperCase(); return i ? [' / ', el] : [el] }))
      b.setAttribute('aria-label', `${LANGS.map((l) => l.toUpperCase()).join(' / ')}, ${t.language}`)
    }
    for (const b of document.querySelectorAll('[data-theme-toggle]')) b.setAttribute('aria-label', t.darkMode)
    for (const a of document.querySelectorAll('[data-named]')) a.setAttribute('aria-label', t.back)
    for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-site]')) {
      const to = a.dataset.site
      a.href = SITE[lang] + (to === 'work' ? '#projects' : to === 'contact' ? '#contact' : '')
    }
    $('hero').setAttribute('aria-label', t.heroAlt)
    $('map').setAttribute('aria-label', t.mapAlt)
    $('cells').setAttribute('aria-label', t.cellsAlt)
    const three = { mine: t.mine, light: t.light, fibre: t.fibre }
    lanes.names({ ...three, mine: t.you })
    tour.names(three)
    if (hero) hero.flight.labels = labels('alps')
    for (const [name, f] of flights) f.labels = labels(name)
    if (game) { game.map.labels = labels(game.name); game.map.ask() }
    if (said) tell(...said)
    invite()
    if (game) refresh()
    if (last) result()
  }
  function tell(done: number, all: number, same: number, ms: number): void {
    said = [done, all, same, ms]
    $('verify-out').textContent = done < all ? t.verifying(n(done), n(all)) : t.verified(n(same), n(all), n(ms))
  }

  // ---- Light or dark: the system decides, until the reader does ------------
  const night = matchMedia('(prefers-color-scheme: dark)')
  let chosen = store.get('theme') // kept here too: storage may be blocked
  let worn: string | null = null
  const dress = () => {
    const theme = chosen === 'dark' || chosen === 'light' ? chosen : night.matches ? 'dark' : 'light'
    if (theme === worn) return
    worn = theme
    document.documentElement.dataset.theme = theme
    for (const b of document.querySelectorAll('[data-theme-toggle]')) b.setAttribute('aria-pressed', String(theme === 'dark'))
    repaint()
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', palette().paper)
    dispatchEvent(new Event('repaint'))
  }
  night.addEventListener('change', dress)
  for (const b of document.querySelectorAll('[data-theme-toggle]')) b.addEventListener('click', () => { chosen = worn === 'dark' ? 'light' : 'dark'; store.set('theme', chosen); dress() })
  for (const b of document.querySelectorAll('[data-lang-toggle]')) b.addEventListener('click', () => { lang = lang === 'fr' ? 'en' : 'fr'; store.set('lang', lang); translate() })

  // ---- The challenge in the address ----------------------------------------
  const asked = new URLSearchParams(location.search).get('r')
  let challenge = readRoute(asked)
  let invited: { level: LevelName; time: number; dear: boolean } | null = null
  let badLink = asked !== null && !challenge
  function invite(): void {
    $('invited').hidden = !invited && !badLink
    $('invited').textContent = invited ? t.invited(us(invited.time)) : badLink ? t.badLink : ''
  }

  translate()
  dress()

  // ---- Levels ---------------------------------------------------------------
  const lands = new Map<LevelName, Promise<Land>>()
  const landOf = (name: LevelName): Promise<Land> => {
    let land = lands.get(name)
    if (!land) { land = Land.load(name); lands.set(name, land); land.catch(() => lands.delete(name)) }
    return land
  }
  /** The time of a challenge, measured here: a link cannot lie. */
  function measured(land: Land, towers: readonly Cell[]): number | null {
    if (!towers.every((c) => land.has(c))) return null
    const r = new Route(land)
    r.load(towers)
    r.budget = land.purse
    return r.ready && towers.every((c) => r.ground.start.col < c.col && c.col < r.ground.end.col) ? r.time : null
  }

  // One canvas per level: a map keeps its listeners for life.
  const games = new Map<LevelName, Game>()
  function gameOf(name: LevelName, land: Land): Game {
    const old = games.get(name)
    if (old) return old
    const canvas = $<HTMLCanvasElement>('map').cloneNode(false) as HTMLCanvasElement
    const route = new Route(land)
    const map = new MapView(canvas, land, route)
    map.labels = labels(name)
    const made: Game = { name, land, route, map, beaten: store.get(`beaten.${name}`) === '1', friend: invited?.level === name ? invited : null }
    map.onPlant = (c) => { map.hint = null; refused = !route.plant(c); if (!refused) map.selected = c; after() }
    map.onMove = (a, b) => { map.hint = null; if (route.move(a, b)) map.selected = b; after() }
    map.onSelect = () => refresh()
    map.onRefuse = () => { refused = true; refresh() }
    if (!made.friend) route.load(saved(name, land, route))
    canvas.addEventListener('keydown', keys)
    games.set(name, made)
    return made
  }
  function after(): void { game?.map.follow(); game?.map.ask(); save(); refresh() }
  /** The towers of the last visit, if they still make sense. */
  function saved(name: LevelName, land: Land, route: Route): Cell[] {
    try {
      const old: unknown = JSON.parse(store.get(`route.${name}`) ?? '[]')
      if (Array.isArray(old) && old.length < 60 && old.every((c) => Number.isInteger(c?.col) && Number.isInteger(c?.row) && land.has(c) && route.allowed(c))) return old.map(({ col, row }: Cell) => ({ col, row }))
    } catch { /* damaged */ }
    return []
  }
  const save = () => { if (game) store.set(`route.${game.name}`, JSON.stringify(game.route.all)) }

  async function openLevel(name: LevelName): Promise<void> {
    const turn = ++opening
    game?.map.play(false)
    game = null // nothing can be played or sent until the new ground is there
    last = null
    show('game', 'build')
    for (const id of ['hint', 'undo', 'remove', 'clear', 'send']) $<HTMLButtonElement>(id).disabled = true
    $('coach').textContent = t.loading
    $('coach').classList.remove('bad')
    const land = await landOf(name)
    if (document.body.dataset.screen !== 'game' || turn !== opening) return
    game = gameOf(name, land)
    const canvas = game.map.element
    document.querySelector('#map')?.replaceWith(canvas)
    game.map.still = still.matches
    game.map.race = null
    game.map.program = null
    // The fibre first, with a full purse. Then the program, on equal terms.
    game.route.budget = (game.friend ? game.friend.dear : !game.beaten) ? land.purse : land.budget
    game.map.play(true)
    game.map.far(false, true)
    refresh()
    if (byKey) canvas.focus({ preventScroll: true })
  }

  // ---- Building ---------------------------------------------------------------
  function goal(g: Game): { name: string; time: number } {
    if (g.friend) return { name: t.friend, time: g.friend.time }
    return g.beaten ? { name: t.program, time: micros(program(g).metres) } : { name: t.theFibre, time: g.land.fibre }
  }
  const program = (g: Game): Offer => g.land.best().offers.at(-1) as Offer

  function refresh(): void {
    const g = game
    if (!g) return
    const { route, map, land } = g
    $('left').textContent = n(route.left)
    $('left').classList.toggle('over', route.left < 0)
    $('time').textContent = route.joined ? us(route.time) : t.noTime
    $('time').classList.toggle('none', !route.joined)
    const aim = goal(g)
    $('target-name').textContent = t.target(aim.name)
    $('target').textContent = us(aim.time)
    const [start, end] = ENDS[g.name]
    const closing = map.closes
    const told = refused ? { text: t.coachRefused, bad: true } : advice(t, lang, route, { start: from(lang, start), end: city(lang, end) }, land.longest, (g.beaten || g.friend) && route.time >= aim.time ? us(aim.time) : null, closing, map.choices)
    refused = false
    if ($('coach').textContent !== told.text) $('coach').textContent = told.text
    $('coach').classList.toggle('bad', told.bad)
    $<HTMLButtonElement>('hint').disabled = route.joined
    $<HTMLButtonElement>('undo').disabled = !route.undoable
    $<HTMLButtonElement>('remove').disabled = !map.selected
    $<HTMLButtonElement>('clear').disabled = !route.all.length
    $<HTMLButtonElement>('send').disabled = !route.ready
  }
  const remove = () => { if (game?.map.selected) { game.map.hint = null; game.route.remove(game.map.selected); game.map.selected = null; after() } }
  $('hint').addEventListener('click', () => {
    if (!game) return
    const { map, land, route } = game
    const cut = route.legs.findIndex((l) => !l.clear)
    if (cut >= 0 && cut < route.legs.length - 1) { // a tower further on hangs in the air: that one first
      map.hint = null
      map.selected = route.all[cut] ?? null
      refresh()
      $('coach').textContent = t.coachLoose
      $('coach').classList.add('bad')
      map.ask()
      return
    }
    const next = land.hint(route.tip, route.leftAtTip)
    map.hint = next === 'end' ? null : next
    if (!next) map.selected = route.all.find((c) => c.col === route.tip.col && c.row === route.tip.row) ?? null
    map.ask()
    $('coach').textContent = next ? t.coachHint : t.coachStuck
    $('coach').classList.toggle('bad', !next)
    if (byKey) map.element.focus({ preventScroll: true }) // Enter then plants it
  })
  $('undo').addEventListener('click', () => { if (game) { game.map.hint = null; game.route.undo(); game.map.selected = null; after() } })
  $('remove').addEventListener('click', remove)
  $('clear').addEventListener('click', () => { if (game) { game.route.clear(); game.map.hint = null; game.map.selected = null; after() } })
  $('send').addEventListener('click', () => send())

  function keys(e: KeyboardEvent): void {
    const g = game
    if (!g || document.body.dataset.phase !== 'build' || e.ctrlKey || e.metaKey || e.altKey) return
    const step = e.shiftKey ? 1 : g.name === 'full' ? 12 : 9
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const arrow = arrows[e.key]
    if (arrow) {
      g.map.nudge(...arrow)
      const c = g.map.ghost
      if (c) { $('coach').textContent = t.aimed(n(g.land.cost(c)), n(g.land.height(c)), g.route.tried(c)[0]?.clear ?? false); $('coach').classList.remove('bad') }
    } else if (e.key === 'Enter') { const c = g.map.ghost ?? g.map.hint; if (c) { g.map.ghost = null; g.map.onPlant(c) } }
    else if (e.key === ' ') { if (g.route.ready) send() }
    else if (e.key === 'Delete' || e.key === 'Backspace') remove()
    else if (e.key.toLowerCase() === 'n') { const all = g.route.all; const i = all.findIndex((c) => c === g.map.selected); g.map.selected = all[(i + 1) % all.length] ?? null; g.map.ghost = null; g.map.follow(); g.map.ask(); refresh() }
    else if (e.key === 'Escape') { g.map.ghost = null; g.map.ask(); refresh() }
    else return
    e.preventDefault()
  }

  // ---- The race -----------------------------------------------------------------
  function send(): void {
    const g = game
    if (!g?.route.ready) return
    const { map, land, route } = g
    document.body.dataset.phase = 'race'
    map.play(false)
    map.far(true, true)
    const time = route.time
    const first = !g.beaten && !g.friend
    const until = Math.max(land.fibre, time)
    const flight = flights.get(g.name) ?? new Flight($<HTMLCanvasElement>('ride'), land)
    flights.set(g.name, flight)
    flight.labels = labels(g.name)
    flight.follow(route)
    $('clock').hidden = false
    let began = 0
    const step = (now: number) => {
      if (game !== g || document.body.dataset.screen !== 'game') return
      began ||= now + 350
      const at = still.matches ? until : Math.max(0, ((now - began) / RACE[g.name]) * land.fibre)
      map.race = { mine: Math.min(1, at / time), light: Math.min(1, at / land.light), fibre: Math.min(1, at / land.fibre) }
      flight.at = map.race
      flight.draw()
      lanes.set(map.race, { mine: us(time), light: us(land.light), fibre: us(land.fibre) })
      $('clock').textContent = us(Math.min(at, until))
      if (at < until) { frame = requestAnimationFrame(step); return }
      const found = land.best()
      last = { time, offer: found.offers.at(-1) as Offer, sites: found.sites, first, fair: route.credits <= land.budget }
      if (time < land.fibre) { g.beaten = true; store.set(`beaten.${g.name}`, '1') }
      $('clock').hidden = true
      $('share-out').textContent = ''
      document.body.dataset.phase = 'result'
      scrollTo(0, 0)
      result()
      $('verdict').focus({ preventScroll: true })
    }
    frame = requestAnimationFrame(step)
  }

  /** On equal terms only: a friend may have had more credits than the program. */
  const beatsProgram = () => last !== null && !last.first && last.fair && last.time < micros(last.offer.metres)
  function result(): void {
    const g = game
    if (!g || !last) return
    const { land } = g
    const { time, offer, sites, first, fair } = last
    const theirs = micros(offer.metres)
    const lost = time >= land.fibre
    const won = beatsProgram()
    const pal = g.friend
    $('verdict').textContent = lost ? t.lose : pal ? (time < pal.time ? t.winFriend : t.loseFriend) : won ? t.winProgram : first ? t.winFibre : t.behind
    $('ahead').textContent = lost ? t.behindFibre(gap(time, land.fibre)) : pal ? (time < pal.time ? t.friendBehind(gap(pal.time, time)) : t.friendAhead(gap(time, pal.time))) : won ? t.programBehind(us(theirs), n(sites), gap(theirs, time)) : first ? t.ahead(gap(land.fibre, time)) : t.programAhead(us(theirs), n(sites), gap(time, theirs))
    $('versus').textContent = lost ? '' : pal ? (fair ? (time < theirs ? t.programBehind(us(theirs), n(sites), gap(theirs, time)) : t.programAhead(us(theirs), n(sites), gap(time, theirs))) : '') : first ? t.dare(us(theirs), n(land.budget)) : ''
    const rows: [string, number, boolean][] = [[t.you, time, true], [t.fibre, land.fibre, false]]
    if (!first && fair) rows.push([t.robot, theirs, false])
    if (g.friend) rows.push([t.friendName, g.friend.time, false])
    rows.sort((a, b) => a[1] - b[1])
    const most = Math.max(...rows.map((r) => r[1])) - land.light
    $('bars').replaceChildren(...rows.flatMap(([name, at, me]) => {
      const [dt, dd, bar, box] = [document.createElement('dt'), document.createElement('dd'), document.createElement('i'), document.createElement('dd')]
      dt.textContent = name
      dd.textContent = `+${us(at - land.light)}`
      bar.style.setProperty('--n', String((at - land.light) / most))
      bar.style.display = 'block'
      box.append(bar)
      for (const el of [dt, dd, bar]) el.classList.toggle('me', me)
      return [dt, box, dd]
    }))
    const next = g.name === 'alps' ? t.nextLevel : t.firstLevel
    $('improve').textContent = won && g.name === 'alps' ? t.nextLevel : first && !lost ? t.face : t.improve
    $('show').hidden = first || !fair
    $('show').textContent = g.map.program ? t.hide : t.show
    $('level').textContent = won && g.name === 'alps' ? t.improve : next
  }
  const other = () => { const to = game?.name === 'alps' ? '#full' : '#alps'; if (location.hash === to) open(); else location.hash = to }
  const again = () => { if (game) void openLevel(game.name).catch(broken) }
  const swap = () => beatsProgram() && game?.name === 'alps'
  $('improve').addEventListener('click', () => (swap() ? other() : again()))
  $('level').addEventListener('click', () => (swap() ? again() : other()))
  $('show').addEventListener('click', () => { if (game && last) { game.map.program = game.map.program ? null : last.offer; game.map.ask(); result(); scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' }) } })
  $('share').addEventListener('click', () => void (async () => {
    if (!game || !last) return
    const url = challengeUrl(location.href, game.name, game.route.all)
    const text = t.shareText(us(last.time))
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: t.title, text, url }); return } catch (e) { if ((e as Error).name === 'AbortError') return }
    }
    try { await navigator.clipboard.writeText(url); $('share-out').textContent = t.copied } catch { $('share-out').textContent = `${t.copyThis} ${url}` }
  })())

  let byKey = false
  addEventListener('keydown', () => { byKey = true }, true)
  addEventListener('pointerdown', () => { byKey = false }, true)

  // ---- Pages ----------------------------------------------------------------------
  function show(screen: 'home' | 'game' | 'made', phase = 'build'): void {
    cancelAnimationFrame(frame)
    $('clock').hidden = true
    document.body.dataset.screen = screen
    document.body.dataset.phase = phase
    scrollTo(0, 0)
    cancelAnimationFrame(heroFrame)
    if (screen === 'home') heroLoop()
    if (screen === 'made') { document.querySelector<HTMLElement>('#made h1')?.focus({ preventScroll: true }); if (proof && !said) proof.run() }
  }
  function open(): void {
    const at = location.hash
    if (at === '#made') show('made')
    else if (at === '#play' || at === '#alps' || at === '#full') {
      const name = at === '#full' ? 'full' : at === '#alps' ? 'alps' : (invited?.level ?? 'alps')
      if (document.body.dataset.screen !== 'game' || game?.name !== name) void openLevel(name).catch(broken)
    }
    else show('home')
  }
  addEventListener('hashchange', open)
  // « # » alone would leave an ugly address: the home page has none.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.('a[href="#"]')
    if (a) { e.preventDefault(); history.pushState(null, '', location.pathname + location.search); show('home') }
  })
  addEventListener('popstate', () => { if (!location.hash) show('home') })
  for (const id of ['play', 'made-play']) $(id).addEventListener('click', () => { if (location.hash === '#play') open(); else location.hash = '#play' })
  $('verify').addEventListener('click', () => proof?.run())

  // The program's own route, flown again and again behind the title.
  let ground: Land
  let heroBegan = 0
  function heroLoop(): void {
    if (!hero) return
    const { flight, route } = hero
    const { light, fibre } = ground
    const step = (now: number) => {
      heroBegan ||= now
      const at = still.matches ? route.time * 0.42 : (((now - heroBegan) % (TOUR + 1500)) / TOUR) * fibre
      const race = { mine: Math.min(1, at / route.time), light: Math.min(1, at / light), fibre: Math.min(1, at / fibre) }
      flight.at = race
      flight.draw()
      tour.set(race, { mine: us(route.time), light: us(light), fibre: us(fibre) })
      if (!still.matches) heroFrame = requestAnimationFrame(step)
    }
    heroFrame = requestAnimationFrame(step)
  }
  // Standing still, it is only drawn again when something changes.
  const redraw = () => { if (still.matches && document.body.dataset.screen === 'home') heroLoop() }
  addEventListener('repaint', redraw)
  addEventListener('resize', redraw)

  function broken(e: unknown): void {
    console.error(e)
    $('coach').textContent = t.failed
    $('coach').classList.add('bad')
  }

  const land = (ground = await landOf('alps'))
  const way = new Route(land)
  way.load((land.best().offers.at(-1) as Offer).towers)
  hero = { flight: new Flight($<HTMLCanvasElement>('hero'), land), route: way }
  hero.flight.follow(way)
  hero.flight.labels = labels('alps')
  proof = new Proof($<HTMLCanvasElement>('cells'), land, tell)
  if (challenge) {
    const time = measured(challenge.level === 'alps' ? land : await landOf(challenge.level), challenge.towers)
    if (time === null) { challenge = null; badLink = true } else { const l = await landOf(challenge.level); invited = { level: challenge.level, time, dear: challenge.towers.reduce((sum, c) => sum + l.cost(c), 0) > l.budget } }
    invite()
  }
  $<HTMLButtonElement>('play').disabled = false
  open()
  document.body.dataset.ready = '1'
}

boot().catch((e: unknown) => {
  console.error(e)
  const p = document.createElement('p')
  p.className = 'lead'
  p.setAttribute('role', 'alert')
  p.textContent = TEXTS[lang].failed
  document.querySelector('.pitch')?.replaceChildren(p)
})
