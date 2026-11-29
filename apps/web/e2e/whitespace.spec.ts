// "Hide whitespace changes" in the Files tab and in commit diffs: what is drawn as changed,
// the whitespace-only file, threads on hidden lines, the real line numbers of new comments,
// the shortcut, the pill and persistence. Toggling must not fetch contents again.
import type { Locator, Page } from '@playwright/test'
import { WHITESPACE_TEXT, whitespaceThread } from './fixtures/pull-request-files.ts'
import { COMMITS } from './fixtures/pull-request-overview.ts'
import { type AzureDevOpsMock, FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const RETRY = 'src/client/retry.ts'
const FORMAT = 'src/client/format.ts'

// Tall enough that the virtualized diff renders the small pull request without scrolling.
test.use({ viewport: { width: 1440, height: 2400 } })

/** A file's item in the diff (CodeView renders each file in its own container). */
function fileItem(page: Page, path: string): Locator {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

/** Rows of a file drawn as added lines that contain this text. */
const addedRows = (page: Page, path: string, text: string) =>
  fileItem(page, path).locator('[data-line-type="change-addition"]', { hasText: text })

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

/** The small pull request with whitespace-only changes and a thread on a reindented line. */
async function openWhitespace(page: Page, azureDevOps: AzureDevOpsMock): Promise<void> {
  azureDevOps.scenario.files.whitespace = true
  azureDevOps.state.threads.push(whitespaceThread())
  await page.goto(withKey(`${PR_PATH}/files`))
  await expect(page.getByTestId('viewed-count')).toContainText('/ 7')
  await expect(addedRows(page, RETRY, 'export const delayMs = 250').first()).toBeVisible()
}

const contentRequests = (mock: AzureDevOpsMock) =>
  mock.requests.filter((request) => /\/(blobs|items)[/?]/.test(request)).length

/** Hovers a line and presses the gutter `+` (as in review.spec.ts). */
async function commentOnLine(page: Page, path: string, line: number): Promise<void> {
  const number = fileItem(page, path).locator(`[data-additions] [data-column-number="${line}"]`)
  await number.hover()
  await page.waitForTimeout(150)
  const box = await number.boundingBox()
  if (box !== null) {
    await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2)
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2)
  }
  await fileItem(page, path).getByRole('button', { name: 'Comment on this line' }).click()
}

test('hide: only real changes are drawn and counted; no content is fetched again', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openWhitespace(page, azureDevOps)
  const retry = fileItem(page, RETRY)
  // Show (the default): the reindented line is a change, and there is no pill.
  await expect(addedRows(page, RETRY, 'export const setting10 = 10')).toHaveCount(1)
  await expect(retry.getByText('5 added, 5 removed lines')).toBeVisible()
  await expect(page.getByTestId('whitespace-hidden')).toHaveCount(0)
  // The thread on line 10 sits under its line.
  await expect(
    retry.locator('[slot="annotation-additions-10"]').getByText(WHITESPACE_TEXT.hiddenLine),
  ).toBeVisible()
  await expect(fileItem(page, FORMAT).getByTestId('whitespace-only')).toHaveCount(0)
  await expect(addedRows(page, FORMAT, 'return value.toFixed(2)')).toHaveCount(1)
  const before = contentRequests(azureDevOps)

  const options = await viewOptions(page)
  await options.getByRole('radio', { name: 'Hide', exact: true }).click()
  await expect(options.getByRole('radio', { name: 'Hide', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.keyboard.press('Escape')

  await expect(page.getByTestId('whitespace-hidden')).toHaveText('Whitespace hidden')
  await expect(addedRows(page, RETRY, 'export const setting10 = 10')).toHaveCount(0)
  await expect(addedRows(page, RETRY, 'export const setting50 = 50')).toHaveCount(0)
  await expect(addedRows(page, RETRY, 'export const delayMs = 250').first()).toBeVisible()
  await expect(retry.getByText('3 added, 3 removed lines')).toBeVisible()

  // The thread on the hidden line is listed at the top of the file.
  const top = retry.locator('[slot="annotation-additions-0"]')
  await expect(top.getByText('Comment on line 10, outside the lines shown')).toBeVisible()
  await expect(top.getByText(WHITESPACE_TEXT.hiddenLine)).toBeVisible()

  // The whitespace-only file keeps its tree row and card, with a way to see its changes.
  await expect(page.locator(`file-tree-container [data-item-path="${FORMAT}"]`)).toHaveCount(1)
  const format = fileItem(page, FORMAT)
  const notice = format.getByTestId('whitespace-only')
  await expect(notice).toContainText('Only whitespace changed in this file.')
  await expect(format.locator('[data-line-type^="change-"]')).toHaveCount(0)
  await notice.getByRole('button', { name: 'Show changes' }).click()
  await expect(addedRows(page, FORMAT, 'return value.toFixed(2)')).toHaveCount(1)
  await expect(format.getByTestId('whitespace-only')).toHaveCount(0)
  // Only that file: retry.ts still hides its whitespace changes.
  await expect(addedRows(page, RETRY, 'export const setting10 = 10')).toHaveCount(0)

  // Pressing the pill shows every change again.
  await page.getByTestId('whitespace-hidden').click()
  await expect(page.getByTestId('whitespace-hidden')).toHaveCount(0)
  await expect(addedRows(page, RETRY, 'export const setting10 = 10')).toHaveCount(1)
  await expect(retry.getByText('5 added, 5 removed lines')).toBeVisible()

  expect(contentRequests(azureDevOps)).toBe(before)
  expect(problems.list).toEqual([])
})

test('a comment written with whitespace hidden carries the real line number', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openWhitespace(page, azureDevOps)
  const send = async (text: string) => {
    await commentOnLine(page, RETRY, 31)
    const composer = page.getByRole('textbox', { name: 'Comment on line 31' })
    await expect(composer).toBeFocused()
    await composer.fill(text)
    await composer.press('Control+Enter')
    await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  }
  await send('With whitespace shown')
  await page.keyboard.press('i')
  await expect(page.getByTestId('whitespace-hidden')).toBeVisible()
  await expect(addedRows(page, RETRY, 'export const setting10 = 10')).toHaveCount(0)
  await send('With whitespace hidden')

  const writes = azureDevOps.writes.filter(
    (write) => write.method === 'POST' && write.path === '/threads',
  )
  expect(writes).toHaveLength(2)
  const anchors = writes.map((write) => (write.body as { threadContext: unknown }).threadContext)
  expect(anchors[1]).toEqual(anchors[0])
  expect(anchors[1]).toMatchObject({
    filePath: '/src/client/retry.ts',
    rightFileStart: { line: 31, offset: 1 },
    rightFileEnd: { line: 31, offset: 1 },
  })
  expect(problems.list).toEqual([])
})

test('i toggles outside fields; the choice survives a reload', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(ABORTED_BY_RELOAD)
  await openWhitespace(page, azureDevOps)
  await page.keyboard.press('i')
  await expect(page.getByTestId('whitespace-hidden')).toBeVisible()
  await page.keyboard.press('i')
  await expect(page.getByTestId('whitespace-hidden')).toHaveCount(0)

  // Typing `i` in the file filter filters; it does not toggle.
  const filter = page.getByRole('searchbox', { name: 'Filter files' })
  await filter.click()
  await filter.press('i')
  await expect(filter).toHaveValue('i')
  await expect(page.getByTestId('whitespace-hidden')).toHaveCount(0)
  await filter.fill('')
  await filter.blur()

  // `?` lists the key.
  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(help.getByText('Show / hide whitespace changes')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.keyboard.press('i')
  await expect(page.getByTestId('whitespace-hidden')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('whitespace-hidden')).toBeVisible()
  await expect(fileItem(page, FORMAT).getByTestId('whitespace-only')).toBeVisible()
  const options = await viewOptions(page)
  await expect(options.getByRole('radio', { name: 'Hide', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  expect(problems.list).toEqual([])
})

test('a commit diff has the same option', async ({ page, problems }) => {
  await page.goto(withKey(`${PR_PATH}/commits/${COMMITS.newest}`))
  await expect(page.getByTestId('commit-banner')).toBeVisible()
  await expect(fileItem(page, RETRY).getByText('export const backoff = 2').first()).toBeVisible()
  const options = await viewOptions(page)
  await expect(options.getByRole('radio', { name: 'Show', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.keyboard.press('Escape')
  await page.keyboard.press('i')
  await expect(page.getByTestId('whitespace-hidden')).toBeVisible()
  const reopened = await viewOptions(page)
  await expect(reopened.getByRole('radio', { name: 'Hide', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  expect(problems.list).toEqual([])
})
