// Reviewing by behavior (Plan 021): "Analyze changes" and its review map on the Overview,
// the findings, and the guide in the Files sidebar. The AI tool is the fake `claude` of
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
  await expect(page.getByTestId('review-map-card')).toBeVisible()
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

test.describe('the review map', () => {
  test.beforeEach(({ azureDevOps }) => {
    azureDevOps.scenario.files.search = true
  })

  test('one click makes one map, and its findings lead to the exact line and back', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    // Going back to the map leaves Files before everything there has loaded.
    problems.allow(/net::ERR_ABORTED/)
    server.setClaude('ok', SEARCH_GUIDE)
    await openOverview(page, server.origin)
    await expect(page.getByRole('button', { name: 'Analyze changes' })).toBeVisible()
    await expect(page.getByTestId('summary-provider')).toHaveText(
      "Sends this pull request's changes to Anthropic (Claude Code)",
    )
    // Nothing is read or run before the click.
    expect(runs(server)).toBe(0)
    expect(azureDevOps.content.total).toBe(0)

    await page.getByRole('button', { name: 'Analyze changes' }).click()
    const card = page.getByTestId('review-map-card')
    await expect(card).toBeVisible()
    await expect(card).toBeFocused()
    await expect(card.getByText('Inferred from the diff')).toBeVisible()
    await expect(card.getByRole('heading', { level: 3 }).first()).toHaveText(
      'When a search has no matches, can the user clear the filters and see results again?',
    )
    await expect(card.getByTestId('guide-counts')).toHaveText(
      '5 of 7 files grouped · 2 other · 5 analyzed · 2 skipped',
    )
    await expect(card.getByTestId('guide-footer')).toContainText('Claude Code · for update 2')
    await expect(card.getByTestId('guide-partial')).toHaveCount(0)
    const prompt = readFileSync(server.claude.prompt, 'utf8')
    expect(prompt).toContain(`+++ b/${SEARCH_PATHS.filters}`)
    // Neither the discussion nor the skipped files are sent.
    expect(prompt).not.toContain('General discussion about the whole pull request')
    expect(prompt).not.toContain('lockfileVersion')

    // The most serious finding is open and its step highlighted.
    const steps = card.getByTestId('map-step')
    await expect(steps).toHaveCount(4)
    const clear = steps.filter({ hasText: 'Clear filters' })
    await expect(clear).toHaveAttribute('aria-pressed', 'true')
    const findings = card.getByTestId('finding')
    await expect(findings.locator('button[aria-expanded]')).toContainText([
      'Clearing filters may lose the selected workspace',
      'A slow search may replace newer results',
      'Focus may disappear with the reset button',
    ])
    const detail = card.getByTestId('finding-detail')
    await expect(detail).toContainText('AI suggestion · needs verification')
    await expect(detail).toContainText('The refreshed results may come from the default workspace.')
    await expect(detail).toContainText('line 42, new version')
    await expect(detail.getByTestId('finding-quote')).toHaveText(
      '+ clear: () => setFilters(defaultFilters),',
    )

    // The line: a link without any of it, the guide in the sidebar, the line on screen.
    await detail.getByTestId('view-change').click()
    await expect(page).toHaveURL(`${server.origin}${PR_PATH}/files?panel=guide`)
    await expect(page.getByTestId('guide-panel')).toBeVisible()
    await expect(
      line(page, SEARCH_PATHS.filters, 'addition', 'setFilters(defaultFilters)'),
    ).toBeInViewport()
    await expect(page.getByTestId('jump-notice')).toHaveCount(0)

    // Back is the same place on the map; another finding leads to the old side of a file.
    await page.goBack()
    await expect(clear).toHaveAttribute('aria-pressed', 'true')
    await findings.nth(1).locator('button[aria-expanded]').click()
    await expect(steps.filter({ hasText: 'Reload results' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(detail).toContainText('line 20, old version')
    await detail.getByTestId('view-change').click()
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

  test('the map and the list say the same and work from the keyboard', async ({
    page,
    server,
    problems,
  }) => {
    await analyze(page, server, SEARCH_GUIDE)
    const card = page.getByTestId('review-map-card')
    const map = card.getByTestId('review-map')
    await expect(map).toHaveAttribute('data-direction', 'across')
    for (const relation of ['calls', 'supplies', 'tests']) {
      await expect(map.getByText(relation, { exact: true })).toBeVisible()
    }

    // Enter on a step shows why it matters and what it is connected to.
    await card.getByTestId('map-step').filter({ hasText: 'Reset test' }).focus()
    await page.keyboard.press('Enter')
    const detail = card.getByTestId('step-detail')
    await expect(detail).toContainText('Describes the reset of one filter.')
    await expect(detail).toContainText(SEARCH_PATHS.test)
    await expect(detail).toContainText('tests Clear filters')
    await expect(detail).toContainText('No findings')

    // The list keeps the selection and names every relation from both ends.
    await card.getByTestId('view-list').click()
    await expect(card.getByTestId('review-map')).toHaveCount(0)
    const rows = card.getByTestId('list-step')
    await expect(rows).toHaveCount(4)
    await expect(rows.nth(3)).toHaveAttribute('aria-pressed', 'true')
    await expect(rows.nth(0)).toContainText('calls Clear filters')
    await expect(rows.nth(1)).toContainText('called by Empty state')
    await expect(rows.nth(1)).toContainText('supplies data to Reload results')
    await expect(rows.nth(1)).toContainText('tested by Reset test')
    await expect(rows.nth(2)).toContainText('gets data from Clear filters')

    // Related steps and findings are links between the two.
    await detail.getByRole('button', { name: 'Clear filters' }).click()
    await expect(rows.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await detail.getByRole('button', { name: /may lose the selected workspace/ }).click()
    await expect(
      card.getByRole('button', { name: /may lose the selected workspace.*High impact/ }),
    ).toBeFocused()

    // One file and no relation: the list, with the reason; the other behavior keeps its view.
    await card.getByTestId('behavior-picker').click()
    await page.getByTestId('behavior').filter({ hasText: 'Record why' }).click()
    await expect(card.getByTestId('map-unavailable')).toHaveText(
      'No map: the diff shows no relation between these steps.',
    )
    await expect(card.getByTestId('view-map')).toBeDisabled()
    await card.getByTestId('behavior-picker').click()
    await page.getByTestId('behavior').filter({ hasText: 'Recover from' }).click()
    await card.getByTestId('view-map').click()
    await expect(map).toBeVisible()

    // A narrow pane turns the map or gives the list, and nothing is cut.
    await page.setViewportSize({ width: 700, height: 900 })
    await expect(async () => {
      const turned =
        (await map.count()) > 0 && (await map.getAttribute('data-direction')) === 'down'
      expect(turned || (await card.getByTestId('review-list').count()) > 0).toBe(true)
    }).toPass()
    expect(await card.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    )
    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect(map).toHaveAttribute('data-direction', 'across')
    expect(runs(server)).toBe(1)
    expect(problems.list).toEqual([])
  })

  test('filter, check, dismiss and reopen findings without a write', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    await analyze(page, server, SEARCH_GUIDE)
    const card = page.getByTestId('review-map-card')
    const findings = card.getByTestId('finding')
    const filter = card.getByTestId('finding-filter')

    await filter.selectOption('accessibility')
    await expect(findings).toHaveCount(1)
    await filter.selectOption('security')
    await expect(findings).toHaveCount(0)
    await card.getByTestId('reset-filter').click()
    await expect(findings).toHaveCount(3)

    const workspace = card.getByTestId('finding').filter({ hasText: 'selected workspace' })
    await workspace.getByRole('button', { name: 'Mark as checked' }).click()
    await expect(workspace).toHaveAttribute('data-mark', 'checked')
    await expect(workspace.getByRole('button', { name: 'Reopen' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(workspace).toHaveAttribute('data-mark', 'open')

    // A dismissed finding leaves the list and the map's counts, and can come back.
    const clear = card.getByTestId('map-step').filter({ hasText: 'Clear filters' })
    await expect(clear).toContainText('1 finding')
    await workspace.getByRole('button', { name: 'Dismiss' }).click()
    await expect(findings).toHaveCount(2)
    await expect(clear).not.toContainText('finding')
    await card.getByTestId('toggle-dismissed').click()
    await expect(findings).toHaveCount(3)
    await expect(workspace).toHaveAttribute('data-mark', 'dismissed')
    await workspace.getByRole('button', { name: 'Reopen' }).click()
    await expect(clear).toContainText('1 finding')

    // A new analysis starts over.
    await workspace.getByRole('button', { name: 'Mark as checked' }).click()
    await card.getByTestId('guide-footer').getByRole('button', { name: 'Regenerate' }).click()
    await expect.poll(() => runs(server)).toBe(2)
    await expect(workspace).toHaveAttribute('data-mark', 'open')
    expect(azureDevOps.writes).toEqual([])
    expect(problems.list).toEqual([])
  })

  test('no findings is not a clearance, and passed checks change nothing', async ({
    page,
    server,
    azureDevOps,
  }) => {
    for (const evaluation of azureDevOps.state.evaluations) evaluation.status = 'approved'
    await analyze(page, server, CLEAN_GUIDE)
    const empty = page.getByTestId('no-findings')
    await expect(empty).toContainText('No findings in the analyzed changes')
    await expect(empty).toContainText('This is not a safety check')
    const card = page.getByTestId('review-map-card')
    await expect(card.getByTestId('map-step').first()).toHaveAttribute('aria-pressed', 'false')
    // Checks are named as the whole pull request's, never next to the findings.
    await expect(card.getByTestId('evidence')).toContainText('Checks for the whole pull request')
    await expect(card.getByTestId('findings')).not.toContainText(/passed|approved/i)
    await expect(card).not.toContainText(/approved|safe to merge/i)
    // The checks stay where they were, with their own source.
    await expect(page.getByTestId('checks')).toBeVisible()
  })

  test('only references that match the changes are shown', async ({ page, server }) => {
    await analyze(page, server, FLAWED_GUIDE)
    const card = page.getByTestId('review-map-card')
    await expect(card.getByTestId('map-step')).toHaveCount(4)
    await expect(card).not.toContainText('nowhere.ts')
    await expect(card.getByTestId('finding')).toHaveCount(1)
    await expect(card.getByTestId('guide-partial')).toHaveText(
      '5 items of the answer did not match the changes and were left out.',
    )
    // What the tool left out is still listed.
    await expect(card.getByTestId('guide-counts')).toContainText('4 of 7 files grouped · 3 other')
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
    await expect(page.getByTestId('review-map-card')).toHaveCount(0)

    server.setClaude('slow', SEARCH_GUIDE)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(card.getByRole('status')).toHaveText('Analyzing with Claude Code…')
    await expect.poll(() => runs(server)).toBe(1)
    await card.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Analyze changes' })).toBeVisible()

    // The summary still works on its own and comes with no map.
    server.setClaude('ok', SEARCH_GUIDE)
    await page.getByRole('button', { name: 'Summarize changes' }).click()
    await expect(card.getByTestId('summary-text')).toContainText('In short:')
    await expect(page.getByTestId('review-map-card')).toHaveCount(0)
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
    await expect(line(page, SEARCH_PATHS.load, 'deletion', 'controller.signal')).toBeInViewport()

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
    await expect(page.getByTestId('review-map-card')).toHaveCount(0)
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
    await expect(page.getByTestId('finding')).toHaveCount(2)
    await page.getByTestId('start-guided-review').click()
    await expect(page.getByTestId('guide-panel')).toBeVisible()
    expect(runs(server)).toBe(2)
    expect(problems.list).toEqual([])
  })
})

test('a finding on a hidden whitespace change waits for the reviewer', async ({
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
  await page.getByTestId('view-change').click()
  const notice = page.getByTestId('jump-notice')
  await expect(notice).toContainText('The cited line is hidden: only its whitespace changed.')
  const retry = fileItem(page, 'src/client/retry.ts')
  await expect(retry.locator('[data-line-type="change-addition"]').first()).toBeVisible()
  await notice.getByRole('button', { name: 'Show whitespace changes in this file' }).click()
  await expect(notice).toHaveCount(0)
  const cited = line(page, 'src/client/retry.ts', 'addition', 'setting10 = 10')
  await expect(cited).toBeInViewport()
  await threads
  await everyDiffLoaded(page)
  await expect(cited).toBeInViewport()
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
    const finding = page.getByTestId('finding').filter({ hasText: 'A slow search may replace' })
    await finding.locator('button[aria-expanded]').click()
    await page.getByTestId('view-change').click()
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
