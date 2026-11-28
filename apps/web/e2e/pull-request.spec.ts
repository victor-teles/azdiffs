import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

test('a mirrored pull request path with #key signs in and shows the pull request', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await page.goto(withKey(PR_PATH))

  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  // The fragment is gone from the address bar; the path (with its encoded space) is intact.
  expect(new URL(page.url()).hash).toBe('')
  // The pull request's own address is its Overview.
  expect(new URL(page.url()).pathname).toBe(PR_PATH)

  const indicator = page.getByTestId('session-indicator')
  await expect(indicator).toContainText(FIXTURE.userName)
  await expect(indicator).toContainText('via Azure CLI')

  await expect(page.getByRole('heading', { level: 1 })).toContainText(`#${FIXTURE.pullRequestId}`)
  await expect(page.getByTestId('pull-request-status')).toHaveText('Active')
  await expect(page.locator('header').getByText(FIXTURE.author, { exact: true })).toBeVisible()
  await expect(page.getByTestId('pull-request-branches')).toHaveText(
    `${FIXTURE.sourceBranch} → ${FIXTURE.targetBranch}`,
  )
  await expect(page.getByRole('link', { name: 'Open in Azure DevOps' })).toHaveAttribute(
    'href',
    `https://dev.azure.com${PR_PATH}?azdiffs=stay`,
  )

  // The project name was re-encoded for the API call.
  expect(azureDevOps.requests).toContain(
    `GET https://dev.azure.com/${FIXTURE.organization}/Fixture%20Project/_apis/git/pullrequests/${FIXTURE.pullRequestId}?api-version=7.1`,
  )
  expect(problems.list).toEqual([])
})

test('the short form without a project works', async ({ page, problems }) => {
  await page.goto(
    withKey(
      `/${FIXTURE.organization}/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`,
    ),
  )
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})

test('a pull request that does not exist shows the not-found state', async ({ page, problems }) => {
  problems.allow(/HTTP 404: https:\/\/dev\.azure\.com\//)
  problems.allow(/status of 404/)
  await page.goto(
    withKey(
      `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/999`,
    ),
  )
  await expect(page.getByRole('heading', { name: 'Pull request not found' })).toBeVisible()
  expect(problems.list).toEqual([])
})

test('the key persists for later visits without a fragment', async ({ page, problems }) => {
  await page.goto(withKey('/'))
  await expect(page.getByTestId('session-indicator')).toContainText(FIXTURE.userName)
  // Let the inbox finish loading: a full page load would cancel its requests.
  await expect(page.getByTestId('inbox-count')).toHaveCount(2)
  await page.goto(PR_PATH)
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})
