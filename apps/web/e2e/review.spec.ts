// Review actions in the Files tab against the mocked Azure DevOps: new threads (line,
// range, old side, file, since an update), replies, edits, deletes, status, votes, and
// what happens when a write fails. Request bodies are asserted; no write may be sent twice.
import type { Locator, Page } from '@playwright/test'
import { THREAD_TEXT } from './fixtures/pull-request-files.ts'
import { type AzureDevOpsMock, FIXTURE, FIXTURE_USER } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const RETRY = 'src/client/retry.ts'

test.use({ viewport: { width: 1440, height: 2400 } })

function fileItem(page: Page, path: string): Locator {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

/** The line number cell of a line on one side (inside the diff's shadow DOM). */
function lineNumber(page: Page, path: string, side: 'additions' | 'deletions', line: number) {
  return fileItem(page, path).locator(`[data-${side}] [data-column-number="${line}"]`)
}

async function open(page: Page, path = `${PR_PATH}/files`): Promise<void> {
  await page.goto(withKey(path))
  await expect(page.getByTestId('viewed-count')).toContainText('/ ')
  await expect(fileItem(page, RETRY).getByText('export const delayMs = 250').first()).toBeVisible()
}

/** Hovers a line and presses the gutter `+`. */
async function commentOnLine(
  page: Page,
  path: string,
  side: 'additions' | 'deletions',
  line: number,
): Promise<void> {
  // The diff engine places the `+` on pointer moves over a line: hover, then move once more.
  const number = lineNumber(page, path, side, line)
  await number.hover()
  // While the diff scrolls it ignores the pointer; let it settle after hover() scrolled.
  await page.waitForTimeout(150)
  const box = await number.boundingBox()
  if (box !== null) {
    await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2)
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2)
  }
  const button = fileItem(page, path).getByRole('button', { name: 'Comment on this line' })
  await button.click()
}

const threadWrites = (mock: AzureDevOpsMock) =>
  mock.writes.filter((write) => write.method === 'POST' && write.path === '/threads')

test('hover, +, type, Ctrl+Enter: one POST with the right anchor; the thread appears under the line', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  azureDevOps.scenario.writeDelayMs = 300
  await commentOnLine(page, RETRY, 'additions', 31)

  const composer = page.getByRole('textbox', { name: 'Comment on line 31' })
  await expect(composer).toBeFocused()
  await composer.fill('Why **250** ms?')
  // Preview renders the Markdown through the same renderer as comments.
  await page.getByRole('tab', { name: 'Preview' }).click()
  await expect(page.getByTestId('new-thread-composer').locator('strong')).toHaveText('250')
  await page.getByRole('tab', { name: 'Write' }).click()
  await composer.press('Control+Enter')
  // A second press while the first is in flight sends nothing.
  await page.keyboard.press('Control+Enter')

  // Optimistic first, then the server's thread.
  const line31 = fileItem(page, RETRY).locator('[slot="annotation-additions-31"]')
  await expect(line31.locator('[data-sending="true"]')).toBeVisible()
  await expect(line31.locator('[data-thread-id="201"]')).toBeVisible()
  await expect(line31.locator('[data-thread-id="201"] strong')).toHaveText('250')
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)

  expect(threadWrites(azureDevOps)).toHaveLength(1)
  expect(threadWrites(azureDevOps)[0]?.body).toEqual({
    comments: [{ parentCommentId: 0, content: 'Why **250** ms?', commentType: 1 }],
    status: 1,
    threadContext: {
      filePath: '/src/client/retry.ts',
      leftFileStart: null,
      leftFileEnd: null,
      rightFileStart: { line: 31, offset: 1 },
      rightFileEnd: { line: 31, offset: 1 },
    },
    pullRequestThreadContext: {
      changeTrackingId: 1,
      iterationContext: { firstComparingIteration: 2, secondComparingIteration: 2 },
    },
  })
  // My own new comment can be edited and deleted.
  await expect(
    line31.locator('[data-thread-id="201"]').getByRole('button', { name: 'Edit comment' }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})

test('a line-number range selection creates one thread over the range', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  await lineNumber(page, RETRY, 'additions', 30).click()
  await lineNumber(page, RETRY, 'additions', 32).click({ modifiers: ['Shift'] })
  // Finishing a multi-line selection opens the comment box for it at once (no `+` or `c`).
  const composer = page.getByRole('textbox', { name: 'Comment on lines 30–32' })
  await expect(composer).toBeFocused()
  await composer.fill('These three belong together.')
  await page.getByRole('button', { name: 'Comment', exact: true }).click()
  await expect(
    fileItem(page, RETRY)
      .locator('[slot="annotation-additions-32"]')
      .getByText('These three belong together.'),
  ).toBeVisible()
  const body = threadWrites(azureDevOps)[0]?.body as { threadContext: unknown }
  expect(body.threadContext).toEqual({
    filePath: '/src/client/retry.ts',
    leftFileStart: null,
    leftFileEnd: null,
    rightFileStart: { line: 30, offset: 1 },
    // "export const backoff = 2" is 24 characters: the range ends after its last one.
    rightFileEnd: { line: 32, offset: 25 },
  })
  expect(threadWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('dragging across line numbers opens the comment box for the range on release', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  const from = await lineNumber(page, RETRY, 'additions', 30).boundingBox()
  const to = await lineNumber(page, RETRY, 'additions', 32).boundingBox()
  if (from === null || to === null) throw new Error('line numbers not rendered')
  // Press on the left half of the number (the `+` sits on its right edge), drag, release.
  await page.mouse.move(from.x + 4, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 4, to.y + to.height / 2, { steps: 6 })
  await page.mouse.up()
  const composer = page.getByRole('textbox', { name: 'Comment on lines 30–32' })
  await expect(composer).toBeFocused()
  // Nothing is written until the comment is sent.
  expect(threadWrites(azureDevOps)).toHaveLength(0)
  expect(problems.list).toEqual([])
})

test('a single line-number click only selects; the + or `c` comments on it', async ({
  page,
  problems,
}) => {
  await open(page)
  await lineNumber(page, RETRY, 'additions', 30).click({ position: { x: 4, y: 6 } })
  await expect(page.getByRole('textbox', { name: /^Comment on line/ })).toHaveCount(0)
  await page.keyboard.press('c')
  await expect(page.getByRole('textbox', { name: 'Comment on line 30' })).toBeFocused()
  expect(problems.list).toEqual([])
})

test('the + sits past the line numbers: a click anywhere on a number selects it', async ({
  page,
  problems,
}) => {
  await open(page)
  const number = lineNumber(page, RETRY, 'additions', 30)
  // Hover so the engine places the `+` on this line, then click the number's right edge,
  // where the `+` used to cover it.
  await number.hover()
  await page.waitForTimeout(150)
  const box = await number.boundingBox()
  if (box === null) throw new Error('line number not rendered')
  await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2)
  const plus = await fileItem(page, RETRY)
    .getByRole('button', { name: 'Comment on this line' })
    .boundingBox()
  if (plus === null) throw new Error('+ not shown')
  expect(plus.x).toBeGreaterThanOrEqual(box.x + box.width - 2)
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2)
  await expect(page.getByRole('textbox', { name: /^Comment on line/ })).toHaveCount(0)
  await lineNumber(page, RETRY, 'additions', 31).click({
    modifiers: ['Shift'],
    position: { x: 4, y: 6 },
  })
  await expect(page.getByRole('textbox', { name: 'Comment on lines 30–31' })).toBeFocused()
  expect(problems.list).toEqual([])
})

test('a comment on a deleted line uses leftFile*', async ({ page, problems, azureDevOps }) => {
  await open(page)
  await commentOnLine(page, RETRY, 'deletions', 31)
  const composer = page.getByRole('textbox', { name: 'Comment on line 31 (old version)' })
  await composer.fill('Why did this go?')
  await composer.press('Control+Enter')
  await expect(
    fileItem(page, RETRY).locator('[slot="annotation-deletions-31"]').getByText('Why did this go?'),
  ).toBeVisible()
  const body = threadWrites(azureDevOps)[0]?.body as { threadContext: unknown }
  expect(body.threadContext).toEqual({
    filePath: '/src/client/retry.ts',
    leftFileStart: { line: 31, offset: 1 },
    leftFileEnd: { line: 31, offset: 1 },
    rightFileStart: null,
    rightFileEnd: null,
  })
  expect(problems.list).toEqual([])
})

test('"Since update 1": the iteration context is { 1, N }', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page, `${PR_PATH}/files?since=1`)
  await commentOnLine(page, RETRY, 'additions', 32)
  const composer = page.getByRole('textbox', { name: 'Comment on line 32' })
  await composer.fill('New in update 2.')
  await composer.press('Control+Enter')
  await expect(page.getByText('New in update 2.')).toBeVisible()
  expect(threadWrites(azureDevOps)[0]?.body).toMatchObject({
    pullRequestThreadContext: {
      changeTrackingId: 1,
      iterationContext: { firstComparingIteration: 1, secondComparingIteration: 2 },
    },
  })
  expect(problems.list).toEqual([])
})

test('file comment from the header, and an added file anchors to the new version', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  const http = fileItem(page, 'src/client/http.ts')
  await http.getByRole('button', { name: 'More actions for src/client/http.ts' }).click()
  await page.getByRole('menuitem', { name: 'Comment on file' }).click()
  const composer = page.getByRole('textbox', { name: 'Comment on this file' })
  await expect(composer).toBeFocused()
  await composer.fill('About the whole file.')
  await composer.press('Control+Enter')
  await expect(
    http.locator('[slot="annotation-additions-0"]').getByText('About the whole file.'),
  ).toBeVisible()
  expect(threadWrites(azureDevOps)[0]?.body).toMatchObject({
    threadContext: {
      filePath: '/src/client/http.ts',
      leftFileStart: null,
      leftFileEnd: null,
      rightFileStart: null,
      rightFileEnd: null,
    },
    pullRequestThreadContext: { changeTrackingId: 4 },
  })

  await commentOnLine(page, 'src/client/backoff.ts', 'additions', 1)
  await page.getByRole('textbox', { name: 'Comment on line 1' }).fill('New file.')
  await page.getByRole('textbox', { name: 'Comment on line 1' }).press('Control+Enter')
  await expect(page.getByText('New file.')).toBeVisible()
  expect(threadWrites(azureDevOps)[1]?.body).toMatchObject({
    threadContext: { rightFileStart: { line: 1, offset: 1 }, leftFileStart: null },
    pullRequestThreadContext: { changeTrackingId: 2 },
  })
  expect(problems.list).toEqual([])
})

test('reply, edit and delete my own comment, resolve and reopen', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  const thread = page.locator('[data-thread-id="101"]')
  // Nobody else's comments can be edited or deleted.
  await expect(thread.getByText(THREAD_TEXT.line)).toBeVisible()
  await expect(thread.getByRole('button', { name: 'Edit comment' })).toHaveCount(0)
  await expect(thread.getByRole('button', { name: 'Delete comment' })).toHaveCount(0)

  await thread.getByRole('button', { name: 'Reply…' }).click()
  const reply = thread.getByRole('textbox', { name: 'Reply' })
  await expect(reply).toBeFocused()
  await reply.fill('Agreed, moving it.')
  await reply.press('Control+Enter')
  await expect(thread.getByText('Agreed, moving it.')).toBeVisible()
  const replyWrite = azureDevOps.writes.at(-1)
  expect(replyWrite).toMatchObject({
    method: 'POST',
    path: '/threads/101/comments',
    body: { content: 'Agreed, moving it.', parentCommentId: 1, commentType: 1 },
  })

  // Edit: only on my reply.
  await expect(thread.getByRole('button', { name: 'Edit comment' })).toHaveCount(1)
  await thread.getByRole('button', { name: 'Edit comment' }).click()
  const editor = thread.getByRole('textbox', { name: 'Edit comment' })
  await expect(editor).toBeFocused()
  await editor.fill('Agreed, moving it to the config.')
  await thread.getByRole('button', { name: 'Save' }).click()
  await expect(thread.getByText('Agreed, moving it to the config.')).toBeVisible()
  expect(azureDevOps.writes.at(-1)).toMatchObject({
    method: 'PATCH',
    path: '/threads/101/comments/4',
    body: { content: 'Agreed, moving it to the config.' },
  })

  // Delete asks first; cancel sends nothing.
  const writesBefore = azureDevOps.writes.length
  await thread.getByRole('button', { name: 'Delete comment' }).click()
  await thread.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(azureDevOps.writes).toHaveLength(writesBefore)
  await thread.getByRole('button', { name: 'Delete comment' }).click()
  await expect(thread.getByText('Delete this comment?')).toBeVisible()
  await thread.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(thread.getByText('Agreed, moving it to the config.')).toHaveCount(0)
  expect(azureDevOps.writes.at(-1)).toMatchObject({
    method: 'DELETE',
    path: '/threads/101/comments/4',
  })

  // Resolve in one click, then reopen.
  await thread.getByRole('button', { name: 'Resolve', exact: true }).click()
  await expect(thread.getByTestId('thread-status')).toHaveText('✓Resolved')
  expect(azureDevOps.writes.at(-1)).toMatchObject({
    method: 'PATCH',
    path: '/threads/101',
    body: { status: 2 },
  })
  await thread.getByRole('button', { name: 'Reopen' }).click()
  await expect(thread.getByTestId('thread-status')).toHaveText('●Active')
  expect(azureDevOps.writes.at(-1)?.body).toEqual({ status: 1 })

  // The status control: Won't fix.
  await thread.getByLabel('Thread status').selectOption('wontFix')
  await expect(thread.getByTestId('thread-status')).toHaveText("✓Won't fix")
  expect(azureDevOps.writes.at(-1)?.body).toEqual({ status: 3 })

  // Every write went out exactly once.
  expect(azureDevOps.writes.map((write) => `${write.method} ${write.path}`)).toEqual([
    'POST /threads/101/comments',
    'PATCH /threads/101/comments/4',
    'DELETE /threads/101/comments/4',
    'PATCH /threads/101',
    'PATCH /threads/101',
    'PATCH /threads/101',
  ])
  expect(problems.list).toEqual([])
})

test('"Reply & resolve" sends the reply, then the status, once each', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  const thread = page.locator('[data-thread-id="102"]')
  await thread.getByRole('button', { name: 'Reply…' }).click()
  await thread.getByRole('textbox', { name: 'Reply' }).fill('Done.')
  await thread.getByRole('button', { name: 'Reply & resolve' }).click()
  await expect(thread.getByTestId('thread-status')).toHaveText('✓Resolved')
  await expect(thread.getByText('Done.')).toBeVisible()
  expect(azureDevOps.writes.map((write) => `${write.method} ${write.path}`)).toEqual([
    'POST /threads/102/comments',
    'PATCH /threads/102',
  ])
  expect(azureDevOps.writes[1]?.body).toEqual({ status: 2 })
  expect(problems.list).toEqual([])
})

test('a failed POST: the optimistic thread goes, the composer comes back with the text and the error', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 500: https:\/\/dev\.azure\.com\/.*\/threads/)
  problems.allow(/status of 500/)
  await open(page)
  azureDevOps.scenario.failWrites = { status: 500, times: 1 }
  azureDevOps.scenario.writeDelayMs = 200
  await commentOnLine(page, RETRY, 'additions', 31)
  const composer = page.getByRole('textbox', { name: 'Comment on line 31' })
  await composer.fill('This will fail once.')
  await composer.press('Control+Enter')
  const line31 = fileItem(page, RETRY).locator('[slot="annotation-additions-31"]')
  await expect(line31.locator('[data-sending="true"]')).toBeVisible()

  await expect(page.getByTestId('write-problem')).toContainText('Fixture failure for this write')
  await expect(line31.locator('[data-sending="true"]')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Comment on line 31' })).toHaveValue(
    'This will fail once.',
  )
  expect(threadWrites(azureDevOps)).toHaveLength(1)

  // Nothing was retried; sending again is the reviewer's choice, and it works.
  await page.waitForTimeout(500)
  expect(threadWrites(azureDevOps)).toHaveLength(1)
  await page.getByRole('button', { name: 'Comment', exact: true }).click()
  await expect(
    line31.locator('[data-thread-id="201"]').getByText('This will fail once.'),
  ).toBeVisible()
  expect(threadWrites(azureDevOps)).toHaveLength(2)
  expect(problems.list).toEqual([])
})

test('an unsent draft survives a reload; Esc asks before discarding it', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/request failed: http:\/\/127\.0\.0\.1:\d+\/assets\/.*\(net::ERR_ABORTED\)/)
  await open(page)
  await commentOnLine(page, RETRY, 'additions', 31)
  await page.getByRole('textbox', { name: 'Comment on line 31' }).fill('Half a thought')
  await page.locator('[data-thread-id="101"]').getByRole('button', { name: 'Reply…' }).click()
  await page
    .locator('[data-thread-id="101"]')
    .getByRole('textbox', { name: 'Reply' })
    .fill('Unsent reply')

  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Comment on line 31' })).toHaveValue(
    'Half a thought',
  )
  await expect(
    page.locator('[data-thread-id="101"]').getByRole('textbox', { name: 'Reply' }),
  ).toHaveValue('Unsent reply')

  // Esc with text asks first; "Keep editing" keeps it, "Discard" drops the draft.
  const composer = page.getByRole('textbox', { name: 'Comment on line 31' })
  await composer.focus()
  await composer.press('Escape')
  await expect(page.getByText('Discard this comment?')).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(composer).toBeFocused()
  await composer.press('Escape')
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('viewed-count')).toContainText('/ 6')
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  expect(azureDevOps.writes).toEqual([])
  expect(problems.list).toEqual([])
})

test('keyboard only: c opens a composer on the current file, Esc closes it and returns focus', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  // j moves to the second file (backoff.ts, added): c comments on its first changed line.
  await page.keyboard.press('j')
  await expect
    .poll(() =>
      page
        .locator('file-tree-container [data-item-selected="true"]')
        .getAttribute('data-item-path'),
    )
    .toBe('src/client/backoff.ts')
  await page.keyboard.press('c')
  const composer = page.getByRole('textbox', { name: 'Comment on line 1' })
  await expect(composer).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  await expect(composer).toHaveCount(0)
  // Focus went back to the diff (the composer was opened from it), so shortcuts work again.
  await expect(page.locator('.azd-code-view')).toBeFocused()
  await page.keyboard.press('c')
  await page.keyboard.type('Typed with the keyboard')
  await page.keyboard.press('Control+Enter')
  await expect(page.getByText('Typed with the keyboard')).toBeVisible()
  expect(threadWrites(azureDevOps)).toHaveLength(1)

  // The file header's menu ("Comment on file") is reachable by keyboard.
  const button = fileItem(page, 'src/client/http.ts').getByRole('button', {
    name: 'More actions for src/client/http.ts',
  })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Comment on file' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Comment on this file' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  expect(problems.list).toEqual([])
})

test('vote: Approve, the menu, reset, and rollback on failure', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 500: https:\/\/dev\.azure\.com\/.*\/reviewers\//)
  problems.allow(/status of 500/)
  await open(page)
  const vote = page.getByTestId('vote-control')
  await vote.getByRole('button', { name: 'Approve' }).click()
  await expect(vote.getByRole('button', { name: 'Approved' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(azureDevOps.writes.at(-1)).toEqual({
    method: 'PUT',
    path: `/reviewers/${FIXTURE_USER.id}`,
    url: expect.stringContaining(`/pullRequests/1234/reviewers/${FIXTURE_USER.id}?api-version=7.1`),
    body: { vote: 10 },
  })

  // The menu by keyboard: ArrowDown opens it on the current vote.
  const menuButton = vote.getByRole('button', { name: /Other votes/ })
  await menuButton.focus()
  await page.keyboard.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'Vote' })
  await expect(menu.getByRole('menuitemradio', { name: 'Approve', exact: true })).toBeFocused()
  await expect(menu.getByRole('menuitemradio', { name: 'Approve', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitemradio', { name: 'Wait for author' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(vote.getByTestId('vote-state')).toHaveText('Waiting for author')
  await expect(menuButton).toBeFocused()
  expect(azureDevOps.writes.at(-1)?.body).toEqual({ vote: -5 })

  // Reset feedback sends 0.
  await menuButton.click()
  await menu.getByRole('menuitem', { name: 'Reset feedback' }).click()
  await expect(vote.getByTestId('vote-state')).toHaveCount(0)
  await expect(vote.getByRole('button', { name: 'Approve' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  expect(azureDevOps.writes.at(-1)?.body).toEqual({ vote: 0 })

  // A failure rolls the header back.
  azureDevOps.scenario.failWrites = { status: 500, times: 1 }
  azureDevOps.scenario.writeDelayMs = 300
  await vote.getByRole('button', { name: 'Approve' }).click()
  await expect(vote.getByRole('button', { name: 'Approved' })).toBeVisible()
  await expect(vote.getByRole('alert')).toContainText('Fixture failure for this write')
  await expect(vote.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  expect(azureDevOps.writes.map((write) => write.body)).toEqual([
    { vote: 10 },
    { vote: -5 },
    { vote: 0 },
    { vote: 10 },
  ])
  expect(problems.list).toEqual([])
})

test('without write permission (403): an explanation, and reading still works', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 403: https:\/\/dev\.azure\.com\//)
  problems.allow(/status of 403/)
  await open(page)
  azureDevOps.scenario.failWrites = { status: 403, times: 2 }
  await commentOnLine(page, RETRY, 'additions', 31)
  await page.getByRole('textbox', { name: 'Comment on line 31' }).fill('Not allowed')
  await page.getByRole('textbox', { name: 'Comment on line 31' }).press('Control+Enter')
  await expect(page.getByTestId('write-problem')).toHaveText(
    `Your account does not have permission to do this in ${FIXTURE.repository}.`,
  )
  await expect(page.getByRole('textbox', { name: 'Comment on line 31' })).toHaveValue('Not allowed')
  await page.getByTestId('vote-control').getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByTestId('vote-control').getByRole('alert')).toHaveText(
    `Your account does not have permission to do this in ${FIXTURE.repository}.`,
  )
  // Reading is unaffected: the diff, the threads and the tree are all still there.
  await expect(page.locator('[data-thread-id="101"]').getByText(THREAD_TEXT.line)).toBeVisible()
  await expect(page.locator('file-tree-container [data-item-type="file"]')).toHaveCount(6)
  await page.keyboard.press('Escape')
  expect(azureDevOps.writes).toHaveLength(2)
  expect(problems.list).toEqual([])
})

test('a refused sign-in on a write shows the sign-in state and keeps the text', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 401: https:\/\/dev\.azure\.com\//)
  problems.allow(/status of 401/)
  await open(page)
  azureDevOps.scenario.failWrites = { status: 401, times: 1 }
  const thread = page.locator('[data-thread-id="102"]')
  await thread.getByRole('button', { name: 'Reply…' }).click()
  await thread.getByRole('textbox', { name: 'Reply' }).fill('Still here after sign-in')
  await thread.getByRole('textbox', { name: 'Reply' }).press('Control+Enter')
  const problem = thread.getByTestId('write-problem')
  await expect(
    problem.getByRole('heading', { name: `No access to ${FIXTURE.organization}` }),
  ).toBeVisible()
  await expect(thread.getByRole('textbox', { name: 'Reply' })).toHaveValue(
    'Still here after sign-in',
  )
  // "Try again" clears the problem; sending again is the reviewer's choice, and works.
  await problem.getByRole('button', { name: 'Try again' }).click()
  await expect(thread.getByTestId('write-problem')).toHaveCount(0)
  await thread.getByRole('button', { name: 'Reply', exact: true }).click()
  await expect(thread.getByText('Still here after sign-in')).toBeVisible()
  expect(azureDevOps.writes.map((write) => `${write.method} ${write.path}`)).toEqual([
    'POST /threads/102/comments',
    'POST /threads/102/comments',
  ])
  expect(problems.list).toEqual([])
})

test('the vote control is hidden on a completed pull request', async ({ page, azureDevOps }) => {
  azureDevOps.scenario.pullRequestStatus = 'completed'
  await open(page)
  // Review mode names the state next to the title (an icon with its word).
  await expect(page.locator('header').getByTitle('Completed')).toBeVisible()
  await expect(page.getByTestId('vote-control')).toHaveCount(0)
})

// Screenshots for review (dark and light): AZDIFFS_SHOTS=<dir> bun run e2e -- review.spec.ts
const SHOTS = process.env.AZDIFFS_SHOTS
test.describe('screenshots', () => {
  test.skip(SHOTS === undefined, 'set AZDIFFS_SHOTS to a directory to save screenshots')
  test.use({ viewport: { width: 1280, height: 900 } })
  for (const scheme of ['dark', 'light'] as const) {
    test(`composer, thread actions and vote menu (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto(withKey(`${PR_PATH}/files`))
      await expect(
        fileItem(page, RETRY).getByText('export const delayMs = 250').first(),
      ).toBeVisible()
      await page.keyboard.press('j')
      await page.keyboard.press('j')
      await page.keyboard.press('j')
      await expect
        .poll(() =>
          page
            .locator('file-tree-container [data-item-selected="true"]')
            .getAttribute('data-item-path'),
        )
        .toBe(RETRY)
      await expect(lineNumber(page, RETRY, 'additions', 31)).toBeVisible()
      await page.waitForTimeout(300)
      await commentOnLine(page, RETRY, 'additions', 31)
      await page
        .getByRole('textbox', { name: 'Comment on line 31' })
        .fill('Should **250 ms** come from the retry policy instead?')
      await page.getByRole('textbox', { name: 'Comment on line 31' }).screenshot({
        path: `${SHOTS}/composer-${scheme}-field.png`,
      })
      await fileItem(page, RETRY)
        .locator('[slot="annotation-additions-31"]')
        .evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await page.screenshot({ path: `${SHOTS}/composer-on-line-${scheme}.png` })

      const thread = page.locator('[data-thread-id="101"]')
      await thread.getByRole('button', { name: 'Reply…' }).click()
      await thread.getByRole('textbox', { name: 'Reply' }).fill('Good point, moving it.')
      await thread.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await thread.screenshot({ path: `${SHOTS}/thread-reply-status-${scheme}.png` })

      await page.getByTestId('vote-menu-button').click()
      await expect(page.getByRole('menu', { name: 'Vote' })).toBeVisible()
      await page.screenshot({
        path: `${SHOTS}/vote-menu-${scheme}.png`,
        clip: { x: 760, y: 0, width: 520, height: 260 },
      })
    })
  }
})
