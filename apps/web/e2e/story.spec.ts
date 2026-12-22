// A behavior as a before and after story, what to read in code, the evidence and the
// reviewer's answer (Plan 022). The AI tool is the fake `claude`: these tests prove how an
// answer is checked, shown and followed, not that a story is right.
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import {
  LONGEST_STORY_GUIDE,
  SEARCH_GUIDE,
  SEARCH_PATHS,
  STORY_GUIDE,
} from './fixtures/review-guide.ts'
import { type DedicatedServer, startAzdiffs } from './support/azdiffs.ts'
import { attachmentUrl, FIXTURE, mockAzureDevOps, PNG } from './support/mock-azure-devops.ts'
import { test as base, expect, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

const test = base.extend<{ server: DedicatedServer }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures from this pattern.
  server: async ({}, use, testInfo) => {
    const server = await startAzdiffs(`story-${testInfo.testId}`, 'azure-cli', { aiTools: true })
    await use(server)
    await server.stop()
  },
})

test.use({ viewport: { width: 1440, height: 1000 } })

test.beforeEach(({ azureDevOps }) => {
  azureDevOps.scenario.files.search = true
})

async function analyze(page: Page, server: DedicatedServer, guide: unknown): Promise<void> {
  server.setClaude('ok', guide)
  await page.goto(withKey(`${server.origin}${PR_PATH}`))
  await page.getByTestId('analyze').click()
  await expect(page.getByTestId('review-map-card')).toBeVisible()
}

async function chooseBehavior(page: Page, title: string): Promise<void> {
  await page.getByTestId('behavior-picker').click()
  await page.getByTestId('behavior').filter({ hasText: title }).click()
}

const runs = (server: DedicatedServer): number =>
  readFileSync(server.claude.runs, 'utf8').split('\n').filter(Boolean).length

const line = (page: Page, path: string, text: string) =>
  page
    .locator('diffs-container', {
      has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
    })
    .locator('[data-line-type="change-addition"]', { hasText: text })
    .last()

test('a story comes first, a bad one leaves its map, and a beat leads to its line and back', async ({
  page,
  server,
  azureDevOps,
  problems,
}) => {
  problems.allow(/net::ERR_ABORTED/)
  await analyze(page, server, STORY_GUIDE)
  const card = page.getByTestId('review-map-card')
  await expect(card.getByTestId('view-story')).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByTestId('review-map')).toHaveCount(0)
  const story = card.getByTestId('story')
  await expect(story).toContainText('Ana searches for "invoices" in the Finance workspace')
  const before = story.getByRole('region', { name: 'Before' }).getByTestId('story-beat')
  const after = story.getByRole('region', { name: 'After' }).getByTestId('story-beat')
  await expect(before).toHaveCount(2)
  await expect(after).toHaveCount(4)

  // Every row says who does what, in words; where it was seen, or that it was not.
  await expect(before.nth(1).getByRole('button')).toHaveAccessibleName(
    /^Search page to Ana: ?problem: ?No results ?\. ?The page is empty and offers no way back\.$/,
  )
  await expect(after.nth(2).getByRole('button')).toHaveAccessibleName(/^Search page: ?Resets/)
  await expect(after.getByTestId('beat-source')).toHaveText([
    'Same before and after',
    'View change · EmptyResults.tsx:12',
    // Its quote was not that line.
    'Inferred, no changed line shows it',
    'View change · filters.ts:42',
  ])
  await expect(story.getByTestId('story-inferred')).toHaveCount(0)
  await expect(story.getByTestId('story-try')).toContainText('press Clear filters')
  await expect(story.getByTestId('story-unsure')).toContainText('Whether the workspace')
  // The unknown actor's story and the wrong quote.
  await expect(card.getByTestId('guide-partial')).toHaveText(
    '2 items of the answer did not match the changes and were left out.',
  )

  await after.nth(3).getByTestId('beat-change').click()
  await expect(page).toHaveURL(`${server.origin}${PR_PATH}/files?panel=guide`)
  await expect(line(page, SEARCH_PATHS.filters, 'setFilters(defaultFilters)')).toBeInViewport()
  await expect(page.getByTestId('jump-notice')).toHaveCount(0)
  await page.goBack()
  await expect(after.nth(3)).toHaveAttribute('data-selected', 'true')
  await expect(story.getByTestId('story-step')).toContainText('Step 5 of 5')

  // The other two have their steps, and no Story to choose; coming back shows it again.
  for (const title of ['Show the newest results', 'Record why']) {
    await chooseBehavior(page, title)
    await expect(card.getByTestId('review-list')).toBeVisible()
    await expect(card.getByTestId('view-story')).toHaveCount(0)
  }
  await chooseBehavior(page, 'Recover from')
  await expect(story.getByTestId('story-step')).toHaveText('5 steps')

  // A finding leads to the steps; Story brings the story back.
  const finding = card.getByTestId('finding').getByRole('button', { name: /may lose/ })
  await finding.click()
  await finding.click()
  await expect(card.getByTestId('review-map')).toBeVisible()
  await card.getByTestId('view-story').click()
  await expect(story).toBeVisible()

  expect(runs(server)).toBe(1)
  expect(azureDevOps.writes).toEqual([])
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]),
  )
  expect(stored).not.toMatch(/invoices|defaultFilters/)
  expect(problems.list).toEqual([])
})

test('the whole story from the keyboard, the shared opening once', async ({ page, server }) => {
  await analyze(page, server, STORY_GUIDE)
  const story = page.getByTestId('story')
  const selected = story.locator('[data-testid="story-beat"][data-selected="true"]')
  const step = story.getByTestId('story-step')
  await story.getByTestId('story-next').focus()
  await page.keyboard.press('Enter')
  await expect(step).toContainText('Step 1 of 5')
  await expect(selected).toHaveCount(2)
  await page.keyboard.press('ArrowRight')
  await expect(selected).toContainText('No results')
  await expect(step).toContainText('Step 2 of 5. Before. Search page to Ana: No results')
  for (let press = 0; press < 5; press++) await page.keyboard.press('ArrowRight')
  await expect(step).toContainText('Step 5 of 5')
  // The end does not take the focus away.
  await expect(story.getByTestId('story-next')).toBeFocused()
  await expect(story.getByTestId('story-next')).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Enter')
  await expect(step).toContainText('Step 5 of 5')

  // On a row the focus goes along.
  await selected.getByRole('button').click()
  await page.keyboard.press('ArrowLeft')
  await expect(selected.getByRole('button')).toBeFocused()
  await expect(selected).toContainText('Resets')
})

test('nothing moves by itself or with reduced motion', async ({ page, server }) => {
  await analyze(page, server, STORY_GUIDE)
  const story = page.getByTestId('story')
  const moving = () =>
    story.evaluate(
      (element) =>
        element.getAnimations({ subtree: true }).filter((entry) => 'animationName' in entry).length,
    )
  expect(await moving()).toBe(0)
  await page.addStyleTag({ content: '.azd-pass { animation-duration: 60s !important }' })
  await story.getByTestId('story-next').click()
  expect(await moving()).toBe(2)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await story.getByTestId('story-next').click()
  expect(await moving()).toBe(0)
})

test('what to read in code: serious first, once each, and where it leads', async ({
  page,
  server,
  problems,
}) => {
  problems.allow(/net::ERR_ABORTED/)
  await analyze(page, server, STORY_GUIDE)
  const section = page.getByTestId('must-read')
  await expect(section).toContainText('The rest of the change is not proven safe.')
  const rows = section.getByTestId('must-read-row')
  // The tool's reason for line 42 is the finding's line: one row. The lockfile is generated.
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('High impact')
  await expect(rows.nth(1)).toContainText('The request can no longer be cancelled.')
  await expect(rows.nth(1)).toContainText(`${SEARCH_PATHS.load}:20`)
  await expect(rows.nth(2)).toContainText('Not analyzed')
  await expect(rows.nth(2)).toContainText(SEARCH_PATHS.image)

  await rows.nth(0).getByTestId('must-read-open').click()
  await expect(line(page, SEARCH_PATHS.filters, 'setFilters(defaultFilters)')).toBeInViewport()
  await page.goBack()
  await expect(rows.nth(0)).toContainText('Opened')
  await expect(rows.nth(1)).not.toContainText('Opened')

  // Checked by the reviewer, the finding leaves the list; the tool's own reason stays.
  await page.getByRole('button', { name: 'Mark as checked' }).click()
  await expect(rows.nth(0)).toContainText('Data loss')
  await expect(rows).toHaveCount(3)
})

test('an answer without stories works as before; a new push takes everything away', async ({
  page,
  server,
  azureDevOps,
}) => {
  await analyze(page, server, SEARCH_GUIDE)
  const card = page.getByTestId('review-map-card')
  await expect(card.getByTestId('review-map')).toBeVisible()
  await expect(card.getByTestId('view-story')).toHaveCount(0)
  await expect(card.getByTestId('must-read-row')).toHaveCount(2)
  // Update 3 arrives; once the list of updates is old, the next visit finds it.
  azureDevOps.scenario.files.iterations = 3
  await page.clock.setSystemTime(Date.now() + 60_000)
  await page.getByTestId('review-changes').click()
  await expect(page.getByTestId('viewed-count')).toContainText('/ 7')
  await page.getByTestId('back-to-overview').click()
  await expect(page.getByTestId('analyze')).toBeVisible()
  await expect(card).toHaveCount(0)
  expect(runs(server)).toBe(1)
})

test('evidence: changed tests, checks of the whole pull request, screenshots', async ({
  page,
  server,
  azureDevOps,
}) => {
  for (const name of ['a.png', 'b.png']) azureDevOps.state.attachmentFiles[name] = PNG
  azureDevOps.state.pullRequest.description = ['a.png', 'b.png']
    .map((name) => `![${name}](${attachmentUrl(name)})`)
    .join('\n\n')
  server.setClaude('ok', STORY_GUIDE)
  await page.goto(withKey(`${server.origin}${PR_PATH}`))
  await expect(page.getByTestId('compare-screenshots')).toHaveCount(1)
  await expect(page.getByTestId('checks-summary')).toBeVisible()
  const overview = () =>
    azureDevOps.requests.filter((request) => /policy|statuses|attachments/.test(request)).length
  const read = overview()
  await page.getByTestId('analyze').click()
  const evidence = page.getByTestId('evidence')
  await expect(evidence.getByTestId('evidence-tests')).toHaveText('clear-filters.test.ts')
  await expect(evidence).toContainText('Checks for the whole pull request')
  await expect(evidence.getByTestId('evidence-checks')).toContainText(
    '3 failed, 2 waiting, 2 passed',
  )
  await page.getByTestId('review-map-card').getByTestId('compare-screenshots').click()
  await expect(page.getByRole('dialog', { name: 'Compare screenshots' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(overview()).toBe(read)

  await evidence.getByRole('button', { name: 'Show checks' }).click()
  await expect(page.getByTestId('checks')).toBeFocused()
  await chooseBehavior(page, 'Record why')
  await expect(evidence.getByTestId('evidence-tests')).toHaveText(
    'No test changed for this behavior',
  )
})

test.describe('answers', () => {
  test('are notes: they count, change and go away without a write', async ({
    page,
    server,
    azureDevOps,
  }) => {
    await analyze(page, server, STORY_GUIDE)
    const card = page.getByTestId('review-map-card')
    const answered = card.getByTestId('answered')
    const right = card.getByTestId('answer-right')
    const tried = card.getByTestId('answer-tried')
    await expect(answered).toHaveText('0 of 3 behaviors answered')
    await right.click()
    await expect(right).toHaveAttribute('aria-pressed', 'true')
    await tried.click()
    await expect(right).toHaveAttribute('aria-pressed', 'false')
    await expect(answered).toHaveText('1 of 3 behaviors answered')
    await tried.click()
    await expect(answered).toHaveText('0 of 3 behaviors answered')
    await tried.click()

    await chooseBehavior(page, 'Show the newest results')
    await expect(tried).toHaveAttribute('aria-pressed', 'false')
    await right.click()
    await chooseBehavior(page, 'Record why')
    await right.click()
    await expect(answered).toHaveText(
      'You answered every behavior. 3 to read in code not opened from here.',
    )
    await card.getByTestId('behavior-picker').click()
    await expect(page.getByTestId('behavior').first()).toContainText('I tried it')
    await page.keyboard.press('Escape')
    expect(azureDevOps.writes).toEqual([])

    await page.reload()
    await expect(page.getByTestId('analyze')).toBeVisible()
    await expect(card).toHaveCount(0)
  })

  test('asking fills the comment; only a published one counts', async ({
    page,
    server,
    azureDevOps,
    problems,
  }) => {
    problems.allow(/500|Internal Server Error/)
    await analyze(page, server, STORY_GUIDE)
    const card = page.getByTestId('review-map-card')
    const ask = card.getByTestId('answer-ask')
    await ask.click()
    await expect(page).toHaveURL(/section=discussion/)
    const composer = page.getByTestId('pull-request-composer')
    const field = composer.getByRole('textbox')
    await expect(field).toBeFocused()
    const question = [
      '> **Recover from an empty search**',
      '>',
      '> When a search has no matches, can the user clear the filters and see results again?',
      '',
      '',
    ].join('\n')
    await expect(field).toHaveValue(question)
    // The writing goes under the question.
    await page.keyboard.type('And the workspace?')
    await expect(field).toHaveValue(`${question}And the workspace?`)
    expect(azureDevOps.writes).toEqual([])
    await expect(card.getByTestId('answered')).toHaveText('0 of 3 behaviors answered')

    // Another behavior does not touch it.
    await chooseBehavior(page, 'Record why')
    await ask.click()
    await expect(card.getByTestId('ask-blocked')).toContainText('It was not changed.')
    await expect(field).toHaveValue(`${question}And the workspace?`)

    azureDevOps.scenario.failWrites = { status: 500, times: 1 }
    await composer.getByRole('button', { name: 'Comment' }).click()
    await expect(composer.getByRole('alert')).toBeVisible()
    await expect(field).toHaveValue(`${question}And the workspace?`)
    await expect(card.getByTestId('answered')).toHaveText('0 of 3 behaviors answered')

    await composer.getByRole('button', { name: 'Comment' }).click()
    await expect(card.getByTestId('answered')).toHaveText('1 of 3 behaviors answered')
    await card.getByTestId('behavior-picker').click()
    await expect(page.getByTestId('behavior').first()).toContainText('Asked')
    await expect(page.getByTestId('behavior').last()).not.toContainText('Asked')
  })

  test('a discarded question was not asked, and an open empty comment takes the question', async ({
    page,
    server,
  }) => {
    await analyze(page, server, STORY_GUIDE)
    await page.getByTestId('tab-discussion').click()
    await page.getByTestId('pull-request-comment-opener').click()
    const composer = page.getByTestId('pull-request-composer')
    await expect(composer.getByRole('textbox')).toHaveValue('')
    await page.getByTestId('answer-ask').click()
    await expect(composer.getByRole('textbox')).toHaveValue(/Recover from an empty search/)
    await composer.getByRole('button', { name: 'Cancel' }).click()
    await composer.getByRole('button', { name: 'Discard' }).click()

    // Something else, sent later, is no question about the behavior.
    await page.getByTestId('pull-request-comment-opener').click()
    await composer.getByRole('textbox').fill('Unrelated')
    await composer.getByRole('button', { name: 'Comment' }).click()
    await expect(page.getByText('Unrelated')).toBeVisible()
    await expect(page.getByTestId('answered')).toHaveText('0 of 3 behaviors answered')
  })
})

for (const locale of ['en-US', 'pt-BR', 'es-ES']) {
  test(`the longest texts fit at every width (${locale})`, async ({ browser, server }) => {
    const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    const azureDevOps = await mockAzureDevOps(page)
    azureDevOps.scenario.files.search = true
    await analyze(page, server, LONGEST_STORY_GUIDE)
    const card = page.getByTestId('review-map-card')
    // The inbox keeps its width: a window of 650px leaves the card what a page of 390px would.
    for (const width of [1440, 1024, 700, 650]) {
      await page.setViewportSize({ width, height: 1000 })
      expect((await card.boundingBox())?.width).toBeGreaterThan(320)
      const cut = await card.evaluate((root) => {
        const edges = root.getBoundingClientRect()
        const outside = [...root.querySelectorAll('[data-testid^="story-"] *')].filter(
          (element) => {
            const box = element.getBoundingClientRect()
            if (box.width <= 1) return false
            const panel = element.closest('section')?.getBoundingClientRect() ?? edges
            return box.left < panel.left - 1 || box.right > panel.right + 1
          },
        )
        return outside.map((element) => `${element.className}: ${element.textContent}`)
      })
      expect(cut, `${width}px`).toEqual([])
    }
    await context.close()
  })
}
