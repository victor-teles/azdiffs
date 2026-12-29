// Reviewing by behavior (Plans 021, 023 and 024): "Analyze changes" and its review on the
// Overview, commenting on its problems, and the guide in the Files sidebar. The AI tool is the fake `claude` of
// support/fake-ai, so these tests prove how an answer is checked, shown and followed, not
// how good a real model is.
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { REPOSITORY_ID, THREAD_TEXT } from './fixtures/pull-request-files.ts'
import {
  CLEAN_GUIDE,
  FLAWED_GUIDE,
  SEARCH_GUIDE,
  SEARCH_PATHS,
  UNVERIFIED_GUIDE,
  WHITESPACE_GUIDE,
} from './fixtures/review-guide.ts'
import { type DedicatedServer, startAzdiffs } from './support/azdiffs.ts'
import {
  type AzureDevOpsMock,
  attachmentUrl,
  FIXTURE,
  FIXTURE_USER,
  mockAzureDevOps,
  PNG,
} from './support/mock-azure-devops.ts'
import { test as base, expect, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

/** Tests that run the AI tool get a server of their own with the fake `claude`. */
const test = base.extend<{ server: DedicatedServer }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures from this pattern.
  server: async ({}, use, testInfo) => {
    const server = await startAzdiffs(`behavior-${testInfo.testId}`, 'azure-cli', { aiTools: true })
    await use(server)
    await server.stop()
  },
})

test.use({ viewport: { width: 1440, height: 1000 } })

/** The page comes back from another tab: what may have changed is read again. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))

const runs = (server: DedicatedServer): number =>
  readFileSync(server.claude.runs, 'utf8').split('\n').filter(Boolean).length

/** A file's item in the diff (CodeView renders each file in its own container). */
const fileItem = (page: Page, path: string) =>
  page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })

const line = (page: Page, path: string, side: 'addition' | 'deletion', text: string) =>
  fileItem(page, path).locator(`[data-line-type="change-${side}"]`, { hasText: text }).last()

async function openOverview(page: Page, origin: string): Promise<void> {
  await page.goto(withKey(`${origin}${PR_PATH}`))
  await expect(page.getByTestId('description')).toBeVisible()
}

/** Opens the Overview of the fictional search change and analyzes it. */
async function analyze(page: Page, server: DedicatedServer, guide: unknown): Promise<void> {
  server.setClaude('ok', guide)
  await openOverview(page, server.origin)
  await page.getByRole('button', { name: 'Analyze changes' }).click()
  await expect(page.getByTestId('review-card')).toBeVisible()
}

/** This file gets its diff at once; the others, above and below it, a second later. */
const delayOtherDiffs = (page: Page, path: string) =>
  page.addInitScript((first) => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: object) {
      const late = 'job' in message && !JSON.stringify(message).includes(first)
      if (late) setTimeout(() => post.call(this, message), 1000)
      else post.call(this, message)
    }
  }, path)

/** Every file has its final height. */
async function everyDiffLoaded(page: Page): Promise<void> {
  await expect(page.getByTestId('diff-totals')).toHaveAttribute('data-partial', 'false')
  await page.waitForTimeout(300)
}

const behavior = (page: Page, title: string) =>
  page.getByTestId('behavior').filter({ hasText: title })
const problem = (page: Page, text: string) => page.getByTestId('problem').filter({ hasText: text })
const openBehavior = (page: Page, title: string) =>
  behavior(page, title)
    .getByRole('button', { name: new RegExp(title) })
    .click()
const tag = (page: Page, title: string) => behavior(page, title).getByTestId('tag')

test.describe('the review', () => {
  test.beforeEach(({ azureDevOps }) => {
    azureDevOps.scenario.files.search = true
  })

  test('one click shows the problems first, and each leads to the exact line and back', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    // Going back to the review leaves Files before everything there has loaded.
    problems.allow(/net::ERR_ABORTED/)
    server.setClaude('ok', SEARCH_GUIDE)
    await openOverview(page, server.origin)
    await expect(page.getByRole('button', { name: 'Analyze changes' })).toBeVisible()
    await expect(page.getByTestId('summary-provider')).toHaveText(
      "Sends this pull request's changed files to Anthropic (Claude Code)",
    )
    // Nothing is read or run before the click.
    expect(runs(server)).toBe(0)
    expect(azureDevOps.content.total).toBe(0)

    await page.getByRole('button', { name: 'Analyze changes' }).click()
    const card = page.getByTestId('review-card')
    await expect(card).toBeFocused()
    await expect(card.getByTestId('headline')).toHaveText('2 problems found. 2 left to decide.')
    await expect(card).toContainText('An AI read the code and ran nothing')
    await expect(card.getByTestId('guide-footer')).toContainText(
      'Claude Code · Opus 5.6 · for update 2',
    )
    await expect(card.getByTestId('guide-partial')).toHaveCount(0)
    const prompt = readFileSync(server.claude.prompt, 'utf8')
    expect(prompt).toContain(`+++ b/${SEARCH_PATHS.filters}`)
    // Neither the discussion nor the skipped files are sent.
    expect(prompt).not.toContain('General discussion about the whole pull request')
    expect(prompt).not.toContain('lockfileVersion')

    // Each problem is one example: the steps with their values, then right against wrong.
    const found = card.getByTestId('problem')
    await expect(found.getByRole('heading')).toHaveText([
      'Clearing the filters moves Ana to another workspace',
      'A slow search replaces newer results',
      'The keyboard focus goes back to the top of the page',
    ])
    const workspace = found.first()
    await expect(workspace).toContainText('High impact')
    await expect(workspace).toContainText('filters.ts:42')
    await expect(workspace).toContainText('Ana works in Finance.')
    await expect(workspace.getByRole('listitem')).toHaveText([
      '1Ana presses Clear filtersworkspace: Finance',
      '2Every filter gets its default valueworkspace: Sales',
      '3The page searches again120 results of Sales',
    ])
    await expect(workspace.getByRole('definition')).toHaveText([
      'All results of Finance',
      'All results of Sales',
    ])
    // The fix, as code in the place of the line.
    await expect(workspace).toContainText('Keep filters.workspace when the filters are cleared.')
    await expect(workspace.getByTestId('problem-code').locator('> span')).toHaveText([
      '− clear: () => setFilters(defaultFilters),',
      '+ clear: () => setFilters({ ...defaultFilters, workspace: filters.workspace }),',
    ])
    // What the code does not prove is apart, and says what it depends on.
    const questions = card.getByTestId('questions')
    await expect(questions.getByTestId('problem')).toHaveCount(1)
    await expect(questions.getByTestId('problem-assumes')).toHaveText(
      'Only if: The page moves the focus nowhere else after a search.',
    )
    await expect(found.nth(1).getByTestId('problem-assumes')).toHaveCount(0)

    // What changed comes after, closed.
    await expect(card.getByTestId('what-changed')).toContainText('What changed (2)')
    const search = behavior(page, 'Recover from an empty search')
    const audit = behavior(page, 'Record why an entry was written')
    await expect(search).toHaveAttribute('data-open', 'false')
    await expect(audit).toHaveAttribute('data-open', 'false')
    await expect(tag(page, 'Recover from')).toHaveText('2 problems')
    await expect(tag(page, 'Record why')).toHaveText('')
    await openBehavior(page, 'Recover from')

    // Its situations, before and after, in words and not only with a sign.
    const cases = search.getByTestId('case')
    await expect(cases).toHaveCount(3)
    await expect(cases.nth(0).getByRole('cell')).toHaveText([
      'An empty page',
      '✓better: A button clears the filters',
    ])
    await expect(cases.nth(1)).toHaveAttribute('data-change', 'worse')
    await expect(cases.nth(1)).toContainText('problem: The default workspace is selected')
    await expect(cases.nth(2).getByRole('cell').last()).toHaveText('Same')
    await expect(cases.nth(2)).toContainText('Inferred')
    await expect(search.getByTestId('try-it')).toContainText('press Clear filters')

    // The map and the rest wait for a click.
    for (const view of ['review-map', 'review-list', 'story']) {
      await expect(card.getByTestId(view)).toHaveCount(0)
    }

    // What the tool did not see is still listed, and opens.
    const other = card.getByTestId('other-files')
    await expect(other.getByTestId('tag')).toHaveText('1 not analyzed')
    await other.getByRole('button', { name: /2 files in no behavior/ }).click()
    await expect(
      other.getByTestId('file-row').filter({ hasText: SEARCH_PATHS.image }),
    ).toContainText('A binary file. The AI tool did not see it.')
    await expect(
      other.getByTestId('file-row').filter({ hasText: SEARCH_PATHS.lock }),
    ).toContainText('Generated file, left out on purpose.')

    // The line: a link without any of it, the guide in the sidebar, the line on screen.
    await workspace.getByTestId('problem-code-link').click()
    await expect(page).toHaveURL(`${server.origin}${PR_PATH}/files?panel=guide`)
    await expect(page.getByTestId('guide-panel')).toBeVisible()
    const added = line(page, SEARCH_PATHS.filters, 'addition', 'setFilters(defaultFilters)')
    await expect(added).toBeInViewport()
    await expect(added).toHaveAttribute('data-guide-line', 'cited')
    await expect(page.locator('[data-line][data-guide-line]')).toHaveText([
      'return {',
      'clear: () => setFilters(defaultFilters),',
      '}',
    ])
    await expect(page.getByTestId('jump-notice')).toHaveCount(0)

    // Back finds the review as it was; another point leads to the old side of a file.
    await page.goBack()
    await expect(other).toHaveAttribute('data-open', 'true')
    await found.nth(1).getByTestId('problem-code-link').click()
    await expect(
      line(page, SEARCH_PATHS.load, 'deletion', 'show(await request(query, controller.signal))'),
    ).toBeInViewport()

    expect(runs(server)).toBe(1)
    expect(azureDevOps.writes).toEqual([])
    const stored = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]),
    )
    expect(stored).not.toContain('defaultFilters')
    expect(stored).not.toContain('workspace')
    expect(problems.list).toEqual([])
  })

  test('a comment goes to its line at once, only when sent, and keeps the text if it fails', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    problems.allow(/500|Internal Server Error|net::ERR_ABORTED/)
    await analyze(page, server, SEARCH_GUIDE)
    const workspace = page.getByTestId('problem').nth(0)
    await workspace.getByTestId('problem-comment').click()
    const composer = page.getByTestId('problem-composer')
    const field = composer.getByRole('textbox')
    await expect(field).toBeFocused()
    // Nothing in a suggested text may refer to a work item.
    await expect(field).toHaveValue(
      [
        'Clearing the filters also resets the workspace. Can `clear` keep `filters.workspace`? See \\#12 and @ana.',
        '',
        '```suggestion',
        '    clear: () => setFilters({ ...defaultFilters, workspace: filters.workspace }),',
        '```',
      ].join('\n'),
    )
    await expect(workspace).toContainText('It is published as soon as you send it.')
    expect(azureDevOps.writes).toEqual([])
    await expect(page.getByTestId('sent')).toHaveCount(0)

    // Cancel gives the button its focus back.
    await composer.getByRole('button', { name: 'Cancel' }).click()
    await expect(workspace.getByTestId('problem-comment')).toBeFocused()
    await page.keyboard.press('Enter')
    await field.fill('Please keep the workspace.')

    azureDevOps.scenario.failWrites = { status: 500, times: 1 }
    await composer.getByRole('button', { name: 'Comment', exact: true }).click()
    await expect(composer.getByRole('alert')).toBeVisible()
    await expect(field).toHaveValue('Please keep the workspace.')
    await expect(workspace).toHaveAttribute('data-state', 'open')
    await expect(page.getByTestId('headline')).toContainText('2 left to decide.')

    azureDevOps.writes.length = 0
    await composer.getByRole('button', { name: 'Comment', exact: true }).click()
    await expect(workspace).toHaveAttribute('data-state', 'commented')
    await expect(workspace).toBeFocused()
    await expect(page.getByTestId('headline')).toContainText('1 left to decide.')
    await expect.poll(() => azureDevOps.writes.length).toBe(1)
    expect(azureDevOps.writes[0]).toMatchObject({
      method: 'POST',
      body: {
        comments: [{ content: 'Please keep the workspace.' }],
        threadContext: {
          filePath: `/${SEARCH_PATHS.filters}`,
          rightFileStart: { line: 42 },
          rightFileEnd: { line: 42 },
        },
        pullRequestThreadContext: { iterationContext: { secondComparingIteration: 2 } },
      },
    })

    // The old side of a file, and a problem whose comment the page words itself.
    await page.getByTestId('problem').nth(1).getByTestId('problem-comment').click()
    await composer.getByRole('button', { name: 'Comment', exact: true }).click()
    await expect(page.getByTestId('problem').nth(1)).toHaveAttribute('data-state', 'commented')
    await expect.poll(() => azureDevOps.writes.length).toBe(2)
    expect(azureDevOps.writes[1]?.body).toMatchObject({
      threadContext: {
        filePath: `/${SEARCH_PATHS.load}`,
        leftFileStart: { line: 20 },
        leftFileEnd: { line: 20 },
      },
    })
    await page.getByTestId('problem').nth(2).getByTestId('problem-comment').click()
    await expect(field).toHaveValue(
      'The keyboard focus goes back to the top of the page\n\nMove the focus to the list of results.',
    )
    await composer.getByRole('button', { name: 'Comment', exact: true }).click()
    await expect(page.getByTestId('headline')).toHaveText(
      '2 problems found. Nothing left to decide.',
    )

    // Handing it over is another click, and a vote.
    const sent = page.getByTestId('sent')
    await expect(sent).toContainText('3 comments of yours on these problems')
    await expect.poll(() => azureDevOps.writes.length).toBe(3)
    await sent.getByTestId('wait-for-author').click()
    await expect(sent.getByTestId('waiting')).toBeVisible()
    await expect.poll(() => azureDevOps.writes.at(-1)?.body).toEqual({ vote: -5 })
    await sent.getByTestId('copy-feedback').click()
    const dialog = page.getByRole('dialog', { name: 'Copy feedback' })
    await expect(dialog.getByRole('checkbox', { name: /^Please keep the workspace/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // A new analysis of the same update knows them; the thread is in the code too.
    await page.getByTestId('regenerate-guide').click()
    await expect.poll(() => runs(server)).toBe(2)
    await expect(page.getByTestId('review-card')).toBeVisible()
    await expect(page.getByTestId('problem').first()).toHaveAttribute('data-state', 'commented')
    await page.getByTestId('problem-comment-link').first().click()
    await expect(
      fileItem(page, SEARCH_PATHS.filters).getByText('Please keep the workspace.'),
    ).toBeVisible()
    expect(problems.list).toEqual([])
  })

  test('set aside and take back are notes, never a write', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    await analyze(page, server, SEARCH_GUIDE)
    const workspace = page.getByTestId('problem').nth(0)
    await workspace.getByTestId('problem-dismiss').click()
    await expect(workspace).toHaveAttribute('data-state', 'dismissed')
    await expect(workspace).toBeFocused()
    await expect(tag(page, 'Recover from')).toHaveText('1 problem')
    await expect(page.getByTestId('headline')).toHaveText('2 problems found. 1 left to decide.')
    await workspace.getByTestId('problem-reopen').click()
    await expect(workspace).toHaveAttribute('data-state', 'open')
    await workspace.getByTestId('problem-dismiss').click()

    // A dismissed problem also leaves the counts on the map.
    const search = behavior(page, 'Recover from')
    await openBehavior(page, 'Recover from')
    await search.getByTestId('extra-map').click()
    const steps = search.getByTestId('map-step')
    await expect(steps.filter({ hasText: 'Reload results' })).toContainText('1 problem')
    await expect(steps.filter({ hasText: 'Clear filters' })).not.toContainText('problem')

    // A new analysis starts over.
    await page.getByTestId('regenerate-guide').click()
    await expect.poll(() => runs(server)).toBe(2)
    await expect(tag(page, 'Recover from')).toHaveText('2 problems')
    await expect(page.getByTestId('review-map')).toHaveCount(0)
    expect(azureDevOps.writes).toEqual([])
    expect(problems.list).toEqual([])
  })

  test('the map and the files say the same, on request and from the keyboard', async ({
    page,
    server,
    problems,
  }) => {
    await analyze(page, server, SEARCH_GUIDE)
    const search = behavior(page, 'Recover from')
    const map = search.getByTestId('review-map')
    await openBehavior(page, 'Recover from')
    await search.getByTestId('extra-map').focus()
    await page.keyboard.press('Enter')
    await expect(map).toHaveAttribute('data-direction', 'across')
    for (const relation of ['calls', 'supplies', 'tests']) {
      await expect(map.getByText(relation, { exact: true })).toBeVisible()
    }
    // The table stays.
    await expect(search.getByTestId('cases')).toBeVisible()

    // Enter on a step shows why it matters and what it is connected to.
    await search.getByTestId('map-step').filter({ hasText: 'Reset test' }).focus()
    await page.keyboard.press('Enter')
    const detail = search.getByTestId('step-detail')
    await expect(detail).toContainText('Describes the reset of one filter.')
    await expect(detail).toContainText(SEARCH_PATHS.test)
    await expect(detail).toContainText('tests Clear filters')

    // The files keep the selection and name every relation from both ends.
    await search.getByTestId('extra-files').click()
    await expect(map).toHaveCount(0)
    const rows = search.getByTestId('list-step')
    await expect(rows).toHaveCount(4)
    await expect(rows.nth(3)).toHaveAttribute('aria-pressed', 'true')
    await expect(rows.nth(0)).toContainText('calls Clear filters')
    await expect(rows.nth(1)).toContainText('called by Empty state')
    await expect(rows.nth(1)).toContainText('supplies data to Reload results')
    await expect(rows.nth(1)).toContainText('tested by Reset test')
    await expect(rows.nth(2)).toContainText('gets data from Clear filters')
    await detail.getByRole('button', { name: 'Clear filters' }).click()
    await expect(rows.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await search.getByTestId('extra-files').click()
    await expect(rows).toHaveCount(0)

    // One file and no relation: there is no map to offer, so no button that does nothing.
    await behavior(page, 'Record why')
      .getByRole('button', { name: /Record why/ })
      .click()
    await expect(behavior(page, 'Record why').getByTestId('extra-files')).toBeVisible()
    await expect(behavior(page, 'Record why').getByTestId('extra-map')).toHaveCount(0)
    await expect(behavior(page, 'Record why').getByTestId('extra-story')).toHaveCount(0)

    // At every width there is a map, and only it may scroll sideways.
    await search.getByTestId('extra-map').click()
    for (const width of [1440, 1024, 700, 650]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(map.getByTestId('map-step')).toHaveCount(4)
      const card = page.getByTestId('review-card')
      expect(
        await card.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
        `${width}px`,
      ).toBe(true)
    }
    expect(runs(server)).toBe(1)
    expect(problems.list).toEqual([])
  })

  test('the model is chosen before a run, remembered, and named on what it made', async ({
    page,
    server,
    problems,
  }) => {
    server.setClaude('ok', SEARCH_GUIDE)
    await openOverview(page, server.origin)
    const picker = page.getByTestId('model-picker')
    await expect(picker).toHaveText('Default model')
    await picker.click()
    await expect(page.getByRole('menuitemradio')).toHaveText([
      'Default model',
      'Opus',
      'Sonnet',
      'Haiku',
    ])
    await page.getByRole('menuitemradio', { name: 'Sonnet' }).click()
    await expect(picker).toHaveText('Sonnet')
    // Choosing runs nothing.
    expect(runs(server)).toBe(0)
    await page.reload()
    await expect(picker).toHaveText('Sonnet')
    await page.getByTestId('analyze').click()
    const footer = page.getByTestId('guide-footer')
    await expect(footer).toContainText('Claude Code · Sonnet 5.6 · for update 2')

    // Another model for the next run; what is on screen keeps the name of its own.
    const again = page.getByTestId('review-card').getByTestId('model-picker')
    await again.click()
    await page.getByRole('menuitemradio', { name: 'Haiku' }).click()
    await expect(footer).toContainText('Sonnet 5.6')
    await page.getByTestId('regenerate-guide').click()
    await expect(footer).toContainText('Haiku 5.5')
    await again.click()
    await page.getByRole('menuitemradio', { name: 'Default model' }).click()
    await page.getByTestId('regenerate-guide').click()
    await expect(footer).toContainText('Opus 5.6')
    expect(runs(server)).toBe(3)
    expect(problems.list).toEqual([])
  })

  test('no problem is not a clearance, and passed checks change nothing', async ({
    page,
    server,
    azureDevOps,
  }) => {
    for (const evaluation of azureDevOps.state.evaluations) evaluation.status = 'approved'
    await analyze(page, server, CLEAN_GUIDE)
    const card = page.getByTestId('review-card')
    await expect(card.getByTestId('headline')).toHaveText('No problem found.')
    // With nothing to decide, the review starts at what changed.
    await expect(behavior(page, 'Recover from')).toHaveAttribute('data-open', 'true')
    await expect(card).toContainText('can be wrong or miss problems')
    await expect(card.getByTestId('unverified')).toHaveCount(0)
    await expect(card).not.toContainText(/approved|passed|safe/i)
    // The checks stay where they were, with their own source.
    await expect(page.getByTestId('checks')).toBeVisible()
  })

  test('only references that match the changes are shown', async ({ page, server }) => {
    await analyze(page, server, FLAWED_GUIDE)
    const card = page.getByTestId('review-card')
    await openBehavior(page, 'Recover from')
    await card.getByTestId('extra-map').click()
    await expect(card.getByTestId('map-step')).toHaveCount(4)
    await expect(card).not.toContainText('nowhere.ts')
    await expect(card.getByTestId('problem')).toHaveCount(1)
    await expect(card.getByTestId('guide-partial')).toHaveText(
      '5 items of the answer did not match the changes and were left out.',
    )
    // What the tool left out is still listed.
    await expect(card.getByTestId('other-files')).toContainText('3 files in no behavior')

    // Problems that point nowhere are not "nothing was found".
    server.setClaude('ok', UNVERIFIED_GUIDE)
    await card.getByTestId('regenerate-guide').click()
    await expect(card.getByTestId('unverified')).toContainText('none of them points to a line')
  })

  test('an unusable answer, Cancel and the summary stay apart', async ({
    page,
    server,
    problems,
  }) => {
    // The cancelled request is the page's own doing.
    problems.allow(/\/api\/ai\/summary/)
    server.setClaude('ok', 'Here is your map: it all looks good!')
    await openOverview(page, server.origin)
    const card = page.getByTestId('summary-card')
    await page.getByRole('button', { name: 'Analyze changes' }).click()
    await expect(card.getByRole('alert')).toContainText(
      'Claude Code answered, but the answer does not match the changes.',
    )
    await expect(page.getByTestId('review-card')).toHaveCount(0)

    server.setClaude('slow', SEARCH_GUIDE)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(card.getByRole('status')).toHaveText('Analyzing with Claude Code…')
    await expect.poll(() => runs(server)).toBe(1)
    await card.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Analyze changes' })).toBeVisible()

    // The summary still works on its own and comes with no review.
    server.setClaude('ok', SEARCH_GUIDE)
    await page.getByRole('button', { name: 'Summarize changes' }).click()
    await expect(card.getByTestId('summary-text')).toContainText('In short:')
    await expect(page.getByTestId('review-card')).toHaveCount(0)
    expect(runs(server)).toBe(1)
    expect(problems.list).toEqual([])
  })
})

test.describe('the guide in Files', () => {
  test.beforeEach(({ azureDevOps }) => {
    azureDevOps.scenario.files.search = true
  })

  test('walks every file once and shares the Viewed marks', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    await analyze(page, server, SEARCH_GUIDE)
    await page.getByTestId('start-guided-review').click()
    const guide = page.getByTestId('guide-panel')
    await expect(guide).toBeFocused()
    const files = guide.getByTestId('guide-file')
    expect(
      await files.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-path'))),
    ).toEqual([
      SEARCH_PATHS.empty,
      SEARCH_PATHS.filters,
      SEARCH_PATHS.load,
      SEARCH_PATHS.test,
      SEARCH_PATHS.audit,
      SEARCH_PATHS.image,
      SEARCH_PATHS.lock,
    ])
    await expect(files.nth(0)).toHaveAttribute('aria-current', 'true')
    await expect(guide.getByTestId('guide-other')).toContainText('binary')
    await expect(guide.getByTestId('guide-other')).toContainText('generated')
    await expect(guide.getByTestId('guide-progress')).toHaveText('0 of 7 viewed')

    // Marking a file in the diff is the only way to view it; the guide follows.
    const viewed = (path: string) =>
      fileItem(page, path).getByRole('checkbox', { name: `Viewed ${path}` })
    await viewed(SEARCH_PATHS.empty).click()
    await expect(guide.getByTestId('guide-progress')).toHaveText('1 of 7 viewed')
    await expect(files.nth(0)).toContainText('Viewed')
    await files.nth(1).click()
    await guide.getByTestId('next-unviewed').click()
    await expect(files.nth(2)).toHaveAttribute('aria-current', 'true')

    // A viewed file opens again and stays viewed.
    await files.nth(0).click()
    await expect(files.nth(0)).toHaveAttribute('aria-current', 'true')
    await expect(line(page, SEARCH_PATHS.empty, 'addition', 'Clear filters')).toBeInViewport()
    await expect(viewed(SEARCH_PATHS.empty)).toBeChecked()

    // A behavior opens its first unviewed file; a finding its line.
    await guide.getByRole('button', { name: /of: Recover from an empty search/ }).click()
    await expect(files.nth(1)).toHaveAttribute('aria-current', 'true')
    await guide.getByTestId('guide-finding').filter({ hasText: 'slow search' }).click()
    const cited = line(page, SEARCH_PATHS.load, 'deletion', 'controller.signal')
    await expect(cited).toBeInViewport()
    await expect(cited).toHaveAttribute('data-guide-line')
    await expect(page.locator('[data-line][data-guide-line]')).toHaveText([
      'show(await request(query, controller.signal))',
      '// load, line 21',
    ])
    await expect(page.locator('[data-guide-line][data-column-number]')).toHaveText(['20', '21'])
    await expect(cited).not.toHaveCSS('box-shadow', 'none')
    await expect(page.locator('[data-selected-line]')).toHaveCount(0)

    // Changing layouts keeps the mark. A new finding moves it; a file jump clears it.
    await page.keyboard.press('s')
    await expect(fileItem(page, SEARCH_PATHS.load).locator('pre[data-diff-type]')).toHaveAttribute(
      'data-diff-type',
      'single',
    )
    await expect(cited).toHaveAttribute('data-guide-line')
    await guide.getByTestId('guide-finding').filter({ hasText: 'another workspace' }).click()
    await expect(
      line(page, SEARCH_PATHS.filters, 'addition', 'setFilters(defaultFilters)'),
    ).toHaveAttribute('data-guide-line')
    await expect(page.locator('[data-guide-line][data-column-number]')).toHaveText([
      '41',
      '42',
      '43',
    ])
    await expect(page.locator('[data-line][data-guide-line]')).toHaveCount(3)
    await files.nth(1).click()
    await expect(page.locator('[data-guide-line]')).toHaveCount(0)

    // The tree is one click or `t` away, with its filter; the guide stays available.
    await page.getByTestId('show-tree').click()
    await expect(guide).toHaveCount(0)
    await expect(page.locator('file-tree-container')).toBeVisible()
    await page.getByTestId('show-guide').click()
    await expect(guide).toBeVisible()
    await page.keyboard.press('t')
    await expect(guide).toHaveCount(0)
    await expect(page.getByRole('searchbox')).toBeFocused()
    expect(runs(server)).toBe(1)
    expect(azureDevOps.writes).toEqual([])
    expect(problems.list).toEqual([])
  })

  test('a link without a guide, an earlier update and a push fall back to the tree', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    problems.allow(/net::ERR_ABORTED/)
    await analyze(page, server, SEARCH_GUIDE)
    await page.getByTestId('start-guided-review').click()
    await expect(page.getByTestId('guide-panel')).toBeVisible()

    // Comparing with an earlier update: the guide does not describe that.
    await page.getByRole('button', { name: 'View options' }).click()
    await page.getByTestId('since-select').selectOption('1')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('guide-fallback')).toContainText('The guide covers all changes.')
    await page.getByRole('button', { name: 'Show all changes' }).click()
    await expect(page.getByTestId('guide-panel')).toBeVisible()

    // Update 3 arrives; once the list of updates is old, the next visit finds it.
    await page.getByTestId('back-to-overview').click()
    azureDevOps.scenario.files.iterations = 3
    await page.clock.setSystemTime(Date.now() + 60_000)
    await page.getByTestId('review-changes').click()
    await expect(page.getByTestId('viewed-count')).toContainText('/ 7')
    await expect(page.getByTestId('show-guide')).toHaveCount(0)
    await page.getByTestId('back-to-overview').click()
    await expect(page.getByRole('button', { name: 'Analyze changes' })).toBeVisible()
    await expect(page.getByTestId('review-card')).toHaveCount(0)
    expect(runs(server)).toBe(1)

    // A cold link asks for a guide that is not there.
    for (const path of [PR_PATH, PR_PATH.replace('/Fixture%20Project', '')]) {
      await page.goto(withKey(`${server.origin}${path}/files?panel=guide`))
      await expect(page.getByTestId('guide-fallback')).toContainText(
        'There is no analysis of this update here.',
      )
      await expect(page.locator('file-tree-container')).toBeVisible()
    }
    await page
      .getByTestId('guide-fallback')
      .getByRole('link', { name: 'Analyze on the Overview' })
      .click()
    await page.getByRole('button', { name: 'Analyze changes' }).click()
    // The finding's line changed in update 3: its reference is left out.
    await expect(page.getByTestId('problem')).toHaveCount(2)
    await page.getByTestId('start-guided-review').click()
    await expect(page.getByTestId('guide-panel')).toBeVisible()
    expect(runs(server)).toBe(2)
    expect(problems.list).toEqual([])
  })
})

test('a problem on a hidden whitespace change waits for the reviewer', async ({
  page,
  server,
  azureDevOps,
}) => {
  azureDevOps.scenario.files.whitespace = true
  await page.addInitScript(() => {
    localStorage.setItem('azdiffs:files-view', JSON.stringify({ whitespace: 'hide' }))
  })
  await analyze(page, server, WHITESPACE_GUIDE)
  // The thread cards above the line arrive after every diff and push it down.
  const threads = page.waitForResponse(/\/threads\?\$iteration=/)
  await page.route(/\/threads\?\$iteration=/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fallback()
  })
  await page.getByTestId('problem-code-link').click()
  const notice = page.getByTestId('jump-notice')
  await expect(notice).toContainText('The cited line is hidden: only its whitespace changed.')
  await expect(page.locator('[data-guide-line]')).toHaveCount(0)
  const retry = fileItem(page, 'src/client/retry.ts')
  await expect(retry.locator('[data-line-type="change-addition"]').first()).toBeVisible()
  await notice.getByRole('button', { name: 'Show whitespace changes in this file' }).click()
  await expect(notice).toHaveCount(0)
  const cited = line(page, 'src/client/retry.ts', 'addition', 'setting10 = 10')
  await expect(cited).toBeInViewport()
  await threads
  await everyDiffLoaded(page)
  await expect(cited).toBeInViewport()
  await expect(cited).toHaveAttribute('data-guide-line')
  // Only this file: the reviewer's setting stays.
  expect(await page.evaluate(() => localStorage.getItem('azdiffs:files-view'))).toContain('hide')
})

test('a jump stays on its line while the other files load, until the reviewer acts', async ({
  page,
  server,
  azureDevOps,
}) => {
  azureDevOps.scenario.files.search = true
  await delayOtherDiffs(page, SEARCH_PATHS.load)
  await page.setViewportSize({ width: 1440, height: 700 })
  await analyze(page, server, SEARCH_GUIDE)
  const cited = line(page, SEARCH_PATHS.load, 'deletion', 'controller.signal')
  const above = line(page, SEARCH_PATHS.filters, 'addition', 'setFilters(defaultFilters)')
  const jump = async () => {
    await problem(page, 'A slow search replaces').getByTestId('problem-code-link').click()
    await expect(cited).toBeInViewport()
    await expect(above).toHaveCount(0)
  }
  await jump()
  await everyDiffLoaded(page)
  await expect(cited).toBeInViewport()

  // The same jump again, but now the reviewer starts to read from the top.
  await page.goto('about:blank')
  await openOverview(page, server.origin)
  await page.getByRole('button', { name: 'Analyze changes' }).click()
  await jump()
  await page.mouse.move(800, 300)
  await page.mouse.wheel(0, -100)
  await everyDiffLoaded(page)
  await expect(cited).not.toBeInViewport()
})

test.describe('compare screenshots', () => {
  const image = (name: string, alt: string) => `![${alt}](${attachmentUrl(name)})`

  function describeWith(azureDevOps: AzureDevOpsMock, ...lines: string[]): void {
    azureDevOps.state.pullRequest.description = lines.join('\n\n')
  }

  const reads = (azureDevOps: AzureDevOpsMock, name: string): number =>
    azureDevOps.requests.filter((request) => request.startsWith(`GET ${attachmentUrl(name)}?`))
      .length

  test('two of three images, swapped, zoomed and discussed without a write', async ({
    page,
    azureDevOps,
    problems,
  }) => {
    for (const name of ['a.png', 'b.png', 'c.png']) azureDevOps.state.attachmentFiles[name] = PNG
    describeWith(
      azureDevOps,
      'The empty state.',
      image('a.png', 'Before'),
      image('b.png', 'After'),
      image('a.png', 'Before, again'),
      image('c.png', ''),
    )
    // A comment that was never sent stays as it is.
    await page.goto(withKey(`${PR_PATH}?section=discussion`))
    await page.getByTestId('pull-request-comment-opener').click()
    const composer = page.getByTestId('pull-request-composer').getByRole('textbox')
    await composer.fill('The button moved')
    await page.getByTestId('tab-description').click()

    const open = page.getByTestId('compare-screenshots')
    await open.click()
    const dialog = page.getByRole('dialog', { name: 'Compare screenshots' })
    await expect(dialog).toContainText('From PR description')
    await expect(dialog).toContainText('They do not say which version of the code they show.')
    const a = dialog.getByRole('combobox', { name: 'Image A' })
    const b = dialog.getByRole('combobox', { name: 'Image B' })
    await expect(a.locator('option')).toHaveText(['1. Before', '2. After', '3. Image 3'])
    await expect(dialog.getByTestId('screenshot-A').getByRole('img')).toHaveAttribute(
      'alt',
      'Before',
    )
    await expect(dialog.getByTestId('screenshot-B').getByRole('img')).toHaveAttribute(
      'alt',
      'After',
    )
    await dialog.getByRole('button', { name: 'Swap sides' }).click()
    await expect(a).toHaveValue(attachmentUrl('b.png'))
    await expect(b).toHaveValue(attachmentUrl('a.png'))
    // Choosing the other side's image trades places: never the same one twice.
    await a.selectOption({ label: '1. Before' })
    await expect(b).toHaveValue(attachmentUrl('b.png'))
    await b.selectOption({ label: '3. Image 3' })
    await expect(dialog.getByTestId('screenshot-B').getByRole('img')).toHaveAttribute(
      'alt',
      'Image 3',
    )

    // Zoom opens over the dialog and Esc closes one at a time.
    await dialog.getByRole('link', { name: 'Preview Before' }).click()
    await expect(page.getByTestId('image-preview')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('image-preview')).toHaveCount(0)
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(open).toBeFocused()

    // Opened again it starts over; Discuss leads to the comment as it was left.
    await open.click()
    await expect(a).toHaveValue(attachmentUrl('a.png'))
    await expect(b).toHaveValue(attachmentUrl('b.png'))
    await dialog.getByRole('button', { name: 'Discuss' }).click()
    await expect(page).toHaveURL(/section=discussion/)
    await expect(composer).toBeFocused()
    await expect(composer).toHaveValue('The button moved')

    for (const name of ['a.png', 'b.png', 'c.png']) expect(reads(azureDevOps, name)).toBe(1)
    expect(azureDevOps.writes).toEqual([])
    expect(problems.list).toEqual([])
  })

  test('one image, copies, links elsewhere and a disguised SVG make no pair', async ({
    page,
    azureDevOps,
    problems,
  }) => {
    const elsewhere: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('example.test')) elsewhere.push(request.url())
    })
    azureDevOps.state.attachmentFiles['a.png'] = PNG
    azureDevOps.state.attachmentFiles['fake.png'] = Buffer.from('<svg onload="alert(1)"/>')
    describeWith(
      azureDevOps,
      image('a.png', 'Only one'),
      image('a.png', 'The same'),
      image('fake.png', 'Disguised'),
      '![External](https://example.test/b.png)',
      `\`\`\`md\n${image('example.png', 'In an example')}\n\`\`\``,
    )
    await page.goto(withKey(PR_PATH))
    await expect(page.getByRole('img', { name: 'Only one' })).toBeVisible()
    await expect.poll(() => reads(azureDevOps, 'fake.png')).toBe(1)
    await expect(page.getByTestId('compare-screenshots')).toHaveCount(0)
    expect(reads(azureDevOps, 'example.png')).toBe(0)
    expect(elsewhere).toEqual([])

    // Text only: nothing at all.
    describeWith(azureDevOps, 'Only words.')
    await comeBack(page)
    await expect(page.getByTestId('description')).toContainText('Only words.')
    await expect(page.getByTestId('compare-screenshots')).toHaveCount(0)
    expect(problems.list).toEqual([])
  })

  test('an image that cannot be read keeps its link; a removed one ends the comparison', async ({
    page,
    azureDevOps,
  }) => {
    azureDevOps.state.attachmentFiles['a.png'] = PNG
    azureDevOps.state.attachmentFiles['b.png'] = PNG
    describeWith(
      azureDevOps,
      image('gone.png', 'Not readable'),
      image('a.png', 'Before'),
      image('b.png', 'After'),
    )
    await page.goto(withKey(PR_PATH))
    await page.getByTestId('compare-screenshots').click()
    const dialog = page.getByTestId('compare-dialog')
    const a = dialog.getByRole('combobox', { name: 'Image A' })
    // It starts with two that can be seen.
    await expect(a).toHaveValue(attachmentUrl('a.png'))
    await dialog.getByRole('combobox', { name: 'Image B' }).selectOption({
      label: '1. Not readable',
    })
    await expect(dialog.getByTestId('screenshot-A').getByRole('img')).toBeVisible()
    await expect(dialog.getByTestId('screenshot-B')).toContainText('could not be loaded')
    await expect(
      dialog.getByTestId('screenshot-B').getByRole('link', { name: 'Open it in Azure DevOps' }),
    ).toHaveAttribute('href', attachmentUrl('gone.png'))

    // The chosen image leaves the description: back to two that are there, then to none.
    describeWith(azureDevOps, image('b.png', 'After'), image('a.png', 'Before'))
    await comeBack(page)
    await expect(a).toHaveValue(attachmentUrl('b.png'))
    describeWith(azureDevOps, image('b.png', 'After'))
    await comeBack(page)
    await expect(dialog).toHaveCount(0)
    await expect(page.getByTestId('compare-screenshots')).toHaveCount(0)
    expect(azureDevOps.writes).toEqual([])
  })
})

test.describe('the review point', () => {
  const key = (viewer: string) =>
    `azdiffs:review-point:${FIXTURE.organization}:${REPOSITORY_ID}:${FIXTURE.pullRequestId}:${viewer}`
  const stored = (page: Page) => page.evaluate((name) => localStorage.getItem(name), key(USER))
  const USER = FIXTURE_USER.id

  /** The "Review point" part of the Files tab's View options (opened if needed). */
  async function reviewPoint(page: Page) {
    const options = page.getByRole('dialog', { name: 'View options' })
    if ((await options.count()) === 0) {
      await page.getByRole('button', { name: 'View options' }).click()
    }
    return options.getByTestId('review-point')
  }

  async function openFiles(page: Page, search = ''): Promise<void> {
    await page.goto(withKey(`${PR_PATH}/files${search}`))
    await expect(page.getByTestId('viewed-count')).toBeVisible()
  }

  /** Puts a point in this browser before the page starts. */
  const seed = (page: Page, iterationId: number, sourceCommit: string, viewer = USER) =>
    page.addInitScript(
      ([name, value]) => localStorage.setItem(name as string, value as string),
      [key(viewer), JSON.stringify({ version: 1, iterationId, sourceCommit })],
    )

  test('update 3 is saved; after update 5 one click compares 3 to 5', async ({
    page,
    azureDevOps,
    problems,
  }) => {
    problems.allow(/net::ERR_ABORTED/)
    azureDevOps.scenario.files.iterations = 3
    await openFiles(page)
    const point = await reviewPoint(page)
    await expect(point.getByRole('status')).toHaveText('Review point: Not saved')
    await expect(point).toContainText('Compare future pushes with update 3 on this browser.')
    await expect(point).toContainText('6 of 6 files in this comparison are not viewed yet.')
    expect(await stored(page)).toBeNull()
    await point.getByRole('button', { name: 'Save review point' }).click()
    await expect(point.getByRole('status')).toHaveText('Review point: Update 3, the latest one')
    await expect(point.getByRole('button', { name: 'Clear the review point' })).toBeFocused()
    await expect(point.getByTestId('since-review-point')).toHaveCount(0)
    expect(JSON.parse((await stored(page)) as string)).toEqual({
      version: 1,
      iterationId: 3,
      sourceCommit: '3'.repeat(40),
    })

    // Nothing new yet, so nothing to offer on the Overview.
    await page.goto(PR_PATH)
    await expect(page.getByTestId('review-changes')).toBeVisible()
    await expect(page.getByTestId('changed-files')).toContainText('6 files changed')
    await expect(page.getByTestId('since-review-point')).toHaveCount(0)

    azureDevOps.scenario.files.iterations = 5
    await page.reload()
    const link = page.getByTestId('since-review-point')
    await expect(link).toHaveText('Since my review · update 3')
    azureDevOps.requests.length = 0
    await link.click()
    await expect(page).toHaveURL(/\/files\?since=3$/)
    const retry = fileItem(page, 'src/client/retry.ts')
    await expect(line(page, 'src/client/retry.ts', 'addition', 'cap = 8')).toBeVisible()
    await expect(line(page, 'src/client/retry.ts', 'addition', 'quiet = false')).toBeVisible()
    // The old side is update 3, not the base.
    await expect(line(page, 'src/client/retry.ts', 'deletion', 'setting47 = 47')).toBeVisible()
    await expect(retry.locator('[data-line-type^="change-"]', { hasText: 'jitter' })).toHaveCount(0)
    const asked = (part: string) => azureDevOps.requests.some((request) => request.includes(part))
    expect(asked('/iterations/5/changes?')).toBe(true)
    expect(azureDevOps.requests.some((url) => /\/changes\?.*\$compareTo=3/.test(url))).toBe(true)
    expect(asked('/threads?$iteration=5&$baseIteration=3&')).toBe(true)

    // Where it compares from is in sight, with the way back to everything.
    const bar = page.getByTestId('since-review')
    await expect(bar).toContainText('Since my review: update 3 to update 5.')
    await expect(bar).not.toContainText('base changed')
    await bar.getByRole('button', { name: 'All changes' }).click()
    await expect(page).toHaveURL(/\/files$/)
    await expect(page.getByTestId('viewed-count')).toContainText('/ 6')
    await expect(bar).toHaveCount(0)
    await page.goBack()
    await expect(bar).toBeVisible()

    // Reading, marking and refreshing moved nothing; saving the version on screen does.
    expect(JSON.parse((await stored(page)) as string).iterationId).toBe(3)
    const again = await reviewPoint(page)
    await expect(again).toContainText('Compare future pushes with update 5 on this browser.')
    await again.getByRole('button', { name: 'Save review point' }).click()
    expect(JSON.parse((await stored(page)) as string).iterationId).toBe(5)
    await expect(bar).toHaveCount(0)
    await again.getByRole('button', { name: 'Clear the review point' }).click()
    await expect(again.getByRole('status')).toHaveText('Review point: Not saved')
    expect(await stored(page)).toBeNull()
    expect(azureDevOps.writes).toEqual([])
    expect(problems.list).toEqual([])
  })

  test('a lost update and another commit under its number are refused, with a way out', async ({
    page,
    azureDevOps,
  }) => {
    azureDevOps.scenario.files.iterations = 5
    azureDevOps.scenario.files.editIterations = (list) => list.filter(({ id }) => id !== 3)
    await seed(page, 3, '3'.repeat(40))
    await page.goto(withKey(PR_PATH))
    const broken = page.getByTestId('review-point-broken')
    await expect(broken).toContainText('Your review point, update 3, is gone')
    await expect(page.getByTestId('since-review-point')).toHaveCount(0)
    // The full pull request stays as close as before.
    await expect(page.getByTestId('review-changes')).toBeVisible()

    azureDevOps.scenario.files.editIterations = (list) =>
      list.map((entry) =>
        entry.id === 3 ? { ...entry, sourceRefCommit: { commitId: '9'.repeat(40) } } : entry,
      )
    await openFiles(page)
    const point = await reviewPoint(page)
    await expect(point).toHaveAttribute('data-state', 'broken')
    await expect(point.getByTestId('since-review-point')).toHaveCount(0)
    await point.getByRole('button', { name: 'Clear the review point' }).click()
    await expect(point).toHaveAttribute('data-state', 'none')
    expect(azureDevOps.writes).toEqual([])
  })

  test('a rebase after the point is told, and no change between updates is no verdict', async ({
    page,
    azureDevOps,
  }) => {
    azureDevOps.scenario.files.iterations = 5
    azureDevOps.scenario.files.editIterations = (list) =>
      list.map((entry) => (entry.id === 4 ? { ...entry, reason: 'rebase' } : entry))
    await seed(page, 3, '3'.repeat(40))
    await page.route(/\/iterations\/5\/changes\?.*compareTo=3/, (route) =>
      route.fulfill({
        json: { changeEntries: [], nextSkip: 0, nextTop: 0 },
        headers: { 'access-control-allow-origin': '*' },
      }),
    )
    await openFiles(page, '?since=3')
    const bar = page.getByTestId('since-review')
    await expect(bar).toContainText("The branch's base changed after update 3")
    await expect(page.getByText('No file changes in this comparison')).toBeVisible()
    await expect(page.getByText(/Nothing changed between these updates/)).toBeVisible()
    await bar.getByRole('button', { name: 'All changes' }).click()
    await expect(page.getByTestId('viewed-count')).toContainText('/ 6')
  })

  test("another account's point stays out, and a manual comparison needs none", async ({
    page,
    azureDevOps,
  }) => {
    azureDevOps.scenario.files.iterations = 3
    await seed(page, 1, 'a'.repeat(40), '00000000-0000-4000-8000-00000000a11d')
    await openFiles(page)
    await expect(await reviewPoint(page)).toHaveAttribute('data-state', 'none')
    await page.getByTestId('since-select').selectOption('2')
    await expect(page).toHaveURL(/since=2/)
    await expect(page.getByTestId('since-review')).toHaveCount(0)
    // A commit on its own has no updates to compare.
    await page.goto(withKey(`${PR_PATH}/commits/${'1'.repeat(40)}`))
    await page.getByRole('button', { name: 'View options' }).click()
    await expect(page.getByRole('dialog', { name: 'View options' })).toBeVisible()
    await expect(page.getByTestId('review-point')).toHaveCount(0)
  })

  test('a browser that stores nothing keeps it for this tab and says so', async ({
    page,
    azureDevOps,
  }) => {
    await page.addInitScript(() => {
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (name.includes('review-point')) throw new DOMException('full', 'QuotaExceededError')
        setItem.call(this, name, value)
      }
    })
    await openFiles(page)
    const point = await reviewPoint(page)
    await point.getByRole('button', { name: 'Save review point' }).click()
    await expect(point).toContainText('This tab only: the browser did not store it.')
    azureDevOps.scenario.files.iterations = 3
    await page.clock.setSystemTime(Date.now() + 60_000)
    await page.keyboard.press('Escape')
    await page.getByTestId('back-to-overview').click()
    await expect(page.getByTestId('since-review-point')).toHaveText('Since my review · update 2')
  })

  test('a screen that is behind saves what it shows; other tabs follow', async ({
    page,
    context,
    azureDevOps,
  }) => {
    await openFiles(page)
    const point = await reviewPoint(page)
    await expect(point.getByTestId('save-review-point')).toBeEnabled()

    // Update 3 is out, but this page still shows update 2.
    azureDevOps.scenario.files.iterations = 3
    const other = await context.newPage()
    const otherMock = await mockAzureDevOps(other)
    otherMock.scenario.files.iterations = 3
    await other.goto(withKey(PR_PATH))
    await expect(other.getByTestId('changed-files')).toContainText('6 files changed')
    await expect(other.getByTestId('since-review-point')).toHaveCount(0)
    await point.getByRole('button', { name: 'Save review point' }).click()
    await expect(point.getByRole('status')).toHaveText('Review point: Update 2, the latest one')
    await expect(other.getByTestId('since-review-point')).toHaveText('Since my review · update 2')

    // Once this page knows update 3 it offers the comparison, and saves nothing by itself.
    await page.clock.setSystemTime(Date.now() + 60_000)
    await page.keyboard.press('Escape')
    await page.getByTestId('back-to-overview').click()
    await expect(page.getByTestId('since-review-point')).toHaveText('Since my review · update 2')
    await page.getByTestId('review-changes').click()
    await reviewPoint(page)
    await expect(point.getByTestId('since-review-point')).toBeVisible()
    await expect(point).toContainText('Compare future pushes with update 3 on this browser.')
    expect(JSON.parse((await stored(page)) as string).iterationId).toBe(2)
    await other.close()
  })
})

test.describe('copy feedback', () => {
  async function openDialog(page: Page) {
    await page.getByTestId('copy-feedback').click()
    const dialog = page.getByRole('dialog', { name: 'Copy feedback' })
    await expect(dialog).toBeVisible()
    return dialog
  }
  const openDiscussion = async (page: Page) => {
    await page.goto(withKey(`${PR_PATH}?section=discussion`))
    await expect(page.getByTestId('timeline')).toBeVisible()
  }

  test('only the chosen threads are in the preview and on the clipboard', async ({
    page,
    context,
    azureDevOps,
    problems,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openDiscussion(page)
    await page.getByTestId('pull-request-comment-opener').click()
    const composer = page.getByTestId('pull-request-composer').getByRole('textbox')
    await composer.fill('Not sent yet')

    const dialog = await openDialog(page)
    const preview = dialog.getByRole('textbox', { name: 'Text to copy' })
    const copy = dialog.getByRole('button', { name: 'Copy prompt' })
    const choices = dialog.getByTestId('feedback-thread')
    // Nothing is chosen for the reviewer; activity, resolved and deleted threads are no choice.
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
    await expect(preview).toHaveValue('')
    await expect(copy).toBeDisabled()
    const offered = await choices.evaluateAll((boxes) =>
      boxes.map((box) => Number(box.getAttribute('data-thread'))),
    )
    for (const id of [101, 102, 103, 104, 107]) expect(offered).toContain(id)
    for (const id of [105, 106, 108]) expect(offered).not.toContain(id)

    const before = azureDevOps.requests.length
    await dialog.getByRole('checkbox', { name: /^Should attempts come/ }).check()
    await dialog.getByRole('checkbox', { name: /^General discussion/ }).check()
    const text = await preview.inputValue()
    expect(text).toContain('Repository: Fixture Project/fixture-repo')
    expect(text).toContain('Pull request: 1234')
    expect(text).toContain('Source branch: feature/fixture-retry')
    expect(text).toContain(`Latest update: 2 (commit ${'1'.repeat(40)})`)
    expect(text).toContain('<feedback thread="101">')
    expect(text).toContain('src/client/retry.ts, line 30 (new version)')
    expect(text.indexOf(THREAD_TEXT.line)).toBeLessThan(text.indexOf(THREAD_TEXT.reply))
    expect(text).toContain('<feedback thread="107">')
    expect(text).toContain('Position reported by the thread: the whole pull request')
    for (const absent of [
      THREAD_TEXT.multiLine,
      THREAD_TEXT.leftSide,
      THREAD_TEXT.resolved,
      THREAD_TEXT.deleted,
      'Not sent yet',
      'Ada Reviewer',
      '127.0.0.1',
    ]) {
      expect(text).not.toContain(absent)
    }
    await expect(dialog.getByRole('status')).toContainText('Read the text before you share it')
    await copy.click()
    await expect(dialog.getByRole('status')).toHaveText('Copied.')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
    // Choosing and copying asked nobody anything.
    expect(azureDevOps.requests.length).toBe(before)

    // Closing forgets the choice and leaves the rest as it was.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('copy-feedback')).toBeFocused()
    await expect(composer).toHaveValue('Not sent yet')
    await openDialog(page)
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Select all' }).click()
    await expect(dialog.getByRole('checkbox', { checked: false })).toHaveCount(0)
    await expect(preview).toHaveValue(new RegExp(THREAD_TEXT.leftSide.replace('?', '\\?')))
    await dialog.getByRole('button', { name: 'Select none' }).click()
    await expect(copy).toBeDisabled()
    expect(azureDevOps.writes).toEqual([])
    expect(problems.list).toEqual([])
  })

  test('a thread resolved or edited meanwhile must be read again before copying', async ({
    page,
    azureDevOps,
  }) => {
    await openDiscussion(page)
    const dialog = await openDialog(page)
    const copy = dialog.getByRole('button', { name: 'Copy prompt' })
    const preview = dialog.getByRole('textbox', { name: 'Text to copy' })
    await dialog.getByRole('checkbox', { name: /^Should attempts come/ }).check()
    await dialog.getByRole('checkbox', { name: /^These three settings/ }).check()
    await expect(copy).toBeEnabled()

    const threadOf = (id: number) =>
      azureDevOps.state.threads.find((entry) => entry.id === id) as Record<string, unknown>
    threadOf(101).status = 'fixed'
    await comeBack(page)
    await expect(dialog.getByRole('status')).toContainText(
      '1 selected thread was resolved or deleted and left the selection.',
    )
    await expect(dialog.getByRole('checkbox', { name: /^Should attempts come/ })).toHaveCount(0)
    await expect(preview).not.toHaveValue(/Should attempts come/)
    await expect(copy).toBeDisabled()
    await dialog.getByRole('button', { name: 'I read the new text' }).click()
    await expect(copy).toBeEnabled()

    const [first] = threadOf(102).comments as { content: string }[]
    if (first !== undefined) first.content = 'These four settings belong together.'
    await comeBack(page)
    await expect(preview).toHaveValue(/These four settings/)
    await expect(dialog.getByRole('status')).toContainText('Read the text again.')
    await expect(copy).toBeDisabled()

    // A thread that was not chosen changes nothing here.
    await dialog.getByRole('button', { name: 'I read the new text' }).click()
    threadOf(103).status = 'closed'
    await comeBack(page)
    await expect(dialog.getByRole('checkbox', { name: /^Why was the old delay/ })).toHaveCount(0)
    await expect(copy).toBeEnabled()
    expect(azureDevOps.writes).toEqual([])
  })

  test('without clipboard access the text is selected for copying by hand', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () =>
        Promise.reject(new DOMException('denied', 'NotAllowedError'))
    })
    await openDiscussion(page)
    const dialog = await openDialog(page)
    await dialog.getByRole('checkbox', { name: /^General discussion/ }).check()
    await dialog.getByRole('button', { name: 'Copy prompt' }).click()
    await expect(dialog.getByRole('status')).toContainText('The browser refused to copy.')
    const preview = dialog.getByRole('textbox', { name: 'Text to copy' })
    await expect(preview).toBeFocused()
    expect(
      await preview.evaluate((field: HTMLTextAreaElement) =>
        field.value.slice(field.selectionStart, field.selectionEnd),
      ),
    ).toBe(await preview.inputValue())
  })

  test('copying waits for a comment that is being sent, and never includes it', async ({
    page,
    azureDevOps,
  }) => {
    azureDevOps.scenario.writeDelayMs = 2_500
    await openDiscussion(page)
    await page.getByTestId('pull-request-comment-opener').click()
    const composer = page.getByTestId('pull-request-composer')
    await composer.getByRole('textbox').fill('On its way')
    await composer.getByRole('button', { name: 'Comment', exact: true }).click()
    const dialog = await openDialog(page)
    await dialog.getByRole('checkbox', { name: /^General discussion/ }).check()
    await expect(dialog.getByRole('status')).toContainText('Copying waits for it.')
    await expect(dialog.getByRole('button', { name: 'Copy prompt' })).toBeDisabled()
    await expect(dialog.getByRole('checkbox', { name: /^On its way/ })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Copy prompt' })).toBeEnabled()
    await expect(dialog.getByRole('checkbox', { name: /^On its way/ })).not.toBeChecked()
  })
})
