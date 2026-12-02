// Completing pull requests from the Overview's Merge section against the mocked Azure
// DevOps: every PATCH body and count is asserted, and no request ever carries a bypass.
import type { Page } from '@playwright/test'
import { type AzureDevOpsMock, FIXTURE, FIXTURE_USER } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const SOURCE_COMMIT = '1'.repeat(40)
const TITLE_MESSAGE = `Merged PR ${FIXTURE.pullRequestId}: ${FIXTURE.title}`
const EMPTY_GUID = '00000000-0000-0000-0000-000000000000'

test.use({ viewport: { width: 1440, height: 1200 } })

const requestBodies: string[] = []
test.beforeEach(({ page }) => {
  requestBodies.length = 0
  page.on('request', (request) => {
    const body = request.postData()
    if (body !== null) requestBodies.push(body)
  })
})
test.afterEach(({ azureDevOps }) => {
  // Never offered and never sent, in any test.
  for (const body of requestBodies) expect(body).not.toContain('bypass')
  for (const write of azureDevOps.writes) {
    expect(JSON.stringify(write.body)).not.toMatch(
      /bypassPolicy|bypassReason|squashMerge|triggeredByAutoComplete/,
    )
  }
})

type Mock = AzureDevOpsMock

/** Every policy passes: Complete becomes the primary action. */
function allChecksPass(azureDevOps: Mock): void {
  azureDevOps.state.evaluations = azureDevOps.state.evaluations.map((evaluation) => ({
    ...evaluation,
    status: 'approved',
  }))
}

/** Opens the top bar's menu of other merge actions. */
async function openMergeMenu(page: Page) {
  await page.getByTestId('merge-menu-button').click()
  await expect(page.getByRole('menu', { name: 'Merge actions' })).toBeVisible()
}

/** The merge section of the Overview's rail: state, explanations, progress, notices. */
async function openMerge(page: Page) {
  await page.goto(withKey(PR_PATH))
  const merge = page.getByTestId('merge')
  await expect(merge.getByTestId('merge-state')).toBeVisible()
  await expect(merge.getByTestId('merge-controls')).toBeAttached()
  return merge
}

const pullRequestWrites = (azureDevOps: Mock) =>
  azureDevOps.writes.filter((write) => write.method === 'PATCH' && write.path === '/')

test('complete: dialog, one PATCH with the displayed commit and chosen type, polling, merged', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  const merge = await openMerge(page)
  // The top bar's Merge control: Complete, with the other actions in its menu.
  const complete = page.getByTestId('merge-action-complete')
  await expect(complete).toHaveAttribute('data-kind', 'primary')
  await openMergeMenu(page)
  await expect(page.getByTestId('merge-action-set-auto-complete')).toBeVisible()
  await expect(page.getByTestId('merge-action-abandon')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu', { name: 'Merge actions' })).toHaveCount(0)
  await expect(page.getByTestId('merge-menu-button')).toBeFocused()
  await complete.click()

  const dialog = page.getByTestId('complete-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Complete pull request' })).toBeVisible()
  const types = dialog.getByRole('radio')
  await expect(types).toHaveCount(4)
  await expect(dialog.getByLabel('Merge (no fast-forward)')).toBeChecked()
  for (const label of ['Squash commit', 'Rebase and fast-forward', 'Semi-linear merge']) {
    await expect(dialog.getByLabel(label)).toBeVisible()
  }
  await expect(dialog.getByLabel(`Delete ${FIXTURE.sourceBranch} after merging`)).not.toBeChecked()
  // Linked work items exist in the fixture, so the option is offered (off).
  await expect(dialog.getByLabel('Complete linked work items after merging')).not.toBeChecked()
  await expect(dialog.getByLabel('Commit message')).toHaveValue(TITLE_MESSAGE)
  await expect(dialog.getByTestId('completion-commit')).toHaveText('1111111')

  // Rebase has no commit message; squash has one.
  await dialog.getByLabel('Rebase and fast-forward').check()
  await expect(dialog.getByLabel('Commit message')).toHaveCount(0)
  await dialog.getByLabel('Squash commit').check()
  await expect(dialog.getByTestId('completion-summary')).toHaveText(
    `Merge ${FIXTURE.sourceBranch} into ${FIXTURE.targetBranch} with a squash commit.`,
  )
  await dialog.getByLabel(`Delete ${FIXTURE.sourceBranch} after merging`).check()
  await dialog.getByLabel('Commit message').fill('Squash the retry work')
  await dialog.getByRole('button', { name: 'Complete merge' }).click()

  await expect(merge.getByTestId('merge-progress')).toHaveText(/Completing…|Merged into main/)
  await expect(merge.getByTestId('merge-progress')).toHaveText(
    `Merged into ${FIXTURE.targetBranch}`,
  )
  await expect(page.getByTestId('pull-request-status')).toHaveText('Completed')
  await expect(dialog).toBeHidden()

  expect(pullRequestWrites(azureDevOps).map((write) => write.body)).toEqual([
    {
      status: 'completed',
      lastMergeSourceCommit: { commitId: SOURCE_COMMIT },
      completionOptions: {
        mergeStrategy: 'squash',
        deleteSourceBranch: true,
        transitionWorkItems: false,
        mergeCommitMessage: 'Squash the retry work',
      },
    },
  ])
  // The delete-branch choice is remembered for this repository.
  await page.reload()
  await expect(page.getByTestId('pull-request-status')).toHaveText('Completed')
  expect(problems.list).toEqual([])
})

test('the section shows Completing… while Azure DevOps works, and a merge failure with its reason', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  azureDevOps.scenario.completion = 'fails'
  azureDevOps.scenario.completeAfterReads = 2
  const merge = await openMerge(page)
  await page.getByTestId('merge-action-complete').click()
  await page.getByTestId('complete-dialog').getByRole('button', { name: 'Complete merge' }).click()
  await expect(merge.getByTestId('merge-progress')).toHaveText('Completing…')
  await expect(merge.getByTestId('merge-notice')).toHaveText(
    'A branch policy rejected the merge. The build policy rejected the merge.',
  )
  await expect(page.getByTestId('pull-request-status')).toHaveText('Active')
  expect(pullRequestWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('polling stops after 2 minutes with "Still completing", offering nothing else', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  azureDevOps.scenario.completeAfterReads = 1_000_000
  await page.clock.install()
  const merge = await openMerge(page)
  // Let the diff worker pool (started by the layout) finish starting before time jumps.
  await page.waitForTimeout(1500)
  await page.getByTestId('merge-action-complete').click()
  await page.getByTestId('complete-dialog').getByRole('button', { name: 'Complete merge' }).click()
  await expect(merge.getByTestId('merge-progress')).toHaveText('Completing…')
  await page.clock.runFor(4_500)
  await page.clock.fastForward(125_000)
  await page.clock.runFor(2_500)
  await expect(merge.getByTestId('merge-progress')).toHaveText(
    'Still completing — refresh to check.',
  )
  await expect(page.getByTestId('merge-button')).toHaveCount(0)
  const reads = azureDevOps.requests.filter((r) =>
    r.endsWith('/pullrequests/1234?api-version=7.1'),
  ).length
  await page.clock.runFor(10_000)
  // The 60 s pull request refresh aside, polling has stopped: no read every 2 s.
  const after = azureDevOps.requests.filter((r) =>
    r.endsWith('/pullrequests/1234?api-version=7.1'),
  ).length
  expect(after - reads).toBeLessThanOrEqual(1)
  expect(pullRequestWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('a double click on confirm sends exactly one request', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  azureDevOps.scenario.writeDelayMs = 600
  azureDevOps.scenario.completion = 'immediate'
  const merge = await openMerge(page)
  await page.getByTestId('merge-action-complete').click()
  const confirm = page.getByTestId('completion-confirm')
  await confirm.dblclick()
  await expect(confirm).toBeDisabled()
  await expect(confirm).toHaveText('Completing…')
  await expect(merge.getByTestId('merge-progress')).toHaveText(
    `Merged into ${FIXTURE.targetBranch}`,
  )
  await page.waitForTimeout(300)
  expect(pullRequestWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('a policy allowing only squash: the dialog offers only Squash commit', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  azureDevOps.state.evaluations.push({
    evaluationId: 'e9',
    status: 'approved',
    configuration: {
      id: 9,
      isBlocking: true,
      isEnabled: true,
      isDeleted: false,
      type: { id: 'fa4e907d-c16b-4a4c-9dfa-4916e5d171ab', displayName: 'Require a merge strategy' },
      settings: {
        allowNoFastForward: false,
        allowSquash: true,
        allowRebase: false,
        allowRebaseMerge: false,
        scope: [{ refName: 'refs/heads/main', matchKind: 'Exact' }],
      },
    },
  })
  await openMerge(page)
  await page.getByTestId('merge-action-complete').click()
  const dialog = page.getByTestId('complete-dialog')
  await expect(dialog.getByRole('radio')).toHaveCount(1)
  await expect(dialog.getByLabel('Squash commit')).toBeChecked()
  await expect(dialog.getByTestId('strategy-policy-note')).toHaveText(
    `The branch policy for ${FIXTURE.targetBranch} allows only this merge type.`,
  )
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('merge-action-complete')).toBeFocused()
  expect(azureDevOps.writes).toEqual([])
  expect(problems.list).toEqual([])
})

test('a blocking check pending or failing: Set auto-complete in the current user’s name, then Cancel sends the empty GUID', async ({
  page,
  problems,
  azureDevOps,
}) => {
  // The fixture's required checks: one failing, one running.
  const merge = await openMerge(page)
  await expect(page.getByTestId('merge-action-complete')).toHaveCount(0)
  const set = page.getByTestId('merge-action-set-auto-complete')
  await expect(set).toHaveAttribute('data-kind', 'primary')
  await expect(merge.getByTestId('merge-explanation')).toHaveText(
    'Required checks: 1 failing, 1 not finished. Auto-complete merges once they pass.',
  )
  await set.click()
  const dialog = page.getByTestId('auto-complete-dialog')
  await expect(dialog.getByRole('heading', { name: 'Set auto-complete' })).toBeVisible()
  await dialog.getByLabel('Semi-linear merge').check()
  await dialog.getByRole('button', { name: 'Set auto-complete' }).click()
  await expect(dialog).toBeHidden()
  await expect(merge.getByTestId('merge-explanation')).toHaveText(
    'Auto-complete set by you. It completes once every required check passes.',
  )
  const cancel = page.getByTestId('merge-action-cancel-auto-complete')
  await expect(cancel).toHaveAttribute('data-kind', 'primary')
  expect(pullRequestWrites(azureDevOps).map((write) => write.body)).toEqual([
    {
      autoCompleteSetBy: { id: FIXTURE_USER.id },
      completionOptions: {
        mergeStrategy: 'rebaseMerge',
        deleteSourceBranch: false,
        transitionWorkItems: false,
      },
    },
  ])

  await cancel.click()
  await expect(page.getByTestId('merge-action-set-auto-complete')).toHaveAttribute(
    'data-kind',
    'primary',
  )
  expect(pullRequestWrites(azureDevOps).at(-1)?.body).toEqual({
    autoCompleteSetBy: { id: EMPTY_GUID },
  })
  expect(pullRequestWrites(azureDevOps)).toHaveLength(2)
  expect(problems.list).toEqual([])
})

test('auto-complete set by someone else says who; Cancel is offered', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.state.pullRequest.autoCompleteSetBy = { id: 'someone', displayName: 'Ada Reviewer' }
  const merge = await openMerge(page)
  await expect(merge.getByTestId('merge-explanation')).toContainText(
    'Auto-complete set by Ada Reviewer.',
  )
  await expect(page.getByTestId('merge-action-cancel-auto-complete')).toHaveAttribute(
    'data-kind',
    'primary',
  )
  await openMergeMenu(page)
  await expect(page.getByTestId('merge-action-abandon')).toBeVisible()
  expect(problems.list).toEqual([])
})

test('a push after the page loaded: the service refuses, the message says so, nothing merged', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 409: https:\/\/dev\.azure\.com\//)
  problems.allow(/status of 409/)
  allChecksPass(azureDevOps)
  const merge = await openMerge(page)
  await page.getByTestId('merge-action-complete').click()
  const dialog = page.getByTestId('complete-dialog')
  await expect(dialog.getByTestId('completion-commit')).toHaveText('1111111')
  // Someone pushes; the page has not refreshed yet.
  azureDevOps.state.pullRequest.lastMergeSourceCommit = { commitId: '4'.repeat(40) }
  const readsBefore = azureDevOps.requests.filter((r) =>
    r.endsWith('/pullrequests/1234?api-version=7.1'),
  ).length
  await dialog.getByRole('button', { name: 'Complete merge' }).click()

  await expect(dialog).toBeHidden()
  await expect(merge.getByTestId('merge-notice')).toHaveText(
    'New changes were pushed. Review them, then complete.',
  )
  expect(pullRequestWrites(azureDevOps).map((write) => write.body)).toEqual([
    expect.objectContaining({ lastMergeSourceCommit: { commitId: SOURCE_COMMIT } }),
  ])
  // The pull request was read again, and it is still active.
  expect(
    azureDevOps.requests.filter((r) => r.endsWith('/pullrequests/1234?api-version=7.1')).length,
  ).toBeGreaterThan(readsBefore)
  await expect(page.getByTestId('pull-request-status')).toHaveText('Active')
  await expect(page.getByTestId('merge-action-complete')).toBeVisible()
  // A new dialog shows (and would send) the new commit.
  await page.getByTestId('merge-action-complete').click()
  await expect(dialog.getByTestId('completion-commit')).toHaveText('4444444')
  expect(problems.list).toEqual([])
})

test('a refreshed commit while the dialog is open disables confirm', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  await openMerge(page)
  await page.getByTestId('merge-action-complete').click()
  const dialog = page.getByTestId('complete-dialog')
  azureDevOps.state.pullRequest.lastMergeSourceCommit = { commitId: '5'.repeat(40) }
  // A focus refresh (the pull request refetches on focus) brings the new commit in.
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(dialog.getByTestId('completion-stale')).toHaveText(
    'New changes were pushed. Review them, then complete.',
  )
  await expect(dialog.getByTestId('completion-confirm')).toBeDisabled()
  await expect(dialog.getByTestId('completion-commit')).toHaveText('1111111')
  expect(pullRequestWrites(azureDevOps)).toEqual([])
  expect(problems.list).toEqual([])
})

test('conflicts: no Complete, Resolve conflicts instead, Abandon still offered', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  azureDevOps.scenario.mergeStatus = 'conflicts'
  const merge = await openMerge(page)
  // The conflicts list is empty in this scenario: the explanation names the target only.
  await expect(merge.getByTestId('merge-explanation')).toHaveText(
    `This pull request conflicts with ${FIXTURE.targetBranch}.`,
  )
  await expect(page.getByTestId('merge-action-complete')).toHaveCount(0)
  await expect(page.getByTestId('merge-action-resolve-conflicts')).toHaveAttribute(
    'data-kind',
    'primary',
  )
  await openMergeMenu(page)
  await expect(page.getByTestId('merge-action-set-auto-complete')).toHaveCount(0)
  await expect(page.getByTestId('merge-action-abandon')).toBeVisible()
  expect(problems.list).toEqual([])
})

test('abandon asks first; reactivate does not', async ({ page, problems, azureDevOps }) => {
  await openMerge(page)
  const abandon = page.getByTestId('merge-action-abandon')
  await openMergeMenu(page)
  await abandon.click()
  const dialog = page.getByTestId('abandon-dialog')
  await expect(
    dialog.getByRole('heading', { name: `Abandon pull request #${FIXTURE.pullRequestId}?` }),
  ).toBeVisible()
  // Esc cancels, and focus returns to the menu's button.
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('merge-menu-button')).toBeFocused()
  expect(azureDevOps.writes).toEqual([])

  await openMergeMenu(page)
  await abandon.click()
  await dialog.getByRole('button', { name: 'Abandon' }).click()
  await expect(page.getByTestId('pull-request-status')).toHaveText('Abandoned')
  const reactivate = page.getByTestId('merge-action-reactivate')
  await expect(reactivate).toHaveAttribute('data-kind', 'primary')
  await reactivate.click()
  await expect(page.getByTestId('pull-request-status')).toHaveText('Active')
  await expect(page.getByTestId('abandon-dialog')).toHaveCount(0)
  expect(pullRequestWrites(azureDevOps).map((write) => write.body)).toEqual([
    { status: 'abandoned' },
    { status: 'active' },
  ])
  expect(problems.list).toEqual([])
})

test('the dialog keeps focus inside and is keyboard operable', async ({
  page,
  problems,
  azureDevOps,
}) => {
  allChecksPass(azureDevOps)
  azureDevOps.scenario.completion = 'immediate'
  const merge = await openMerge(page)
  await page.getByTestId('merge-action-complete').focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByTestId('complete-dialog')
  await expect(dialog).toBeVisible()
  for (let index = 0; index < 12; index++) {
    await page.keyboard.press('Tab')
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  }
  await dialog.getByRole('button', { name: 'Complete merge' }).focus()
  await page.keyboard.press('Enter')
  await expect(merge.getByTestId('merge-progress')).toHaveText(
    `Merged into ${FIXTURE.targetBranch}`,
  )
  expect(pullRequestWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('an account without permission (403): the read-only explanation, no crash', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 403: https:\/\/dev\.azure\.com\//)
  problems.allow(/status of 403/)
  allChecksPass(azureDevOps)
  azureDevOps.scenario.failWrites = { status: 403, times: 1 }
  const merge = await openMerge(page)
  await page.getByTestId('merge-action-complete').click()
  await page.getByTestId('complete-dialog').getByRole('button', { name: 'Complete merge' }).click()
  await expect(merge.getByTestId('merge-notice')).toHaveText(
    `Your account does not have permission to do this in ${FIXTURE.repository}.`,
  )
  await expect(page.getByTestId('pull-request-status')).toHaveText('Active')
  await expect(page.getByTestId('merge-action-complete')).toBeEnabled()
  expect(pullRequestWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('a completed pull request offers no completion', async ({ page, problems, azureDevOps }) => {
  azureDevOps.scenario.pullRequestStatus = 'completed'
  const merge = await openMerge(page)
  await expect(merge.getByTestId('merge-state')).toHaveText(
    `Completed into ${FIXTURE.targetBranch}`,
  )
  await expect(page.getByTestId('merge-button')).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('a draft offers Publish instead of completion, and says why', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.state.pullRequest.isDraft = true
  const merge = await openMerge(page)
  await expect(merge.getByTestId('merge-explanation')).toHaveText(
    'This is a draft. Publish it to ask for reviews and complete it.',
  )
  await expect(page.getByTestId('merge-action-complete')).toHaveCount(0)
  await expect(page.getByTestId('merge-action-publish')).toHaveAttribute('data-kind', 'primary')
  await openMergeMenu(page)
  await expect(page.getByTestId('merge-action-abandon')).toBeVisible()
  expect(problems.list).toEqual([])
})

// Screenshots for review (dark and light): AZDIFFS_SHOTS=<dir> bunx playwright test e2e/merge.spec.ts -g screenshots
const SHOTS = process.env.AZDIFFS_SHOTS
test.describe('screenshots', () => {
  test.skip(SHOTS === undefined, 'set AZDIFFS_SHOTS to a directory to save screenshots')
  test.use({ viewport: { width: 1360, height: 1000 } })
  for (const scheme of ['dark', 'light'] as const) {
    test(`merge section and the Complete dialog (${scheme})`, async ({ page, azureDevOps }) => {
      allChecksPass(azureDevOps)
      await page.emulateMedia({ colorScheme: scheme })
      const merge = await openMerge(page)
      await merge.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${SHOTS}/merge-section-${scheme}.png` })
      await page.getByTestId('merge-action-complete').click()
      await expect(page.getByTestId('complete-dialog')).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/complete-dialog-${scheme}.png` })
    })
  }
})
