import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

test('pasting a pull request URL opens the mirrored route; organizations are listed', async ({
  page,
  problems,
}) => {
  await page.goto(withKey('/'))
  await expect(page.getByTestId('session-indicator')).toContainText(FIXTURE.userName)
  const organizations = page.getByRole('region', { name: 'Your organizations' })
  await expect(organizations.getByRole('link', { name: 'fixture-org', exact: true })).toBeVisible()
  await expect(organizations.getByRole('link', { name: 'second-fixture-org' })).toBeVisible()

  await page
    .getByLabel('Pull request URL')
    .fill(
      `https://dev.azure.com/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}?_a=files`,
    )
  await page.getByRole('button', { name: 'Open' }).click()

  // The pull request's address opens its Overview.
  await expect(page).toHaveURL(
    `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`,
  )
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})

test('an invalid URL shows an inline message with an example', async ({ page, problems }) => {
  await page.goto(withKey('/'))
  await page.getByLabel('Pull request URL').fill('https://github.com/a/b/pull/1')
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(
    page.getByText(/That is not an Azure DevOps pull request URL\. Example:/),
  ).toBeVisible()
  await expect(page).toHaveURL('/')
  expect(problems.list).toEqual([])
})

test('a legacy visualstudio.com URL opens the dev.azure.com route', async ({ page, problems }) => {
  await page.goto(withKey('/'))
  await page
    .getByLabel('Pull request URL')
    .fill(
      `https://${FIXTURE.organization}.visualstudio.com/DefaultCollection/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`,
    )
  await page.getByLabel('Pull request URL').press('Enter')
  await expect(
    page.getByRole('heading', { level: 1, name: new RegExp(FIXTURE.title) }),
  ).toBeVisible()
  expect(problems.list).toEqual([])
})
