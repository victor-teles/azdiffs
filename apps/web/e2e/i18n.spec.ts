// The page speaks the browser's language (pt-BR, es, else English), the language menu
// switches it and the choice survives a reload; the AI summary is asked for in it.
import { readFileSync } from 'node:fs'
import { startAzdiffs } from './support/azdiffs.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

test.describe('a Brazilian Portuguese browser', () => {
  test.use({ locale: 'pt-BR', viewport: { width: 1440, height: 1400 } })

  test('starts in pt-BR; the language menu switches to English and remembers it', async ({
    page,
    problems,
  }) => {
    await page.goto(withKey('/'))
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
    await expect(page.getByRole('region', { name: 'Suas organizações' })).toBeVisible()
    await expect(page.getByLabel('URL do pull request')).toBeVisible()

    await page.getByRole('button', { name: 'Idioma: Português (Brasil)' }).click()
    await page.getByRole('menuitemradio', { name: 'English' }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('region', { name: 'Your organizations' })).toBeVisible()
    await expect(page.getByLabel('Pull request URL')).toBeVisible()

    await page.reload()
    await expect(page.getByRole('region', { name: 'Your organizations' })).toBeVisible()
    expect(problems.list).toEqual([])
  })

  test('the AI summary is asked for in Portuguese', async ({ page, problems }) => {
    const server = await startAzdiffs('summary-pt', 'azure-cli', { aiTools: true })
    try {
      await page.goto(withKey(`${server.origin}${PR_PATH}`))
      const card = page.getByTestId('summary-card')
      await expect(card.getByTestId('summary-provider')).toHaveText(
        'Envia os arquivos alterados deste pull request para Anthropic (Claude Code)',
      )
      const request = page.waitForRequest('**/api/ai/summary')
      await card.getByRole('button', { name: 'Resumir alterações' }).click()
      expect((await request).postDataJSON()).toMatchObject({ language: 'pt-BR' })
      await expect(card.getByTestId('summary-text')).toBeVisible()
      const prompt = readFileSync(server.claude.prompt, 'utf8')
      expect(prompt).toContain('Write the whole summary in Brazilian Portuguese (pt-BR)')
      expect(prompt).toContain('### O que mudou')
    } finally {
      await server.stop()
    }
    expect(problems.list).toEqual([])
  })
})

test.describe('a Spanish browser', () => {
  test.use({ locale: 'es-MX' })

  test('starts in Spanish', async ({ page, problems }) => {
    await page.goto(withKey('/'))
    await expect(page.locator('html')).toHaveAttribute('lang', 'es')
    await expect(page.getByRole('region', { name: 'Tus organizaciones' })).toBeVisible()
    expect(problems.list).toEqual([])
  })
})

test.describe('a browser in a language azdiffs does not speak', () => {
  test.use({ locale: 'fr-FR' })

  test('falls back to English', async ({ page, problems }) => {
    await page.goto(withKey('/'))
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('region', { name: 'Your organizations' })).toBeVisible()
    expect(problems.list).toEqual([])
  })
})
