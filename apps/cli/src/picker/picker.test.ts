import { describe, expect, test } from 'bun:test'
import { fakeTerminal, KEY } from '../testing/fake-terminal.ts'
import { queueItem } from '../testing/queue-items.ts'
import type { QueueItem } from './format.ts'
import { type PickerChoice, runPicker } from './picker.ts'

const NOW = Date.parse('2026-11-27T12:00:00Z')

const ITEMS: QueueItem[] = [
  queueItem({ id: 1234, title: 'Batch tenant event processing', author: 'Ana Souza' }),
  queueItem({ id: 1229, title: 'Fix retry backoff', isDraft: true, author: 'João Lima' }),
  queueItem({
    id: 88,
    repository: 'web-portal',
    title: 'Upgrade router',
    vote: 10,
    author: 'Li Wei',
  }),
]

function picked(choice: PickerChoice): string {
  switch (choice.kind) {
    case 'open':
      return `!${choice.item.entry.pullRequest.pullRequestId}`
    case 'home':
      return 'home'
    case 'quit':
      return 'quit'
  }
}

async function pick(keys: string | readonly string[], items = ITEMS, columns = 80) {
  const io = fakeTerminal([keys], columns)
  const choice = await runPicker({ items, input: io.input, output: io.output, now: () => NOW })
  return { choice: picked(choice), io }
}

describe('runPicker', () => {
  test('shows the queue, a rule and the home entry, with the help line', async () => {
    const { io } = await pick(KEY.escape)
    const plain = io.output.plain
    expect(plain).toContain('? Pull requests waiting for your review (3)')
    expect(plain).toContain('❯ payments-api  !1234  Batch tenant event processing')
    expect(plain).toContain('draft')
    expect(plain).toContain('approved')
    expect(plain).toContain(`  ${'─'.repeat(77)}\n  Open azdiffs in the browser`)
    expect(plain).toContain('↑↓ move · type to filter · enter open · esc quit')
  })

  test('Down, Enter selects the second item', async () => {
    expect((await pick(`${KEY.down}${KEY.enter}`)).choice).toBe('!1229')
  })

  test('typing filters by title, repository, author or id; Enter takes the first match', async () => {
    expect((await pick(`router${KEY.enter}`)).choice).toBe('!88')
    expect((await pick(`web-portal${KEY.enter}`)).choice).toBe('!88')
    expect((await pick(`joão${KEY.enter}`)).choice).toBe('!1229')
    expect((await pick(`!1229${KEY.enter}`)).choice).toBe('!1229')
    expect((await pick(`88${KEY.enter}`)).choice).toBe('!88')
    // Letters never move: `j`/`k` filter instead.
    expect((await pick(`k${KEY.enter}`)).choice).toBe('!1229')
  })

  test('Backspace restores the full list', async () => {
    expect((await pick(`routerx${KEY.backspace.repeat(7)}${KEY.enter}`)).choice).toBe('!1234')
    const { io } = await pick([
      `zzz`,
      `${KEY.backspace}${KEY.backspace}${KEY.backspace}`,
      KEY.escape,
    ])
    const last = io.output.plain.split('? Pull requests').at(-1) ?? ''
    expect(last).toContain('!1234')
    expect(last).toContain('!88')
  })

  test('the home entry stays reachable while filtering and resolves to home', async () => {
    expect((await pick(`${KEY.end}${KEY.enter}`)).choice).toBe('home')
    expect((await pick(`no such thing${KEY.enter}`)).choice).toBe('home')
  })

  test('Esc, Ctrl+C and a closed input quit; raw mode is off and the cursor shown each time', async () => {
    for (const key of [KEY.escape, KEY.ctrlC, `abc${KEY.ctrlC}`]) {
      const { choice, io } = await pick(key)
      expect(choice).toBe('quit')
      expect(io.input.rawModes).toEqual([true, false])
      expect(io.output.text.endsWith('\u001b[?25h')).toBe(true)
    }
    const io = fakeTerminal([])
    const pending = runPicker({ items: ITEMS, input: io.input, output: io.output })
    io.input.emit('end')
    expect(picked(await pending)).toBe('quit')
    expect(io.input.isRaw).toBe(false)
  })

  test('an error while drawing still restores the terminal', async () => {
    const io = fakeTerminal([KEY.down])
    let reads = 0
    Object.defineProperty(io.output, 'columns', {
      get() {
        reads++
        if (reads > 1) throw new Error('terminal went away')
        return 80
      },
    })
    await expect(runPicker({ items: ITEMS, input: io.input, output: io.output })).rejects.toThrow(
      'terminal went away',
    )
    expect(io.input.rawModes).toEqual([true, false])
    expect(io.input.listenerCount('data')).toBe(0)
    expect(io.output.text.endsWith('\u001b[?25h')).toBe(true)
  })

  test('at most 10 rows are visible and the list scrolls', async () => {
    const many = Array.from({ length: 15 }, (_, index) =>
      queueItem({ id: index + 1, title: `Change number ${index + 1}` }),
    )
    const { io, choice } = await pick([KEY.pageDown, KEY.down, KEY.enter], many)
    expect(choice).toBe('!12')
    const first = io.output.plain.split('? Pull requests')[1] ?? ''
    expect(first).toContain('Change number 10 ')
    expect(first).not.toContain('Change number 11 ')
    expect(first).toContain('(1/16)')
  })

  test('rows never wrap and re-layout when the terminal is resized', async () => {
    const long = [queueItem({ title: 'A title long enough to need cutting '.repeat(5) })]
    const io = fakeTerminal([[KEY.down, KEY.escape]], 60)
    const pending = runPicker({ items: long, input: io.input, output: io.output, now: () => NOW })
    await new Promise((resolve) => setImmediate(resolve))
    io.output.columns = 100
    io.output.emit('resize')
    await pending
    const frames = io.output.plain.split('? Pull requests').slice(1)
    const rowAt = (frame: string) => frame.split('\n').find((line) => line.includes('!1234')) ?? ''
    expect(Array.from(rowAt(frames[0] ?? '')).length).toBeLessThan(60)
    expect(rowAt(frames[0] ?? '')).toContain('…')
    const wider = frames.find((frame) => Array.from(rowAt(frame)).length > 60)
    expect(wider).toBeDefined()
    for (const frame of frames) expect(Array.from(rowAt(frame)).length).toBeLessThan(100)
  })

  test("a repository's sections get headings; the review queue has none", async () => {
    const sectioned: QueueItem[] = [
      { ...queueItem({ id: 7, currentBranch: true, authoredByMe: true }), section: 'branch' },
      { ...queueItem({ id: 1234 }), section: 'review' },
      { ...queueItem({ id: 99 }), section: 'other' },
    ]
    const { io, choice } = await pick([KEY.down, KEY.down, KEY.enter], sectioned)
    expect(choice).toBe('!99')
    const plain = io.output.plain
    const order = [
      'This branch',
      '!7',
      'Waiting for your review',
      '!1234',
      'Other pull requests',
      '!99',
    ].map((text) => plain.indexOf(text))
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(order.every((at) => at >= 0)).toBe(true)

    const queue = await pick(KEY.escape)
    expect(queue.io.output.plain).not.toContain('Waiting for your review\n')
  })

  test('the organization prefix appears with several organizations', async () => {
    const items = [queueItem(), queueItem({ organization: 'fabrikam', id: 7, repository: 'site' })]
    const { io, choice } = await pick(`fabrikam${KEY.enter}`, items)
    expect(io.output.plain).toContain('contoso/payments-api  !1234')
    expect(choice).toBe('!7')
  })

  test('a title with escape sequences is shown as plain text, notes are sanitized', async () => {
    const evil = [queueItem({ title: 'Evil\u001b[2J\u001b]0;pwned\u0007 title\u001b[31m' })]
    const io = fakeTerminal([KEY.escape])
    await runPicker({
      items: evil,
      input: io.input,
      output: io.output,
      notes: ['contoso: could not load (bad\u001b[2J)'],
    })
    expect(io.output.text).not.toContain('\u001b[2J')
    expect(io.output.text).not.toContain('\u001b[31m')
    expect(io.output.text).not.toContain('pwned')
    expect(io.output.plain).toContain('Evil title')
    expect(io.output.plain).toContain('contoso: could not load (bad)')
  })

  test('limited to a repository: the heading names it, sanitized', async () => {
    const io = fakeTerminal([KEY.escape])
    await runPicker({
      items: [queueItem({ currentBranch: true, authoredByMe: true }), ...ITEMS],
      input: io.input,
      output: io.output,
      repository: 'payments-api\u001b[2J',
      now: () => NOW,
    })
    expect(io.output.plain).toContain('? Pull requests in payments-api (4)')
    expect(io.output.plain).toContain('this branch  you')
    expect(io.output.text).not.toContain('\u001b[2J')
  })

  test('the answered prompt leaves one summary line', async () => {
    const { io } = await pick(KEY.enter, ITEMS, 120)
    expect(io.output.plain).toContain(
      '? Pull requests waiting for your review (3) payments-api !1234 Batch tenant event processing\n',
    )
  })
})
