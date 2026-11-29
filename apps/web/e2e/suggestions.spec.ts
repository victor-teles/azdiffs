// Markdown helpers in the comment box and code suggestions (Plan 009) against the mocked
// Azure DevOps: toolbar and shortcuts, native undo, Cmd/Ctrl+K in a composer, "Suggest
// change", the before/after box, and applying a suggestion (head check, line check, one
// push, thread resolved). Request bodies are asserted; no write may be sent twice.
import type { Locator, Page } from '@playwright/test'
import { BLOBS } from './fixtures/pull-request-files.ts'
import { type AzureDevOpsMock, FIXTURE, FIXTURE_USER } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const RETRY = 'src/client/retry.ts'
const HEAD = '1'.repeat(40)
const SUGGESTION_THREAD_ID = 150
const SUGGESTED = 'export const delayMs = DEFAULT_DELAY_MS'

test.use({ viewport: { width: 1440, height: 2400 } })

function fileItem(page: Page, path: string): Locator {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

function lineNumber(page: Page, path: string, side: 'additions' | 'deletions', line: number) {
  return fileItem(page, path).locator(`[data-${side}] [data-column-number="${line}"]`)
}

async function open(page: Page, path = `${PR_PATH}/files`): Promise<void> {
  await page.goto(withKey(path))
  await expect(page.getByTestId('viewed-count')).toContainText('/ ')
  await expect(fileItem(page, RETRY).getByText('export const delayMs = 250').first()).toBeVisible()
}

async function commentOnLine(
  page: Page,
  path: string,
  side: 'additions' | 'deletions',
  line: number,
): Promise<void> {
  const number = lineNumber(page, path, side, line)
  await number.hover()
  await page.waitForTimeout(150)
  const box = await number.boundingBox()
  if (box !== null) {
    await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2)
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2)
  }
  await fileItem(page, path).getByRole('button', { name: 'Comment on this line' }).click()
}

/** A diff row's text: its hidden word and the line (the − / + glyph is decorative). */
const row = (kind: 'Removed' | 'Added', text: string): RegExp =>
  new RegExp(`${kind}: ${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)

const selection = (field: Locator) =>
  field.evaluate((element) => {
    const area = element as HTMLTextAreaElement
    return area.value.slice(area.selectionStart, area.selectionEnd)
  })

/** A reviewer's thread on right-side line 31 with one suggestion (or `content`). */
function addSuggestionThread(mock: AzureDevOpsMock, content?: string): void {
  mock.state.threads.push({
    id: SUGGESTION_THREAD_ID,
    status: 'active',
    publishedDate: '2026-11-21T13:00:00Z',
    lastUpdatedDate: '2026-11-21T13:00:00Z',
    threadContext: {
      filePath: '/src/client/retry.ts',
      rightFileStart: { line: 31, offset: 1 },
      rightFileEnd: { line: 31, offset: 1 },
    },
    pullRequestThreadContext: {
      changeTrackingId: 1,
      iterationContext: { firstComparingIteration: 2, secondComparingIteration: 2 },
    },
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        author: {
          displayName: 'Ada Reviewer',
          id: '00000000-0000-4000-8000-0000000000a1',
          uniqueName: 'ada.reviewer@example.test',
        },
        content: content ?? `Name the delay:\n\n\`\`\`suggestion\n${SUGGESTED}\n\`\`\``,
        publishedDate: '2026-11-21T13:00:00Z',
        lastUpdatedDate: '2026-11-21T13:00:00Z',
        commentType: 'text',
        usersLiked: [],
      },
    ],
    properties: {},
    isDeleted: false,
  })
}

/** The signed-in fixture user becomes the pull request's author (who may apply). */
function viewerIsAuthor(mock: AzureDevOpsMock): void {
  mock.state.pullRequest.createdBy = FIXTURE_USER
}

function suggestionThread(page: Page): Locator {
  return page.locator(`[data-thread-id="${SUGGESTION_THREAD_ID}"]`)
}

/** retry.ts at the head with line 31 replaced, as the push must carry it. */
function expectedRetryFile(): string {
  const lines = (BLOBS['blob-retry-v2'] as string).split('\n')
  lines[30] = SUGGESTED
  return lines.join('\n')
}

const pushedContent = (mock: AzureDevOpsMock, index = 0): string => {
  const body = mock.pushes[index]?.body as {
    commits: { changes: { newContent: { content: string } }[] }[]
  }
  return Buffer.from(body.commits[0]?.changes[0]?.newContent.content ?? '', 'base64').toString(
    'utf8',
  )
}

test('toolbar buttons and shortcuts insert Markdown; undo restores the text', async ({
  page,
  problems,
}) => {
  await open(page)
  await commentOnLine(page, RETRY, 'additions', 31)
  const field = page.getByRole('textbox', { name: 'Comment on line 31' })
  await expect(field).toBeFocused()
  const toolbar = page.getByRole('toolbar', { name: 'Formatting for comment on line 31' })
  // Eleven helpers, Suggest change and Attach image.
  await expect(toolbar.getByRole('button')).toHaveCount(13)
  await expect(toolbar.getByRole('button', { name: 'Bold' })).toHaveAttribute(
    'title',
    /^Bold \((⌘B|Ctrl\+B)\)$/,
  )

  await field.fill('word')
  await field.press('ControlOrMeta+a')
  await toolbar.getByRole('button', { name: 'Bold' }).click()
  await expect(field).toHaveValue('**word**')
  await expect(field).toBeFocused()
  expect(await selection(field)).toBe('word')
  // Native undo: the helper is one step of the browser's history.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(field).toHaveValue('word')

  const cases: [string, string][] = [
    ['ControlOrMeta+b', '**word**'],
    ['ControlOrMeta+i', '_word_'],
    ['ControlOrMeta+Shift+x', '~~word~~'],
    ['ControlOrMeta+e', '`word`'],
    ['ControlOrMeta+Shift+Digit8', '- word'],
    ['ControlOrMeta+Shift+Digit7', '1. word'],
    ['ControlOrMeta+Shift+Period', '> word'],
  ]
  for (const [keys, expected] of cases) {
    await field.fill('word')
    await field.press('ControlOrMeta+a')
    await field.press(keys)
    await expect(field, keys).toHaveValue(expected)
  }
  for (const [name, expected] of [
    ['Heading', '### word'],
    ['Quote', '> word'],
    ['Inline code', '`word`'],
    ['Code block', '```\nword\n```'],
    ['Bulleted list', '- word'],
    ['Numbered list', '1. word'],
    ['Task list', '- [ ] word'],
    ['Strikethrough', '~~word~~'],
    ['Italic', '_word_'],
  ] as const) {
    await field.fill('word')
    await field.press('ControlOrMeta+a')
    await toolbar.getByRole('button', { name, exact: true }).click()
    await expect(field, name).toHaveValue(expected)
  }

  // A second Bold on a bold selection takes it off.
  await field.fill('word')
  await field.press('ControlOrMeta+a')
  await field.press('ControlOrMeta+b')
  await field.press('ControlOrMeta+b')
  await expect(field).toHaveValue('word')

  // An empty selection gets the markers with the cursor between them.
  await field.fill('')
  await field.press('ControlOrMeta+b')
  await page.keyboard.type('x')
  await expect(field).toHaveValue('**x**')

  // Enter continues a list; Enter on the empty item ends it.
  await field.fill('')
  await page.keyboard.type('- one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await expect(field).toHaveValue('- one\n- two')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(field).toHaveValue('- one\n- two\n')

  // Cmd/Ctrl+G inserts a suggestion of the anchored (right-side) line, its text selected.
  await field.fill('')
  await field.press('ControlOrMeta+g')
  await expect(field).toHaveValue('```suggestion\nexport const delayMs = 250\n```')
  expect(await selection(field)).toBe('export const delayMs = 250')

  // Drafts are still saved as the helpers edit.
  await field.fill('draft')
  await field.press('ControlOrMeta+a')
  await field.press('ControlOrMeta+b')
  const draft = await page.evaluate(() => JSON.stringify(Object.values(sessionStorage)))
  expect(draft).toContain('**draft**')
  expect(problems.list).toEqual([])
})

test('Cmd/Ctrl+K in a composer makes a link and does not open the quick switcher', async ({
  page,
  problems,
}) => {
  await open(page)
  await commentOnLine(page, RETRY, 'additions', 31)
  const field = page.getByRole('textbox', { name: 'Comment on line 31' })
  await field.fill('the docs')
  await field.press('ControlOrMeta+a')
  await field.press('ControlOrMeta+k')
  await expect(field).toHaveValue('[the docs](url)')
  expect(await selection(field)).toBe('url')
  await page.keyboard.type('https://example.test/docs')
  await expect(field).toHaveValue('[the docs](https://example.test/docs)')
  await expect(page.getByTestId('quick-switcher')).toHaveCount(0)

  // Pasting a URL over selected text makes a link too.
  await field.fill('read this')
  await field.press('ControlOrMeta+a')
  await field.evaluate((element) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'https://example.test/pasted')
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  })
  await expect(field).toHaveValue('[read this](https://example.test/pasted)')

  // Cmd/Ctrl+Enter and Esc keep their meaning; outside the composer Cmd/Ctrl+K still switches.
  await field.fill('')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await expect(page.getByTestId('quick-switcher')).toBeVisible()
  await page.keyboard.press('Escape')
  expect(problems.list).toEqual([])
})

test('"Suggest change" pre-fills the selected range; the posted suggestion renders as a before/after box', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  await lineNumber(page, RETRY, 'additions', 30).click()
  await lineNumber(page, RETRY, 'additions', 32).click({ modifiers: ['Shift'] })
  // The finished range opens the comment box by itself.
  const field = page.getByRole('textbox', { name: 'Comment on lines 30–32' })
  await expect(field).toBeFocused()
  await page.keyboard.type('Simpler:')
  await page
    .getByTestId('new-thread-composer')
    .getByRole('button', { name: 'Suggest change' })
    .click()
  const original = [
    'export const attempts = 5 // retried with backoff',
    'export const delayMs = 250',
    'export const backoff = 2',
  ]
  await expect(field).toHaveValue(`Simpler:\n\`\`\`suggestion\n${original.join('\n')}\n\`\`\``)
  expect(await selection(field)).toBe(original.join('\n'))
  await page.keyboard.type('export const attempts = 3')

  await page.getByTestId('new-thread-composer').getByRole('tab', { name: 'Preview' }).click()
  const preview = page.getByTestId('new-thread-composer').getByTestId('suggested-change')
  await expect(preview).toHaveAttribute('data-diff', 'true')
  await expect(preview.locator('[data-row="removed"]')).toHaveCount(3)
  await expect(preview.locator('[data-row="added"]')).toHaveText([
    row('Added', 'export const attempts = 3'),
  ])
  await page.getByTestId('new-thread-composer').getByRole('tab', { name: 'Write' }).click()
  await field.press('ControlOrMeta+Enter')

  const posted = fileItem(page, RETRY).locator(
    '[slot="annotation-additions-32"] [data-thread-id="201"]',
  )
  const box = posted.getByTestId('suggested-change')
  await expect(box).toHaveAttribute('data-diff', 'true')
  await expect(box.locator('[data-row="removed"]')).toHaveText(
    original.map((line) => row('Removed', line)),
  )
  await expect(box.locator('[data-row="added"]')).toHaveText([
    row('Added', 'export const attempts = 3'),
  ])
  await expect(box.getByText('Lines 30–32')).toBeVisible()
  // Not the author: no Apply.
  await expect(posted.getByTestId('apply-suggestion')).toHaveCount(0)

  const writes = azureDevOps.writes.filter((write) => write.path === '/threads')
  expect(writes).toHaveLength(1)
  const sent = writes[0]?.body as { comments: { content: string }[] } | undefined
  expect(sent?.comments[0]?.content).toBe('Simpler:\n```suggestion\nexport const attempts = 3\n```')
  expect(problems.list).toEqual([])
})

test('no "Suggest change" on the old side or for a file comment; a reply offers it', async ({
  page,
  problems,
}) => {
  await open(page)
  await commentOnLine(page, RETRY, 'deletions', 31)
  const composer = page.getByTestId('new-thread-composer')
  await expect(
    page.getByRole('textbox', { name: 'Comment on line 31 (old version)' }),
  ).toBeFocused()
  await expect(composer.getByRole('toolbar')).toBeVisible()
  await expect(composer.getByRole('button', { name: 'Suggest change' })).toHaveCount(0)
  await page
    .getByRole('textbox', { name: 'Comment on line 31 (old version)' })
    .press('ControlOrMeta+g')
  await expect(page.getByRole('textbox', { name: 'Comment on line 31 (old version)' })).toHaveValue(
    '',
  )
  await page.keyboard.press('Escape')

  const http = fileItem(page, 'src/client/http.ts')
  await http.getByRole('button', { name: 'More actions for src/client/http.ts' }).click()
  await page.getByRole('menuitem', { name: 'Comment on file' }).click()
  await expect(page.getByRole('textbox', { name: 'Comment on this file' })).toBeFocused()
  await expect(composer.getByRole('button', { name: 'Suggest change' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // A reply in a right-side line thread offers it.
  const thread = page.locator('[data-thread-id="101"]')
  await thread.getByRole('button', { name: 'Reply…' }).click()
  await expect(thread.getByRole('button', { name: 'Suggest change' })).toBeVisible()
  await thread.getByRole('button', { name: 'Bold' }).click()
  await expect(thread.getByRole('textbox', { name: 'Reply' })).toHaveValue('****')

  expect(problems.list).toEqual([])
})

test('the Overview composer has the toolbar but no "Suggest change"', async ({
  page,
  problems,
}) => {
  await page.goto(withKey(`${PR_PATH}?section=discussion`))
  await page.getByTestId('pull-request-comment-opener').click()
  const overview = page.getByRole('textbox', { name: 'Comment on the pull request' })
  await expect(overview).toBeFocused()
  await expect(
    page.getByRole('toolbar', { name: 'Formatting for comment on the pull request' }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Suggest change' })).toHaveCount(0)
  await overview.press('ControlOrMeta+b')
  await expect(overview).toHaveValue('****')
  expect(problems.list).toEqual([])
})

test('a reviewer sees the suggestion box but no Apply', async ({ page, problems, azureDevOps }) => {
  addSuggestionThread(azureDevOps)
  await open(page)
  const box = suggestionThread(page).getByTestId('suggested-change')
  await expect(box.locator('[data-row="removed"]')).toHaveText([
    row('Removed', 'export const delayMs = 250'),
  ])
  await expect(box.locator('[data-row="added"]')).toHaveText([row('Added', SUGGESTED)])
  await expect(suggestionThread(page).getByTestId('apply-suggestion')).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('the author applies: refs read, one push with the new file on the head, thread resolved', async ({
  page,
  problems,
  azureDevOps,
}) => {
  addSuggestionThread(azureDevOps)
  viewerIsAuthor(azureDevOps)
  await open(page)
  azureDevOps.scenario.writeDelayMs = 400
  await suggestionThread(page).getByTestId('apply-suggestion').click()
  const dialog = page.getByTestId('apply-suggestion-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Commit suggestion' })).toBeVisible()
  await expect(dialog).toContainText('src/client/retry.ts')
  await expect(dialog).toContainText('Line 31')
  await expect(dialog).toContainText(FIXTURE.sourceBranch)
  await expect(dialog.getByRole('textbox', { name: 'Commit message' })).toHaveValue(
    `Apply suggestion from Ada Reviewer\n\nPull request #${FIXTURE.pullRequestId}, thread ${SUGGESTION_THREAD_ID}`,
  )
  await expect(dialog.getByRole('checkbox', { name: 'Resolve thread' })).toBeChecked()
  // A double click still sends one push.
  await dialog.getByTestId('apply-suggestion-confirm').dblclick()
  await expect(dialog.getByTestId('apply-suggestion-confirm')).toHaveText('Committing…')

  const applied = suggestionThread(page).getByTestId('suggestion-applied')
  await expect(applied).toContainText(`Suggestion committed to ${FIXTURE.sourceBranch}`)
  await expect(applied.getByRole('link')).toHaveAttribute(
    'href',
    /^https:\/\/dev\.azure\.com\/fixture-org\/Fixture%20Project\/_git\/fixture-repo\/commit\/d{38}\d{2}$/,
  )
  await expect(dialog).toHaveCount(0)

  expect(azureDevOps.refReads[0]).toBe(`heads/${FIXTURE.sourceBranch}`)
  expect(azureDevOps.pushes).toHaveLength(1)
  const body = azureDevOps.pushes[0]?.body as Record<string, unknown>
  expect(body.refUpdates).toEqual([
    { name: `refs/heads/${FIXTURE.sourceBranch}`, oldObjectId: HEAD },
  ])
  expect(body.commits).toEqual([
    {
      comment: `Apply suggestion from Ada Reviewer\n\nPull request #${FIXTURE.pullRequestId}, thread ${SUGGESTION_THREAD_ID}`,
      changes: [
        {
          changeType: 'edit',
          item: { path: '/src/client/retry.ts' },
          newContent: { content: expect.any(String), contentType: 'base64Encoded' },
        },
      ],
    },
  ])
  expect(pushedContent(azureDevOps)).toBe(expectedRetryFile())
  // Order: refs read, the file at the head, the push, then the status.
  const order = azureDevOps.requests.filter((request) =>
    /\/refs\?|items\?path=%2Fsrc%2Fclient%2Fretry\.ts&versionDescriptor\.version=1{40}|\/pushes\?|PATCH .*\/threads\/150/.test(
      request,
    ),
  )
  expect(order.map((request) => request.replace(/\?.*/, '').split('/').at(-1))).toEqual([
    'refs',
    'items',
    'pushes',
    '150',
  ])
  await expect
    .poll(() =>
      azureDevOps.writes.filter((write) => write.path === `/threads/${SUGGESTION_THREAD_ID}`),
    )
    .toEqual([expect.objectContaining({ method: 'PATCH', body: { status: 2 } })])
  await expect(suggestionThread(page).getByTestId('thread-status')).toHaveText(/Resolved/)
  expect(problems.list).toEqual([])
})

test('a stale head stops with "New commits were pushed" and sends no push', async ({
  page,
  problems,
  azureDevOps,
}) => {
  addSuggestionThread(azureDevOps)
  viewerIsAuthor(azureDevOps)
  await open(page)
  azureDevOps.scenario.branchHead = 'e'.repeat(40)
  await suggestionThread(page).getByTestId('apply-suggestion').click()
  const dialog = page.getByTestId('apply-suggestion-dialog')
  await dialog.getByTestId('apply-suggestion-confirm').click()
  await expect(dialog.getByTestId('apply-problem')).toHaveText(
    `New commits were pushed to ${FIXTURE.sourceBranch}. Refresh to see them, then apply.`,
  )
  expect(azureDevOps.pushes).toHaveLength(0)
  expect(azureDevOps.writes).toHaveLength(0)
  // Nothing read the file either: the head check comes first.
  expect(
    azureDevOps.requests.some((request) => request.includes('versionDescriptor.version=eeee')),
  ).toBe(false)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('lines that changed at the head refuse and send no push', async ({
  page,
  problems,
  azureDevOps,
}) => {
  addSuggestionThread(azureDevOps)
  viewerIsAuthor(azureDevOps)
  azureDevOps.state.files[`${HEAD}:/src/client/retry.ts`] = expectedRetryFile().replace(
    SUGGESTED,
    'export const delayMs = 300',
  )
  await open(page)
  await suggestionThread(page).getByTestId('apply-suggestion').click()
  const dialog = page.getByTestId('apply-suggestion-dialog')
  await dialog.getByTestId('apply-suggestion-confirm').click()
  await expect(dialog.getByTestId('apply-problem')).toHaveText(
    'The lines changed since this suggestion was made.',
  )
  expect(azureDevOps.pushes).toHaveLength(0)
  expect(azureDevOps.writes).toHaveLength(0)
  expect(problems.list).toEqual([])
})

test('a push refused because the branch moved meanwhile (409) shows the stale message', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 409: https:\/\/dev\.azure\.com\/.*\/pushes/)
  problems.allow(/status of 409/)
  addSuggestionThread(azureDevOps)
  viewerIsAuthor(azureDevOps)
  await open(page)
  azureDevOps.scenario.pushRace = true
  await suggestionThread(page).getByTestId('apply-suggestion').click()
  const dialog = page.getByTestId('apply-suggestion-dialog')
  await dialog.getByTestId('apply-suggestion-confirm').click()
  await expect(dialog.getByTestId('apply-problem')).toHaveText(
    `New commits were pushed to ${FIXTURE.sourceBranch}. Refresh to see them, then apply.`,
  )
  // Sent once, never retried; the thread stays as it was.
  expect(azureDevOps.pushes).toHaveLength(1)
  expect(azureDevOps.writes).toHaveLength(0)
  expect(problems.list).toEqual([])
})

test('a push refused with 403 shows the permission message, once', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 403: https:\/\/dev\.azure\.com\/.*\/pushes/)
  problems.allow(/status of 403/)
  addSuggestionThread(azureDevOps)
  viewerIsAuthor(azureDevOps)
  await open(page)
  azureDevOps.scenario.failWrites = { status: 403, times: 1 }
  await suggestionThread(page).getByTestId('apply-suggestion').click()
  const dialog = page.getByTestId('apply-suggestion-dialog')
  await dialog.getByTestId('apply-suggestion-confirm').click()
  await expect(dialog.getByTestId('apply-problem')).toHaveText(
    `Your account does not have permission to do this in ${FIXTURE.repository}.`,
  )
  expect(azureDevOps.pushes).toHaveLength(1)
  // No status change after a refused push.
  expect(azureDevOps.writes).toHaveLength(0)
  expect(problems.list).toEqual([])
})

test('two suggestions in one comment point to Azure DevOps', async ({
  page,
  problems,
  azureDevOps,
}) => {
  addSuggestionThread(
    azureDevOps,
    'Two options:\n```suggestion\nexport const delayMs = 100\n```\nor\n```suggestion\nexport const delayMs = 500\n```',
  )
  viewerIsAuthor(azureDevOps)
  await open(page)
  const thread = suggestionThread(page)
  await expect(thread.getByTestId('suggested-change')).toHaveCount(2)
  await expect(thread.getByRole('link', { name: 'Apply in Azure DevOps' })).toHaveAttribute(
    'href',
    `https://dev.azure.com/fixture-org/Fixture%20Project/_git/fixture-repo/pullrequest/${FIXTURE.pullRequestId}`,
  )
  await expect(thread.getByTestId('apply-suggestion')).toHaveCount(0)

  expect(azureDevOps.pushes).toHaveLength(0)
  expect(problems.list).toEqual([])
})

test('compared "since update 1", Apply is disabled with the reason as text', async ({
  page,
  problems,
  azureDevOps,
}) => {
  addSuggestionThread(azureDevOps)
  viewerIsAuthor(azureDevOps)
  await open(page, `${PR_PATH}/files?since=1`)
  await expect(suggestionThread(page).getByTestId('apply-blocked')).toHaveText(
    'Show all changes (not "since update") to apply suggestions.',
  )
  await expect(
    suggestionThread(page).getByRole('button', { name: 'Apply suggestion' }),
  ).toBeDisabled()
  expect(azureDevOps.pushes).toHaveLength(0)
  expect(problems.list).toEqual([])
})

// Screenshots for review (dark and light): AZDIFFS_SHOTS=<dir> bunx playwright test e2e/suggestions.spec.ts -g screenshots
const SHOTS = process.env.AZDIFFS_SHOTS
test.describe('screenshots', () => {
  test.skip(SHOTS === undefined, 'set AZDIFFS_SHOTS to a directory to save screenshots')
  test.use({ viewport: { width: 1280, height: 1000 } })
  for (const scheme of ['dark', 'light'] as const) {
    test(`toolbar, suggestion composer, rendered suggestion, apply dialog (${scheme})`, async ({
      page,
      azureDevOps,
    }) => {
      addSuggestionThread(azureDevOps)
      viewerIsAuthor(azureDevOps)
      await page.emulateMedia({ colorScheme: scheme })
      await open(page)
      await suggestionThread(page).evaluate((element) =>
        element.scrollIntoView({ block: 'center' }),
      )
      await page.waitForTimeout(300)
      await suggestionThread(page).screenshot({
        path: `${SHOTS}/suggestion-rendered-${scheme}.png`,
      })

      await suggestionThread(page).getByTestId('apply-suggestion').click()
      await expect(page.getByTestId('apply-suggestion-dialog')).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/apply-dialog-${scheme}.png` })
      await page.keyboard.press('Escape')

      await lineNumber(page, RETRY, 'additions', 30).click()
      await lineNumber(page, RETRY, 'additions', 32).click({ modifiers: ['Shift'] })
      // The finished range opens the comment box by itself.
      const composer = page.getByTestId('new-thread-composer')
      await page.keyboard.type('These could be one setting:')
      await composer.screenshot({ path: `${SHOTS}/toolbar-${scheme}.png` })
      await composer.getByRole('button', { name: 'Suggest change' }).click()
      await page.keyboard.type('export const retry = { attempts: 5, delayMs: 250, backoff: 2 }')
      await composer.screenshot({ path: `${SHOTS}/suggestion-composer-${scheme}.png` })
      await composer.getByRole('tab', { name: 'Preview' }).click()
      await composer.screenshot({ path: `${SHOTS}/suggestion-preview-${scheme}.png` })
    })
  }
})
