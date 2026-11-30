// Images in comments (Plan 017): paste, drop and "Attach image" upload to the pull
// request's attachments and link the image; sending waits for uploads; non-images and
// large files are refused before any request; attachment images of this organization show
// inline from `blob:` URLs and every other image stays a link.
import type { Locator, Page } from '@playwright/test'
import { type AzureDevOpsMock, attachmentUrl, FIXTURE } from './support/mock-azure-devops.ts'
import { expect, test, withKey } from './support/test.ts'

const PR_PATH = `/${FIXTURE.organization}/Fixture%20Project/_git/${FIXTURE.repository}/pullrequest/${FIXTURE.pullRequestId}`
const RETRY = 'src/client/retry.ts'

test.use({ viewport: { width: 1440, height: 2400 } })

/** A 1×1 PNG. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG = Buffer.from(PNG_BASE64, 'base64')

interface FileSpec {
  name: string
  /** Base64 contents, or a generated file of this many bytes starting with a PNG header. */
  base64?: string
  pngOfSize?: number
  text?: string
  type: string
}
const shot: FileSpec = { name: 'shot.png', base64: PNG_BASE64, type: 'image/png' }

function fileItem(page: Page, path: string): Locator {
  return page.locator('diffs-container', {
    has: page.locator(`[data-testid="change-marker"][data-path="${path}"]`),
  })
}

async function open(page: Page, path = `${PR_PATH}/files`): Promise<void> {
  await page.goto(withKey(path))
  await expect(page.getByTestId('viewed-count')).toContainText('/ ')
  await expect(fileItem(page, RETRY).getByText('export const delayMs = 250').first()).toBeVisible()
}

/** Hovers a line and presses the gutter `+` (as in review.spec.ts). */
async function commentOnLine(page: Page, line: number): Promise<Locator> {
  const number = fileItem(page, RETRY).locator(`[data-additions] [data-column-number="${line}"]`)
  await number.hover()
  await page.waitForTimeout(150)
  const box = await number.boundingBox()
  if (box !== null) {
    await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2)
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2)
  }
  await fileItem(page, RETRY).getByRole('button', { name: 'Comment on this line' }).click()
  const field = page.getByRole('textbox', { name: `Comment on line ${line}` })
  await expect(field).toBeFocused()
  return field
}

/** Fires a paste or a drop of these files (and text) on the field, as the browser would. */
async function transfer(
  field: Locator,
  kind: 'paste' | 'drop',
  files: readonly FileSpec[],
  text?: string,
): Promise<void> {
  await field.evaluate(
    (element, { kind, files, text }) => {
      const data = new DataTransfer()
      for (const spec of files) {
        let bytes: Uint8Array<ArrayBuffer>
        if (spec.base64 !== undefined) {
          bytes = Uint8Array.from(atob(spec.base64), (character) => character.charCodeAt(0))
        } else if (spec.pngOfSize !== undefined) {
          bytes = new Uint8Array(spec.pngOfSize)
          bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        } else {
          bytes = new TextEncoder().encode(spec.text ?? '')
        }
        data.items.add(new File([bytes], spec.name, { type: spec.type }))
      }
      if (text !== undefined) data.setData('text/plain', text)
      const event =
        kind === 'paste'
          ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
          : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
      element.dispatchEvent(event)
    },
    { kind, files, text },
  )
}

const LINKED = (base: string) =>
  new RegExp(
    `!\\[${base.replace('.', '\\.')}\\]\\(https://dev\\.azure\\.com/${FIXTURE.organization}/[^)]+/attachments/${base.replace(/\.png$/, '')}-[a-z0-9]{6}\\.png\\)`,
  )

const threadWrites = (mock: AzureDevOpsMock) =>
  mock.writes.filter((write) => write.method === 'POST' && write.path === '/threads')

test('paste: uploads at once, links the image, and the thread shows it inline', async ({
  page,
  context,
  problems,
  azureDevOps,
}) => {
  await open(page)
  azureDevOps.scenario.attachmentDelayMs = 400
  const field = await commentOnLine(page, 31)
  await field.fill('Look at this:\n')
  await transfer(field, 'paste', [shot])
  await expect(field).toHaveValue(/!\[Uploading shot-[a-z0-9]{6}\.png…\]\(\)/)
  await expect(page.getByTestId('new-thread-composer')).toContainText('Uploading image…')
  await expect(field).toHaveValue(LINKED('shot.png'))
  await expect(field).toHaveValue(/^Look at this:\n!\[shot\.png\]/)
  expect(azureDevOps.attachments).toHaveLength(1)
  expect(azureDevOps.attachments[0]).toMatchObject({
    contentType: 'application/octet-stream',
    bytes: PNG.length,
  })
  expect(azureDevOps.attachments[0]?.name).toMatch(/^shot-[a-z0-9]{6}\.png$/)
  // An upload is not a comment write.
  expect(azureDevOps.writes).toHaveLength(0)

  await field.press('ControlOrMeta+Enter')
  await expect(page.getByTestId('new-thread-composer')).toHaveCount(0)
  const writes = threadWrites(azureDevOps)
  expect(writes).toHaveLength(1)
  const body = writes[0]?.body as { comments: { content: string }[] } | undefined
  const content = body?.comments[0]?.content
  expect(content).toMatch(LINKED('shot.png'))

  // The new thread draws the image from a blob: URL, in a frame of fixed height.
  const line31 = fileItem(page, RETRY).locator('[slot="annotation-additions-31"]')
  const frame = line31.getByTestId('markdown-image').first()
  await expect(frame).toHaveAttribute('data-state', 'loading')
  const loadingHeight = (await frame.boundingBox())?.height
  await expect(frame).toHaveAttribute('data-state', 'loaded')
  const image = frame.getByRole('img', { name: 'shot.png' })
  await expect(image).toHaveAttribute('src', /^blob:/)
  expect((await frame.boundingBox())?.height).toBe(loadingHeight)
  expect(loadingHeight).toBe(160)

  // Pressing it previews the full image over the page, without leaving it.
  const pagesBefore = context.pages().length
  const thumbnail = frame.getByRole('link', { name: 'Preview shot.png' })
  await thumbnail.click()
  const preview = page.getByRole('dialog', { name: 'shot.png' })
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('img', { name: 'shot.png' })).toHaveAttribute('src', /^blob:/)
  await expect(preview.getByRole('button', { name: 'Close preview' })).toBeFocused()
  expect(context.pages()).toHaveLength(pagesBefore)
  expect(page.url()).toContain('/files')

  // Esc closes it and focus goes back to the thumbnail.
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(thumbnail).toBeFocused()

  // A press beside the image closes it too.
  await thumbnail.click()
  await expect(preview).toBeVisible()
  await page.mouse.click(10, 1200)
  await expect(preview).toHaveCount(0)

  // From the preview, the image still opens in a new tab when asked.
  await thumbnail.click()
  const opened = context.waitForEvent('page')
  await preview.getByRole('link', { name: 'Open shot.png in a new tab' }).click()
  expect((await opened).url()).toMatch(/^blob:/)
  await preview.getByRole('button', { name: 'Close preview' }).click()
  await expect(preview).toHaveCount(0)
  expect(problems.list).toEqual([])
})

test('sending waits for uploads; refusals send nothing', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  const field = await commentOnLine(page, 31)
  await field.fill('Before ')

  // Not an image, and too large: refused before any request; the text stays.
  await transfer(field, 'paste', [
    { name: 'logo.svg', text: '<svg xmlns="http://www.w3.org/2000/svg"/>', type: 'image/svg+xml' },
    { name: 'huge.png', pngOfSize: 10 * 1024 * 1024 + 1, type: 'image/png' },
  ])
  const problem = page.getByTestId('upload-problem')
  await expect(problem).toContainText('logo.svg is not a PNG, JPEG, GIF or WebP image.')
  await expect(problem).toContainText('huge.png is larger than 10 MB.')
  await expect(field).toHaveValue('Before ')
  expect(azureDevOps.attachments).toHaveLength(0)

  // Text in the clipboard wins over an image.
  await transfer(field, 'paste', [shot], 'cells as text')
  expect(azureDevOps.attachments).toHaveLength(0)

  // While an upload runs, neither the button nor the shortcut sends.
  azureDevOps.scenario.attachmentDelayMs = 800
  await field.fill('Waiting for the image\n')
  await transfer(field, 'paste', [shot])
  const composer = page.getByTestId('new-thread-composer')
  await expect(composer.getByRole('button', { name: 'Comment' })).toBeDisabled()
  await field.press('ControlOrMeta+Enter')
  await expect(field).toHaveValue(/Uploading shot-/)
  expect(threadWrites(azureDevOps)).toHaveLength(0)
  await expect(field).toHaveValue(LINKED('shot.png'))
  await expect(composer.getByRole('button', { name: 'Comment' })).toBeEnabled()
  await field.press('ControlOrMeta+Enter')
  await expect(composer).toHaveCount(0)
  expect(threadWrites(azureDevOps)).toHaveLength(1)
  expect(problems.list).toEqual([])
})

test('a refused upload removes its line, says why and keeps the sign-in', async ({
  page,
  problems,
  azureDevOps,
}) => {
  // A refusal answered 401 (as a token without Code: Read & write gets).
  problems.allow(/401.*https:\/\/dev\.azure\.com\/.*\/attachments\//)
  await open(page)
  azureDevOps.scenario.failAttachments = { status: 401, times: 1 }
  const field = await commentOnLine(page, 31)
  await field.fill('Keep this text.\n')
  await transfer(field, 'paste', [shot])
  await expect(page.getByTestId('upload-problem')).toContainText(
    'Could not upload shot.png: Your account does not have permission to do this in fixture-repo.',
  )
  await expect(field).toHaveValue('Keep this text.\n')
  // Still signed in: the next upload goes through with the same credential.
  await transfer(field, 'paste', [shot])
  await expect(field).toHaveValue(LINKED('shot.png'))
  await expect(page.getByTestId('upload-problem')).toHaveCount(0)
  await expect(fileItem(page, RETRY).getByText('export const delayMs = 250').first()).toBeVisible()
  expect(azureDevOps.attachments).toHaveLength(2)
  expect(problems.list).toEqual([])
})

test('drop on a reply and "Attach image" with two files', async ({
  page,
  problems,
  azureDevOps,
}) => {
  await open(page)
  // Reply to the existing thread on line 30.
  const thread = page.locator('[data-thread-id="101"]')
  await thread.getByRole('button', { name: 'Reply…' }).click()
  const reply = thread.getByRole('textbox', { name: 'Reply' })
  await expect(reply).toBeFocused()
  await transfer(reply, 'drop', [shot])
  await expect(reply).toHaveValue(LINKED('shot.png'))

  await reply.fill('')
  const chooser = page.waitForEvent('filechooser')
  await thread.getByRole('button', { name: 'Attach image' }).click()
  await (await chooser).setFiles([
    { name: 'first.png', mimeType: 'image/png', buffer: PNG },
    { name: 'second.png', mimeType: 'image/png', buffer: PNG },
  ])
  await expect(reply).toHaveValue(
    new RegExp(`^${LINKED('first.png').source}\\n${LINKED('second.png').source}$`),
  )
  expect(azureDevOps.attachments).toHaveLength(3)
  expect(problems.list).toEqual([])
})

test('existing images: attachments of this organization inline, others stay links', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.state.attachmentFiles['seen.png'] = PNG
  azureDevOps.state.attachmentFiles['legacy.png'] = PNG
  const legacy = attachmentUrl('legacy.png').replace(
    `https://dev.azure.com/${FIXTURE.organization}/`,
    `https://${FIXTURE.organization}.visualstudio.com/`,
  )
  azureDevOps.state.threads.push({
    id: 120,
    status: 'active',
    publishedDate: '2026-11-21T13:00:00Z',
    threadContext: {
      filePath: `/${RETRY}`,
      rightFileStart: { line: 31, offset: 1 },
      rightFileEnd: { line: 31, offset: 1 },
    },
    comments: [
      {
        id: 1,
        parentCommentId: 0,
        author: {
          displayName: 'Ada Reviewer',
          id: '00000000-0000-4000-8000-0000000000a1',
          uniqueName: 'ada.reviewer@example.test',
        },
        content: [
          `![seen](${attachmentUrl('seen.png')})`,
          '![remote](https://example.test/x.png)',
          `![legacy](${legacy})`,
        ].join('\n\n'),
        publishedDate: '2026-11-21T13:00:00Z',
        lastUpdatedDate: '2026-11-21T13:00:00Z',
        commentType: 'text',
        usersLiked: [],
      },
    ],
  })
  const elsewhere: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('example.test')) elsewhere.push(request.url())
  })
  await open(page)
  const thread = page.locator('[data-thread-id="120"]')
  await expect(thread.getByRole('img', { name: 'seen' })).toHaveAttribute('src', /^blob:/)
  await expect(thread.getByRole('img', { name: 'legacy' })).toHaveAttribute('src', /^blob:/)
  await expect(thread.getByRole('link', { name: 'Image: remote' })).toHaveAttribute(
    'href',
    'https://example.test/x.png',
  )
  await expect(thread.getByRole('img', { name: 'remote' })).toHaveCount(0)
  // The legacy host was read from dev.azure.com.
  await expect
    .poll(() =>
      azureDevOps.requests.some((request) =>
        request.startsWith(`GET ${attachmentUrl('legacy.png')}?`),
      ),
    )
    .toBe(true)
  expect(elsewhere).toEqual([])
  expect(problems.list).toEqual([])
})

test('the Overview: the pull request comment uploads, the description shows images', async ({
  page,
  problems,
  azureDevOps,
}) => {
  azureDevOps.state.attachmentFiles['design.png'] = PNG
  azureDevOps.state.pullRequest.description = `## Why\n\n![design](${attachmentUrl('design.png')})`
  await page.goto(withKey(PR_PATH))
  await expect(page.getByTestId('overview')).toBeVisible()
  await expect(
    page.getByTestId('description').getByRole('img', { name: 'design' }),
  ).toHaveAttribute('src', /^blob:/)

  await page.goto(withKey(`${PR_PATH}?section=discussion`))
  await page.getByTestId('pull-request-comment-opener').click()
  const field = page.getByRole('textbox', { name: 'Comment on the pull request' })
  await expect(field).toBeFocused()
  await transfer(field, 'paste', [shot])
  await expect(field).toHaveValue(LINKED('shot.png'))
  expect(azureDevOps.attachments).toHaveLength(1)
  expect(problems.list).toEqual([])
})
