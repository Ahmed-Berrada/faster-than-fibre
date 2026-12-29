import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const SIZES = [
  { name: 'small phone', width: 375, height: 640, touch: true },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'phone on its side', width: 844, height: 390, touch: true },
  { name: 'desktop', width: 1280, height: 800, touch: false },
]
const faults = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)
const phase = (page: Page, name: string) => expect(page.locator('body')).toHaveAttribute('data-phase', name, { timeout: 15_000 })
const screen = (page: Page, name: string) => expect(page.locator('body')).toHaveAttribute('data-screen', name)
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
/** How much of a canvas is drawn. */
const ink = (page: Page, id: string) =>
  page.locator(id).evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? []
    const colours = new Set<number>()
    for (let i = 0; i < data.length; i += 4) colours.add(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0))
    return colours.size
  })

async function open(page: Page, at = ''): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(`./${at}`)
  await page.waitForSelector('body[data-ready]')
  return errors
}
/** Asks for hints and plants them, as someone lost would do. */
async function follow(page: Page): Promise<void> {
  const send = page.locator('#send')
  for (let i = 0; i < 25 && !(await send.isEnabled()); i++) {
    const before = await page.locator('#left').textContent()
    await page.click('#hint')
    await page.locator('#map').press('Enter')
    await expect(page.locator('#left')).not.toHaveText(before ?? '')
  }
  await expect(send).toBeEnabled()
}

for (const { name, width, height, touch } of SIZES) {
  test(`both rounds on a ${name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, locale: 'fr-FR' })
    const page = await context.newPage()
    const errors = await open(page)
    expect(await ink(page, '#hero')).toBeGreaterThan(20)
    expect(await wide(page)).toBe(true)
    await page.click('#play')
    await screen(page, 'game')
    await expect(page.locator('#send')).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
    await follow(page)
    expect(await ink(page, '#map')).toBeGreaterThan(20)
    await page.click('#send')
    await expect(page.locator('#ride')).toBeVisible()
    await expect(page.locator('#lanes .lane')).toHaveCount(3)
    await expect.poll(() => ink(page, '#ride')).toBeGreaterThan(20)
    await phase(page, 'result')
    await expect(page.locator('#verdict')).toHaveText('Tu bats la fibre.')
    expect((await page.locator('.stage').boundingBox())?.height).toBeGreaterThan(100)
    expect(await wide(page)).toBe(true)
    await page.click('#improve')
    await phase(page, 'build')
    await expect(page.locator('#target-name')).toContainText('programme')
    await page.click('#send')
    await phase(page, 'result')
    await expect(page.locator('#bars')).toContainText('Le programme')
    await expect(page.locator('#verdict')).toHaveText('Le programme reste devant.') // hints alone do not beat it
    await page.click('#show')
    await expect(page.locator('#show')).toHaveText('Cacher sa route')
    expect(errors).toEqual([])
    await context.close()
  })
}

test('a finger or a mouse plants, moves, and the page says why a link is cut', async ({ page }) => {
  await open(page, '#play')
  await expect(page.locator('#send')).toBeVisible()
  await page.waitForTimeout(500)
  const box = await page.locator('#map').boundingBox()
  if (!box) throw new Error('no map')
  await page.mouse.click(box.x + box.width * 0.24, box.y + box.height * 0.38)
  await expect(page.locator('#left')).not.toHaveText('240')
  await page.click('#undo')
  await expect(page.locator('#left')).toHaveText('240')
  // Straight to the far side: too far for one hop.
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.38)
  await expect(page.locator('#coach')).toHaveClass(/bad/)
  await expect(page.locator('#coach')).toContainText('trop loin')
  await page.click('#clear')
  await expect(page.locator('#left')).toHaveText('240')
  // Outside the ground: a word, and nothing planted.
  await page.mouse.click(box.x + 6, box.y + 6)
  await expect(page.locator('#coach')).toContainText('Pas ici')
})

test('a pinch plants nothing, and a tower in the air is dealt with before a hint', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'fr-FR' })
  const page = await context.newPage()
  await open(page, '#play')
  await expect(page.locator('#left')).toHaveText('240')
  const box = await page.locator('#map').boundingBox()
  if (!box) throw new Error('no map')
  const touch = await context.newCDPSession(page)
  const [x, y] = [box.x + box.width * 0.3, box.y + box.height * 0.15]
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }, { x: x + 60, y: y + 40, id: 1 }] })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('#left')).toHaveText('240')
  await page.touchscreen.tap(x, box.y + box.height * 0.7) // far beyond the first hop
  await expect(page.locator('#coach')).toHaveClass(/bad/)
  await page.click('#hint')
  await expect(page.locator('#coach')).toContainText('n’est pas reliée')
  await page.click('#remove')
  await expect(page.locator('#left')).toHaveText('240')
  await context.close()
})

test('nothing can be sent while the second level loads, and Back finds it again', async ({ page }) => {
  await open(page, '#play')
  await follow(page)
  await page.click('#send')
  await phase(page, 'result')
  await page.route('**/full.bin', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  await page.click('#level')
  await phase(page, 'build')
  await expect(page.locator('#send')).toBeDisabled()
  await expect(page.locator('#target')).toContainText('4 853')
  await expect(page.locator('#left')).toHaveText('340')
  await page.goto('./#made')
  await screen(page, 'made')
  await page.goBack()
  await expect(page.locator('#target')).toContainText('4 853')
})

test('the route survives a reload', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'fr-FR' })
  const page = await context.newPage()
  await open(page, '#play')
  await follow(page)
  const time = page.locator('#time')
  const before = await time.textContent()
  const at = await page.evaluate(() => (JSON.parse(localStorage.getItem('fibre.route.alps') ?? '[]') as unknown[]).length)
  expect(at).toBeGreaterThan(3)
  await page.reload()
  await page.waitForSelector('body[data-ready]')
  await expect(time).toHaveText(before ?? '?')
  await context.close()
})

test('the browser finds the 1,000 routes of the PC, bit for bit', async ({ page }) => {
  const errors = await open(page, '#made')
  await expect(page.locator('#verify-out')).toContainText('1 000 routes sur 1 000', { timeout: 20_000 })
  await page.locator('#made .links a').first().waitFor()
  expect(errors).toEqual([])
})

test('a challenge is measured again, and a damaged one is only a normal game', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page, '#play')
  await follow(page)
  const mine = await page.locator('#time').textContent()
  await page.click('#send')
  await phase(page, 'result')
  await page.click('#share')
  await expect(page.locator('#share-out')).toContainText('Lien copié')
  const url = await page.evaluate(() => navigator.clipboard.readText())
  const friend = await context.newPage()
  await friend.goto(url)
  await friend.waitForSelector('body[data-ready]')
  await friend.evaluate(() => localStorage.clear())
  await friend.goto(url.replace(/#.*/, ''))
  await expect(friend.locator('#invited')).toContainText(mine ?? '?')
  await friend.click('#play')
  await expect(friend.locator('#target')).toHaveText(mine ?? '?')
  for (const bad of ['?r=a1.zz', '?r=a1.1-1', '?r=<b>']) {
    await friend.goto(`./${bad}`)
    await friend.waitForSelector('body[data-ready]')
    await expect(friend.locator('#invited')).toContainText('abîmé')
  }
})

test('London to Bergamo is linked with hints', async ({ page }) => {
  const errors = await open(page, '#full')
  await expect(page.locator('#target')).toContainText('4 853')
  await follow(page)
  await page.click('#send')
  await phase(page, 'result')
  await expect(page.locator('#verdict')).toHaveText('Tu bats la fibre.')
  expect(errors).toEqual([])
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`no fault for assistive tools, ${colorScheme}, in both languages`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme, locale: 'en-GB', reducedMotion: 'reduce' })
    const page = await context.newPage()
    await open(page)
    await expect(page.locator('h1').first()).toContainText('Beat the fibre')
    expect(await faults(page)).toEqual([])
    await page.locator('#home [data-lang-toggle]').click()
    await expect(page.locator('h1').first()).toContainText('Bats la fibre')
    await page.goto('./#made')
    await expect(page.locator('#verify-out')).toContainText('1 000', { timeout: 20_000 })
    expect(await faults(page)).toEqual([])
    await page.goto('./#play')
    await follow(page)
    expect(await faults(page)).toEqual([])
    await page.click('#send')
    await phase(page, 'result')
    expect(await faults(page)).toEqual([])
    await context.close()
  })
}

test('works with storage blocked', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked') } }))
  await open(page, '#play')
  await follow(page)
  await page.click('#send')
  await phase(page, 'result')
  await page.click('#improve')
  await expect(page.locator('#target-name')).toContainText('programme')
})
