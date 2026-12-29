// The AI summary card on the Overview. The shared server's PATH has no AI tool, so the
// card is absent there. Dedicated servers get the fake `claude` (support/fake-ai), which
// refuses anything but the no-tools invocation (fixed arguments, prompt on stdin, empty
// working directory, no AZDIFFS_* variables) and counts its runs.
import { existsSync, readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { type DedicatedServer, startAzdiffs } from './support/azdiffs.ts'
import { FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`

test.use({ viewport: { width: 1440, height: 1400 } })

async function openOverview(page: Page, origin = ''): Promise<void> {
  await page.goto(withKey(`${origin}${PR_PATH}`))
  await expect(page.getByTestId('overview')).toBeVisible()
  await expect(page.getByTestId('description')).toBeVisible()
}

function runs(server: DedicatedServer): number {
  return readFileSync(server.claude.runs, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0).length
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('without an installed AI tool there is no Summary card and no request error', async ({
  page,
  problems,
}) => {
  const tools = page.waitForResponse('**/api/ai/tools')
  await openOverview(page)
  expect(await (await tools).json()).toEqual({ tools: [] })
  await expect(page.getByTestId('changed-files')).toBeVisible()
  await expect(page.getByTestId('summary-card')).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('summarize with Claude Code: provider note, summary, cache on reload, Regenerate, stale notice', async ({
  page,
  problems,
  azureDevOps,
}) => {
  const server = await startAzdiffs('summary', 'azure-cli', { aiTools: true })
  try {
    const contentRequests = () => azureDevOps.content.total
    await openOverview(page, server.origin)
    const card = page.getByTestId('summary-card')
    await expect(card.getByTestId('summary-provider')).toHaveText(
      "Sends this pull request's changed files to Anthropic (Claude Code)",
    )
    // Nothing is loaded or run before the click.
    expect(contentRequests()).toBe(0)
    expect(runs(server)).toBe(0)

    await card.getByRole('button', { name: 'Summarize changes' }).click()
    const text = card.getByTestId('summary-text')
    await expect(text.getByRole('heading', { name: 'What changed' })).toBeVisible()
    await expect(text.getByText('In short:')).toBeVisible()
    await expect(text.locator('code', { hasText: 'src/client/retry.ts:12' })).toBeVisible()
    await expect(card.getByTestId('summary-footer')).toContainText('Claude Code · for update 2 ·')
    expect(runs(server)).toBe(1)
    // The prompt carries the latest update's diff inside the data block.
    const prompt = readFileSync(server.claude.prompt, 'utf8')
    expect(prompt).toContain(`Title: ${FIXTURE.title}`)
    expect(prompt).toMatch(
      /<pull_request>[\s\S]*\+\+\+ b\/src\/client\/retry\.ts[\s\S]*<\/pull_request>/,
    )
    expect(contentRequests()).toBeGreaterThan(0)

    // A reload shows the cached summary without a second run.
    await page.reload()
    await expect(card.getByTestId('summary-text').getByText('In short:')).toBeVisible()
    expect(runs(server)).toBe(1)

    // Collapsible.
    await card.getByRole('button', { name: 'Hide summary' }).click()
    await expect(card.getByTestId('summary-text')).toHaveCount(0)
    await card.getByRole('button', { name: 'Show summary' }).click()
    await expect(card.getByTestId('summary-text')).toBeVisible()

    await card.getByTestId('summary-footer').getByRole('button', { name: 'Regenerate' }).click()
    await expect(card).toHaveAttribute('data-state', 'done')
    await expect.poll(() => runs(server)).toBe(2)

    // A newer update arrives: the earlier summary stays, marked as older.
    azureDevOps.scenario.files.iterations = 3
    await page.reload()
    await expect(card.getByTestId('summary-stale')).toContainText(
      'Newer changes since this summary',
    )
    await expect(card.getByTestId('summary-footer')).toContainText('for update 2')
    expect(runs(server)).toBe(2)
  } finally {
    await server.stop()
  }
  expect(problems.list).toEqual([])
})

test('Cancel during a slow run returns to idle and stops the tool', async ({ page, problems }) => {
  // The cancelled request is the page's own doing.
  problems.allow(/\/api\/ai\/summary/)
  const server = await startAzdiffs('summary-cancel', 'azure-cli', { aiTools: true })
  try {
    server.setClaude('slow')
    await openOverview(page, server.origin)
    const card = page.getByTestId('summary-card')
    await card.getByRole('button', { name: 'Summarize changes' }).click()
    await expect(card.getByRole('status')).toHaveText('Summarizing with Claude Code…')
    await expect.poll(() => existsSync(server.claude.pid)).toBe(true)
    const pid = Number(readFileSync(server.claude.pid, 'utf8'))
    expect(isRunning(pid)).toBe(true)

    await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await card.getByRole('button', { name: 'Cancel' }).click()
    await expect(card.getByRole('button', { name: 'Summarize changes' })).toBeVisible()
    await expect.poll(() => isRunning(pid)).toBe(false)
  } finally {
    await server.stop()
  }
  expect(problems.list).toEqual([])
})
