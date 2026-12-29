// Editing a pull request from the Overview (Plan 020) against the mocked Azure DevOps:
// title and description in place (with the overwrite guard and the 4,000 character limit),
// work item links, labels, and draft / publish in the merge control. Every write is sent
// once per action, and nothing is shown as done before Azure DevOps answered.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { UNLINKED_WORK_ITEMS, WORK_ITEM_IDS } from './fixtures/pull-request-overview.ts'
import { type AzureDevOpsMock, FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const DESCRIPTION = (
  JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'pull-request.json'), 'utf8')) as {
    description: string
  }
).description

test.use({ viewport: { width: 1440, height: 1600 } })

async function openOverview(page: Page): Promise<void> {
  await page.goto(withKey(PR_PATH))
  await expect(page.getByTestId('overview')).toBeVisible()
  await expect(page.getByTestId('description')).toBeVisible()
  await expect(page.getByTestId('work-item')).toHaveCount(WORK_ITEM_IDS.length)
}

/** PATCHes of the pull request itself, with their bodies. */
const pullRequestPatches = (mock: AzureDevOpsMock) =>
  mock.writes.filter((write) => write.method === 'PATCH' && write.path === '/')

const pullRequestReads = (mock: AzureDevOpsMock) =>
  mock.requests.filter((request) =>
    /^GET https:\/\/dev\.azure\.com\/fixture-org\/Fixture%20Project\/_apis\/git\/pullrequests\/1234\?/.test(
      request,
    ),
  ).length

const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const sidebarRow = (page: Page) => page.locator('[data-testid="inbox-row"][data-id="1234"]')

test('title: Enter saves after one re-read; Esc cancels; blank is refused', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  const pencil = page.getByTestId('edit-title')
  await expect(pencil).toHaveAccessibleName('Edit title')

  // Esc: nothing sent, focus back on the pencil.
  await pencil.click()
  const field = page.getByTestId('title-field')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(FIXTURE.title)
  await field.fill('Something else')
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(pencil).toBeFocused()
  await expect(heading(page)).toContainText(FIXTURE.title)

  // Blank: a message, nothing sent.
  await pencil.click()
  await field.fill('   ')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('title-problem')).toHaveText('A title is required.')
  expect(pullRequestPatches(azureDevOps)).toEqual([])

  // Save: a re-read, then one PATCH with the title only, even when pressed twice.
  azureDevOps.scenario.writeDelayMs = 300
  const reads = pullRequestReads(azureDevOps)
  await field.fill('Retry with backoff,\nand jitter')
  await field.fill('Retry with backoff and jitter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible()
  await expect(field).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([
    { title: 'Retry with backoff and jitter' },
  ])
  expect(pullRequestReads(azureDevOps)).toBeGreaterThan(reads)
  await expect(heading(page)).toContainText('Retry with backoff and jitter')
  await expect(sidebarRow(page)).toContainText('Retry with backoff and jitter')
  expect(problems.list).toEqual([])
})

test('description: the composer edits the Markdown source; Save sends it alone', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  const textarea = composer.getByRole('textbox', { name: 'Pull request description' })
  await expect(textarea).toBeFocused()
  await expect(textarea).toHaveValue(DESCRIPTION)

  // Toolbar and preview work as in a comment.
  await textarea.fill('Short and **clear**.\n\nnew line')
  await textarea.press('ControlOrMeta+a')
  await composer.getByRole('button', { name: 'Italic' }).click()
  await expect(textarea).toHaveValue('_Short and **clear**.\n\nnew line_')
  await textarea.fill('Short and **clear**.')
  await composer.getByRole('tab', { name: 'Preview' }).click()
  await expect(composer.locator('strong', { hasText: 'clear' })).toBeVisible()

  await composer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(composer).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([
    { description: 'Short and **clear**.' },
  ])
  const description = page.getByTestId('description')
  await expect(description.locator('strong', { hasText: 'clear' })).toBeVisible()
  await expect(page.getByTestId('edit-description')).toBeFocused()

  // An empty description can be saved.
  await page.getByTestId('edit-description').click()
  await textarea.fill('')
  await composer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(composer).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps).at(-1)?.body).toEqual({ description: '' })
  await expect(description).toContainText('No description provided.')
  await expect(page.getByTestId('edit-description')).toHaveText('Add a description')
  expect(problems.list).toEqual([])
})

test('description: the draft survives a reload; Cancel asks before discarding', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  const textarea = composer.getByRole('textbox', { name: 'Pull request description' })
  await textarea.fill('A draft that must not be lost.')

  await page.reload()
  await expect(composer).toBeVisible()
  await expect(textarea).toHaveValue('A draft that must not be lost.')

  await composer.getByRole('button', { name: 'Cancel' }).click()
  await expect(composer.getByText('Discard this comment?')).toBeVisible()
  await composer.getByRole('button', { name: 'Discard' }).click()
  await expect(composer).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('description')).toBeVisible()
  await expect(composer).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps)).toEqual([])
  expect(problems.list).toEqual([])
})

test('description: a restored draft still knows the text it started from', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  const save = composer.getByRole('button', { name: 'Save', exact: true })
  const changed = composer.getByText('This changed in Azure DevOps while you were editing.')
  await composer.getByRole('textbox', { name: 'Pull request description' }).fill('Mine.')

  // Someone else saves theirs; the reload shows the draft over a page that already has it.
  azureDevOps.state.pullRequest.description = 'Theirs, written meanwhile.'
  await page.reload()
  await expect(composer).toBeVisible()
  await save.click()
  await expect(changed).toBeVisible()
  await composer.getByTestId('show-theirs').click()
  await expect(composer.getByTestId('theirs')).toHaveText('Theirs, written meanwhile.')

  // Leaving the editor and coming back does not turn the warning off either.
  await page.getByTestId('tab-discussion').click()
  await expect(composer).toHaveCount(0)
  await page.getByTestId('tab-description').click()
  await expect(composer).toBeVisible()
  await save.click()
  await expect(changed).toBeVisible()
  expect(pullRequestPatches(azureDevOps)).toEqual([])

  // Their text being the same as mine is no conflict.
  azureDevOps.state.pullRequest.description = 'Mine.'
  await save.click()
  await expect(composer).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([
    { description: 'Mine.' },
  ])
  expect(problems.list).toEqual([])
})

test('description: discarding a draft also forgets the text it started from', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  const textarea = composer.getByRole('textbox', { name: 'Pull request description' })
  await textarea.fill('Mine.')
  azureDevOps.state.pullRequest.description = 'Theirs, written meanwhile.'
  await page.reload()

  // The next edit starts from theirs, and saves without asking.
  await composer.getByRole('button', { name: 'Cancel' }).click()
  await composer.getByRole('button', { name: 'Discard' }).click()
  await page.getByTestId('edit-description').click()
  await expect(textarea).toHaveValue('Theirs, written meanwhile.')
  await textarea.fill('Theirs, and mine.')
  await page.reload()
  await composer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(composer).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([
    { description: 'Theirs, and mine.' },
  ])
  expect(problems.list).toEqual([])
})

test('description: over 4,000 characters the count shows and nothing can be sent', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  const textarea = composer.getByRole('textbox', { name: 'Pull request description' })
  const count = composer.getByTestId('description-count')
  const save = composer.getByRole('button', { name: 'Save', exact: true })

  await textarea.fill('x'.repeat(3599))
  await expect(count).toHaveCount(0)
  await textarea.fill('x'.repeat(4000))
  await expect(count).toHaveText('4,000 / 4,000')
  await expect(save).toBeEnabled()
  await textarea.fill('x'.repeat(4001))
  await expect(count).toHaveText('4,001 / 4,000 · too long')
  await expect(save).toBeDisabled()
  await textarea.press('ControlOrMeta+Enter')
  await page.waitForTimeout(200)
  expect(pullRequestPatches(azureDevOps)).toEqual([])
  expect(problems.list).toEqual([])
})

test('a field changed meanwhile is not overwritten without a second press', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  await composer.getByRole('textbox', { name: 'Pull request description' }).fill('Mine.')
  azureDevOps.scenario.changeBeforeSave = { description: 'Theirs, written meanwhile.' }

  await composer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    composer.getByText('This changed in Azure DevOps while you were editing.'),
  ).toBeVisible()
  expect(pullRequestPatches(azureDevOps)).toEqual([])
  await composer.getByTestId('show-theirs').click()
  await expect(composer.getByTestId('theirs')).toHaveText('Theirs, written meanwhile.')

  await composer.getByRole('button', { name: 'Save mine anyway' }).click()
  await expect(composer).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([
    { description: 'Mine.' },
  ])
  await expect(page.getByTestId('description')).toHaveText(/Mine\./)

  // The title too.
  azureDevOps.scenario.changeBeforeSave = { title: 'Their title' }
  await page.getByTestId('edit-title').click()
  await page.getByTestId('title-field').fill('My title')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('changed-elsewhere')).toBeVisible()
  expect(pullRequestPatches(azureDevOps)).toHaveLength(1)
  await page.getByTestId('save-anyway').click()
  await expect(heading(page)).toContainText('My title')
  expect(pullRequestPatches(azureDevOps).at(-1)?.body).toEqual({ title: 'My title' })
  expect(problems.list).toEqual([])
})

test('a refused save keeps the editor open with the text and the reason', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/status of 403/)
  problems.allow(/HTTP 403: https:\/\/dev\.azure\.com\/fixture-org\/.*\/pullRequests\/1234\?/)
  await openOverview(page)
  azureDevOps.scenario.failWrites = { status: 403, times: 1 }
  await page.getByTestId('edit-description').click()
  const composer = page.getByTestId('description-composer')
  const textarea = composer.getByRole('textbox', { name: 'Pull request description' })
  await textarea.fill('Refused text')
  await composer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(composer.getByTestId('description-problem')).toContainText(FIXTURE.repository)
  await expect(textarea).toHaveValue('Refused text')
  await expect(page.getByTestId('overview')).toBeVisible()
  expect(problems.list).toEqual([])
})

/** Opens the work item picker and answers its search field. */
async function openPicker(page: Page) {
  await page.getByTestId('link-work-item').click()
  const picker = page.getByRole('dialog', { name: 'Link a work item' })
  await expect(picker).toBeVisible()
  return picker
}

test('work items: assigned to you, by id, by title; linked ones cannot be chosen', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  const picker = await openPicker(page)
  const search = picker.getByRole('combobox', { name: 'Search work items' })
  await expect(search).toBeFocused()
  const options = picker.getByRole('option')

  // Empty: the work items assigned to you, the linked one marked.
  await expect(picker.getByText('Assigned to you')).toBeVisible()
  await expect(options).toHaveCount(3)
  await expect(options.nth(0)).toContainText(UNLINKED_WORK_ITEMS[4103].title)
  await expect(options.nth(1)).toContainText('Linked')
  await expect(options.nth(1)).toHaveAttribute('aria-disabled', 'true')
  await options.nth(1).click({ force: true })
  await expect(picker).toBeVisible()
  expect(azureDevOps.workItemWrites).toEqual([])

  // An id, with `#`.
  await search.fill('#4104')
  await expect(options).toHaveCount(1)
  await expect(options.first()).toContainText(UNLINKED_WORK_ITEMS[4104].title)

  // One character: a hint, no request.
  await search.fill('x')
  await expect(picker.getByText('Type an id or part of a title.')).toBeVisible()

  // A title: one WIQL request once typing settles, the text escaped.
  await search.fill('')
  await expect(options).toHaveCount(3)
  const before = azureDevOps.wiql.length
  await search.pressSequentially("O'Brien", { delay: 40 })
  await expect(options).toHaveCount(1)
  expect(azureDevOps.wiql.length - before).toBe(1)
  expect(JSON.stringify(azureDevOps.wiql.at(-1)?.body)).toContain("CONTAINS 'O''Brien'")

  // Choosing one links it at once (keyboard) and closes the popover.
  // Enter before the new search settled does not choose the earlier result (#4104).
  await search.fill('cap the')
  await search.press('Enter')
  await expect(options).toHaveCount(1)
  await expect(options.first()).toContainText(UNLINKED_WORK_ITEMS[4105].title)
  expect(azureDevOps.workItemWrites).toEqual([])
  await search.press('Enter')
  await expect(picker).toHaveCount(0)
  await expect(page.locator('[data-testid="work-item"][data-id="4105"]')).toBeVisible()
  expect(azureDevOps.workItemWrites).toEqual([
    {
      method: 'PATCH',
      url: 'https://dev.azure.com/fixture-org/_apis/wit/workitems/4105?api-version=7.1',
      contentType: 'application/json-patch+json',
      body: [
        {
          op: 'add',
          path: '/relations/-',
          value: {
            rel: 'ArtifactLink',
            url: 'vstfs:///Git/PullRequestId/00000000-0000-4000-8000-0000000000d1%2F00000000-0000-4000-8000-0000000000c1%2F1234',
            attributes: { name: 'Pull Request' },
          },
        },
      ],
    },
  ])
  await expect(page.getByTestId('link-work-item')).toBeFocused()
  expect(problems.list).toEqual([])
})

test('work items: unlink reads the relations, then removes the link at that revision', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  const row = page.locator('[data-testid="work-item"][data-id="4102"]')
  await row.getByRole('button', { name: 'Remove link to #4102' }).click()
  await expect(row).toHaveCount(0)
  await expect(page.getByTestId('work-item')).toHaveCount(1)
  expect(
    azureDevOps.requests.some((request) =>
      /^GET https:\/\/dev\.azure\.com\/fixture-org\/_apis\/wit\/workitems\/4102\?(\$|%24)expand=relations/.test(
        request,
      ),
    ),
  ).toBe(true)
  expect(azureDevOps.workItemWrites.map((write) => write.body)).toEqual([
    [
      { op: 'test', path: '/rev', value: 3 },
      { op: 'remove', path: '/relations/1' },
    ],
  ])
  expect(problems.list).toEqual([])
})

test('work items: a refusal without CORS headers names the scope and keeps the sign-in', async ({
  page,
  problems,
  azureDevOps,
}) => {
  // Azure DevOps's real 401 has no CORS headers: the browser reports a CORS failure.
  problems.allow(/HTTP 401: https:\/\/dev\.azure\.com\/fixture-org\/_apis\/wit\/workitems\/4103/)
  problems.allow(/status of 401/)
  problems.allow(/workitems\/4103.*(CORS policy|net::ERR_FAILED)/)
  problems.allow(/blocked by CORS policy/)
  await openOverview(page)
  azureDevOps.scenario.workItemWriteFailure = 'unauthorized-no-cors'
  const picker = await openPicker(page)
  await expect(picker.getByRole('option')).toHaveCount(3)
  await picker.getByRole('option').first().click()
  await expect(page.getByTestId('work-items-problem')).toHaveText(
    'Your sign-in may not have Work Items: Read & write access.',
  )
  await expect(page.getByTestId('work-item')).toHaveCount(WORK_ITEM_IDS.length)
  // Still signed in: the pull request is still on screen and still reads.
  await page.reload()
  await expect(page.getByTestId('overview')).toBeVisible()
  await expect(heading(page)).toContainText(FIXTURE.title)
  expect(problems.list).toEqual([])
})

test('labels: add, a duplicate in another case, remove', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  const labels = page.getByTestId('labels')
  await expect(labels.getByTestId('label')).toHaveText(['retry'])

  azureDevOps.scenario.writeDelayMs = 200
  await page.getByTestId('add-label').click()
  const name = page.getByRole('textbox', { name: 'Label name' })
  await expect(name).toBeFocused()
  await name.fill('needs review')
  await name.press('Enter')
  await expect(labels.getByTestId('label-adding')).toContainText('Adding…')
  await expect(labels.getByTestId('label')).toHaveText(['retry', 'needs review'])
  expect(
    azureDevOps.writes.filter((write) => write.path === '/labels').map((write) => write.body),
  ).toEqual([{ name: 'needs review' }])

  // Already there, in another case: nothing sent.
  await page.getByTestId('add-label').click()
  await name.fill('RETRY')
  await name.press('Enter')
  await expect(page.getByTestId('label-duplicate')).toHaveText('Already on this pull request.')
  expect(azureDevOps.writes.filter((write) => write.method === 'POST')).toHaveLength(1)
  await page.keyboard.press('Escape')

  await labels.getByRole('button', { name: 'Remove label needs review' }).click()
  await expect(labels.getByTestId('label')).toHaveText(['retry'])
  expect(
    azureDevOps.writes.filter((write) => write.method === 'DELETE').map((write) => write.url),
  ).toEqual([
    `https://dev.azure.com/fixture-org/Fixture%20Project/_apis/git/repositories/00000000-0000-4000-8000-0000000000c1/pullRequests/1234/labels/needs%20review?api-version=7.1`,
  ])
  expect(problems.list).toEqual([])
})

test('draft: Publish is sent once; Mark as draft asks first and resets the votes', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.state.pullRequest.isDraft = true
  azureDevOps.state.evaluations = azureDevOps.state.evaluations.map((evaluation) => ({
    ...evaluation,
    status: 'approved',
  }))
  await openOverview(page)
  const status = page.getByTestId('pull-request-status')
  await expect(status).toHaveText('Draft')

  azureDevOps.scenario.writeDelayMs = 300
  const publish = page.getByTestId('merge-action-publish')
  await publish.dblclick()
  await expect(status).toHaveText('Active')
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([{ isDraft: false }])

  // Mark as draft: a confirmation; Cancel sends nothing.
  await page.getByTestId('merge-menu-button').click()
  await page.getByTestId('merge-action-mark-draft').click()
  const dialog = page.getByTestId('mark-draft-dialog')
  await expect(dialog.getByRole('heading')).toHaveText('Mark #1234 as draft?')
  await expect(dialog).toContainText("Reviewers' votes are reset")
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  expect(pullRequestPatches(azureDevOps)).toHaveLength(1)

  await page.getByTestId('merge-menu-button').click()
  await page.getByTestId('merge-action-mark-draft').click()
  await page.getByTestId('mark-draft-confirm').click()
  await expect(dialog).toHaveCount(0)
  await expect(status).toHaveText('Draft')
  expect(pullRequestPatches(azureDevOps).map((write) => write.body)).toEqual([
    { isDraft: false },
    { isDraft: true },
  ])
  const states = await page
    .getByTestId('reviewer')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-state')))
  expect(states.every((state) => state === 'no-response' || state === 'declined')).toBe(true)
  expect(problems.list).toEqual([])
})

for (const status of ['completed', 'abandoned'] as const) {
  test(`a ${status} pull request shows no edit control`, async ({
    page,
    problems,
    azureDevOps,
  }) => {
    azureDevOps.scenario.pullRequestStatus = status
    await openOverview(page)
    for (const testId of [
      'edit-title',
      'edit-description',
      'link-work-item',
      'unlink-work-item',
      'add-label',
      'remove-label',
      'merge-action-mark-draft',
      'merge-action-publish',
    ]) {
      await expect(page.getByTestId(testId)).toHaveCount(0)
    }
    await expect(page.getByTestId('labels').getByText('retry')).toBeVisible()
    expect(problems.list).toEqual([])
  })
}

test('keyboard only: every editor opens, works and gives focus back', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  // Title.
  await page.getByTestId('edit-title').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('title-field')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('edit-title')).toBeFocused()
  // Description.
  await page.getByTestId('edit-description').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Pull request description' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('edit-description')).toBeFocused()
  // Work items: arrows move, Enter chooses.
  await page.getByTestId('link-work-item').focus()
  await page.keyboard.press('Enter')
  const search = page.getByRole('combobox', { name: 'Search work items' })
  await expect(search).toBeFocused()
  await expect(page.getByRole('option')).toHaveCount(3)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('option').nth(2)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="work-item"][data-id="4105"]')).toBeVisible()
  await expect(page.getByTestId('link-work-item')).toBeFocused()
  // Labels: Esc closes and returns focus.
  await page.getByTestId('add-label').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Label name' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('add-label')).toBeFocused()
  expect(azureDevOps.workItemWrites).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('the editors render in both color schemes', async ({ page, problems }) => {
  await openOverview(page)
  for (const scheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.getByTestId('edit-title').click()
    await expect(page.getByTestId('title-field')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByTestId('edit-description').click()
    await expect(page.getByTestId('description-composer')).toBeVisible()
    await page.keyboard.press('Escape')
    const picker = await openPicker(page)
    await expect(picker.getByRole('option')).toHaveCount(3)
    await page.keyboard.press('Escape')
    await page.getByTestId('add-label').click()
    await expect(page.getByRole('textbox', { name: 'Label name' })).toBeVisible()
    await page.keyboard.press('Escape')
  }
  expect(problems.list).toEqual([])
})
