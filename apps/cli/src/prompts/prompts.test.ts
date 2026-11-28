import { describe, expect, test } from 'bun:test'
import { fakeTerminal, KEY } from '../testing/fake-terminal.ts'
import { parseKeys } from './keys.ts'
import { sanitizeTerminalText } from './sanitize.ts'
import { promptSecret } from './secret.ts'
import { promptSelect, type SelectItem } from './select.ts'
import { isPromptCancelled, PromptCancelledError } from './terminal.ts'
import { promptText } from './text.ts'
import { charWidth, displayWidth, truncateToWidth } from './text-width.ts'

async function cancelReason(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  )
  if (!isPromptCancelled(error)) throw new Error(`expected a cancel, got ${String(error)}`)
  return error.reason
}

describe('parseKeys', () => {
  test('arrows, paging, home/end, editing keys and text', () => {
    expect(parseKeys(`${KEY.up}${KEY.down}${KEY.pageUp}${KEY.pageDown}`)).toEqual([
      { name: 'up' },
      { name: 'down' },
      { name: 'page-up' },
      { name: 'page-down' },
    ])
    expect(parseKeys('\u001bOH\u001b[1~\u001b[4~\u001b[1;5A\u001b[3;5~')).toEqual([
      { name: 'home' },
      { name: 'home' },
      { name: 'end' },
      { name: 'up' },
      { name: 'delete' },
    ])
    expect(parseKeys(`ab${KEY.backspace}ç😀\r\n`)).toEqual([
      { name: 'char', text: 'ab' },
      { name: 'backspace' },
      { name: 'char', text: 'ç😀' },
      { name: 'enter' },
    ])
    expect(parseKeys(KEY.escape)).toEqual([{ name: 'escape' }])
    expect(parseKeys(`\u0007x${KEY.ctrlC}`)).toEqual([
      { name: 'char', text: 'x' },
      { name: 'ctrl-c' },
    ])
  })
})

describe('sanitizeTerminalText', () => {
  test('removes escape sequences, control characters and bidi overrides', () => {
    expect(sanitizeTerminalText('Pay\u001b[31mments\u001b]0;title\u0007 \u0008x‮\u0085\r\n')).toBe(
      'Payments x',
    )
  })
})

describe('text width', () => {
  test('wide characters take two columns, color sequences none', () => {
    expect(displayWidth('abc')).toBe(3)
    expect(displayWidth('修正')).toBe(4)
    expect(displayWidth('🚀x')).toBe(3)
    expect(displayWidth('❯ ─…')).toBe(4)
    expect(displayWidth('\u001b[32mok\u001b[0m')).toBe(2)
    expect(charWidth('한'.codePointAt(0) ?? 0)).toBe(2)
  })

  test('truncation counts columns and keeps color sequences whole', () => {
    expect(truncateToWidth('abcdef', 4)).toBe('abc…')
    expect(truncateToWidth('修正する', 5)).toBe('修正…')
    expect(displayWidth(truncateToWidth('修正する', 4))).toBeLessThanOrEqual(4)
    expect(truncateToWidth('\u001b[32mabcdef\u001b[0m', 4)).toBe('\u001b[32mabc…\u001b[0m')
    expect(truncateToWidth('short', 10)).toBe('short')
    expect(truncateToWidth('x', 0)).toBe('')
  })
})

describe('promptText', () => {
  test('edits a prefilled value and resolves trimmed', async () => {
    const io = fakeTerminal([
      `${KEY.backspace}${KEY.backspace}${KEY.home}${KEY.delete}X${KEY.end}ab ${KEY.left}${KEY.left}-${KEY.enter}`,
    ])
    expect(await promptText(io, { message: 'Organization', initial: 'contoso' })).toBe('Xontoa-b')
    expect(io.output.plain).toContain('? Organization Xontoa-b\n')
    expect(io.input.rawModes).toEqual([true, false])
  })

  test('shows a validation error and keeps asking', async () => {
    const io = fakeTerminal([[`bad name${KEY.enter}`, `${KEY.ctrlU}good${KEY.enter}`]])
    const value = await promptText(io, {
      message: 'Organization',
      validate: (input) => (input.includes(' ') ? 'No spaces, please.' : null),
    })
    expect(value).toBe('good')
    expect(io.output.plain).toContain('No spaces, please.')
  })

  test('Ctrl+C rejects and turns raw mode off', async () => {
    const io = fakeTerminal([`abc${KEY.ctrlC}`])
    expect(await cancelReason(promptText(io, { message: 'Organization' }))).toBe('ctrl-c')
    expect(io.input.rawModes).toEqual([true, false])
    expect(io.input.isRaw).toBe(false)
    expect(io.input.listenerCount('data')).toBe(0)
  })

  test('a closed input rejects', async () => {
    const io = fakeTerminal()
    const pending = promptText(io, { message: 'Organization' })
    io.input.emit('end')
    expect(await cancelReason(pending)).toBe('closed')
    expect(io.input.isRaw).toBe(false)
  })

  test('an error while handling a key still restores the terminal', async () => {
    const io = fakeTerminal([`x${KEY.enter}`])
    const pending = promptText(io, {
      message: 'Organization',
      validate: () => {
        throw new Error('boom')
      },
    })
    await expect(pending).rejects.toThrow('boom')
    expect(io.input.rawModes).toEqual([true, false])
    expect(io.input.listenerCount('data')).toBe(0)
    expect(io.input.listenerCount('end')).toBe(0)
  })

  test('refuses to run without an interactive terminal', async () => {
    const io = fakeTerminal()
    Object.defineProperty(io.input, 'isTTY', { value: false })
    await expect(promptText(io, { message: 'x' })).rejects.toThrow('interactive terminal')
    expect(io.input.rawModes).toEqual([])
  })
})

describe('promptSecret', () => {
  // Obviously fake.
  const FAKE_SECRET = 'fake-secret-value-123'

  test('reads pasted and typed input without echoing any of it', async () => {
    const io = fakeTerminal([`${FAKE_SECRET.slice(0, 10)}`])
    const pending = promptSecret(io, { message: 'Personal Access Token' })
    // A second chunk: the rest of the paste, a typo fixed, then Enter.
    await new Promise((resolve) => setImmediate(resolve))
    io.input.emit('data', Buffer.from(`${FAKE_SECRET.slice(10)}z${KEY.backspace}${KEY.enter}`))
    expect(await pending).toBe(FAKE_SECRET)
    expect(io.output.text).not.toContain(FAKE_SECRET.slice(0, 4))
    expect(io.output.text).not.toContain(FAKE_SECRET.slice(-4))
    expect(io.output.text).not.toContain('*')
    expect(io.input.rawModes).toEqual([true, false])
  })

  test('empty input is refused with a message; Ctrl+C rejects and restores', async () => {
    const io = fakeTerminal([[KEY.enter, `abc${KEY.ctrlC}`]])
    const pending = promptSecret(io, {
      message: 'Personal Access Token',
      validate: (value) => (value.length === 0 ? 'Paste the token.' : null),
    })
    expect(await cancelReason(pending)).toBe('ctrl-c')
    expect(io.output.plain).toContain('Paste the token.')
    expect(io.output.text).not.toContain('abc')
    expect(io.input.isRaw).toBe(false)
  })

  test('never falls back to echoing input without a terminal', async () => {
    const io = fakeTerminal([`${FAKE_SECRET}${KEY.enter}`])
    Object.defineProperty(io.input, 'isTTY', { value: false })
    await expect(promptSecret(io, { message: 'Token' })).rejects.toThrow()
    expect(io.output.text).toBe('')
  })
})

describe('promptSelect', () => {
  const items: SelectItem<string>[] = Array.from({ length: 25 }, (_, index) => ({
    label: `project-${String(index + 1).padStart(2, '0')}`,
    value: `p${index + 1}`,
  }))

  test('moves with arrows, paging and home/end, and picks with Enter', async () => {
    for (const [keys, expected] of [
      [`${KEY.down}${KEY.down}${KEY.up}${KEY.enter}`, 'p2'],
      [`${KEY.up}${KEY.enter}`, 'p1'],
      [`${KEY.pageDown}${KEY.enter}`, 'p11'],
      [`${KEY.end}${KEY.pageUp}${KEY.enter}`, 'p15'],
      [`${KEY.end}${KEY.down}${KEY.enter}`, 'p25'],
      [`${KEY.end}${KEY.home}${KEY.enter}`, 'p1'],
    ] as const) {
      const io = fakeTerminal([keys])
      expect(await promptSelect(io, { message: 'Project', items })).toBe(expected)
    }
  })

  test('scrolls a window of at most pageSize rows', async () => {
    const io = fakeTerminal([[KEY.end, KEY.enter]])
    await promptSelect(io, { message: 'Project', items, pageSize: 5 })
    // The last frame before the answer shows rows 21–25 only.
    const frames = io.output.plain.split('? Project')
    const last = frames.at(-2) ?? ''
    expect(last).toContain('❯ project-25')
    expect(last).toContain('project-21')
    expect(last).not.toContain('project-20')
    expect(last).toContain('(25/25)')
  })

  test('preselects by predicate', async () => {
    const io = fakeTerminal([KEY.enter])
    expect(await promptSelect(io, { message: 'Project', items, initial: (v) => v === 'p7' })).toBe(
      'p7',
    )
  })

  test('type-to-filter: pinned entries stay, Enter takes the first match, Backspace widens', async () => {
    const withAll: SelectItem<string | null>[] = [
      { label: 'All projects', value: null, pinned: true },
      { label: 'Payments', value: 'Payments' },
      { label: 'Web Portal', value: 'Web Portal' },
      { label: 'payroll', value: 'payroll' },
    ]
    const first = fakeTerminal([['pay', `${KEY.down}${KEY.enter}`]])
    expect(await promptSelect(first, { message: 'Project', items: withAll, filter: true })).toBe(
      'payroll',
    )
    expect(first.output.plain).toContain('filter: pay')
    const filtered = first.output.plain.split('filter: pay')[1] ?? ''
    expect(filtered).toContain('All projects')
    expect(filtered).not.toContain('Web Portal')

    const second = fakeTerminal([`webx${KEY.backspace}${KEY.enter}`])
    expect(await promptSelect(second, { message: 'Project', items: withAll, filter: true })).toBe(
      'Web Portal',
    )

    // No match and nothing pinned: Enter does nothing; Ctrl+U clears the filter.
    const none = fakeTerminal([[`zzz${KEY.enter}`, `${KEY.ctrlU}${KEY.down}${KEY.enter}`]])
    expect(
      await promptSelect(none, { message: 'Project', items: withAll.slice(1), filter: true }),
    ).toBe('Web Portal')
    expect(none.output.plain).toContain('No matches')
  })

  test('without filtering, letters do nothing', async () => {
    const io = fakeTerminal([`zz${KEY.down}${KEY.enter}`])
    expect(await promptSelect(io, { message: 'Project', items })).toBe('p2')
  })

  test('row rendering is replaceable', async () => {
    const io = fakeTerminal([KEY.enter])
    await promptSelect(io, {
      message: 'Project',
      items: items.slice(0, 2),
      renderRow: (item, { active, width }) => `${active ? '>' : ' '}[${item.value}] w=${width}`,
    })
    expect(io.output.plain).toContain('>[p1] w=77')
    expect(io.output.plain).toContain(' [p2] w=77')
  })

  test('control characters in labels from Azure DevOps are stripped', async () => {
    const io = fakeTerminal([KEY.enter])
    await promptSelect(io, {
      message: 'Project',
      items: [{ label: 'Evil\u001b[2J\u001b]0;pwned\u0007Project\u0007', value: 'x' }],
    })
    expect(io.output.text).not.toContain('\u001b[2J')
    expect(io.output.text).not.toContain('pwned')
    expect(io.output.text).not.toContain('\u0007')
    expect(io.output.plain).toContain('EvilProject')
  })

  test('long rows are truncated to the terminal width', async () => {
    const io = fakeTerminal([KEY.enter], 20)
    await promptSelect(io, { message: 'P', items: [{ label: 'x'.repeat(50), value: 1 }] })
    for (const line of io.output.plain.split(/\r|\n/)) {
      expect(Array.from(line).length).toBeLessThan(20)
    }
  })

  test('Esc and Ctrl+C reject, and the cursor and raw mode are restored', async () => {
    for (const [keys, reason] of [
      [KEY.escape, 'escape'],
      [KEY.ctrlC, 'ctrl-c'],
    ] as const) {
      const io = fakeTerminal([keys])
      expect(await cancelReason(promptSelect(io, { message: 'Project', items }))).toBe(reason)
      expect(io.input.rawModes).toEqual([true, false])
      expect(io.output.text.endsWith('\u001b[?25h')).toBe(true)
    }
  })

  test('a separator row above an entry is drawn but never selectable; notes follow the help line', async () => {
    const withHome: SelectItem<string>[] = [
      { label: 'one', value: '1' },
      { label: 'two', value: '2' },
      { label: 'Home', value: 'home', pinned: true, separatorBefore: true },
    ]
    const io = fakeTerminal([`${KEY.down}${KEY.down}${KEY.down}${KEY.enter}`], 30)
    expect(
      await promptSelect(io, {
        message: 'Pick',
        items: withHome,
        filter: true,
        notes: ['note one', 'note two'],
      }),
    ).toBe('home')
    expect(io.output.plain).toContain(`  two\n  ${'─'.repeat(27)}\n  Home`)
    expect(io.output.plain).toContain('…\nnote one\nnote two')

    // Filtered down to the pinned entry alone: no rule above it.
    const only = fakeTerminal([['zzz', KEY.enter]])
    expect(await promptSelect(only, { message: 'Pick', items: withHome, filter: true })).toBe(
      'home',
    )
    const last = only.output.plain.split('filter: zzz').at(-1) ?? ''
    expect(last).not.toContain('─')
  })

  test('a group heading above each run of a group and above the first row of the window', async () => {
    const grouped: SelectItem<string>[] = [
      { label: 'one', value: '1', group: 'First' },
      { label: 'two', value: '2', group: 'First' },
      { label: 'three', value: '3', group: 'Second' },
      { label: 'four', value: '4', group: 'Second' },
    ]
    const io = fakeTerminal([[KEY.down, KEY.down, KEY.down, KEY.enter]], 30)
    expect(await promptSelect(io, { message: 'Pick', items: grouped, pageSize: 2 })).toBe('4')
    // The first frame: one heading for the run, never selectable.
    expect(io.output.plain).toContain('First\n❯ one\n  two\n')
    // A window across two groups: a heading where the group changes.
    expect(io.output.plain).toContain('First\n  two\nSecond\n❯ three\n')
    // Scrolled into the second group: its heading leads the window.
    expect(io.output.plain).toContain('Second\n  three\n❯ four\n')

    // Filtered: the heading follows the first match of its group.
    const filtered = fakeTerminal([['four', KEY.enter]])
    expect(await promptSelect(filtered, { message: 'Pick', items: grouped, filter: true })).toBe(
      '4',
    )
    const last = filtered.output.plain.split('filter: four').at(-1) ?? ''
    expect(last).toContain('Second\n❯ four')
    expect(last).not.toContain('First')
  })

  test('PromptCancelledError is recognizable', () => {
    expect(isPromptCancelled(new PromptCancelledError('escape'))).toBe(true)
    expect(isPromptCancelled(new Error('x'))).toBe(false)
  })
})
