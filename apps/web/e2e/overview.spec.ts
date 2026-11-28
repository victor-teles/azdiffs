// The Overview and Commits tabs against the mocked Azure DevOps: description, discussion
// (with a pull-request-level comment), reviewers, checks, merge state, work items, commit
// paging and read-only commit diffs, tab shortcuts, and per-section failures.
import type { Page } from '@playwright/test'
import {
  COMMIT_SUBJECTS,
  COMMITS,
  EXPECTED_CHECKS,
  EXPECTED_TIMELINE,
  OVERVIEW_TEXT,
  WORK_ITEM_IDS,
} from './fixtures/pull-request-overview.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const SHORT_PATH = `/${FIXTURE.organization}/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

test.use({ viewport: { width: 1440, height: 1600 } })

/** The Overview, on its Description section (or its Discussion section). */
async function openOverview(
  page: Page,
  path = PR_PATH,
  section: 'description' | 'discussion' = 'description',
): Promise<void> {
  await page.goto(withKey(section === 'discussion' ? `${path}?section=discussion` : path))
  await expect(page.getByTestId('overview')).toBeVisible()
  await expect(
    page.getByTestId(section === 'discussion' ? 'timeline' : 'description'),
  ).toBeVisible()
  await expect(page.getByTestId('check').first()).toBeVisible()
}

function fileItem(page: Page, path: string) {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

test('the pull request address opens the Overview; the description renders Markdown safely', async ({
  page,
  problems,
}) => {
  await openOverview(page)
  expect(new URL(page.url()).pathname).toBe(PR_PATH)
  await expect(page.getByTestId('tab-description')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('tab-discussion')).not.toHaveAttribute('aria-current', 'page')

  const description = page.getByTestId('description')
  await expect(description.getByRole('heading', { name: 'Why' })).toBeVisible()
  await expect(description.locator('strong', { hasText: 'retry with backoff' })).toBeVisible()
  await expect(description.getByRole('link', { name: 'the design notes' })).toHaveAttribute(
    'target',
    '_blank',
  )
  // Raw HTML is shown as the text it is, never run.
  await expect(
    description.getByText('<script>window.__azdDescriptionInjected = true</script>'),
  ).toBeVisible()
  expect(await page.evaluate(() => 'azdDescriptionInjected' in window)).toBe(false)
  expect(await page.evaluate(() => '__azdDescriptionInjected' in window)).toBe(false)
  // HTML comments (the description starts with two, one over several lines) are hidden.
  await expect(description).not.toContainText('Pull request template')
  await expect(description).not.toContainText('Checklist for authors')
  await expect(description).not.toContainText('<!--')

  // Labels: only the active one.
  await expect(page.getByTestId('labels').getByRole('listitem')).toHaveText(['retry'])
  expect(problems.list).toEqual([])
})

test('reviewers: required first, each vote in words, groups labelled', async ({
  page,
  problems,
}) => {
  await openOverview(page)
  const reviewers = page.getByTestId('reviewers')
  const rows = (list: string) => reviewers.getByRole('list', { name: list }).getByTestId('reviewer')
  await expect(rows('Required reviewers')).toHaveCount(2)
  await expect(rows('Required reviewers').nth(0)).toContainText('Fixture Team')
  await expect(rows('Required reviewers').nth(0)).toContainText('Group')
  await expect(rows('Required reviewers').nth(0)).toContainText('Waiting for author')
  await expect(rows('Required reviewers').nth(1)).toContainText('Fixture Reviewer')
  await expect(rows('Required reviewers').nth(1)).toContainText('No response')
  await expect(rows('Optional reviewers').getByTestId('reviewer-vote')).toHaveText([
    'Rejected',
    'Approved',
    'Approved with suggestions',
    'Declined',
  ])
  await expect(reviewers).toContainText('2 of 6 approved')
  expect(problems.list).toEqual([])
})

test('checks: summary, order, required or optional, links; disabled and not applicable hidden', async ({
  page,
  problems,
}) => {
  await openOverview(page)
  const checks = page.getByTestId('checks')
  await expect(checks.getByTestId('checks-summary')).toHaveText('2 of 3 required checks not passed')
  const rows = checks.getByTestId('check')
  await expect(rows).toHaveCount(EXPECTED_CHECKS.length)
  for (const [index, [name, state, blocking]] of EXPECTED_CHECKS.entries()) {
    const row = rows.nth(index)
    await expect(row).toContainText(name)
    await expect(row).toHaveAttribute('data-state', state)
    await expect(row).toHaveAttribute('data-blocking', blocking)
    await expect(row).toContainText(blocking === 'true' ? 'Required' : 'Optional')
  }
  await expect(checks).not.toContainText('Disabled check')
  await expect(checks).not.toContainText('Path-filtered build')
  await expect(checks).not.toContainText('docs')
  // State in words, not only in color.
  await expect(rows.nth(0).getByTestId('check-state')).toHaveText('Failed')
  await expect(rows.nth(3).getByTestId('check-state')).toHaveText('Running')
  // The build links to its results, the status to its target; both in a new tab.
  const build = rows.nth(3).getByRole('link')
  await expect(build).toHaveAttribute(
    'href',
    'https://dev.azure.com/fixture-org/Fixture%20Project/_build/results?buildId=77',
  )
  await expect(build).toHaveAttribute('target', '_blank')
  await expect(rows.nth(1).getByRole('link')).toHaveAttribute(
    'href',
    'https://ci.example.test/lint/2',
  )
  await expect(rows.nth(1)).toContainText('Two lint problems')
  expect(problems.list).toEqual([])
})

test('a running check refreshes the checks within 15 s', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await page.clock.install()
  await openOverview(page)
  // Let the diff worker pool (started by the layout) finish starting before time jumps.
  await page.waitForTimeout(1500)
  const evaluationReads = () =>
    azureDevOps.requests.filter((request) => request.includes('/_apis/policy/evaluations?')).length
  const before = evaluationReads()
  // The build finishes on the server.
  const build = azureDevOps.state.evaluations.find((entry) => entry.evaluationId === 'e1')
  if (build !== undefined) build.status = 'approved'
  await page.clock.runFor(15_500)
  await expect.poll(evaluationReads).toBeGreaterThan(before)
  const row = page.getByTestId('check').filter({ hasText: 'Fixture CI' })
  await expect(row).toHaveAttribute('data-state', 'passed')
  await expect(page.getByTestId('checks-summary')).toHaveText('1 of 3 required checks not passed')
  expect(problems.list).toEqual([])
})

test('merge state: conflicts name the target branch; no conflicts says so', async ({
  page,
  problems,
  azureDevOps,
}) => {
  // A reload aborts whatever was still loading (lazy chunks, a read).
  problems.allow(/request failed: .*\(net::ERR_ABORTED\)/)
  await openOverview(page)
  await expect(page.getByTestId('merge-state')).toHaveText('No conflicts')
  azureDevOps.scenario.mergeStatus = 'conflicts'
  await page.reload()
  await expect(page.getByTestId('merge-state')).toHaveText(`Conflicts with ${FIXTURE.targetBranch}`)
  azureDevOps.scenario.mergeStatus = 'queued'
  await page.reload()
  await expect(page.getByTestId('merge-state')).toHaveText('Checking mergeability')
  expect(problems.list).toEqual([])
})

test('work items: titles, types and states linking to Azure DevOps', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  const items = page.getByTestId('work-items').getByTestId('work-item')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('#4101')
  await expect(items.nth(0)).toContainText('Retry failed requests with backoff')
  await expect(items.nth(0)).toContainText('User Story · Active')
  await expect(items.nth(1)).toContainText('Bug · Resolved')
  await expect(items.nth(0).getByRole('link')).toHaveAttribute(
    'href',
    'https://dev.azure.com/fixture-org/Fixture%20Project/_workitems/edit/4101',
  )
  expect(azureDevOps.workItemBatches).toEqual([
    {
      ids: [...WORK_ITEM_IDS],
      fields: ['System.Title', 'System.State', 'System.WorkItemType'],
      errorPolicy: 'omit',
    },
  ])
  // A read, not a write.
  expect(azureDevOps.writes).toEqual([])
  expect(problems.list).toEqual([])
})

const NO_TITLES = 'Titles unavailable: your sign-in may not have Work Items: Read access.'

for (const failure of ['forbidden', 'unauthorized', 'unauthorized-no-cors'] as const) {
  test(`work items without access (${failure}): ids with a quiet note; the session stays`, async ({
    page,
    problems,
    azureDevOps,
  }) => {
    problems.allow(
      /HTTP 40[13]: https:\/\/dev\.azure\.com\/fixture-org\/_apis\/wit\/workitemsbatch/,
    )
    problems.allow(/status of 40[13]/)
    // Azure DevOps's real 401 has no CORS headers: the browser reports a CORS failure.
    problems.allow(/workitemsbatch.*(CORS policy|net::ERR_FAILED)/)
    problems.allow(/blocked by CORS policy/)
    azureDevOps.scenario.workItemsBatchFailure = failure
    const tokenRequests: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/token') tokenRequests.push(request.url())
    })
    await openOverview(page)
    const section = page.getByTestId('work-items')
    await expect(section.getByTestId('work-items-restricted')).toHaveText(NO_TITLES)
    await expect(section.getByTestId('work-item')).toHaveText(['#4101', '#4102'])
    await expect(section.getByTestId('work-item').first().getByRole('link')).toHaveAttribute(
      'href',
      'https://dev.azure.com/fixture-org/Fixture%20Project/_workitems/edit/4101',
    )
    // Quiet: no error styling, no Try again.
    await expect(section.getByRole('alert')).toHaveCount(0)
    await expect(section.getByRole('button', { name: 'Try again' })).toHaveCount(0)
    expect(azureDevOps.workItemBatches).toHaveLength(1)

    // The credential was not discarded: later reads reuse it, the session is intact.
    const before = tokenRequests.length
    await page.getByTestId('tab-commits').click()
    await expect(page.getByTestId('commit')).toHaveCount(2)
    await page.getByTestId('review-changes').click()
    await expect(page.getByTestId('viewed-count')).toContainText('/ 6')
    expect(tokenRequests).toHaveLength(before)
    await expect(page.getByTestId('session-indicator')).toContainText(FIXTURE.userName)
    await expect(page.getByTestId('session-overlay')).toHaveCount(0)
    expect(problems.list).toEqual([])
  })
}

test('work items: when the linked ids fail, the section says so with Try again', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 500: https:\/\/dev\.azure\.com\/.*\/workitems/)
  problems.allow(/status of 500/)
  azureDevOps.scenario.failReads.add('workitems')
  await openOverview(page)
  const section = page.getByTestId('work-items')
  await expect(section.getByRole('alert')).toContainText('Work items could not be loaded.')
  await expect(section.getByRole('button', { name: 'Try again' })).toBeVisible()
  expect(azureDevOps.workItemBatches).toEqual([])
  expect(problems.list).toEqual([])
})

test('the discussion: one timeline of threads and activity, in order; activity can be hidden', async ({
  page,
  problems,
}) => {
  await openOverview(page)
  // Description | Discussion n | Commits: the discussion is its own section.
  await expect(page.getByTestId('timeline')).toHaveCount(0)
  await expect(page.getByTestId('tab-discussion')).toContainText('2')
  await page.getByTestId('tab-discussion').click()
  await expect(page).toHaveURL(`${PR_PATH}?section=discussion`)
  await expect(page.getByTestId('tab-discussion')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByTestId('description')).toHaveCount(0)
  const timeline = page.getByTestId('timeline')
  const entries = timeline.locator(':scope > li')
  await expect(entries).toHaveCount(EXPECTED_TIMELINE.length)
  const kinds = await entries.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-testid')),
  )
  expect(kinds).toEqual(
    EXPECTED_TIMELINE.map(([kind]) => (kind === 'thread' ? 'timeline-thread' : 'activity')),
  )
  const activity = timeline.getByTestId('activity')
  await expect(activity.nth(0)).toHaveAttribute('data-activity', 'reviewers')
  await expect(activity.nth(0)).toContainText(OVERVIEW_TEXT.reviewersAdded)
  await expect(activity.nth(1)).toHaveAttribute('data-activity', 'push')
  await expect(activity.nth(2)).toHaveAttribute('data-activity', 'vote')
  // "Fixture Reviewer voted 10" in words.
  await expect(activity.nth(2).locator('span').nth(1)).toHaveText('Fixture Reviewer approved')
  await expect(activity.nth(3)).toHaveAttribute('data-activity', 'status')
  await expect(activity.nth(4)).toHaveAttribute('data-activity', 'policy')
  // The actor is named when the sentence does not name them.
  await expect(activity.nth(4)).toContainText(`Fixture Build Service: ${OVERVIEW_TEXT.policy}`)

  // Human threads are the same card as in the diff, with its actions.
  const question = timeline.getByTestId('thread').filter({ hasText: OVERVIEW_TEXT.question })
  await expect(question).toContainText(OVERVIEW_TEXT.answer)
  await expect(question.getByRole('button', { name: 'Reply…' })).toBeVisible()
  await expect(question.getByRole('button', { name: 'Resolve' })).toBeVisible()

  // File comments are summarized, not listed.
  await expect(page.getByTestId('file-comments')).toContainText('6 file comments, 5 active')
  await expect(timeline).not.toContainText('Should attempts come from the configuration?')

  const toggle = page.getByTestId('activity-toggle')
  await expect(toggle).toHaveText('Hide activity (5)')
  await toggle.click()
  await expect(toggle).toHaveText('Show activity (5)')
  await expect(timeline.getByTestId('activity')).toHaveCount(0)
  await expect(timeline.getByTestId('timeline-thread')).toHaveCount(2)
  await toggle.click()
  await expect(timeline.getByTestId('activity')).toHaveCount(5)
  expect(problems.list).toEqual([])
})

test('a pull-request-level comment is sent without a thread context and joins the timeline', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page, PR_PATH, 'discussion')
  await page.getByTestId('pull-request-comment-opener').click()
  const field = page.getByRole('textbox', { name: 'Comment on the pull request' })
  await expect(field).toBeFocused()
  await field.fill('Looks good overall; one question above.')
  await page.getByTestId('pull-request-composer').getByRole('button', { name: 'Comment' }).click()

  const timeline = page.getByTestId('timeline')
  await expect(
    timeline.getByTestId('thread').filter({ hasText: 'Looks good overall; one question above.' }),
  ).toHaveAttribute('data-thread-id', /^\d+$/)
  await expect(page.getByTestId('pull-request-comment-opener')).toBeVisible()
  expect(azureDevOps.writes).toHaveLength(1)
  const [write] = azureDevOps.writes
  expect(write?.method).toBe('POST')
  expect(write?.path).toBe('/threads')
  expect(write?.body).toEqual({
    comments: [
      { parentCommentId: 0, content: 'Looks good overall; one question above.', commentType: 1 },
    ],
    status: 1,
  })
  expect(write?.body).not.toHaveProperty('threadContext')
  expect(write?.body).not.toHaveProperty('pullRequestThreadContext')
  expect(problems.list).toEqual([])
})

test('the file comment summary opens the Files tab showing active comments', async ({
  page,
  problems,
}) => {
  await openOverview(page, PR_PATH, 'discussion')
  await page.getByTestId('file-comments').getByRole('link').click()
  await expect(page).toHaveURL(`${PR_PATH}/files`)
  await page.getByRole('button', { name: 'View options' }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'View options' })
      .getByRole('radio', { name: 'Active', exact: true }),
  ).toHaveAttribute('aria-checked', 'true')
  expect(problems.list).toEqual([])
})

test.describe('each section fails on its own', () => {
  test('policies fail: statuses still listed, with a note', async ({
    page,
    problems,
    azureDevOps,
  }) => {
    problems.allow(/HTTP 500: https:\/\/dev\.azure\.com\/.*\/policy\/evaluations/)
    problems.allow(/status of 500/)
    azureDevOps.scenario.failReads.add('evaluations')
    await openOverview(page)
    const checks = page.getByTestId('checks')
    await expect(checks.getByTestId('check')).toHaveCount(2)
    await expect(checks.getByRole('alert')).toContainText(
      'Policies could not be loaded; only statuses are shown.',
    )
    await expect(page.getByTestId('work-item')).toHaveCount(2)
    expect(problems.list).toEqual([])
  })

  test('checks, work items and the discussion fail: the rest stays', async ({
    page,
    problems,
    azureDevOps,
  }) => {
    problems.allow(/HTTP 500: https:\/\/dev\.azure\.com\//)
    problems.allow(/status of 500/)
    for (const read of ['evaluations', 'statuses', 'workitems', 'threads'] as const) {
      azureDevOps.scenario.failReads.add(read)
    }
    await page.goto(withKey(PR_PATH))
    await expect(page.getByTestId('checks').getByRole('alert')).toContainText(
      'Checks could not be loaded.',
    )
    await expect(page.getByTestId('work-items').getByRole('alert')).toContainText(
      'Work items could not be loaded.',
    )
    // Untouched: the description, reviewers, merge state.
    await expect(
      page.getByTestId('description').getByRole('heading', { name: 'Why' }),
    ).toBeVisible()
    await expect(page.getByTestId('reviewer')).toHaveCount(6)
    await expect(page.getByTestId('merge-state')).toHaveText('No conflicts')
    await page.getByTestId('tab-discussion').click()
    await expect(page.getByTestId('discussion').getByRole('alert')).toContainText(
      'The discussion could not be loaded.',
    )

    // Try again recovers a section once the server answers.
    azureDevOps.scenario.failReads.delete('workitems')
    await page.getByTestId('work-items').getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByTestId('work-item')).toHaveCount(2)
    expect(problems.list).toEqual([])
  })
})

test('commits: two pages, then a read-only commit diff; a root commit adds every file', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await openOverview(page)
  await expect(page.getByTestId('tab-commits')).toContainText('2+')
  await page.getByTestId('tab-commits').click()
  await expect(page).toHaveURL(`${PR_PATH}/commits`)
  const commits = page.getByTestId('commit')
  await expect(commits).toHaveCount(2)
  await expect(commits.nth(0)).toContainText(COMMIT_SUBJECTS.newest)
  await expect(commits.nth(0)).not.toContainText('Longer explanation')
  await expect(commits.nth(0).getByTestId('commit-hash')).toHaveText(COMMITS.newest.slice(0, 7))
  await expect(commits.nth(0)).toContainText('Lin Author')

  await page.getByTestId('load-more-commits').click()
  await expect(commits).toHaveCount(3)
  await expect(page.getByTestId('load-more-commits')).toHaveCount(0)
  await expect(page.getByTestId('tab-commits')).toContainText('3')
  expect(
    azureDevOps.requests.some((url) =>
      url.includes('/commits?$top=50&continuationToken=fixture-page-2&'),
    ),
  ).toBe(true)

  // The newest commit: its diff against its parent, read-only.
  await commits.nth(0).getByRole('link').click()
  await expect(page).toHaveURL(`${PR_PATH}/commits/${COMMITS.newest}`)
  // Review mode for one commit: the sidebar's way back, and the commit in a banner.
  await expect(page.getByTestId('back-to-overview')).toBeVisible()
  const banner = page.getByTestId('commit-banner')
  await expect(banner).toContainText(COMMIT_SUBJECTS.newest)
  await expect(banner).toContainText(`Compared with its parent ${COMMITS.middle.slice(0, 7)}`)
  const retry = fileItem(page, 'src/client/retry.ts')
  await expect(retry.getByText('export const backoff = 2').first()).toBeVisible()
  await expect(page.locator('[data-testid="change-marker"]')).toHaveCount(2)
  // No write controls: no comments, no viewed state, no comparison picker.
  await retry.locator('[data-additions] [data-column-number="32"]').hover()
  await page.mouse.move(10, 10)
  await retry.locator('[data-additions] [data-column-number="32"]').hover()
  await expect(page.getByTestId('gutter-comment')).toHaveCount(0)
  await expect(page.getByTestId('comment-on-file')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: /^Viewed / })).toHaveCount(0)
  await expect(page.getByTestId('viewed-count')).toHaveCount(0)
  await expect(page.getByTestId('since-select')).toHaveCount(0)
  await expect(page.getByTestId('thread')).toHaveCount(0)
  await page.keyboard.press('c')
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)

  // The root commit: every file is added.
  await page.goto(`${PR_PATH}/commits/${COMMITS.root}`)
  await expect(page.getByTestId('commit-banner')).toContainText('Root commit: every file is added')
  const markers = page.locator('[data-testid="change-marker"]')
  await expect(markers).toHaveCount(2)
  await expect(markers.nth(0)).toHaveAttribute('data-change', 'added')
  await expect(markers.nth(1)).toHaveAttribute('data-change', 'added')

  await page.getByTestId('back-to-all-changes').click()
  await expect(page).toHaveURL(`${PR_PATH}/files`)
  expect(azureDevOps.writes).toEqual([])
  expect(problems.list).toEqual([])
})

test('tabs switch by click and by g o / g f / g c; counts are shown', async ({
  page,
  problems,
}) => {
  await openOverview(page)
  await expect(page.getByTestId('changed-files')).toContainText('6 files changed')
  await expect(page.getByTestId('tab-commits')).toContainText('2+')
  await page.getByTestId('review-changes').click()
  await expect(page).toHaveURL(`${PR_PATH}/files`)
  await expect(page.getByTestId('viewed-count')).toContainText('/ 6')
  // Every file counted: the Overview shows the pull request's line counts from now on.
  await expect(page.getByTestId('diff-totals')).toHaveAttribute('data-partial', 'false')

  await page.keyboard.press('g')
  await page.keyboard.press('c')
  await expect(page).toHaveURL(`${PR_PATH}/commits`)
  // `c` went to the tab switch, not to the Files tab's comment shortcut.
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  await expect(page.getByTestId('commit')).toHaveCount(2)

  await page.keyboard.press('g')
  await page.keyboard.press('o')
  await expect(page).toHaveURL(PR_PATH)
  await expect(page.getByTestId('overview')).toBeVisible()
  await expect(page.locator('header').getByText('9 added, 9 removed lines')).toBeAttached()

  await page.keyboard.press('g')
  await page.keyboard.press('f')
  await expect(page).toHaveURL(`${PR_PATH}/files`)

  // Typing in a field never switches tabs.
  await page.keyboard.press('g')
  await page.keyboard.press('o')
  await page.getByTestId('tab-discussion').click()
  await page.getByTestId('pull-request-comment-opener').click()
  const field = page.getByRole('textbox', { name: 'Comment on the pull request' })
  await field.press('g')
  await field.press('c')
  await expect(page).toHaveURL(`${PR_PATH}?section=discussion`)
  await expect(field).toHaveValue('gc')
  expect(problems.list).toEqual([])
})

test('the short form: Overview, Commits and a commit diff', async ({ page, problems }) => {
  await openOverview(page, SHORT_PATH)
  await page.getByTestId('tab-commits').click()
  await expect(page).toHaveURL(`${SHORT_PATH}/commits`)
  await page.getByTestId('commit').nth(1).getByRole('link').click()
  await expect(page).toHaveURL(`${SHORT_PATH}/commits/${COMMITS.middle}`)
  await expect(page.locator('[data-testid="change-marker"]')).toHaveAttribute(
    'data-change',
    'modified',
  )
  await page.getByTestId('back-to-overview').click()
  await expect(page).toHaveURL(SHORT_PATH)
  await page.getByTestId('tab-commits').click()
  await expect(page).toHaveURL(`${SHORT_PATH}/commits`)
  await page.getByTestId('tab-description').click()
  await expect(page).toHaveURL(SHORT_PATH)
  expect(problems.list).toEqual([])
})

test('a commit that is not a full hash is not found', async ({ page, problems }) => {
  await page.goto(withKey(`${PR_PATH}/commits/abc123`))
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  expect(problems.list).toEqual([])
})

// Screenshots for review (dark and light): AZDIFFS_SHOTS=<dir> bunx playwright test e2e/overview.spec.ts -g screenshots
const SHOTS = process.env.AZDIFFS_SHOTS
test.describe('screenshots', () => {
  test.skip(SHOTS === undefined, 'set AZDIFFS_SHOTS to a directory to save screenshots')
  test.use({ viewport: { width: 1360, height: 1000 } })
  for (const scheme of ['dark', 'light'] as const) {
    test(`overview, commits and a commit diff (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await openOverview(page, PR_PATH, 'discussion')
      await expect(page.getByTestId('work-item').first()).toContainText('#4101')
      await page.screenshot({ path: `${SHOTS}/overview-${scheme}.png` })
      await page.getByTestId('overview').evaluate((element) => element.scrollTo(0, 10_000))
      await page.screenshot({ path: `${SHOTS}/overview-${scheme}-bottom.png` })
      await page.getByTestId('tab-commits').click()
      await page.getByTestId('load-more-commits').click()
      await expect(page.getByTestId('commit')).toHaveCount(3)
      await page.screenshot({ path: `${SHOTS}/commits-${scheme}.png` })
      await page.getByTestId('commit').nth(0).getByRole('link').click()
      await expect(
        fileItem(page, 'src/client/retry.ts').getByText('export const backoff = 2').first(),
      ).toBeVisible()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${SHOTS}/commit-diff-${scheme}.png` })
    })
  }
})
