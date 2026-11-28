// Records the scenes of the demo video as numbered JPEG frames in out/frames/.
// Run from the repository root, after `bunx turbo run build:e2e`:
//   node .factory/marketing/demo/record.ts [terminal|review|conflicts|endcard]
// The browser scenes are the real web app on the e2e fixtures (mocked Azure DevOps).
// The terminal scene replays picker.json, the real CLI's output (see capture-terminal.py).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Browser, Locator, Page } from '@playwright/test'
import { startAzdiffs } from '../../../apps/web/e2e/support/azdiffs.ts'
import { E2E_LAUNCH_KEY } from '../../../apps/web/e2e/support/env.ts'
import {
  FIXTURE,
  mockAzureDevOps,
  withConflicts,
} from '../../../apps/web/e2e/support/mock-azure-devops.ts'

// Playwright is installed in apps/web only.
const require = createRequire(join(import.meta.dirname, '../../../apps/web/package.json'))
const { chromium, expect } = require('@playwright/test') as typeof import('@playwright/test')

const KIT = import.meta.dirname
const OUT = join(KIT, 'out/frames')
const withKey = (path: string) => `${path}#key=${E2E_LAUNCH_KEY}`
const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const BACKOFF = 'src/client/backoff.ts'

/** A page without device emulation, so the screencast keeps the real 1.5 scale (1920x1080). */
async function demoPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ viewport: null, colorScheme: 'dark', locale: 'en-US', baseURL })
  const page = await context.newPage()
  await page.addInitScript(overlay)
  return page
}

/** Runs in every document: demo names, a visible pointer, and the caption pill. */
function overlay(): void {
  const pairs: [RegExp, string][] = [
    [/Add retry with backoff to the fixture client/g, 'Add retry with backoff to the HTTP client'],
    [/the fixture service/g, 'the payments service'],
    [/Fixture Project/g, 'Payments'],
    [/second-fixture-org/g, 'fabrikam'],
    [/fixture-org/g, 'contoso'],
    [/fixture-repo/g, 'payments-api'],
    [/fixture-retry/g, 'http-retry'],
    [/fixture-ci\/lint/g, 'ci/lint'],
    [/Fixture CI/g, 'CI build'],
    [/Fixture Author/g, 'Ana Souza'],
    [/Fixture User/g, 'Li Wei'],
    [/Fixture Reviewer/g, 'João Lima'],
    [/Fixture Team/g, 'Payments Team'],
    [/^FA$/, 'AS'],
    [/^FU$/, 'LW'],
    [/name=fixture/g, 'name=payments'],
  ]
  const seen = new WeakSet<ShadowRoot>()
  const fix = (node: Node): void => {
    let text = node.nodeValue ?? ''
    for (const [from, to] of pairs) text = text.replace(from, to)
    if (text !== node.nodeValue) node.nodeValue = text
  }
  const walk = (root: Node): void => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) fix(node)
    if (!(root instanceof Element || root instanceof ShadowRoot || root instanceof Document)) return
    if (root instanceof Element && root.shadowRoot) watch(root.shadowRoot)
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) watch(element.shadowRoot)
      if (element.tagName === 'P' && element.textContent?.includes('azdDescriptionInjected')) {
        ;(element as HTMLElement).style.display = 'none'
      }
    }
  }
  const watch = (root: Document | ShadowRoot): void => {
    if (root instanceof ShadowRoot) {
      if (seen.has(root)) return
      seen.add(root)
    }
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') fix(mutation.target)
        for (const node of mutation.addedNodes) {
          if (node.nodeType === 3) fix(node)
          else walk(node)
        }
      }
    }).observe(root, { subtree: true, childList: true, characterData: true })
    walk(root)
  }

  const start = (): void => {
    watch(document)
    const layer = document.createElement('div')
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647'
    const pointer = document.createElement('div')
    pointer.style.cssText = 'position:absolute;left:0;top:0;width:22px;height:22px;opacity:0;will-change:transform'
    pointer.innerHTML =
      '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2l15 7.5-6.2 1.9L9.9 18z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></svg>'
    const ring = document.createElement('div')
    ring.style.cssText =
      'position:absolute;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid #4c8dff;opacity:0'
    const caption = document.createElement('div')
    caption.style.cssText =
      'position:absolute;left:50%;bottom:34px;transform:translateX(-50%);padding:11px 20px;border-radius:12px;' +
      'background:rgba(16,16,16,.94);border:1px solid rgba(255,255,255,.2);box-shadow:0 10px 30px rgba(0,0,0,.6);' +
      'color:#fff;font:500 19px/1.3 Inter,"Inter Variable",system-ui,sans-serif;white-space:nowrap;opacity:0;' +
      'transition:opacity .22s ease;display:flex;align-items:center;gap:7px'
    layer.append(ring, pointer, caption)
    document.documentElement.append(layer)
    window.addEventListener(
      'mousemove',
      (event) => {
        pointer.style.opacity = '1'
        pointer.style.transform = `translate(${event.clientX - 3}px,${event.clientY - 2}px)`
        ring.style.transform = `translate(${event.clientX}px,${event.clientY}px)`
      },
      true,
    )
    window.addEventListener(
      'mousedown',
      () => {
        ring.animate(
          [
            { opacity: 0.9, scale: '0.4' },
            { opacity: 0, scale: '1.2' },
          ],
          { duration: 420, easing: 'ease-out' },
        )
      },
      true,
    )
    ;(window as unknown as { __caption(text: string): void }).__caption = (text) => {
      if (text === '') {
        caption.style.opacity = '0'
        return
      }
      caption.replaceChildren()
      for (const part of text.split(/(\[[^\]]+\])/)) {
        if (part === '') continue
        const span = document.createElement('span')
        if (part.startsWith('[')) {
          span.textContent = part.slice(1, -1)
          span.style.cssText =
            'font:600 15px/1 Menlo,monospace;padding:6px 9px;border-radius:7px;background:#2a2a2a;' +
            'border:1px solid rgba(255,255,255,.28);border-bottom-width:2px;color:#fff'
        } else {
          span.textContent = part.trim()
        }
        caption.append(span)
      }
      caption.style.opacity = '1'
    }
  }
  if (document.body) start()
  else document.addEventListener('DOMContentLoaded', start)
}

const caption = (page: Page, text: string) =>
  page.evaluate((value) => (window as unknown as { __caption(text: string): void }).__caption(value), text)

let pointer = { x: 900, y: 420 }
async function glide(page: Page, x: number, y: number, ms = 650): Promise<void> {
  const steps = Math.max(10, Math.round(ms / 16))
  const from = pointer
  for (let step = 1; step <= steps; step += 1) {
    const eased = 0.5 - 0.5 * Math.cos((Math.PI * step) / steps)
    await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased)
    await page.waitForTimeout(12)
  }
  pointer = { x, y }
}
async function glideTo(page: Page, target: Locator, ms = 650): Promise<void> {
  const box = await target.boundingBox()
  if (box === null) throw new Error('nothing to point at')
  await glide(page, box.x + box.width / 2, box.y + box.height / 2, ms)
}

/** Records the page to numbered JPEG frames with their times, while `scene` runs. */
async function record(page: Page, name: string, scene: () => Promise<void>): Promise<void> {
  const dir = `${OUT}/${name}`
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const frames: { file: string; time: number }[] = []
  cdp.on('Page.screencastFrame', (frame) => {
    const file = `${String(frames.length).padStart(5, '0')}.jpg`
    frames.push({ file, time: frame.metadata.timestamp ?? Date.now() / 1000 })
    writeFileSync(`${dir}/${file}`, Buffer.from(frame.data, 'base64'))
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1 })
  await scene()
  const end = Date.now() / 1000
  await cdp.send('Page.stopScreencast')
  await page.waitForTimeout(200)
  writeFileSync(`${dir}/frames.json`, JSON.stringify({ frames, end }))
}

const fileItem = (page: Page, path: string) =>
  page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })

const terminal = async (browser: Browser, baseURL: string): Promise<void> => {
  const page = await demoPage(browser, baseURL)
  await page.goto(`file://${KIT}/terminal.html`)
  const events = JSON.parse(readFileSync(join(KIT, 'picker.json'), 'utf8'))
  await page.waitForTimeout(400)
  await record(page, 'terminal', async () => {
    await caption(page, 'Your review queue, in the terminal')
    await page.evaluate((list) => (window as unknown as { play(e: unknown): Promise<void> }).play(list), events)
    await page.waitForTimeout(900)
  })
  await page.context().close()
}

const review = async (browser: Browser, baseURL: string): Promise<void> => {
  const page = await demoPage(browser, baseURL)
  await mockAzureDevOps(page)
  await page.goto(withKey(PR_PATH))
  await expect(page.getByText('6 files changed')).toBeVisible()
  await page.waitForTimeout(1200)
  await record(page, 'review', async () => {
    await caption(page, 'It opens in your browser and runs on your computer')
    await page.waitForTimeout(2800)
    await caption(page, '[g] [f] go to the diff')
    await page.waitForTimeout(700)
    await page.keyboard.press('g')
    await page.waitForTimeout(160)
    await page.keyboard.press('f')
    await expect(fileItem(page, BACKOFF).getByText('export function backoff').first()).toBeVisible()
    await page.waitForTimeout(2200)
    await caption(page, 'Comment on any line')
    const number = fileItem(page, BACKOFF).locator('[data-column-number="2"]').last()
    await glideTo(page, number, 800)
    await page.waitForTimeout(150)
    await page.mouse.move(pointer.x + 1, pointer.y)
    await page.mouse.move(pointer.x + 2, pointer.y)
    const plus = fileItem(page, BACKOFF).getByRole('button', { name: 'Comment on this line' })
    await glideTo(page, plus, 250)
    await page.waitForTimeout(250)
    await page.mouse.down()
    await page.mouse.up()
    const composer = page.getByRole('textbox', { name: 'Comment on line 2' })
    await expect(composer).toBeFocused()
    await page.waitForTimeout(350)
    await composer.pressSequentially('Add jitter, so clients do not retry in sync?', { delay: 42 })
    await page.waitForTimeout(450)
    await caption(page, '[⌘] [↵] send')
    await page.waitForTimeout(650)
    await composer.press('Control+Enter')
    await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
    await page.waitForTimeout(1700)

    await caption(page, 'Approve')
    const approve = page.getByTestId('vote-control').getByRole('button', { name: 'Approve' })
    await glideTo(page, approve, 850)
    await page.waitForTimeout(300)
    await page.mouse.down()
    await page.mouse.up()
    await expect(page.getByTestId('vote-control').getByRole('button', { name: 'Approved' })).toBeVisible()
    await page.waitForTimeout(2200)
  })
  await page.context().close()
}

const conflicts = async (browser: Browser, baseURL: string): Promise<void> => {
  const page = await demoPage(browser, baseURL)
  withConflicts(await mockAzureDevOps(page))
  await page.goto(withKey(`${PR_PATH}/conflicts?file=${encodeURIComponent('/config/settings.conf')}`))
  const card = page.getByTestId('conflict-file')
  await expect(card).toHaveAttribute('data-path', '/config/settings.conf')
  await expect(card.locator('[aria-busy="true"]')).toHaveCount(0)
  await page.waitForTimeout(1200)
  await record(page, 'conflicts', async () => {
    await caption(page, 'Merge conflicts? Resolve them on the pull request')
    await page.waitForTimeout(3000)
    await caption(page, '[c] combine both changes')
    await page.waitForTimeout(900)
    await page.keyboard.press('c')
    await expect(card.getByTestId('conflict-region-0')).toHaveAttribute('data-state', 'decided')
    await page.waitForTimeout(2400)
    await caption(page, '[2] use the target branch')
    await page.waitForTimeout(900)
    await page.keyboard.press('2')
    await expect(card.getByTestId('conflict-region-1')).toHaveAttribute('data-state', 'decided')
    await page.waitForTimeout(2200)
    await caption(page, '[⌘] [↵] mark the file resolved')
    await page.waitForTimeout(900)
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Enter`)
    await expect(page.getByTestId('conflict-group-resolved')).toContainText('settings.conf')
    await page.waitForTimeout(700)
    await caption(page, 'The source branch is not changed')
    await page.waitForTimeout(2800)
  })
  await page.context().close()
}

const endcard = async (browser: Browser): Promise<void> => {
  const page = await demoPage(browser, undefined)
  await page.goto(`file://${KIT}/endcard.html`)
  await page.evaluate(() => document.fonts.ready)
  mkdirSync(join(KIT, 'out'), { recursive: true })
  await page.screenshot({ path: join(KIT, 'out/endcard.png') })
  await page.context().close()
}

const server = await startAzdiffs('demo-recording')
const browser = await chromium.launch({
  args: ['--force-device-scale-factor=1.5', '--window-size=1280,720'],
})
try {
  const only = process.argv[2]
  for (const [name, scene] of Object.entries({ terminal, review, conflicts, endcard })) {
    if (only && only !== name) continue
    pointer = { x: 900, y: 420 }
    await scene(browser, server.origin)
    console.log('recorded', name)
  }
} finally {
  await browser.close()
  await server.stop()
}
