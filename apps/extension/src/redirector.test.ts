import { describe, expect, test } from 'bun:test'
import type { ServerStatus } from './health.ts'
import { createRedirector } from './redirector.ts'
import { DEFAULT_SETTINGS, type Settings } from './settings.ts'
import { memoryStorage } from './testing/memory-storage.ts'

const PR = 'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234'
const APP = 'http://127.0.0.1:4747/contoso/Payments/_git/payments-api/pullrequest/1234'
const IGNORED = { kind: 'ignored' } as const

function setup(options: { settings?: Settings; status?: ServerStatus; access?: boolean } = {}) {
  const opened: [number, string][] = []
  const checked: string[] = []
  const session = memoryStorage()
  const redirector = createRedirector({
    loadSettings: async () => options.settings ?? DEFAULT_SETTINGS,
    checkServer: async (origin) => {
      checked.push(origin)
      return options.status ?? { running: true, version: '0.1.0' }
    },
    openInTab: async (tabId, url) => {
      opened.push([tabId, url])
    },
    hasAccess: async () => options.access ?? true,
    session,
  })
  return { redirector, opened, checked, session }
}

const nav = (url: string, tabId = 1, frameId = 0) => ({ url, tabId, frameId })
const redirected = (url: string) => ({ kind: 'redirected', url }) as const

describe('createRedirector', () => {
  test('sends a pull request link to the running server', async () => {
    const { redirector, opened } = setup()
    expect(await redirector.handleNavigation(nav(PR))).toEqual(redirected(APP))
    expect(opened).toEqual([[1, APP]])
  })

  test('keeps the tab Azure DevOps named', async () => {
    const { redirector } = setup()
    expect(await redirector.handleNavigation(nav(`${PR}?_a=files`))).toEqual(
      redirected(`${APP}/files`),
    )
  })

  test('uses the address the user set', async () => {
    const { redirector, checked } = setup({
      settings: { ...DEFAULT_SETTINGS, serverUrl: 'http://localhost:5000' },
    })
    expect(await redirector.handleNavigation(nav(PR))).toEqual(
      redirected('http://localhost:5000/contoso/Payments/_git/payments-api/pullrequest/1234'),
    )
    expect(checked).toEqual(['http://localhost:5000'])
  })

  test('reports a stopped server and leaves the link in Azure DevOps', async () => {
    const { redirector, opened } = setup({ status: { running: false } })
    expect(await redirector.handleNavigation(nav(PR))).toEqual({
      kind: 'stopped',
      settings: DEFAULT_SETTINGS,
    })
    expect(opened).toEqual([])
  })

  test('reports missing access without probing the server', async () => {
    const { redirector, checked } = setup({ access: false })
    expect(await redirector.handleNavigation(nav(PR))).toEqual({ kind: 'blocked' })
    expect(checked).toEqual([])
  })

  test('does nothing while turned off, without probing the server', async () => {
    const { redirector, checked } = setup({
      settings: { ...DEFAULT_SETTINGS, enabled: false },
    })
    expect(await redirector.handleNavigation(nav(PR))).toEqual({ kind: 'disabled' })
    expect(checked).toEqual([])
  })

  test('ignores frames and pages that are not pull requests', async () => {
    const { redirector, checked } = setup()
    expect(await redirector.handleNavigation(nav(PR, 1, 3))).toEqual(IGNORED)
    expect(await redirector.handleNavigation(nav(PR, -1))).toEqual(IGNORED)
    expect(
      await redirector.handleNavigation(nav('https://dev.azure.com/contoso/Payments/_boards')),
    ).toEqual(IGNORED)
    expect(checked).toEqual([])
  })

  test('a marked link keeps its tab on that pull request in Azure DevOps', async () => {
    const { redirector, opened } = setup()
    expect(await redirector.handleNavigation(nav(`${PR}?azdiffs=stay`, 7))).toEqual(IGNORED)
    // Azure DevOps rewrites the URL as the user changes tabs, dropping the marker.
    expect(await redirector.handleNavigation(nav(`${PR}?_a=files`, 7))).toEqual(IGNORED)
    expect(opened).toEqual([])

    // Another pull request in that tab, or the same one in another tab, goes to azdiffs.
    const other = PR.replace('1234', '99')
    expect((await redirector.handleNavigation(nav(other, 7))).kind).toBe('redirected')
    expect(await redirector.handleNavigation(nav(PR, 8))).toEqual(redirected(APP))
  })

  test('forgets a closed tab', async () => {
    const { redirector, session } = setup()
    await redirector.handleNavigation(nav(`${PR}?azdiffs=stay`, 7))
    await redirector.forgetTab(7)
    expect(session.data).toEqual({})
    expect(await redirector.handleNavigation(nav(PR, 7))).toEqual(redirected(APP))
  })
})
