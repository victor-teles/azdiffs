// The Conflicts tab (Plan 013) against the mocked Azure DevOps: every resolution body is
// asserted, nothing is pushed to a branch, and each UX principle has a check.
import type { Locator, Page } from '@playwright/test'
import {
  LOCKFILE,
  lockfileConflict,
  SETTINGS,
  SETTINGS_RESOLVED,
  WINDOWS,
} from './fixtures/conflicts.ts'
import {
  type AzureDevOpsMock,
  FIXTURE,
  FIXTURE_USER,
  withConflicts,
} from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const CONFLICTS_PATH = `${PR_PATH}/conflicts`
const SHOTS = process.env.AZDIFFS_SHOTS
const SOURCE = FIXTURE.sourceBranch
const TARGET = FIXTURE.targetBranch
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test.use({ viewport: { width: 1440, height: 1100 } })

const resolutions = (mock: AzureDevOpsMock) =>
  mock.writes.filter((write) => write.method === 'PATCH' && write.path.startsWith('/conflicts/'))

const decode = (base64: unknown) => Buffer.from(String(base64), 'base64').toString('utf8')

async function openFile(page: Page, path: string): Promise<Locator> {
  // A fresh load each time: the launch key in the fragment is read on load only.
  await page.goto('about:blank')
  await page.goto(withKey(`${CONFLICTS_PATH}?file=${encodeURIComponent(path)}`))
  const card = page.getByTestId('conflict-file')
  await expect(card).toHaveAttribute('data-path', path)
  // Keys act once the file's versions are loaded.
  await expect(card.locator('[aria-busy="true"]')).toHaveCount(0)
  return card
}

/** Only these conflicts (by path), all unresolved. */
function onlyConflicts(mock: AzureDevOpsMock, paths: string[]): void {
  withConflicts(mock)
  mock.state.conflicts = mock.state.conflicts.filter((conflict) =>
    paths.includes(String(conflict.conflictPath)),
  )
}

const pick = (card: Locator, branch: string, text: string) =>
  card.getByRole('checkbox', { name: `Pick from ${branch}: ${text}` })

test.afterEach(({ azureDevOps }) => {
  // Resolutions only: never a push to either branch.
  expect(azureDevOps.pushes).toEqual([])
})

test('the Overview offers Resolve conflicts, and g x opens the tab', async ({
  page,
  azureDevOps,
}) => {
  withConflicts(azureDevOps)
  await page.goto(withKey(PR_PATH))
  const merge = page.getByTestId('merge')
  await expect(merge.getByTestId('merge-explanation')).toHaveText('8 files conflict with main.')
  await page.getByTestId('merge-action-resolve-conflicts').click()
  await expect(page).toHaveURL(/\/conflicts/)
  await expect(page.getByTestId('conflicts-banner')).toBeVisible()
  await page.goto(withKey(PR_PATH))
  await expect(page.getByTestId('merge-action-resolve-conflicts')).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press('x')
  await expect(page).toHaveURL(/\/conflicts/)
})

test('the tab speaks branches: banner, groups, sidebar tab, no Git jargon', async ({
  page,
  azureDevOps,
}) => {
  withConflicts(azureDevOps)
  await page.goto(withKey(CONFLICTS_PATH))
  await expect(page.getByTestId('conflicts-banner')).toHaveText(
    `Your resolutions go into the merge into ${TARGET} when this pull request completes. ${SOURCE} isn't changed, so the same conflict can come back if it merges anywhere else.`,
  )
  await expect(page.getByTestId('conflict-group-open').getByTestId('conflict-row')).toHaveCount(7)
  await expect(
    page.getByTestId('conflict-group-elsewhere').getByTestId('conflict-row'),
  ).toHaveCount(1)
  await expect(page.getByTestId('resolved-count')).toHaveText(/0\s*\/\s*8\s*resolved/)
  await expect(page.getByTestId('sidebar-conflicts')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('sidebar-conflicts')).toContainText('8')
  const text = ((await page.locator('main').textContent()) ?? '').toLowerCase()
  for (const word of ['ours', 'theirs', 'incoming', 'current change']) {
    expect(text).not.toContain(word)
  }
  // Renamed and edited differently: explained, linked to Azure DevOps, nothing to write.
  await page.getByTestId('conflict-row').filter({ hasText: 'guide.md' }).click()
  const card = page.getByTestId('conflict-file')
  await expect(card.getByTestId('unsupported-conflict')).toContainText(
    'fixture-retry renamed it to feature-guide.md, main to main-guide.md.',
  )
  await expect(card.getByTestId('mark-resolved')).toHaveCount(0)
  await expect(card.getByRole('link', { name: 'Open in Azure DevOps' })).toBeVisible()
})

test('combine, pick lines, the live result and one PATCH with the merged file', async ({
  page,
  azureDevOps,
}) => {
  withConflicts(azureDevOps)
  const card = await openFile(page, '/config/settings.conf')
  const first = card.getByTestId('conflict-region-0')
  const second = card.getByTestId('conflict-region-1')
  // Adjacent edits: Combine is offered first and recommended.
  await expect(first.getByRole('radio').first()).toHaveAccessibleName(
    'Combine changes (recommended)',
  )
  // A line both changed: no Combine, and the reason names it.
  await expect(second.getByTestId('choice-combine')).toHaveCount(0)
  await expect(second.getByTestId('combine-reason')).toHaveText(
    "Can't combine: both changed line 5",
  )
  await expect(card.getByTestId('mark-resolved')).toBeDisabled()
  await expect(card.getByTestId('mark-resolved-reason')).toHaveText('2 conflicts left')
  // One key decides, and focus moves to the next undecided conflict.
  await page.keyboard.press('c')
  await expect(first).toHaveAttribute('data-state', 'decided')
  await expect(first.getByTestId('conflict-result')).toHaveText(
    /name=fixture-app[\s\S]*log_level=debug/,
  )
  await expect(second.getByRole('heading')).toBeFocused()
  // Mixed: main's api_url, the feature's retries, without typing.
  await pick(second, TARGET, 'api_url=https://dev-api.example.test').check()
  await pick(second, SOURCE, 'retries=5').check()
  await expect(second.getByTestId('choice-lines')).toHaveText(/Picked lines · 2/)
  await expect(second.getByTestId('conflict-result')).toHaveText(
    /api_url=https:\/\/dev-api\.example\.test[\s\S]*retries=5/,
  )
  await expect(second.getByTestId('conflict-result')).toContainText(`from ${TARGET}`)
  // One-sided changes merge cleanly and say so.
  await expect(card.getByTestId('clean-change')).toContainText('Line 9 merged cleanly from main')
  await expect(card.getByTestId('mark-resolved')).toBeEnabled()
  // Review what main gets: a diff against main's file.
  await card.getByRole('button', { name: 'Review what main gets' }).click()
  await expect(card.getByTestId('review-diff')).toContainText('name=fixture-app')
  await page.keyboard.press(`${MOD}+Enter`)
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  const [write] = resolutions(azureDevOps)
  expect(write?.path).toBe('/conflicts/2')
  const body = write?.body as { resolution: { mergeType: string; userMergedContent: string } }
  expect(body).toMatchObject({ conflictId: 2, conflictType: 'editEdit' })
  expect(body.resolution.mergeType).toBe('userMerged')
  expect(decode(body.resolution.userMergedContent)).toBe(SETTINGS_RESOLVED)
  // Resolved: grouped, counted, announced, and the next file opens.
  await expect(page.getByTestId('conflict-group-resolved')).toContainText('settings.conf')
  await expect(page.getByTestId('resolved-count')).toHaveText(/1\s*\/\s*8\s*resolved/)
  await expect(page.getByTestId('conflicts-announcer')).toHaveText('File resolved. 7 files left.')
  await expect(page.getByTestId('conflict-file')).not.toHaveAttribute(
    'data-path',
    '/config/settings.conf',
  )
  await page.waitForTimeout(300)
  expect(resolutions(azureDevOps)).toHaveLength(1)
})

test('Fill safe choices: pre-fills what one rule decides, marked, one undo, nothing saved', async ({
  page,
  azureDevOps,
}) => {
  withConflicts(azureDevOps)
  const card = await openFile(page, '/config/settings.conf')
  const first = card.getByTestId('conflict-region-0')
  const second = card.getByTestId('conflict-region-1')
  await expect(card.getByTestId('fill-safe')).toHaveText(/Fill safe choices \(1\)/)
  await card.getByTestId('fill-safe').click()
  // The adjacent edits are combined, marked, and stay open for review.
  await expect(first).toHaveAttribute('data-state', 'decided')
  await expect(first.getByTestId('auto-filled')).toHaveText(
    /Auto-filled · The branches changed different lines: combined/,
  )
  await expect(first.getByTestId('choice-combine')).toHaveAttribute('aria-checked', 'true')
  // The line both changed is left to the user, and focus goes there.
  await expect(second).toHaveAttribute('data-state', 'open')
  await expect(second.getByRole('heading')).toBeFocused()
  await expect(card.getByTestId('fill-safe')).toHaveCount(0)
  // One undo reverts the batch; nothing was sent.
  await page.keyboard.press(`${MOD}+z`)
  await expect(first).toHaveAttribute('data-state', 'open')
  await expect(card.getByTestId('fill-safe')).toBeVisible()
  // Changing a filled block clears its mark.
  await card.getByTestId('fill-safe').click()
  await first.getByTestId('choice-target').click()
  await expect(first.getByTestId('auto-filled')).toHaveCount(0)
  expect(resolutions(azureDevOps)).toHaveLength(0)
})

test('Fill safe choices in all files fills the drafts and says what is left', async ({
  page,
  azureDevOps,
}) => {
  withConflicts(azureDevOps)
  const card = await openFile(page, '/windows.txt')
  await expect(card.getByTestId('fill-safe')).toHaveCount(0)
  await page.getByTestId('fill-safe-all').click()
  await expect(page.getByTestId('fill-safe-all-result')).toHaveText(
    'Filled 1 block in 1 file. 3 blocks are left to you.',
  )
  const settings = await openFile(page, '/config/settings.conf')
  await expect(settings.getByTestId('conflict-region-0').getByTestId('auto-filled')).toBeVisible()
  await expect(settings.getByTestId('conflict-region-1')).toHaveAttribute('data-state', 'open')
  expect(resolutions(azureDevOps)).toHaveLength(0)
})

test('keys: 1 2 3, n p, o, e, undo; a reload keeps the draft', async ({ page, azureDevOps }) => {
  withConflicts(azureDevOps)
  const card = await openFile(page, '/config/settings.conf')
  const first = card.getByTestId('conflict-region-0')
  const second = card.getByTestId('conflict-region-1')
  await page.keyboard.press('2')
  await expect(first.getByTestId('conflict-result')).toHaveText(
    /name=fixture[\s\S]*log_level=debug/,
  )
  await expect(second.getByRole('heading')).toBeFocused()
  await page.keyboard.press('p')
  await expect(first.getByRole('heading')).toBeFocused()
  await page.keyboard.press('1')
  await expect(first.getByTestId('conflict-result')).toHaveText(
    /name=fixture-app[\s\S]*log_level=info/,
  )
  await page.keyboard.press(`${MOD}+z`)
  await expect(first.getByTestId('conflict-result')).toHaveText(
    /name=fixture[\s\S]*log_level=debug/,
  )
  // Undo puts focus back on the conflict it changed.
  await expect(first.getByRole('heading')).toBeFocused()
  // The second conflict: show the original, then edit the result by hand.
  await page.keyboard.press('n')
  await page.keyboard.press('o')
  await expect(second.getByTestId('conflict-original')).toContainText(
    'api_url=https://api.example.test',
  )
  await page.keyboard.press('3')
  await expect(second.getByTestId('conflict-result').locator('> div')).toHaveCount(4)
  await expect(second.getByTestId('conflict-result').locator('> div').first()).toContainText(
    'api_url=https://api.example.test/v2',
  )
  await second.getByTestId('swap-order').click()
  await expect(second.getByTestId('conflict-result').locator('> div').first()).toContainText(
    'api_url=https://dev-api.example.test',
  )
  await second.getByRole('button', { name: /Edit result/ }).click()
  const editor = second.getByTestId('region-editor')
  await expect(editor).toBeFocused()
  await editor.fill('<<<<<<< mine\napi_url=x')
  await second.getByRole('button', { name: 'Use this result' }).click()
  await expect(second.getByRole('alert')).toHaveText(
    'Line 1 is a conflict marker. Remove it to save.',
  )
  await editor.fill('api_url=https://edited.example.test\nretries=4')
  await page.keyboard.press(`${MOD}+Enter`)
  await expect(second.getByTestId('conflict-result')).toContainText(
    'edited: api_url=https://edited.example.test',
  )
  expect(resolutions(azureDevOps)).toHaveLength(0)
  // The draft survives a reload.
  await page.reload()
  const again = page.getByTestId('conflict-file')
  await expect(again.getByTestId('conflict-region-0')).toHaveAttribute('data-state', 'decided')
  await expect(again.getByTestId('conflict-region-1').getByTestId('conflict-result')).toContainText(
    'api_url=https://edited.example.test',
  )
  await expect(again.getByTestId('mark-resolved')).toBeEnabled()
})

test("Take whole file sends no content; one side everywhere keeps the other side's clean edits", async ({
  page,
  azureDevOps,
}) => {
  onlyConflicts(azureDevOps, ['/config/settings.conf', '/windows.txt'])
  let card = await openFile(page, '/config/settings.conf')
  await page.keyboard.press('2')
  await page.keyboard.press('2')
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  const merged = resolutions(azureDevOps)[0]?.body as {
    resolution: { mergeType: string; userMergedContent: string }
  }
  expect(merged.resolution.mergeType).toBe('userMerged')
  // main's side in both conflicts, yet the feature's clean edits stay out (none here) and
  // main's clean edit stays in.
  expect(decode(merged.resolution.userMergedContent)).toBe(SETTINGS.target)

  card = await openFile(page, '/windows.txt')
  await card.getByRole('button', { name: 'Take whole file' }).click()
  await page.getByRole('menuitemradio', { name: `Use ${'fixture-retry'}'s file` }).click()
  await expect(card.getByTestId('whole-file-note')).toContainText(
    "drops main's changes to this file",
  )
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(2)
  expect(resolutions(azureDevOps)[1]?.body).toEqual({
    conflictId: 3,
    conflictType: 'editEdit',
    resolutionStatus: 'resolved',
    resolution: { mergeType: 'takeSourceContent' },
  })
})

test('a lockfile opens on "regenerate, or keep one side"; the editor draws it in batches and decides the rest at once', async ({
  page,
  azureDevOps,
}) => {
  withConflicts(azureDevOps)
  const first = azureDevOps.state.conflicts[0] as {
    mergeSourceCommit: { commitId: string }
    mergeTargetCommit: { commitId: string }
  }
  const commits = [first.mergeSourceCommit.commitId, first.mergeTargetCommit.commitId] as const
  azureDevOps.state.conflicts = [
    lockfileConflict(9, '/package-lock.json', ...commits),
    lockfileConflict(10, '/web/package-lock.json', ...commits),
  ]

  let card = await openFile(page, '/package-lock.json')
  const generated = card.getByTestId('generated-file')
  await expect(generated).toContainText('package-lock.json is generated by a tool')
  await expect(generated).toContainText(`merge ${TARGET} into ${SOURCE}, run npm install, and push`)
  await expect(card.getByTestId('mark-resolved')).toBeDisabled()
  // Keep main's file: a whole-file resolution, no content sent.
  await card.getByTestId('choice-card-target').click()
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  expect(resolutions(azureDevOps)[0]?.body).toEqual({
    conflictId: 9,
    conflictType: 'editEdit',
    resolutionStatus: 'resolved',
    resolution: { mergeType: 'takeTargetContent' },
  })

  // Conflict by conflict: the first batch, then the rest on request.
  card = await openFile(page, '/web/package-lock.json')
  await card.getByTestId('generated-per-conflict').click()
  await expect(card.getByTestId('conflict-region-0')).toBeVisible()
  await expect(card).toContainText(`Showing 80 of ${LOCKFILE.conflicts} conflicts`)
  const last = card.getByTestId(`conflict-region-${LOCKFILE.conflicts - 1}`)
  await expect(last).toHaveCount(0)
  await card.getByTestId('show-more-conflicts').click()
  await expect(last).toBeAttached()

  // Decide the rest: every conflict left, one undo step.
  const progress = card.getByTestId('conflict-file-progress')
  await page.keyboard.press('1')
  await expect(progress).toHaveText(`${LOCKFILE.conflicts} conflicts · 1 decided`)
  await card.getByRole('button', { name: 'Decide the rest' }).click()
  await page.getByTestId('decide-rest-target').click()
  await expect(progress).toHaveText(
    `${LOCKFILE.conflicts} conflicts · ${LOCKFILE.conflicts} decided`,
  )
  await expect(card.getByTestId('mark-resolved')).toBeEnabled()
  await page.keyboard.press(`${MOD}+z`)
  await expect(progress).toHaveText(`${LOCKFILE.conflicts} conflicts · 1 decided`)
  await page.keyboard.press(`${MOD}+z`)
  await expect(progress).toHaveText(`${LOCKFILE.conflicts} conflicts · 0 decided`)
  await card.getByRole('button', { name: 'Decide the rest' }).click()
  await page.getByTestId('decide-rest-target').click()
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(2)
  const merged = resolutions(azureDevOps)[1]?.body as {
    conflictId: number
    resolution: { mergeType: string; userMergedContent: string }
  }
  expect(merged.conflictId).toBe(10)
  expect(merged.resolution.mergeType).toBe('userMerged')
  // main's side in every conflict, and the feature changed nothing else: main's file.
  expect(decode(merged.resolution.userMergedContent)).toBe(LOCKFILE.target)
})

test('a CRLF file stays CRLF', async ({ page, azureDevOps }) => {
  onlyConflicts(azureDevOps, ['/windows.txt', '/legacy.txt'])
  const card = await openFile(page, '/windows.txt')
  await page.keyboard.press('2')
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  const body = resolutions(azureDevOps)[0]?.body as { resolution: { userMergedContent: string } }
  expect(decode(body.resolution.userMergedContent)).toBe(WINDOWS.target)
})

test('a rename with one content: choose a name (or both); the warning names the risk', async ({
  page,
  azureDevOps,
}) => {
  onlyConflicts(azureDevOps, ['/notes/a.txt', '/windows.txt'])
  const card = await openFile(page, '/notes/a.txt')
  await expect(card.getByTestId('mark-resolved-reason')).toHaveText('Choose one')
  await expect(card.getByTestId('choice-card-source')).toContainText('Keep feature-notes.txt')
  await expect(card.getByTestId('choice-card-source')).toContainText(
    'main gets the file at /notes/feature-notes.txt, as fixture-retry named it.',
  )
  await expect(card.getByTestId('choice-card-target')).toContainText('Keep main-notes.txt')
  await expect(card.getByTestId('choice-card-both')).toContainText('Keep both files')
  await expect(card.getByTestId('rename-note')).toContainText('may need updating')
  await card.getByTestId('choice-card-target').click()
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  expect(resolutions(azureDevOps)[0]?.body).toEqual({
    conflictId: 1,
    conflictType: 'rename1to2',
    resolutionStatus: 'resolved',
    resolution: { action: 'keepTargetPath', mergeType: 'takeTargetContent' },
  })
  await page.getByTestId('conflict-group-resolved').getByTestId('conflict-row').click()
  await expect(page.getByTestId('resolved-file')).toContainText('Kept the name main-notes.txt')
})

test('pick-one and not-text conflicts: choice cards worded by consequence', async ({
  page,
  azureDevOps,
}) => {
  onlyConflicts(azureDevOps, ['/legacy.txt', '/old-notes.txt', '/assets/logo.png', '/CHANGELOG.md'])
  let card = await openFile(page, '/legacy.txt')
  await expect(card.getByTestId('mark-resolved-reason')).toHaveText('Choose one')
  await expect(card.getByTestId('choice-card-source')).toContainText('Keep the file')
  await card
    .getByTestId('choice-card-source')
    .getByRole('button', { name: 'Show the file' })
    .click()
  await expect(card.getByTestId('choice-card-source')).toContainText('endpoint=/v2/legacy')
  await card.getByTestId('choice-card-source').click()
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  expect(resolutions(azureDevOps)[0]?.body).toEqual({
    conflictId: 4,
    conflictType: 'editDelete',
    resolutionStatus: 'resolved',
    resolution: { action: 'pickSourceAction' },
  })

  card = await openFile(page, '/old-notes.txt')
  await expect(card.getByTestId('choice-card-source')).toContainText('Delete the file')
  await card.getByTestId('choice-card-source').click()
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(2)
  expect(resolutions(azureDevOps)[1]?.body).toMatchObject({
    resolution: { action: 'pickSourceAction' },
  })

  card = await openFile(page, '/assets/logo.png')
  await expect(card).toContainText('not UTF-8 text, so it can only be taken whole')
  await card.getByTestId('choice-card-target').click()
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(3)
  expect(resolutions(azureDevOps)[2]?.body).toMatchObject({
    resolution: { mergeType: 'takeTargetContent' },
  })

  // Added on both sides: no common version, so no Combine.
  card = await openFile(page, '/CHANGELOG.md')
  await expect(card.getByTestId('choice-combine')).toHaveCount(0)
  await page.keyboard.press('3')
  await card.getByTestId('mark-resolved').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(4)
  const body = resolutions(azureDevOps)[3]?.body as { resolution: { userMergedContent: string } }
  expect(decode(body.resolution.userMergedContent)).toBe(
    '# Changelog\n\n- feature: new login flow\n- dev: deployed banner flag\n',
  )
})

test('new commits stop the save and recalculate the conflicts', async ({ page, azureDevOps }) => {
  onlyConflicts(azureDevOps, ['/windows.txt', '/legacy.txt'])
  const card = await openFile(page, '/windows.txt')
  await page.keyboard.press('2')
  // Someone pushes to the source branch while the page is open.
  const moved = 'f'.repeat(40)
  azureDevOps.state.pullRequest.lastMergeSourceCommit = { commitId: moved }
  for (const conflict of azureDevOps.state.conflicts) {
    conflict.mergeSourceCommit = { commitId: moved }
  }
  await card.getByTestId('mark-resolved').click()
  await expect(page.getByTestId('conflicts-notice')).toHaveText(
    `New commits were pushed to ${SOURCE}. The conflicts were recalculated.`,
  )
  expect(resolutions(azureDevOps)).toHaveLength(0)
  // The same region is back with its decision (the draft matched by content).
  await expect(page.getByTestId('conflict-region-0')).toHaveAttribute('data-state', 'decided')
})

test('a refusal keeps the choices; a double click sends one PATCH', async ({
  page,
  azureDevOps,
  problems,
}) => {
  problems.allow(/403/)
  onlyConflicts(azureDevOps, ['/windows.txt', '/legacy.txt'])
  const card = await openFile(page, '/windows.txt')
  await page.keyboard.press('1')
  azureDevOps.scenario.failWrites = { status: 403, times: 1 }
  await card.getByTestId('mark-resolved').click()
  await expect(card.getByTestId('save-problem')).toContainText('does not have permission')
  await expect(card.getByTestId('conflict-region-0')).toHaveAttribute('data-state', 'decided')
  azureDevOps.scenario.writeDelayMs = 400
  await card.getByTestId('mark-resolved').dblclick()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(2)
  await page.waitForTimeout(600)
  expect(resolutions(azureDevOps)).toHaveLength(2)
})

test('a token that cannot write: the refusal is explained and nothing is claimed saved', async ({
  page,
  azureDevOps,
  problems,
}) => {
  problems.allow(/conflicts\/3|CORS|Failed to fetch|401/)
  onlyConflicts(azureDevOps, ['/windows.txt', '/legacy.txt'])
  azureDevOps.scenario.refuseResolutionsWithoutCors = true
  const card = await openFile(page, '/windows.txt')
  await page.keyboard.press('2')
  await card.getByTestId('mark-resolved').click()
  await expect(card.getByTestId('save-problem')).toContainText(
    'Azure DevOps refused the save without saying why, and nothing was saved.',
  )
  await expect(card.getByTestId('save-problem')).toContainText('Your choices are kept.')
  await expect(card.getByTestId('conflict-region-0')).toHaveAttribute('data-state', 'decided')
  await expect(page.getByTestId('conflict-group-resolved')).toHaveCount(0)
})

test("replacing someone else's resolution asks first", async ({ page, azureDevOps }) => {
  onlyConflicts(azureDevOps, ['/windows.txt', '/legacy.txt'])
  const card = await openFile(page, '/windows.txt')
  await page.keyboard.press('1')
  const conflict = azureDevOps.state.conflicts.find((entry) => entry.conflictId === 3)
  Object.assign(conflict ?? {}, {
    resolutionStatus: 'resolved',
    resolution: { mergeType: 'takeTargetContent' },
    resolvedBy: { id: 'aaaaaaaa-0000-4000-8000-000000000123', displayName: 'Ana Fixture' },
    resolvedDate: new Date().toISOString(),
  })
  await card.getByTestId('mark-resolved').click()
  const dialog = page.getByTestId('replace-dialog')
  await expect(dialog).toContainText("Replace Ana Fixture's resolution?")
  expect(resolutions(azureDevOps)).toHaveLength(0)
  await dialog.getByTestId('replace-confirm').click()
  await expect.poll(() => resolutions(azureDevOps).length).toBe(1)
  expect(FIXTURE_USER.displayName).toBe('Fixture User')
})

test('all resolved: Azure DevOps merges again, then Complete offers merge and squash only', async ({
  page,
  azureDevOps,
}) => {
  onlyConflicts(azureDevOps, ['/windows.txt'])
  azureDevOps.state.evaluations = azureDevOps.state.evaluations.map((evaluation) => ({
    ...evaluation,
    status: 'approved',
  }))
  azureDevOps.scenario.remergeAfterReads = 2
  const card = await openFile(page, '/windows.txt')
  await page.keyboard.press('2')
  await card.getByTestId('mark-resolved').click()
  const finish = page.getByTestId('conflicts-finish')
  await expect(finish).toContainText('The conflict is resolved')
  await expect(finish).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
  await expect(finish).toContainText('Azure DevOps merged again with your resolutions.')
  await expect(page.getByTestId('conflicts-announcer')).toHaveText(
    'File resolved. No conflicts left.',
  )
  await finish.getByTestId('finish-complete').click()
  const dialog = page.getByTestId('complete-dialog')
  await expect(dialog.getByRole('radio')).toHaveCount(2)
  await expect(dialog.getByTestId('strategy-resolutions-note')).toBeVisible()
})

test('the Files tab marks a conflicted file and links to it', async ({ page, azureDevOps }) => {
  onlyConflicts(azureDevOps, ['/windows.txt'])
  const conflict = azureDevOps.state.conflicts[0]
  if (conflict !== undefined) conflict.conflictPath = '/src/client/retry.ts'
  await page.goto(withKey(`${PR_PATH}/files`))
  const header = page.locator('[data-testid="file-header"][data-path="src/client/retry.ts"]')
  await header.getByTestId('file-conflict').click()
  await expect(page.getByTestId('conflict-file')).toHaveAttribute(
    'data-path',
    '/src/client/retry.ts',
  )
  await expect(page.locator('[data-testid="file-header"]')).toHaveCount(0)
})

test('narrow windows stack the two sides', async ({ page, azureDevOps }) => {
  withConflicts(azureDevOps)
  await page.setViewportSize({ width: 800, height: 1000 })
  const card = await openFile(page, '/config/settings.conf')
  const region = card.getByTestId('conflict-region-1')
  const source = await pick(region, SOURCE, 'retries=5').boundingBox()
  const target = await pick(region, TARGET, 'api_url=https://dev-api.example.test').boundingBox()
  expect(source).not.toBeNull()
  expect(target).not.toBeNull()
  expect((target?.y ?? 0) > (source?.y ?? 0)).toBe(true)
  expect(Math.abs((target?.x ?? 0) - (source?.x ?? 0))).toBeLessThan(4)
})

test('screenshots', async ({ page, azureDevOps }) => {
  test.skip(SHOTS === undefined, 'set AZDIFFS_SHOTS to a directory to capture')
  for (const scheme of ['dark', 'light'] as const) {
    withConflicts(azureDevOps)
    // The previous scheme's choices are kept as a draft: start clean.
    await page.goto(withKey(CONFLICTS_PATH))
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('azdiffs:conflicts:')) localStorage.removeItem(key)
      }
    })
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 1440, height: 1100 })
    let card = await openFile(page, '/config/settings.conf')
    // Undecided: the first block focused, nothing chosen, Mark resolved explains why not.
    await page.screenshot({ path: `${SHOTS}/undecided-${scheme}.png`, fullPage: true })
    await card.getByTestId('fill-safe').click()
    await page.screenshot({ path: `${SHOTS}/filled-${scheme}.png`, fullPage: true })
    await page.keyboard.press(`${MOD}+z`)
    // Keyboard focus on a choice, then on a line checkbox of the target side.
    await card.getByTestId('conflict-region-0').getByRole('radio').first().focus()
    await page.keyboard.press('ArrowRight')
    await page.screenshot({ path: `${SHOTS}/focus-choice-${scheme}.png`, fullPage: true })
    await pick(card, TARGET, 'log_level=debug').focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await page.screenshot({ path: `${SHOTS}/focus-line-${scheme}.png`, fullPage: true })
    await page.keyboard.press('c')
    await pick(card, TARGET, 'api_url=https://dev-api.example.test').check()
    await pick(card, SOURCE, 'retries=5').check()
    await page.keyboard.press('o')
    await page.screenshot({ path: `${SHOTS}/main-${scheme}.png`, fullPage: true })
    await card
      .getByTestId('conflict-region-1')
      .getByRole('button', { name: /Edit result/ })
      .click()
    await page.screenshot({ path: `${SHOTS}/edit-${scheme}.png`, fullPage: true })
    card = await openFile(page, '/notes/a.txt')
    await card.getByTestId('choice-card-target').click()
    await page.screenshot({ path: `${SHOTS}/rename-${scheme}.png`, fullPage: true })
    card = await openFile(page, '/old-notes.txt')
    await card.getByTestId('choice-card-target').click()
    await page.screenshot({ path: `${SHOTS}/pick-one-${scheme}.png`, fullPage: true })
    await page.goto('about:blank')
    await page.goto(withKey(PR_PATH))
    await expect(page.getByTestId('merge-explanation')).toBeVisible()
    await page.getByTestId('merge').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${SHOTS}/overview-${scheme}.png` })
    await page.setViewportSize({ width: 800, height: 1100 })
    card = await openFile(page, '/config/settings.conf')
    await page.screenshot({ path: `${SHOTS}/narrow-${scheme}.png`, fullPage: true })
    // The finish line: one conflict left, resolved, merged again.
    await page.setViewportSize({ width: 1440, height: 1100 })
    onlyConflicts(azureDevOps, ['/windows.txt'])
    azureDevOps.state.evaluations = azureDevOps.state.evaluations.map((evaluation) => ({
      ...evaluation,
      status: 'approved',
    }))
    card = await openFile(page, '/windows.txt')
    await page.keyboard.press('2')
    await card.getByTestId('mark-resolved').click()
    await expect(page.getByTestId('conflicts-finish')).toHaveAttribute('data-state', 'ready', {
      timeout: 15_000,
    })
    await page.screenshot({ path: `${SHOTS}/finish-${scheme}.png` })
    azureDevOps.state.pullRequest = {}
  }
})

for (const locale of ['en-US', 'pt-BR', 'es-ES']) {
  test.describe(`review tabs in ${locale}`, () => {
    test.use({ locale })
    test('Files | Commits | Conflicts fits the sidebar on both pages', async ({
      page,
      azureDevOps,
    }) => {
      withConflicts(azureDevOps)
      for (const path of [CONFLICTS_PATH, `${PR_PATH}/files`]) {
        await page.goto('about:blank')
        await page.goto(withKey(path))
        const tabs = page.getByRole('radiogroup').first()
        await expect(page.getByTestId('sidebar-conflicts')).toBeVisible()
        await expect(page.getByTestId('sidebar-commits')).toBeVisible()
        const fits = await tabs.evaluate((element) => element.scrollWidth <= element.clientWidth)
        expect(fits).toBe(true)
        // Icon-only tabs still have a name and a tooltip.
        await expect(page.getByTestId('sidebar-commits')).toHaveAttribute('title', /.+/)
      }
    })
  })
}
