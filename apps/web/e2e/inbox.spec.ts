// The browser inbox and the quick switcher against the mocked Azure DevOps: two saved
// organizations (one with a default project), both lists with counts, filtering, the
// capped per-project fallback, `/{org}`, and Cmd/Ctrl+K.
import type { Page } from '@playwright/test'
import { listItem, SECOND_ORGANIZATION, SECOND_PROJECT } from './fixtures/inbox.ts'
import { FIXTURE, FIXTURE_USER } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

test.use({ viewport: { width: 1280, height: 1000 } })

function organization(page: Page, name: string) {
  return page.locator(`[data-testid="inbox-organization"][data-organization="${name}"]`)
}

async function rowIds(section: ReturnType<typeof organization>): Promise<string[]> {
  return section
    .getByTestId('inbox-row')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-id') ?? ''))
}

test('the inbox lists To review and Created by me for both saved organizations; a row opens the overview', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await page.goto(withKey('/'))
  const first = organization(page, FIXTURE.organization)
  const second = organization(page, SECOND_ORGANIZATION)
  await expect(first.getByRole('heading', { name: FIXTURE.organization })).toBeVisible()
  await expect(second.getByRole('heading', { name: SECOND_ORGANIZATION })).toBeVisible()
  // The inbox sits above the paste box.
  const inboxBox = await page.getByTestId('inbox').boundingBox()
  const pasteBox = await page.getByLabel('Pull request URL').boundingBox()
  expect((inboxBox?.y ?? 0) < (pasteBox?.y ?? 0)).toBe(true)

  // To review (the default): the terminal picker's order (not voted, then waiting/rejected,
  // then approved). One "Created / To review" switch for every organization.
  const toReview = page.getByRole('radio', { name: 'To review' })
  const created = page.getByRole('radio', { name: 'Created' })
  await expect(toReview).toHaveAttribute('aria-checked', 'true')
  await expect(first.getByTestId('inbox-count')).toHaveText('3')
  await expect.poll(() => rowIds(first)).toEqual(['1234', '1302', '1301'])
  const conflicted = first.locator('[data-testid="inbox-row"][data-id="1301"]')
  await expect(conflicted.getByTestId('inbox-badge')).toHaveText(['Conflicts', 'You approved'])
  await expect(conflicted).toContainText('payments-api #1301')
  await expect(conflicted).toContainText('Ada Example')
  await expect(
    first.locator('[data-testid="inbox-row"][data-id="1302"]').getByTestId('inbox-badge'),
  ).toHaveText(['Draft', 'You are waiting for the author'])

  await expect(second.getByTestId('inbox-count')).toHaveText('1')
  await expect.poll(() => rowIds(second)).toEqual(['88'])

  // Created by me: newest first, with the reviewers' votes.
  await created.click()
  await expect(first.getByTestId('inbox-count')).toHaveText('2')
  await expect.poll(() => rowIds(first)).toEqual(['1311', '1310'])
  await expect(first.locator('[data-testid="inbox-row"][data-id="1310"]')).toContainText(
    '1 approved · 1 waiting',
  )
  await expect(first.locator('[data-testid="inbox-row"][data-id="1311"]')).toContainText(
    'No reviewers',
  )
  await expect(second.getByTestId('inbox-count')).toHaveText('1')
  // Arrow keys move between the choices.
  await created.press('ArrowRight')
  await expect(toReview).toHaveAttribute('aria-checked', 'true')
  await expect(toReview).toBeFocused()
  await expect.poll(() => rowIds(second)).toEqual(['88'])

  // fixture-org (no default project) asked organization-wide; the other one its project.
  const lists = azureDevOps.lists.urls
  expect(
    lists.some((url) => url.includes(`/${FIXTURE.organization}/_apis/git/pullrequests?`)),
  ).toBe(true)
  expect(
    lists.filter((url) =>
      url.includes(
        `/${SECOND_ORGANIZATION}/${encodeURIComponent(SECOND_PROJECT)}/_apis/git/pullrequests?`,
      ),
    ),
  ).toHaveLength(2)
  expect(lists.every((url) => url.includes('searchCriteria.status=active'))).toBe(true)
  expect(lists.some((url) => url.includes(`searchCriteria.reviewerId=${FIXTURE_USER.id}`))).toBe(
    true,
  )
  expect(lists.some((url) => url.includes(`searchCriteria.creatorId=${FIXTURE_USER.id}`))).toBe(
    true,
  )

  // "All projects" for the second organization switches to the organization-wide list.
  await second
    .getByLabel(`Project in ${SECOND_ORGANIZATION}`)
    .selectOption({ label: 'All projects' })
  await expect
    .poll(() =>
      azureDevOps.lists.urls.some((url) =>
        url.includes(`/${SECOND_ORGANIZATION}/_apis/git/pullrequests?`),
      ),
    )
    .toBe(true)

  await first.locator('[data-testid="inbox-row"][data-id="1234"]').getByRole('link').click()
  await expect(page).toHaveURL(PR_PATH)
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})

test('a long inbox scrolls inside the sidebar: the page itself never scrolls', async ({
  page,
  problems,
  azureDevOps,
}) => {
  const many = Array.from({ length: 60 }, (_, index) =>
    listItem({
      id: 5000 + index,
      title: `Generated pull request ${index}`,
      project: 'Fixture Project',
      repository: 'fixture-repo',
      author: { id: '00000000-0000-4000-8000-0000000000e9', displayName: 'Lin Author' },
      reviewers: [{ ...FIXTURE_USER, vote: index % 3 === 0 ? 10 : 0 }],
      created: '2026-11-18T09:00:00Z',
      isDraft: index % 5 === 0,
    }),
  )
  azureDevOps.state.inbox[FIXTURE.organization]?.push(...many)
  const pageHeights = () =>
    page.evaluate(() => {
      const root = document.scrollingElement as Element
      return { scroll: root.scrollHeight, client: root.clientHeight }
    })
  for (const path of ['/', PR_PATH]) {
    await page.goto(withKey(path))
    await expect(page.getByTestId('inbox-row').nth(60)).toBeAttached()
    // Each row's visually hidden state label stays inside the sidebar's scroll box.
    const { scroll, client } = await pageHeights()
    expect(scroll).toBe(client)
    await page.getByTestId('inbox-row').last().scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0)
  }
  expect(problems.list).toEqual([])
})

test('the filter matches title, repository and id; empty states are specific', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.state.inbox[SECOND_ORGANIZATION] = []
  await page.goto(withKey('/'))
  const first = organization(page, FIXTURE.organization)
  const second = organization(page, SECOND_ORGANIZATION)
  await expect(second.getByTestId('inbox-empty')).toHaveText('Nothing waiting for your review.')
  await page.getByRole('radio', { name: 'Created' }).click()
  await expect(second.getByTestId('inbox-empty')).toHaveText('You have no open pull requests.')
  await page.getByRole('radio', { name: 'To review' }).click()

  const filter = page.getByLabel('Search pull requests')
  await filter.fill('ledger')
  await expect.poll(() => rowIds(first)).toEqual(['1302'])
  await expect(first.getByTestId('inbox-count')).toHaveText('1')
  await filter.fill('payments-api')
  await expect.poll(() => rowIds(first)).toEqual(['1302', '1301'])
  await filter.fill('!1234')
  await expect.poll(() => rowIds(first)).toEqual(['1234'])
  await filter.fill('#1302')
  await expect.poll(() => rowIds(first)).toEqual(['1302'])
  await filter.fill('nothing like this')
  await expect(first.getByTestId('inbox-empty')).toHaveText('No pull requests match the filter.')
  expect(problems.list).toEqual([])
})

test('/{org} shows one organization; organization links lead there', async ({ page, problems }) => {
  await page.goto(withKey('/'))
  await organization(page, SECOND_ORGANIZATION)
    .getByRole('link', { name: SECOND_ORGANIZATION })
    .click()
  await expect(page).toHaveURL(`/${SECOND_ORGANIZATION}`)
  await expect(page.getByRole('heading', { level: 1, name: SECOND_ORGANIZATION })).toBeVisible()
  await expect(page.getByTestId('inbox-organization')).toHaveCount(1)
  await expect(
    organization(page, SECOND_ORGANIZATION).getByLabel(`Project in ${SECOND_ORGANIZATION}`),
  ).toHaveValue(SECOND_PROJECT)
  await expect.poll(() => rowIds(organization(page, SECOND_ORGANIZATION))).toEqual(['88'])
  expect(problems.list).toEqual([])
})

test('without the organization-wide list: 25 of 30 projects, at most 4 at a time, with a notice', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.scenario.noOrganizationWide.add(FIXTURE.organization)
  azureDevOps.scenario.projects[FIXTURE.organization] = [
    FIXTURE.project,
    ...Array.from({ length: 29 }, (_, index) => `Project ${String(index + 1).padStart(2, '0')}`),
  ]
  azureDevOps.scenario.listDelayMs = 40
  problems.allow(/status of 404/)
  problems.allow(
    new RegExp(
      `HTTP 404: https://dev\\.azure\\.com/${FIXTURE.organization}/_apis/git/pullrequests\\?`,
    ),
  )
  await page.goto(withKey('/'))
  const first = organization(page, FIXTURE.organization)
  await expect(first.getByTestId('inbox-capped')).toHaveText('Showing the first 25 projects')
  await expect.poll(() => rowIds(first)).toEqual(['1234', '1302', '1301'])

  const perProject = (criterion: string) =>
    azureDevOps.lists.urls.filter(
      (url) =>
        url.startsWith(`https://dev.azure.com/${FIXTURE.organization}/project-`) &&
        url.includes(`searchCriteria.${criterion}=`),
    )
  await expect.poll(() => perProject('reviewerId').length).toBe(25)
  await expect.poll(() => perProject('creatorId').length).toBe(25)
  // The 26th to 30th projects (by name) are never asked.
  expect(azureDevOps.lists.urls.some((url) => /Project%20(2[6-9]|30)\//.test(url))).toBe(false)
  expect(azureDevOps.lists.maxInFlight.reviewerId).toBeLessThanOrEqual(4)
  expect(azureDevOps.lists.maxInFlight.creatorId).toBeLessThanOrEqual(4)
  expect(azureDevOps.lists.maxInFlight.reviewerId).toBeGreaterThan(1)
  expect(problems.list).toEqual([])
})

test('the quick switcher opens with Cmd/Ctrl+K anywhere, finds by title, and opens a pasted URL', async ({
  page,
  problems,
}) => {
  await page.goto(withKey(`/${SECOND_ORGANIZATION}`))
  await expect.poll(() => rowIds(organization(page, SECOND_ORGANIZATION))).toEqual(['88'])
  const filter = page.getByLabel('Search pull requests')
  await filter.focus()

  await page.keyboard.press('ControlOrMeta+k')
  const switcher = page.getByTestId('quick-switcher')
  await expect(switcher).toBeVisible()
  const input = switcher.getByRole('combobox', { name: 'Search pull requests or paste a URL' })
  await expect(input).toBeFocused()
  // Esc closes it and focus goes back where it was.
  await page.keyboard.press('Escape')
  await expect(switcher).toBeHidden()
  await expect(filter).toBeFocused()

  await page.keyboard.press('ControlOrMeta+k')
  await input.fill('backoff')
  const options = switcher.getByRole('option')
  await expect(options).toHaveCount(2)
  await expect(options.nth(0)).toContainText(FIXTURE.title)
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(options.nth(1)).toContainText('Document the backoff settings')
  await input.press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await input.press('ArrowUp')
  await input.press('Enter')
  await expect(switcher).toBeHidden()
  await expect(page).toHaveURL(PR_PATH)
  await expect(page.getByTestId('overview')).toBeVisible()

  // From a pull request page: by id, then a pasted URL.
  await page.keyboard.press('ControlOrMeta+k')
  await input.fill('88')
  await expect(options).toHaveCount(1)
  await expect(options.first()).toContainText('Batch tenant event processing')
  await input.fill(
    `https://dev.azure.com/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}?_a=files`,
  )
  await expect(options.first()).toContainText(`Open pull request #${FIXTURE.pullRequestId}`)
  await input.press('Enter')
  await expect(page).toHaveURL(PR_PATH)
  await expect(switcher).toBeHidden()

  // The header button opens it too.
  await page.getByTestId('quick-switcher-button').click()
  await expect(switcher).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('quick-switcher-button')).toBeFocused()
  expect(problems.list).toEqual([])
})

test('closing the quick switcher at once does not cancel its sign-in lookup', async ({
  page,
  problems,
  azureDevOps,
}) => {
  // fixture-org is not on this page, so only the switcher asks for its sign-in and lists.
  azureDevOps.scenario.slowConnectionData = {
    organizations: new Set([FIXTURE.organization]),
    delayMs: 400,
  }
  await page.goto(withKey(`/${SECOND_ORGANIZATION}`))
  await expect.poll(() => rowIds(organization(page, SECOND_ORGANIZATION))).toEqual(['88'])
  await page.getByTestId('quick-switcher-button').click()
  await expect(page.getByTestId('quick-switcher')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('quick-switcher')).toBeHidden()
  // The sign-in lookup completes (into the cache) even though nothing shows it now.
  await expect
    .poll(() =>
      azureDevOps.requests.some((r) => r.includes(`/${FIXTURE.organization}/_apis/connectionData`)),
    )
    .toBe(true)
  await page.waitForLoadState('networkidle')
  // Opening it again needs no new lookup.
  const connectionData = () =>
    azureDevOps.requests.filter((r) => r.includes(`/${FIXTURE.organization}/_apis/connectionData`))
      .length
  const before = connectionData()
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('combobox', { name: 'Search pull requests or paste a URL' }).fill('backoff')
  await expect(page.getByTestId('quick-switcher-option')).toHaveCount(2)
  expect(connectionData()).toBe(before)
  expect(problems.list).toEqual([])
})

test('the home page without a launch key is the paste box alone', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await page.goto('/')
  await expect(page.getByLabel('Pull request URL')).toBeVisible()
  await expect(page.getByTestId('inbox')).toHaveCount(0)
  expect(azureDevOps.requests).toEqual([])
  expect(problems.list).toEqual([])
})

// Screenshots for review (dark and light): AZDIFFS_SHOTS=<dir> bunx playwright test e2e/inbox.spec.ts -g screenshots
const SHOTS = process.env.AZDIFFS_SHOTS
test.describe('screenshots', () => {
  test.skip(SHOTS === undefined, 'set AZDIFFS_SHOTS to a directory to save screenshots')
  test.use({ viewport: { width: 1280, height: 900 } })
  for (const scheme of ['dark', 'light'] as const) {
    test(`inbox and quick switcher (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto(withKey('/'))
      await expect.poll(() => rowIds(organization(page, SECOND_ORGANIZATION))).toEqual(['88'])
      await expect.poll(() => rowIds(organization(page, FIXTURE.organization))).toHaveLength(3)
      await page.screenshot({ path: `${SHOTS}/inbox-${scheme}.png` })
      await page.keyboard.press('ControlOrMeta+k')
      await page.getByRole('combobox', { name: 'Search pull requests or paste a URL' }).fill('re')
      await expect(page.getByTestId('quick-switcher-option').first()).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/quick-switcher-${scheme}.png` })
    })
  }
})
