import type { Page } from '@playwright/test'
import {
  BASE_COMMIT,
  LARGE_FILE_COUNT,
  largePath0,
  THREAD_TEXT,
} from './fixtures/pull-request-files.ts'
import { startAzdiffs } from './support/azdiffs.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const LARGE_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/1500`

/** The small pull request's files in tree order, with their change markers. */
const SMALL_FILES = [
  ['assets/logo.png', 'added'],
  ['src/client/backoff.ts', 'added'],
  ['src/client/http.ts', 'renamed'],
  ['src/client/retry.ts', 'modified'],
  ['src/legacy/old-client.js', 'deleted'],
  ['bun.lock', 'modified'],
] as const

// Tall enough that the virtualized diff renders the small pull request without scrolling.
test.use({ viewport: { width: 1440, height: 2400 } })

/** A file's item in the diff (CodeView renders each file in its own container). */
function fileItem(page: Page, path: string) {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

const treeFiles = (page: Page) => page.locator('file-tree-container [data-item-type="file"]')

/** A file's tree row decoration when it carries the "Viewed" check. */
const viewedMark = (page: Page, path: string) =>
  page.locator(
    `file-tree-container [data-item-path="${path}"] [data-item-section="decoration"] [title^="Viewed"]`,
  )

/** The review top bar's "View options" popover (opened if needed). */
async function viewOptions(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'View options' })
  if ((await dialog.count()) === 0) await page.getByRole('button', { name: 'View options' }).click()
  await expect(dialog).toBeVisible()
  return dialog
}

/** A reload while a lazy chunk (a grammar, a theme) is loading aborts that request. */
const ABORTED_BY_RELOAD =
  /request failed: http:\/\/127\.0\.0\.1:\d+\/assets\/.*\(net::ERR_ABORTED\)/

async function openSmall(page: Page, path = `${PR_PATH}/files`): Promise<void> {
  await page.goto(withKey(path))
  await expect(page.getByTestId('viewed-count')).toContainText('/ 6')
  await expect(
    fileItem(page, 'src/client/retry.ts').getByText('export const delayMs = 250').first(),
  ).toBeVisible()
}

test('the Files tab: tree and diff in the same order', async ({ page, problems, azureDevOps }) => {
  await openSmall(page)
  expect(new URL(page.url()).pathname).toBe(`${PR_PATH}/files`)
  // Review mode: the sidebar shows the files, with a way back to the Overview.
  await expect(page.getByRole('radio', { name: 'Files 6' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('back-to-overview')).toHaveAttribute('href', PR_PATH)

  // The tree: six files (the folder entry Azure DevOps sends is not one), with markers.
  await expect(treeFiles(page)).toHaveCount(6)
  const rows = await treeFiles(page).evaluateAll((elements) =>
    elements.map((element) => [
      element.getAttribute('data-item-path'),
      element.getAttribute('data-item-git-status'),
    ]),
  )
  expect(rows).toEqual(SMALL_FILES.map(([path, change]) => [path, change]))

  // The diff lists the same files in the same order, each with a named change marker.
  await expect(page.locator('[data-testid="change-marker"]')).toHaveCount(6)
  const markers = await page
    .locator('[data-testid="change-marker"]')
    .evaluateAll((elements) =>
      elements.map((element) => [
        element.getAttribute('data-path'),
        element.getAttribute('data-change'),
      ]),
    )
  expect(markers).toEqual(SMALL_FILES.map(([path, change]) => [path, change]))

  await expect(
    page.locator('[data-testid="change-marker"][data-path="src/client/http.ts"]'),
  ).toHaveAttribute('title', 'Renamed')
  // A renamed file shows its name, folder and old path; a deleted file its old contents.
  const httpHeader = page.locator('[data-testid="file-header"][data-path="src/client/http.ts"]')
  await expect(httpHeader.getByText('http.ts', { exact: true })).toBeVisible()
  await expect(httpHeader.getByText('src/client', { exact: true })).toBeVisible()
  await expect(httpHeader.getByText('src/http-client.ts', { exact: true })).toBeVisible()
  await expect(
    fileItem(page, 'src/legacy/old-client.js').getByText('module.exports = function retry(task) {'),
  ).toBeVisible()

  // Binary: a note instead of a diff. Lockfile: collapsed with a "Generated file" note.
  await expect(
    fileItem(page, 'assets/logo.png').getByText('Binary file: no diff to show.'),
  ).toBeVisible()
  const lock = fileItem(page, 'bun.lock')
  await expect(lock.getByText('Generated file')).toBeVisible()
  await expect(lock.getByRole('button', { name: 'Expand bun.lock' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await expect(lock.getByText('lockfileVersion: 2')).toHaveCount(0)
  await lock.getByRole('button', { name: 'Expand bun.lock' }).click()
  await expect(lock.getByText('lockfileVersion: 2')).toBeVisible()

  // retry.ts has no old blob id: its old side was read at the merge base by path.
  expect(azureDevOps.requests).toContain(
    `GET https://dev.azure.com/${FIXTURE.organization}/Fixture%20Project/_apis/git/repositories/00000000-0000-4000-8000-0000000000c1/items?path=%2Fsrc%2Fclient%2Fretry.ts&versionDescriptor.version=${BASE_COMMIT}&versionDescriptor.versionType=commit&$format=octetStream&download=false&api-version=7.1`,
  )
  // Threads are read with positions tracked to the latest iteration.
  expect(
    azureDevOps.requests.some((url) => url.includes('/pullRequests/1234/threads?$iteration=2&')),
  ).toBe(true)
  expect(problems.list).toEqual([])
})

test('the short form without a project shows the Files tab too', async ({ page, problems }) => {
  await openSmall(
    page,
    `/${FIXTURE.organization}/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}/files`,
  )
  expect(new URL(page.url()).pathname).toBe(
    `/${FIXTURE.organization}/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}/files`,
  )
  await expect(treeFiles(page)).toHaveCount(6)
  expect(problems.list).toEqual([])
})

test('existing comments appear under their line and side; others stay out', async ({
  page,
  problems,
}) => {
  await openSmall(page)
  const retry = fileItem(page, 'src/client/retry.ts')

  // A line thread on the new version, with its replies, under line 30.
  const line30 = retry.locator('[slot="annotation-additions-30"]')
  await expect(line30.getByText(THREAD_TEXT.line)).toBeVisible()
  await expect(line30.getByText(THREAD_TEXT.reply)).toBeVisible()
  // A multi-line thread sits under its last line; a left-only one on the old side.
  await expect(
    retry.locator('[slot="annotation-additions-32"]').getByText(THREAD_TEXT.multiLine),
  ).toBeVisible()
  await expect(
    retry.locator('[slot="annotation-deletions-31"]').getByText(THREAD_TEXT.leftSide),
  ).toBeVisible()
  // A thread on a line outside the shown hunks is listed at the top of the file.
  const top = retry.locator('[slot="annotation-additions-0"]')
  await expect(top.getByText('Comment on line 1, outside the lines shown')).toBeVisible()
  await expect(top.getByText(THREAD_TEXT.offDiff)).toBeVisible()
  // A file-level thread above the first hunk.
  await expect(
    fileItem(page, 'src/client/http.ts')
      .locator('[slot="annotation-additions-0"]')
      .getByText(THREAD_TEXT.fileLevel),
  ).toBeVisible()

  // A resolved thread starts collapsed to one line.
  const resolved = page.locator('[data-thread-id="105"]')
  await expect(resolved.getByRole('button', { expanded: false })).toBeVisible()
  await expect(resolved.getByTestId('thread-status')).toHaveText('✓Resolved')
  await resolved.getByRole('button', { expanded: false }).click()
  await expect(resolved.getByRole('button', { expanded: true })).toBeVisible()

  // System, pull-request-level and deleted threads are not in the diff.
  for (const text of [THREAD_TEXT.system, THREAD_TEXT.pullRequest, THREAD_TEXT.deleted]) {
    await expect(page.getByText(text)).toHaveCount(0)
  }

  // Markdown: raw HTML is literal text, never markup; links open safely in a new tab.
  const markup = page.locator('[data-thread-id="101"]')
  await expect(
    markup.getByText('<script>window.__azdInjected = true</script>', { exact: false }),
  ).toBeVisible()
  await expect(markup.locator('strong', { hasText: 'bold' })).toBeVisible()
  const link = markup.getByRole('link', { name: 'docs' })
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noreferrer noopener')
  expect(await page.evaluate(() => 'azdInjected' in window || '__azdInjected' in window)).toBe(
    false,
  )
  expect(await page.locator('script', { hasText: '__azdInjected' }).count()).toBe(0)

  // The comments filter (View options) hides resolved threads, or all of them.
  const options = await viewOptions(page)
  await options.getByRole('radio', { name: 'Active', exact: true }).click()
  await expect(page.locator('[data-thread-id="105"]')).toHaveCount(0)
  await expect(page.locator('[data-thread-id="101"]')).toBeVisible()
  await options.getByRole('radio', { name: 'Hidden', exact: true }).click()
  await expect(page.locator('[data-thread-id]')).toHaveCount(0)
  await options.getByRole('radio', { name: 'All', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'View options' })).toHaveCount(0)

  // No composer or reply box is open until the reviewer asks for one.
  await expect(page.getByRole('textbox', { name: /comment|reply/i })).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('layout, wrapping and the tree width persist across a reload', async ({ page, problems }) => {
  problems.allow(ABORTED_BY_RELOAD)
  await openSmall(page)
  const retry = fileItem(page, 'src/client/retry.ts')
  await expect(retry.locator('pre[data-diff-type]')).toHaveAttribute('data-diff-type', 'split')
  const options = await viewOptions(page)
  await options.getByRole('radio', { name: 'Unified', exact: true }).click()
  await expect(retry.locator('pre[data-diff-type]')).toHaveAttribute('data-diff-type', 'single')
  await options.getByRole('radio', { name: 'Wrap', exact: true }).click()
  await expect(retry.locator('[data-overflow="wrap"]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  const separator = page.getByRole('separator', { name: 'Resize file tree' })
  await separator.focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect(separator).toHaveAttribute('aria-valuenow', '344')

  await page.reload()
  await expect(
    fileItem(page, 'src/client/retry.ts').locator('pre[data-diff-type]'),
  ).toHaveAttribute('data-diff-type', 'single')
  const reopened = await viewOptions(page)
  await expect(reopened.getByRole('radio', { name: 'Unified', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(reopened.getByRole('radio', { name: 'Wrap', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.keyboard.press('Escape')
  await expect(page.getByRole('separator', { name: 'Resize file tree' })).toHaveAttribute(
    'aria-valuenow',
    '344',
  )
  const width = await page
    .locator('#azd-file-panel')
    .evaluate((element) => element.getBoundingClientRect().width)
  expect(width).toBe(344)
  expect(problems.list).toEqual([])
})

test('viewed marks: counter, collapse, reload, and un-viewed after a new push', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(ABORTED_BY_RELOAD)
  await openSmall(page)
  const counter = page.getByTestId('viewed-count')
  await expect(counter).toContainText('0 / 6')
  const retry = fileItem(page, 'src/client/retry.ts')
  await retry.getByRole('checkbox', { name: 'Viewed src/client/retry.ts' }).check()
  await expect(counter).toContainText('1 / 6')
  await expect(retry.getByRole('button', { name: 'Expand src/client/retry.ts' })).toBeVisible()
  await expect(retry.getByText('export const delayMs = 250')).toHaveCount(0)
  // The tree marks it with a check titled "Viewed" next to its line counts.
  await expect(viewedMark(page, 'src/client/retry.ts')).toHaveText(/✓$/)

  // Picking it in the tree opens it again; it stays viewed.
  await page.locator('file-tree-container [data-item-path="src/client/retry.ts"]').click()
  await expect(retry.getByRole('button', { name: 'Collapse src/client/retry.ts' })).toBeVisible()
  await expect(retry.getByText('export const delayMs = 250').first()).toBeVisible()
  await expect(retry.getByRole('checkbox', { name: 'Viewed src/client/retry.ts' })).toBeChecked()
  await expect(counter).toContainText('1 / 6')

  await page.reload()
  await expect(page.getByTestId('viewed-count')).toContainText('1 / 6')
  await expect(
    fileItem(page, 'src/client/retry.ts').getByRole('checkbox', {
      name: 'Viewed src/client/retry.ts',
    }),
  ).toBeChecked()

  // A third push changes retry.ts: its mark no longer applies.
  azureDevOps.scenario.files.iterations = 3
  await page.reload()
  await expect(page.getByTestId('viewed-count')).toContainText('0 / 6')
  await expect(
    fileItem(page, 'src/client/retry.ts').getByRole('checkbox', {
      name: 'Viewed src/client/retry.ts',
    }),
  ).not.toBeChecked()
  await expect(
    fileItem(page, 'src/client/retry.ts').getByText('export const jitter = true').first(),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})

test('toggling Viewed keeps every tree row one fixed-height line; the row shows the mark', async ({
  page,
  problems,
}) => {
  // Regression: a check mark injected with CSS wrapped onto a second line inside the
  // virtualized tree, so rows grew, overlapped and names were struck through.
  await openSmall(page)
  const rowBoxes = () =>
    page.locator('file-tree-container [data-item-path]').evaluateAll((rows) =>
      rows.map((row) => {
        const box = row.getBoundingClientRect()
        const content = row.querySelector('[data-item-section="content"]')
        const inner = content?.getBoundingClientRect() ?? box
        return {
          path: row.getAttribute('data-item-path') ?? '',
          top: box.top,
          bottom: box.bottom,
          height: box.height,
          contentTop: inner.top,
          contentBottom: inner.bottom,
        }
      }),
    )
  const expectIntact = async () => {
    const rows = await rowBoxes()
    expect(rows.map((row) => row.path).sort()).toEqual(
      [
        'assets/',
        'assets/logo.png',
        'bun.lock',
        'src/',
        'src/client/',
        'src/client/backoff.ts',
        'src/client/http.ts',
        'src/client/retry.ts',
        'src/legacy/',
        'src/legacy/old-client.js',
      ].sort(),
    )
    // One height for every row, and no two rows overlap.
    expect([...new Set(rows.map((row) => Math.round(row.height)))]).toEqual([28])
    const sorted = [...rows].sort((a, b) => a.top - b.top)
    for (let index = 1; index < sorted.length; index++) {
      const previous = sorted[index - 1]
      const row = sorted[index]
      if (previous === undefined || row === undefined) continue
      expect(row.top).toBeGreaterThanOrEqual(previous.bottom - 0.5)
    }
    // Each row's text stays inside its own row (a single line).
    for (const row of rows) {
      expect(row.contentTop).toBeGreaterThanOrEqual(row.top - 0.5)
      expect(row.contentBottom).toBeLessThanOrEqual(row.bottom + 0.5)
    }
  }
  const files = ['src/client/retry.ts', 'src/client/backoff.ts', 'bun.lock']
  const checkbox = (path: string) =>
    page
      .locator(`[data-testid="file-header"][data-path="${path}"]`)
      .getByRole('checkbox', { name: `Viewed ${path}` })

  await expectIntact()
  for (let round = 0; round < 3; round++) {
    for (const path of files) await checkbox(path).check()
    await expect(page.getByTestId('viewed-count')).toContainText('3 / 6')
    for (const path of files) await expect(viewedMark(page, path)).toHaveText(/✓$/)
    await expect(viewedMark(page, 'src/client/http.ts')).toHaveCount(0)
    await expectIntact()

    for (const path of files) await checkbox(path).uncheck()
    await expect(page.getByTestId('viewed-count')).toContainText('0 / 6')
    for (const path of files) await expect(viewedMark(page, path)).toHaveCount(0)
    await expectIntact()
  }
  // Line counts stay in the same lane, colored and titled in words.
  const retryLane = page.locator(
    'file-tree-container [data-item-path="src/client/retry.ts"] [data-item-section="decoration"] > span',
  )
  await expect(retryLane).toHaveText(/^\+3\s−3$/)
  await expect(retryLane).toHaveAttribute('title', '3 additions, 3 deletions')
  expect(problems.list).toEqual([])
})

test('"Since update 1" compares with that update and is kept in the URL', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openSmall(page)
  await (await viewOptions(page)).getByTestId('since-select').selectOption('1')
  await expect(page).toHaveURL(/[?&]since=1\b/)
  await expect(treeFiles(page)).toHaveCount(1)
  await expect(
    fileItem(page, 'src/client/retry.ts').getByText('export const backoff = 2').first(),
  ).toBeVisible()
  expect(
    azureDevOps.requests.some((url) => /\/iterations\/2\/changes\?.*\$compareTo=1/.test(url)),
  ).toBe(true)
  expect(
    azureDevOps.requests.some((url) => url.includes('/threads?$iteration=2&$baseIteration=1&')),
  ).toBe(true)

  // The address is shareable: opening it directly gives the same comparison.
  problems.allow(ABORTED_BY_RELOAD)
  await page.goto(`${PR_PATH}/files?since=1`)
  await expect(treeFiles(page)).toHaveCount(1)
  const options = await viewOptions(page)
  await expect(options.getByTestId('since-select')).toHaveValue('1')
  await options.getByTestId('since-select').selectOption({ label: 'All changes' })
  await expect(treeFiles(page)).toHaveCount(6)
  expect(new URL(page.url()).search).toBe('')
  expect(problems.list).toEqual([])
})

test('keyboard: j, k, v and s work; typing in the filter does not navigate', async ({
  page,
  problems,
}) => {
  await openSmall(page)
  const selected = () =>
    page.locator('file-tree-container [data-item-selected="true"]').getAttribute('data-item-path')
  await expect.poll(selected).toBe('assets/logo.png')
  await page.keyboard.press('j')
  await expect.poll(selected).toBe('src/client/backoff.ts')
  await page.keyboard.press('j')
  await expect.poll(selected).toBe('src/client/http.ts')
  await page.keyboard.press('k')
  await expect.poll(selected).toBe('src/client/backoff.ts')

  await page.keyboard.press('v')
  await expect(page.getByTestId('viewed-count')).toContainText('1 / 6')
  await expect(
    fileItem(page, 'src/client/backoff.ts').getByRole('checkbox', {
      name: 'Viewed src/client/backoff.ts',
    }),
  ).toBeChecked()
  // Marking viewed collapses it in place and makes the next file current.
  await expect.poll(selected).toBe('src/client/http.ts')

  await page.keyboard.press('s')
  await expect(
    fileItem(page, 'src/client/retry.ts').locator('pre[data-diff-type]'),
  ).toHaveAttribute('data-diff-type', 'single')

  // `t` focuses the filter; letters typed there filter instead of navigating.
  await page.keyboard.press('t')
  await expect(page.getByLabel('Filter files')).toBeFocused()
  await page.keyboard.type('j')
  await expect(page.getByLabel('Filter files')).toHaveValue('j')
  await page.getByLabel('Filter files').fill('')
  await expect.poll(selected).toBe('src/client/http.ts')
  await page.getByLabel('Filter files').fill('retry')
  await expect(treeFiles(page)).toHaveCount(1)
  await page.getByLabel('Filter files').press('Escape')
  await expect(treeFiles(page)).toHaveCount(6)

  // `?` lists the shortcuts.
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('a failed file shows Retry for that file only, and Retry recovers', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 500: https:\/\/dev\.azure\.com\/.*\/blobs\/blob-backoff/)
  problems.allow(/status of 500/)
  azureDevOps.scenario.failBlobsOnce.add('blob-backoff')
  await page.goto(withKey(`${PR_PATH}/files`))
  const backoff = fileItem(page, 'src/client/backoff.ts')
  await expect(backoff.getByText(/Could not load this file/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(1)
  await expect(
    fileItem(page, 'src/client/retry.ts').getByText('export const delayMs = 250').first(),
  ).toBeVisible()
  await backoff.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(backoff.getByText('return 2 ** attempt * 100')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test.describe('a 150-file pull request', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('first file within 2 s, at most 6 content requests at once, the last file reachable', async ({
    page,
    problems,
    azureDevOps,
  }) => {
    azureDevOps.scenario.contentDelayMs = 40
    // Signed in once (the key, the token and the user) so the clock measures the diff only.
    await page.goto(withKey('/'))
    await expect(page.getByTestId('session-indicator')).toContainText(FIXTURE.userName)

    const started = Date.now()
    await page.goto(`${LARGE_PATH}/files`)
    await expect(
      page.getByText("export const marker0 = 'file 0 changed here'").first(),
    ).toBeVisible()
    expect(Date.now() - started).toBeLessThan(2000)
    await expect(treeFiles(page).first()).toBeVisible()
    await expect(page.getByTestId('viewed-count')).toContainText(`0 / ${LARGE_FILE_COUNT}`)

    // Every file loads in the end, never more than six requests at a time.
    const stats = page.getByTestId('diff-totals')
    await expect(stats).toHaveAttribute('data-partial', 'false', { timeout: 20_000 })
    await expect(stats.getByRole('definition').first()).toHaveText(String(LARGE_FILE_COUNT))
    expect(azureDevOps.content.total).toBe(LARGE_FILE_COUNT * 2)
    expect(azureDevOps.content.maxInFlight).toBeGreaterThan(1)
    expect(azureDevOps.content.maxInFlight).toBeLessThanOrEqual(6)

    // The page stays responsive: a long task check while scrolling to the last file.
    const last = largePath0(LARGE_FILE_COUNT - 1)
    await page.getByLabel('Filter files').fill('file-149')
    await page.locator(`file-tree-container [data-item-path="${last}"]`).click()
    await expect(
      fileItem(page, last).getByText("export const marker149 = 'file 149 changed here'").first(),
    ).toBeVisible()
    await expect
      .poll(() =>
        page
          .locator('file-tree-container [data-item-selected="true"]')
          .getAttribute('data-item-path'),
      )
      .toBe(last)

    // Scrolling the diff moves the tree's highlight.
    await page.getByLabel('Filter files').fill('')
    await page.locator('.azd-code-view').evaluate((element) => {
      element.scrollTop = 2000
    })
    await expect
      .poll(() =>
        page
          .locator('file-tree-container [data-item-selected="true"]')
          .getAttribute('data-item-path'),
      )
      .not.toBe(last)
    expect(problems.list).toEqual([])
  })
})

test.describe('viewed keeps the scroll anchored', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('ticking Viewed collapses the file in place; the next file follows it, unticking expands it', async ({
    page,
    problems,
  }) => {
    await page.goto(withKey(`${LARGE_PATH}/files`))
    await expect(
      page.getByText("export const marker0 = 'file 0 changed here'").first(),
    ).toBeVisible()
    const scroller = page.locator('.azd-code-view')
    const header = (path: string) =>
      page.locator(`[data-testid="file-header"][data-path="${path}"]`)
    const topOf = (path: string) =>
      header(path).evaluate((element) => element.getBoundingClientRect().top)
    const third = largePath0(2)
    const fourth = largePath0(3)

    // Inside the third file: its header is stuck to the top of the diff.
    await page.locator(`file-tree-container [data-item-path="${third}"]`).click()
    await expect(header(third)).toBeVisible()
    await scroller.evaluate((element) => element.scrollBy(0, 200))
    const diffTop = await scroller.evaluate((element) => element.getBoundingClientRect().top)
    await expect.poll(async () => Math.abs((await topOf(third)) - diffTop)).toBeLessThan(2)
    await expect(header(fourth)).toHaveCount(1)
    const before = await topOf(fourth)

    await header(third)
      .getByRole('checkbox', { name: `Viewed ${third}` })
      .check()
    await expect(header(third).getByRole('button', { name: `Expand ${third}` })).toBeVisible()
    // The collapsed card keeps its place at the top; the next file's header moved up to
    // where the body was (one card gap below the header), not somewhere else.
    await expect.poll(async () => Math.abs((await topOf(third)) - diffTop)).toBeLessThan(2)
    await expect
      .poll(async () => {
        const bottom = await header(third).evaluate(
          (element) => element.getBoundingClientRect().bottom,
        )
        return Math.round((await topOf(fourth)) - bottom)
      })
      .toBe(12)
    expect(await topOf(fourth)).toBeLessThan(before)
    await expect
      .poll(() =>
        page
          .locator('file-tree-container [data-item-selected="true"]')
          .getAttribute('data-item-path'),
      )
      .toBe(fourth)

    // Unticking expands it again, in place.
    await header(third)
      .getByRole('checkbox', { name: `Viewed ${third}` })
      .uncheck()
    await expect(header(third).getByRole('button', { name: `Collapse ${third}` })).toBeVisible()
    await expect.poll(async () => Math.abs((await topOf(third)) - diffTop)).toBeLessThan(2)
    expect(problems.list).toEqual([])
  })
})

test.describe('sign-in ends mid-review', () => {
  test.use({ viewport: { width: 1440, height: 700 } })
  let server: Awaited<ReturnType<typeof startAzdiffs>>

  test.beforeAll(async () => {
    server = await startAzdiffs('files-session')
  })

  test.afterAll(async () => {
    await server.stop()
  })

  test('the sign-in state appears over the diff, and Try again resumes in place', async ({
    page,
    problems,
    azureDevOps,
  }) => {
    problems.allow(/HTTP 503: http:\/\/127\.0\.0\.1:\d+\/api\/token/)
    problems.allow(/status of 503/)
    server.setAz('ok')
    await page.goto(`${server.origin}${withKey(`${PR_PATH}/files`)}`)
    await expect(
      fileItem(page, 'src/client/retry.ts').getByText('export const delayMs = 250').first(),
    ).toBeVisible()
    const scroller = page.locator('.azd-code-view')
    await scroller.hover()
    await page.mouse.wheel(0, 600)
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(100)
    const scrollTop = await scroller.evaluate((element) => element.scrollTop)

    // Azure DevOps refuses the token and the Azure CLI session has ended.
    azureDevOps.scenario.refuseOrganization = true
    server.setAz('not-logged-in')
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const overlay = page.getByTestId('session-overlay')
    await expect(overlay.getByRole('heading', { name: 'Azure CLI session ended' })).toBeVisible()
    // The diff stays where it was underneath.
    await expect(fileItem(page, 'src/client/retry.ts')).toHaveCount(1)

    azureDevOps.scenario.refuseOrganization = false
    server.setAz('ok')
    await overlay.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByTestId('session-overlay')).toHaveCount(0)
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(scrollTop)
    expect(problems.list).toEqual([])
  })
})
