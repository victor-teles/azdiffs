import { describe, expect, test } from 'bun:test'
import type { NotificationOptions } from './browser-api.ts'
import { createIndicator, NOTIFICATION_ID, WARNING_INTERVAL_MS } from './indicator.ts'
import { memoryStorage } from './testing/memory-storage.ts'

const SERVER = 'http://127.0.0.1:4747'

function setup() {
  const toolbar = { text: '', title: 'azdiffs', color: '' }
  const shown: [string, NotificationOptions][] = []
  let now = 1_000_000
  const indicator = createIndicator({
    action: {
      setBadgeText: async ({ text }) => {
        toolbar.text = text
      },
      setBadgeBackgroundColor: async ({ color }) => {
        toolbar.color = color
      },
      setTitle: async ({ title }) => {
        toolbar.title = title
      },
    },
    notifications: {
      create: async (id, options) => {
        shown.push([id, options])
        return id
      },
    },
    session: memoryStorage(),
    now: () => now,
  })
  const advance = (ms: number) => {
    now += ms
  }
  return { indicator, toolbar, shown, advance }
}

describe('createIndicator', () => {
  test('a stopped server shows the badge and one notification', async () => {
    const { indicator, toolbar, shown } = setup()
    await indicator.stopped(SERVER, { notify: true })
    expect(toolbar.text).toBe('off')
    expect(toolbar.title).toBe(`azdiffs is not running at ${SERVER}`)
    expect(shown).toHaveLength(1)
    expect(shown[0]?.[0]).toBe(NOTIFICATION_ID)
    expect(shown[0]?.[1].title).toBe('azdiffs is not running')
  })

  test('notifies again only after the interval', async () => {
    const { indicator, shown, advance } = setup()
    await indicator.stopped(SERVER, { notify: true })
    advance(WARNING_INTERVAL_MS - 1)
    await indicator.stopped(SERVER, { notify: true })
    expect(shown).toHaveLength(1)
    advance(1)
    await indicator.stopped(SERVER, { notify: true })
    expect(shown).toHaveLength(2)
  })

  test('without notify, only the badge', async () => {
    const { indicator, toolbar, shown } = setup()
    await indicator.stopped(SERVER, { notify: false })
    expect(toolbar.text).toBe('off')
    expect(shown).toEqual([])
  })

  test('clearing removes the badge, and the next stop notifies at once', async () => {
    const { indicator, toolbar, shown } = setup()
    await indicator.stopped(SERVER, { notify: true })
    await indicator.clear()
    expect(toolbar).toMatchObject({ text: '', title: 'azdiffs' })
    await indicator.stopped(SERVER, { notify: true })
    expect(shown).toHaveLength(2)
  })

  test('missing access shows its own badge without a notification', async () => {
    const { indicator, toolbar, shown } = setup()
    await indicator.blocked()
    expect(toolbar.text).toBe('!')
    expect(toolbar.title).toContain('needs access')
    expect(shown).toEqual([])
  })
})
