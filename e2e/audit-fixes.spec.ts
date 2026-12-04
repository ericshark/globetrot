import { expect, test } from '@playwright/test'
import { openGame } from './helpers'
import { DEFAULT_ROOM_SETTINGS, type ClientMessage, type RoomView } from '../src/net/protocol'

test('settings applies reduced motion and replays a mode guide once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openGame(page, '/#/settings')
  const rotation = page.getByRole('button', { name: 'Auto-rotate' })
  await expect(page.getByRole('radio', { name: /^System/ })).toBeChecked()
  await expect(rotation).toBeHidden()
  await page.getByRole('radio', { name: 'Full', exact: true }).click()
  await expect(rotation).toBeVisible()
  await page.getByRole('radio', { name: /^Reduced/ }).click()
  await expect(rotation).toBeHidden()

  await page.getByRole('button', { name: /Show.*How to play.*again/ }).click()
  await expect(page.getByRole('status').filter({ hasText: 'A guide will open' })).toBeVisible()
  await page.goto('/#/play/pinpoint')
  const dismiss = page.getByRole('button', { name: 'Got it' })
  await expect(dismiss).toBeVisible()
  await dismiss.click()
  await expect(dismiss).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'How to play' })).toBeVisible()
  await expect(dismiss).toBeHidden()
})

test('turning sound on plays its preview from the toggle', async ({ page }) => {
  await page.addInitScript(() => {
    // Headless WebKit has no audio output device. Observe the request to open Web Audio.
    Object.defineProperty(window, 'AudioContext', {
      value: class {
        constructor() {
          document.documentElement.dataset.soundPreview = 'requested'
          throw new Error('Audio output is disabled in this test')
        }
      },
    })
  })
  await openGame(page, '/#/settings')
  const sound = page.getByRole('switch', { name: 'Sound effects' })
  await expect(sound).not.toBeChecked()
  await page.getByText('Sound effects', { exact: true }).click()
  await expect(sound).toBeChecked()
  await expect(page.locator('html')).toHaveAttribute('data-sound-preview', 'requested')
})

test.describe('lazy routes', () => {
  test.use({ serviceWorkers: 'block' })

  test('menus work while the Earth loads and a game waits for it', async ({ page }) => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    await page.route(/[/]textures[/]earth(?:-4k)?[.]webp([?]|$)/, async (route) => {
      await gate
      await route.continue()
    })
    try {
      await page.goto('/')
      await expect(page.locator('.loading--stage')).toBeVisible()
      await page.getByRole('button', { name: /^Pinpoint/ }).click()
      await page.getByRole('button', { name: 'Start Game', exact: true }).click()
      await expect(page).toHaveURL(/#[/]play[/]pinpoint$/)
      await expect(page.locator('.loading:not(.loading--stage)')).toBeVisible()
      await expect(page.locator('.prompt__text')).toHaveCount(0)
    } finally {
      release()
    }
    await expect(page.locator('.prompt__text')).toBeVisible()
    await expect(page.locator('.loading')).toHaveCount(0)
  })

  test('a lazy route reserves panel space while its code loads', async ({ page }) => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    await page.route(/SettingsScreen(?:-.*[.]js|[.]tsx)(?:[?].*)?$/, async (route) => {
      await gate
      await route.continue()
    })
    try {
      await openGame(page)
      await page.getByRole('button', { name: 'Settings', exact: true }).first().click()
      const loading = page.locator('.side-panel--loading')
      await expect(loading).toBeVisible()
      expect((await loading.boundingBox())!.height).toBeGreaterThan(100)
    } finally {
      release()
    }
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  })
})

test('a desktop disclosure survives clicking an unfocusable heading', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 })
  await openGame(page)
  const play = page.getByRole('button', { name: 'Play', exact: true })
  await play.click()
  await play.focus()
  await page.getByText('Popular & Accessible', { exact: true }).click()
  await expect(play).toHaveAttribute('aria-expanded', 'true')
  await play.focus()
  await page
    .locator('.topnav__dropdown')
    .getByRole('button', { name: /^Pinpoint/ })
    .click()
  await expect(page).toHaveURL(/#\/setup\/pinpoint$/)
})

test('the keyboard scrolls a wide side panel clear of the credits', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 550 })
  await openGame(page, '/#/passport')
  const panel = page.locator('.side-panel--wide [role=region]')
  await panel.focus()
  await page.keyboard.press('ArrowDown')
  await expect.poll(() => panel.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  const panelBox = await page.locator('.side-panel').boundingBox()
  const creditBox = await page.locator('.credit').boundingBox()
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(creditBox!.y)
})

test('OAuth success and failure survive cleanup of the sign-in query parameter', async ({
  page,
}) => {
  await openGame(page, '/#/settings?signin=ok&keep=1')
  await expect(
    page.getByRole('status', { name: '' }).getByText('Signed in.', { exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/#\/settings\?keep=1$/)

  await page.goto('/#/settings?signin=failed')
  await page.reload()
  await expect(page.getByText('That sign-in did not work. Please try again.')).toBeVisible()
  await expect(page).toHaveURL(/#\/settings$/)
})

test('special room links name the action before connecting', async ({ page }) => {
  await openGame(page, '/#/room/NEW')
  await expect(page.getByRole('heading', { name: 'Create a room' })).toBeVisible()
  await page.goto('/#/room/QUICK')
  await expect(page.getByRole('heading', { name: 'Quick Duel' })).toBeVisible()
})

test('daily navigation refreshes the completed badge at midnight', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'One desktop time-zone check covers the rollover.')
  await page.clock.install({ time: new Date(2026, 11, 2, 23, 59, 0) })
  await page.addInitScript(() => {
    localStorage.setItem(
      'world-game:profile:v2',
      JSON.stringify({
        version: 2,
        daily: { '2026-12-02': { mystery: { score: 450, guesses: 1, solved: true } } },
      }),
    )
  })
  await openGame(page)
  await page.getByRole('button', { name: 'Daily', exact: true }).click()
  const mystery = page.locator('.topnav__dropdown').getByRole('button', { name: /Daily Mystery/ })
  await expect(mystery).toContainText('Completed today')
  await page.clock.fastForward(60_000)
  await expect(mystery).toContainText('Find today’s hidden country')
})

test('the skip link focuses main content and preserves the current route', async ({ page }) => {
  await openGame(page, '/#/settings')
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await expect(skip).toBeFocused()
  await skip.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).toHaveURL(/#[/]settings$/)
})

test('a room lost during a restart offers a return to online play', async ({ page }) => {
  const code = 'ABCDE'
  const token = 'test-seat'
  const playerId = 'p1'
  const room: RoomView = {
    code,
    kind: 'private',
    phase: 'lobby',
    hostId: playerId,
    members: [{ id: playerId, name: 'Ana', color: '#ff6b6b', connected: true, ready: true }],
    battle: null,
    settings: DEFAULT_ROOM_SETTINGS,
  }
  let reconnect: ClientMessage | undefined
  let disconnect: () => void = () => {}
  await page.routeWebSocket(/[/]ws$/, (ws) => {
    ws.onMessage((raw) => {
      const message = JSON.parse(String(raw)) as ClientMessage
      if (message.t === 'create') {
        ws.send(JSON.stringify({ t: 'welcome', playerId, token, code }))
        ws.send(JSON.stringify({ t: 'room', room, serverTime: Date.now() }))
        disconnect = () => {
          ws.send(JSON.stringify({ t: 'error', code: 'restarting', message: 'Restarting…' }))
          void ws.close()
        }
      } else if (message.t === 'join') {
        reconnect = message
        ws.send(JSON.stringify({ t: 'error', code: 'no-room', message: 'Room not found.' }))
      }
    })
  })
  await openGame(page, '/#/room/NEW')
  await page.getByPlaceholder('Your name').fill('Ana')
  await page.getByRole('button', { name: 'Create a room' }).click()
  await expect(page.getByTestId('room-code')).toHaveText(code)
  disconnect()
  await expect(page.getByRole('heading', { name: 'Room ended' })).toBeVisible()
  await expect(page.getByText(/The server restarted and this room ended/)).toBeVisible()
  expect(reconnect).toMatchObject({ t: 'join', code, token })
  await page.getByRole('button', { name: 'Online play', exact: true }).click()
  await expect(page).toHaveURL(/#[/]online$/)
})
