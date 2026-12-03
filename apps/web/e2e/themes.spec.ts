// The syntax theme picker in View options (Plan 019): one theme per color mode, the code
// background follows the theme (azdiffs' own for the Pierre family), the choice re-colors
// the open diff in place, survives a reload and reaches commit diffs. A theme that fails to
// load is reported and reverted. Choosing a theme never asks Azure DevOps for anything.
import type { Locator, Page } from '@playwright/test'
import { COMMITS } from './fixtures/pull-request-overview.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const RETRY = 'src/client/retry.ts'
const STORAGE_KEY = 'azdiffs:syntax-theme'

/** `editor.background` of the themes under test (read from their modules). */
const BACKGROUND = {
  azdiffsDark: 'rgb(19, 19, 19)',
  azdiffsLight: 'rgb(255, 255, 255)',
  githubDark: 'rgb(13, 17, 23)',
  dracula: 'rgb(40, 42, 54)',
  solarizedLight: 'rgb(253, 246, 227)',
}

// Tall enough that the virtualized diff renders the small pull request without scrolling.
test.use({ viewport: { width: 1440, height: 2400 }, colorScheme: 'dark' })

/** A file's item in the diff (CodeView renders each file in its own container). */
function fileItem(page: Page, path: string): Locator {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

/** The review top bar's "View options" popover (opened if needed). */
async function viewOptions(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'View options' })
  if ((await dialog.count()) === 0) await page.getByRole('button', { name: 'View options' }).click()
  await expect(dialog).toBeVisible()
  return dialog
}

const themeSelect = (page: Page) => page.getByTestId('syntax-theme-select')

/** The selected option's label. */
const selectedTheme = (page: Page) =>
  themeSelect(page).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.label)

async function chooseTheme(page: Page, label: string): Promise<void> {
  await viewOptions(page)
  await themeSelect(page).selectOption({ label })
}

/** The code area's background, the first token's color and an added row's background. */
function colors(page: Page, path = RETRY) {
  return fileItem(page, path).evaluate((host) => {
    const root = host.shadowRoot
    const pre = root?.querySelector('pre')
    const token = root?.querySelector('[data-line] span')
    const added = root?.querySelector('[data-line-type="change-addition"]')
    const header = host.querySelector('[data-testid="file-header"]')
    const style = (element: Element | null | undefined) =>
      element ? getComputedStyle(element) : undefined
    return {
      background: style(pre)?.backgroundColor,
      token: style(token)?.color,
      added: style(added)?.backgroundColor,
      header: style(header)?.backgroundColor,
    }
  })
}

const background = async (page: Page, path = RETRY) => (await colors(page, path)).background

const storedChoice = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key)
    return raw === null ? null : (JSON.parse(raw) as unknown)
  }, STORAGE_KEY)

async function openFiles(page: Page): Promise<void> {
  await page.goto(withKey(`${PR_PATH}/files`))
  await expect(page.getByTestId('viewed-count')).toBeVisible()
  await expect(fileItem(page, RETRY).getByText('export const delayMs = 250').first()).toBeVisible()
  // Highlighting lands after the plain text.
  await expect.poll(async () => (await colors(page)).token).not.toBe('')
}

/** A reload while a lazy chunk (a grammar, a theme) is loading aborts that request. */
const ABORTED_BY_RELOAD =
  /request failed: http:\/\/127\.0\.0\.1:\d+\/assets\/.*\(net::ERR_ABORTED\)/

test('the default is Pierre Dark on azdiffs’ background; GitHub Dark brings its own', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openFiles(page)
  await viewOptions(page)
  expect(await selectedTheme(page)).toBe('Pierre Dark')
  await expect(page.getByText('For dark mode. Light mode keeps its own theme.')).toBeVisible()
  const before = await colors(page)
  expect(before.background).toBe(BACKGROUND.azdiffsDark)
  const requests = azureDevOps.requests.length

  await chooseTheme(page, 'GitHub Dark')
  await expect.poll(() => background(page)).toBe(BACKGROUND.githubDark)
  await expect.poll(async () => (await colors(page)).token).not.toBe(before.token)
  const after = await colors(page)
  // The header is azdiffs chrome, and added rows stay tinted.
  expect(after.header).toBe(before.header)
  expect(after.added).not.toBe(after.background)
  expect(await storedChoice(page)).toEqual({ dark: 'github-dark-default', light: 'pierre-light' })

  // Choosing a theme asks Azure DevOps for nothing.
  expect(azureDevOps.requests.length).toBe(requests)
  expect(problems.list).toEqual([])
})

test('choosing a theme moves nothing', async ({ page, problems }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openFiles(page)
  const scroller = page.locator('.azd-code-view')
  await scroller.hover()
  await page.mouse.wheel(0, 400)
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(100)
  // Let the virtualizer settle before measuring.
  await page.waitForTimeout(300)
  const header = page.getByTestId('file-header').first()
  const measure = async () => ({
    header: await header.boundingBox(),
    scrollTop: await scroller.evaluate((element) => element.scrollTop),
    threads: await page.getByTestId('thread').count(),
  })
  const before = await measure()

  await chooseTheme(page, 'Dracula')
  await expect.poll(() => background(page)).toBe(BACKGROUND.dracula)
  await page.waitForTimeout(300)
  expect(await measure()).toEqual(before)
  expect(problems.list).toEqual([])
})

test('the choice survives a reload and reaches commit diffs', async ({ page, problems }) => {
  problems.allow(ABORTED_BY_RELOAD)
  await openFiles(page)
  await chooseTheme(page, 'GitHub Dark')
  await expect.poll(() => background(page)).toBe(BACKGROUND.githubDark)

  await page.reload()
  await expect(fileItem(page, RETRY).getByText('export const delayMs = 250').first()).toBeVisible()
  await expect.poll(() => background(page)).toBe(BACKGROUND.githubDark)
  await viewOptions(page)
  expect(await selectedTheme(page)).toBe('GitHub Dark')

  await page.goto(withKey(`${PR_PATH}/commits/${COMMITS.newest}`))
  await expect(page.getByTestId('commit-banner')).toBeVisible()
  await expect(page.locator('diffs-container').first()).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('diffs-container')
        .first()
        .evaluate((host) => {
          const pre = host.shadowRoot?.querySelector('pre')
          return pre ? getComputedStyle(pre).backgroundColor : undefined
        }),
    )
    .toBe(BACKGROUND.githubDark)
  await viewOptions(page)
  expect(await selectedTheme(page)).toBe('GitHub Dark')
  expect(problems.list).toEqual([])
})

test('light mode has its own choice, from light themes only', async ({ page, problems }) => {
  await openFiles(page)
  await chooseTheme(page, 'GitHub Dark')
  await expect.poll(() => background(page)).toBe(BACKGROUND.githubDark)

  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => background(page)).toBe(BACKGROUND.azdiffsLight)
  await viewOptions(page)
  expect(await selectedTheme(page)).toBe('Pierre Light')
  await expect(page.getByText('For light mode. Dark mode keeps its own theme.')).toBeVisible()
  const labels = await themeSelect(page).locator('option').allTextContents()
  expect(labels).toContain('Solarized Light')
  expect(labels).not.toContain('GitHub Dark')
  expect(labels.every((label) => !/\bDark\b/.test(label))).toBe(true)

  await chooseTheme(page, 'Solarized Light')
  await expect.poll(() => background(page)).toBe(BACKGROUND.solarizedLight)
  expect(await storedChoice(page)).toEqual({
    dark: 'github-dark-default',
    light: 'solarized-light',
  })

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(() => background(page)).toBe(BACKGROUND.githubDark)
  await viewOptions(page)
  expect(await selectedTheme(page)).toBe('GitHub Dark')
  expect(problems.list).toEqual([])
})

test('a Pierre variant keeps azdiffs’ background', async ({ page, problems }) => {
  await openFiles(page)
  const before = await colors(page)
  await chooseTheme(page, 'Pierre Dark Soft')
  await expect.poll(async () => (await colors(page)).token).not.toBe(before.token)
  expect(await background(page)).toBe(BACKGROUND.azdiffsDark)
  expect(problems.list).toEqual([])
})

test('a stored theme that no longer exists opens the default', async ({ page, problems }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({ dark: 'gone', light: 'pierre-light' }))
  }, STORAGE_KEY)
  await openFiles(page)
  expect(await background(page)).toBe(BACKGROUND.azdiffsDark)
  await viewOptions(page)
  expect(await selectedTheme(page)).toBe('Pierre Dark')
  expect(problems.list).toEqual([])
})

test('a theme that fails to load is reported and the previous one stays', async ({
  page,
  problems,
}) => {
  const NORD_CHUNK = /\/assets\/nord-[\w-]+\.js$/
  problems.allow(/nord-[\w-]+\.js/)
  await page.route(NORD_CHUNK, (route) => route.abort())
  await openFiles(page)
  await chooseTheme(page, 'Dracula')
  await expect.poll(() => background(page)).toBe(BACKGROUND.dracula)
  // Dracula's keyword color on the first token (`export`): highlighting has settled.
  await expect.poll(async () => (await colors(page)).token).toBe('rgb(255, 121, 198)')
  const before = await colors(page)

  await chooseTheme(page, 'Nord')
  await expect(page.getByTestId('syntax-theme-problem')).toHaveText('Could not load Nord.')
  await expect.poll(() => selectedTheme(page)).toBe('Dracula')
  expect(await colors(page)).toEqual(before)
  expect(await storedChoice(page)).toEqual({ dark: 'dracula', light: 'pierre-light' })

  // Choosing again clears the message.
  await chooseTheme(page, 'GitHub Dark')
  await expect.poll(() => background(page)).toBe(BACKGROUND.githubDark)
  await expect(page.getByTestId('syntax-theme-problem')).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('the Overview has no theme picker', async ({ page, problems }) => {
  await page.goto(withKey(PR_PATH))
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View options' })).toHaveCount(0)
  await expect(page.getByTestId('syntax-theme-select')).toHaveCount(0)
  expect(problems.list).toEqual([])
})
