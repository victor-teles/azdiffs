// A server whose config directory saves the PAT organization with the PAT method (and a
// fake token in credentials.json). The page never branches on the method for requests;
// the server hands it a `Basic` header for that organization.
import { type DedicatedServer, startAzdiffs } from './support/azdiffs.ts'
import { FAKE_PAT, FAKE_PAT_AUTHORIZATION, PAT_ORGANIZATION } from './support/env.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${PAT_ORGANIZATION}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

let server: DedicatedServer
test.beforeAll(async () => {
  server = await startAzdiffs('pat', 'pat')
})
test.afterAll(async () => {
  await server.stop()
})

test('a PAT organization sends Basic to dev.azure.com only and says "via PAT"', async ({
  page,
  problems,
  azureDevOps,
}) => {
  const authorizations: string[] = []
  page.on('request', (request) => {
    const authorization = request.headers().authorization
    if (authorization !== undefined)
      authorizations.push(`${new URL(request.url()).host} ${authorization}`)
  })

  await page.goto(withKey(`${server.origin}${PR_PATH}`))
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  const indicator = page.getByTestId('session-indicator')
  await expect(indicator).toContainText(FIXTURE.userName)
  await expect(indicator).toContainText('via PAT')

  await page.getByLabel('Sign-in help').click()
  await expect(page.getByText(`npx azdiffs config --remove ${PAT_ORGANIZATION}`)).toBeVisible()
  // The help stays inside the sidebar (it once ran past the window's left edge).
  const help = await page.getByTestId('sign-in-help').boundingBox()
  const sidebar = await page.getByRole('complementary').first().boundingBox()
  expect(help).not.toBeNull()
  expect(sidebar).not.toBeNull()
  if (help !== null && sidebar !== null) {
    expect(help.x).toBeGreaterThanOrEqual(sidebar.x)
    expect(help.x + help.width).toBeLessThanOrEqual(sidebar.x + sidebar.width)
  }

  expect(azureDevOps.requests.length).toBeGreaterThan(0)
  expect(azureDevOps.requests.every((r) => r.includes(' https://dev.azure.com/'))).toBe(true)
  expect(azureDevOps.requests.some((r) => r.includes('app.vssps.visualstudio.com'))).toBe(false)
  expect(authorizations.length).toBeGreaterThan(0)
  expect(authorizations.every((a) => a === `dev.azure.com ${FAKE_PAT_AUTHORIZATION}`)).toBe(true)

  // The token is in memory only: not in storage, cookies or the URL (also checked for every test).
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]),
  )
  expect(stored).not.toContain(FAKE_PAT)
  expect(stored).not.toContain(FAKE_PAT_AUTHORIZATION.slice('Basic '.length))
  expect(JSON.stringify(await page.context().cookies())).not.toContain(FAKE_PAT)
  expect(problems.list).toEqual([])
})

test('a 203 for the PAT organization shows the expired-token message', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.scenario.refuseOrganization = true
  await page.goto(withKey(`${server.origin}${PR_PATH}`))
  await expect(
    page.getByRole('heading', { name: `${PAT_ORGANIZATION} did not accept the token` }),
  ).toBeVisible()
  await expect(
    page.getByText('Your token expired or was revoked. Run: npx azdiffs setup'),
  ).toBeVisible()
  await expect(
    page.getByText(`npx azdiffs setup --org ${PAT_ORGANIZATION}`, { exact: true }),
  ).toBeVisible()
  // No "who is signed in" lookup: that needs app.vssps.visualstudio.com, which a PAT cannot use.
  expect(azureDevOps.requests.some((r) => r.includes('app.vssps.visualstudio.com'))).toBe(false)
  expect(problems.list).toEqual([])
})

test('the home page with only PAT organizations makes no account-level call', async ({
  page,
  problems,
  azureDevOps,
}) => {
  // No allowances: an account-level token request would be refused (503) and Chromium
  // would log it as a console error, which `problems` fails on.
  const tokenRequests: unknown[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/token') tokenRequests.push(request.postDataJSON())
  })
  await page.goto(withKey(`${server.origin}/`))
  await expect(page.getByLabel('Pull request URL')).toBeVisible()
  // The inbox of the PAT organization loads from dev.azure.com with the PAT.
  const inbox = page.locator(
    `[data-testid="inbox-organization"][data-organization="${PAT_ORGANIZATION}"]`,
  )
  await expect(inbox.getByTestId('inbox-empty')).toHaveText('Nothing waiting for your review.')
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('alert')).toHaveCount(0)
  // Only the PAT organization's token was asked for; never one without an organization.
  expect(tokenRequests.length).toBeGreaterThan(0)
  expect(tokenRequests).toEqual(tokenRequests.map(() => ({ organization: PAT_ORGANIZATION })))
  expect(azureDevOps.requests.length).toBeGreaterThan(0)
  expect(
    azureDevOps.requests.every((r) =>
      r.startsWith(`GET https://dev.azure.com/${PAT_ORGANIZATION}/`),
    ),
  ).toBe(true)
  expect(problems.list).toEqual([])
})

test('a refused write with a PAT says the token may lack Code: Read & write', async ({
  page,
  problems,
  azureDevOps,
}) => {
  problems.allow(/HTTP 403: https:\/\/dev\.azure\.com\//)
  problems.allow(/status of 403/)
  azureDevOps.scenario.failWrites = { status: 403, times: 1 }
  await page.goto(withKey(`${server.origin}${PR_PATH}`))
  const vote = page.getByTestId('vote-control')
  await vote.getByRole('button', { name: 'Approve' }).click()
  await expect(vote.getByRole('alert')).toHaveText(
    `Your account does not have permission to do this in ${FIXTURE.repository}. Your token may be missing Code: Read & write.`,
  )
  // Rolled back, sent once, and reading still works.
  await expect(vote.getByRole('button', { name: 'Approve', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  expect(azureDevOps.writes).toHaveLength(1)
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})
