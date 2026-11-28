// The Playwright `test` every spec uses. Automatic for each test:
// - Azure DevOps is mocked; an unmocked request or a missing fake token fails the test.
// - After the test, browser storage, cookies and the URL must not contain the access token
//   or the fake PAT (raw or as its Basic header).
// On request (`problems`): console.error, page errors, CSP violations, failed requests
// and HTTP errors fail the test, unless a test allows a URL pattern.
import { test as base, expect } from '@playwright/test'
import { E2E_LAUNCH_KEY, FAKE_ACCESS_TOKEN, FAKE_PAT, FAKE_PAT_AUTHORIZATION } from './env.ts'
import { type AzureDevOpsMock, mockAzureDevOps } from './mock-azure-devops.ts'

export interface Problems {
  list: string[]
  /** Expected failures (for example a 503 from /api/token) matching this pattern are ignored. */
  allow(pattern: RegExp): void
}

interface Fixtures {
  azureDevOps: AzureDevOpsMock
  problems: Problems
  noTokenLeak: undefined
}

export const test = base.extend<Fixtures>({
  azureDevOps: [
    async ({ page }, use) => {
      const mock = await mockAzureDevOps(page)
      await use(mock)
      expect(mock.problems).toEqual([])
    },
    { auto: true },
  ],

  problems: async ({ page }, use) => {
    const list: string[] = []
    const allowed: RegExp[] = []
    const record = (message: string): void => {
      if (!allowed.some((pattern) => pattern.test(message))) list.push(message)
    }
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        console.error(`CSP violation: ${event.violatedDirective} blocked ${event.blockedURI}`)
      })
    })
    page.on('console', (message) => {
      if (message.type() === 'error') {
        record(`console.error: ${message.text()} (${message.location().url})`)
      }
    })
    page.on('pageerror', (error) => record(`page error: ${error.message}`))
    page.on('requestfailed', (request) => {
      record(`request failed: ${request.url()} (${request.failure()?.errorText ?? ''})`)
    })
    page.on('response', (response) => {
      if (response.status() >= 400) record(`HTTP ${response.status()}: ${response.url()}`)
    })
    await use({ list, allow: (pattern) => allowed.push(pattern) })
    expect(list).toEqual([])
  },

  noTokenLeak: [
    async ({ page, context }, use) => {
      await use(undefined)
      const secrets = [FAKE_ACCESS_TOKEN, FAKE_PAT, FAKE_PAT_AUTHORIZATION.slice('Basic '.length)]
      for (const secret of secrets) expect(page.url()).not.toContain(secret)
      expect(page.url()).not.toContain(E2E_LAUNCH_KEY)
      const cookies = JSON.stringify(await context.cookies())
      for (const secret of secrets) expect(cookies).not.toContain(secret)
      if (page.url().startsWith('http')) {
        const storage = await page
          .evaluate(() => {
            const dump = (store: Storage): string[] =>
              Array.from({ length: store.length }, (_, index) => {
                const key = store.key(index) ?? ''
                return `${key}=${store.getItem(key) ?? ''}`
              })
            return JSON.stringify([dump(localStorage), dump(sessionStorage), document.cookie])
          })
          .catch(() => '')
        for (const secret of secrets) expect(storage).not.toContain(secret)
      }
    },
    { auto: true },
  ],
})

export { expect }

/** The page path with the launch key fragment the CLI adds. */
export function withKey(path: string): string {
  return `${path}#key=${E2E_LAUNCH_KEY}`
}
