import { startAzdiffs } from './support/azdiffs.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

test('without a launch key the page asks to be opened from the terminal', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await page.goto(PR_PATH)
  await expect(page.getByRole('heading', { name: 'Open azdiffs from your terminal' })).toBeVisible()
  await expect(page.getByText('npx azdiffs', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  expect(azureDevOps.requests).toEqual([])
  expect(problems.list).toEqual([])
})

test('a launch key the server refuses shows the same state', async ({ page, problems }) => {
  problems.allow(/\/api\/token/)
  // The sidebar asks for the saved organizations with the same key; refused too.
  problems.allow(/\/api\/settings/)
  problems.allow(/status of 403/)
  await page.goto(`${PR_PATH}#key=${'w'.repeat(43)}`)
  await expect(page.getByRole('heading', { name: 'Open azdiffs from your terminal' })).toBeVisible()
  expect(problems.list).toEqual([])
})

test('an ended Azure CLI session shows its state, and Try again recovers', async ({
  page,
  problems,
}) => {
  problems.allow(/\/api\/token/)
  problems.allow(/status of 503/)
  const server = await startAzdiffs('session-ended')
  try {
    server.setAz('not-logged-in')
    await page.goto(withKey(`${server.origin}${PR_PATH}`))
    await expect(page.getByRole('heading', { name: 'Azure CLI session ended' })).toBeVisible()
    await expect(page.getByText('Run az login in a terminal, then try again.')).toBeVisible()

    server.setAz('ok')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
    ).toBeVisible()
    await expect(page.getByTestId('session-indicator')).toContainText(FIXTURE.userName)
  } finally {
    await server.stop()
  }
  expect(problems.list).toEqual([])
})

test('a stopped server shows the "no longer running" state', async ({ page, problems }) => {
  problems.allow(/\/api\/token/)
  const server = await startAzdiffs('stopped')
  await page.goto(withKey(`${server.origin}${PR_PATH}`))
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  await server.stop()
  // Another pull request in the same organization: the page needs a fresh token (this
  // server's tokens expire within the refresh window) and cannot get one.
  await page.evaluate(
    (path) => {
      window.history.pushState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
    PR_PATH.replace(/\d+$/, '77'),
  )
  await expect(page.getByRole('heading', { name: 'azdiffs is not running' })).toBeVisible()
  await expect(
    page.getByText('azdiffs is no longer running. Start it again with npx azdiffs.'),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})

test('an organization that refuses the token shows who is signed in and what to do', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.scenario.refuseOrganization = true
  await page.goto(withKey(PR_PATH))
  await expect(
    page.getByRole('heading', { name: `No access to ${FIXTURE.organization}` }),
  ).toBeVisible()
  await expect(
    page.getByText(
      `Signed in as ${FIXTURE.userName}, but this account cannot access ${FIXTURE.organization}.`,
    ),
  ).toBeVisible()
  await expect(page.getByText('npx azdiffs --tenant <tenant>', { exact: true })).toBeVisible()
  // The first refusal discarded the token; the retry asked for a fresh one, and was refused too.
  const connectionData = azureDevOps.requests.filter((r) => r.includes('/_apis/connectionData'))
  expect(connectionData).toHaveLength(2)
  expect(problems.list).toEqual([])
})

test('signing out is explained in the help popover', async ({ page }) => {
  await page.goto(withKey(PR_PATH))
  await page.getByLabel('Sign-in help').click()
  await expect(page.getByText('az logout')).toBeVisible()
})
