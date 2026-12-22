// A behavior as a before and after story, opened from the review (Plans 022 and 023). The AI tool is the fake `claude`: these tests prove how an
// answer is checked, shown and followed, not that a story is right.
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { LONGEST_STORY_GUIDE, SEARCH_PATHS, STORY_GUIDE } from './fixtures/review-guide.ts'
import { type DedicatedServer, startAzdiffs } from './support/azdiffs.ts'
import { FIXTURE, mockAzureDevOps } from './support/mock-azure-devops.ts'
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
  await expect(page.getByTestId('review-card')).toBeVisible()
}

const openStory = (page: Page) => page.getByTestId('extra-story').click()

const runs = (server: DedicatedServer): number =>
  readFileSync(server.claude.runs, 'utf8').split('\n').filter(Boolean).length

const line = (page: Page, path: string, text: string) =>
  page
    .locator('diffs-container', {
      has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
    })
    .locator('[data-line-type="change-addition"]', { hasText: text })
    .last()

test('a story opens on request, a bad one is not offered, and a beat leads to its line and back', async ({
  page,
  server,
  azureDevOps,
  problems,
}) => {
  problems.allow(/net::ERR_ABORTED/)
  await analyze(page, server, STORY_GUIDE)
  const card = page.getByTestId('review-card')
  // The behaviors with a point to raise come first; the calm one is last.
  await expect(card.getByTestId('behavior').getByTestId('tag')).toHaveText([
    '1 point',
    '1 point',
    'No points',
  ])
  await expect(card.getByTestId('headline')).toHaveText(
    '3 behaviors changed. 2 need your attention.',
  )
  const story = card.getByTestId('story')
  await expect(story).toHaveCount(0)
  await openStory(page)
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

  // The story of the unknown actor is no choice; the behavior keeps the rest.
  const newest = card.getByTestId('behavior').filter({ hasText: 'Show the newest results' })
  await newest.getByRole('button', { name: /Show the newest results/ }).click()
  await expect(newest.getByTestId('extra-files')).toBeVisible()
  await expect(newest.getByTestId('extra-story')).toHaveCount(0)
  // Without situations, the question they would have answered.
  await expect(newest).toContainText('does the list show the results of the last one?')

  // The map takes the story's place, and Step by step brings it back where it was.
  await card.getByTestId('extra-map').click()
  await expect(story).toHaveCount(0)
  await openStory(page)
  await expect(story.getByTestId('story-step')).toContainText('Step 5 of 5')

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
  await openStory(page)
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
  await openStory(page)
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

test('one line is one point, whatever the tool says about it twice', async ({ page, server }) => {
  await analyze(page, server, STORY_GUIDE)
  const points = page.getByTestId('point')
  // The tool's reason to read line 42 is also the finding's line.
  await expect(points).toHaveCount(1)
  await expect(points).toContainText('High impact')
  await expect(points).toContainText('Data loss')
  await expect(points).toContainText('Resets every filter, the workspace included.')

  // A line that is only worth reading starts the comment with its question.
  const newest = page.getByTestId('behavior').filter({ hasText: 'Show the newest results' })
  await newest.getByRole('button', { name: /Show the newest results/ }).click()
  const read = newest.getByTestId('point')
  await expect(read).toContainText('Worth reading')
  await expect(read).toContainText('Timing')
  await read.getByTestId('point-comment').click()
  await expect(read.getByRole('textbox')).toHaveValue(
    'What cancels a search that is no longer needed?',
  )
})

test('a new push takes the review away', async ({ page, server, azureDevOps }) => {
  await analyze(page, server, STORY_GUIDE)
  // Update 3 arrives; once the list of updates is old, the next visit finds it.
  azureDevOps.scenario.files.iterations = 3
  await page.clock.setSystemTime(Date.now() + 60_000)
  await page.getByTestId('review-changes').click()
  await expect(page.getByTestId('viewed-count')).toContainText('/ 7')
  await page.getByTestId('back-to-overview').click()
  await expect(page.getByTestId('analyze')).toBeVisible()
  await expect(page.getByTestId('review-card')).toHaveCount(0)
  expect(runs(server)).toBe(1)
})

for (const locale of ['en-US', 'pt-BR', 'es-ES']) {
  test(`the longest texts fit at every width (${locale})`, async ({ browser, server }) => {
    const context = await browser.newContext({ locale, viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    const azureDevOps = await mockAzureDevOps(page)
    azureDevOps.scenario.files.search = true
    await analyze(page, server, LONGEST_STORY_GUIDE)
    const card = page.getByTestId('review-card')
    await openStory(page)
    await card.getByTestId('point-comment').click()
    // The inbox keeps its width: a window of 650px leaves the card what a page of 390px would.
    for (const width of [1440, 1024, 700, 650]) {
      await page.setViewportSize({ width, height: 1000 })
      expect((await card.boundingBox())?.width).toBeGreaterThan(320)
      // Every text stays inside its cell, panel or row; code scrolls in its own box.
      const cut = await card.evaluate((root) => {
        const elements = root.querySelectorAll(
          '[data-testid^="story-"] *, [data-testid="case"] *, [data-testid="point"] :not(pre, pre *), h3 *',
        )
        return [...elements].flatMap((element) => {
          const box = element.getBoundingClientRect()
          if (box.width <= 1) return []
          const around = (element.closest('td, th, section, li') ?? root).getBoundingClientRect()
          const fits = box.left >= around.left - 1 && box.right <= around.right + 1
          return fits ? [] : [`${element.className}: ${element.textContent}`]
        })
      })
      expect(cut, `${width}px`).toEqual([])
    }
    await context.close()
  })
}
