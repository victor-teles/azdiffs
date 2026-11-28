import { expect, test } from './support/test.ts'

test('the home page renders the product name and the URL box', async ({ page, problems }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Open a pull request' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'azdiffs' })).toBeVisible()
  await expect(page.getByLabel('Pull request URL')).toBeVisible()
  expect(problems.list).toEqual([])
})

test('a deep link to an unknown nested path shows the not-found page', async ({
  page,
  problems,
}) => {
  await page.goto('/some/nested/unknown/path')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'azdiffs' })).toBeVisible()
  expect(problems.list).toEqual([])
})

test('a pull request path with a non-numeric id is not found', async ({ page, problems }) => {
  for (const id of ['abc', '0', '-1']) {
    await page.goto(`/fixture-org/Fixture%20Project/_git/fixture-repo/pullrequest/${id}`)
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
  }
  expect(problems.list).toEqual([])
})

test('HTML responses carry the Content Security Policy', async ({ request }) => {
  const response = await request.get('/')
  const policy = response.headers()['content-security-policy'] ?? ''
  for (const directive of [
    "default-src 'self'",
    "script-src 'self'",
    "connect-src 'self' https://dev.azure.com https://app.vssps.visualstudio.com",
    "object-src 'none'",
    "frame-ancestors 'none'",
  ]) {
    expect(policy).toContain(directive)
  }
})

test.describe('diff fixture', () => {
  // Tall enough that the virtualized view renders all three files without scrolling.
  test.use({ viewport: { width: 1280, height: 2000 } })

  test('the diff fixture renders three highlighted diffs under the CSP and switches layout', async ({
    page,
    problems,
  }) => {
    const workers: string[] = []
    page.on('worker', (worker) => workers.push(worker.url()))

    await page.goto('/dev/diff')

    // Locators pierce the diff engine's shadow roots.
    for (const name of [
      'src/payments/retry.ts',
      'src/payments/sleep.ts',
      'src/payments/legacy-retry.js',
    ]) {
      await expect(page.getByText(name, { exact: true })).toBeVisible()
    }
    await expect(page.getByText('return await task()').first()).toBeVisible()
    await expect(page.locator('[data-overflow="scroll"]').first()).toBeVisible()

    // Highlighted: code tokens carry theme colors, so a keyword is not plain text.
    const keyword = page.locator('[data-line] span', { hasText: /^export$/ }).first()
    await expect(keyword).toBeVisible()
    await expect
      .poll(() => keyword.evaluate((element) => element.getAttribute('style') ?? ''))
      .toContain('--diffs-token')
    expect(workers.length).toBeGreaterThan(0)

    // The first file is the modification; `single` is the engine's one-column (unified) layout.
    const modified = page.locator('pre[data-diff-type]').first()
    await expect(modified).toHaveAttribute('data-diff-type', 'split')
    await page.getByRole('button', { name: 'unified' }).click()
    await expect(modified).toHaveAttribute('data-diff-type', 'single')
    await expect(page.getByRole('button', { name: 'unified' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await page.getByRole('button', { name: 'wrap' }).click()
    await expect(page.locator('[data-overflow="wrap"]').first()).toBeVisible()

    expect(problems.list).toEqual([])
  })
})
