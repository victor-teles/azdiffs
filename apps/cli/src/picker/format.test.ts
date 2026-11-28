import { describe, expect, test } from 'bun:test'
import { displayWidth } from '../prompts/text-width.ts'
import { queueItem } from '../testing/queue-items.ts'
import {
  createLayout,
  formatAge,
  formatRow,
  type QueueItem,
  type RowLayout,
  statusWord,
} from './format.ts'

const NOW = Date.parse('2026-11-27T12:00:00Z')

const ITEMS = [
  queueItem(),
  queueItem({ id: 1229, title: 'Fix retry backoff', isDraft: true, author: 'João Lima' }),
  queueItem({
    id: 88,
    repository: 'web-portal',
    title: 'Upgrade router',
    vote: 10,
    author: 'Li Wei',
  }),
]

function layoutFor(items: QueueItem[], showOrganization = false): RowLayout {
  return createLayout(items, { showOrganization, now: NOW })
}

describe('formatRow', () => {
  test('fits exactly at widths 60, 80 and 120', () => {
    const layout = layoutFor(ITEMS)
    for (const width of [60, 80, 120]) {
      for (const item of ITEMS) {
        expect(displayWidth(formatRow(item, width, layout))).toBe(width)
      }
    }
  })

  test('columns line up and only the title shrinks, truncated with …', () => {
    const layout = layoutFor(ITEMS)
    const long = queueItem({ title: 'A very long title '.repeat(10) })
    const row = formatRow(long, 60, layoutFor([...ITEMS, long]))
    expect(displayWidth(row)).toBe(60)
    expect(row).toContain('…')
    expect(row.startsWith('payments-api  !1234  A very long')).toBe(true)
    expect(row.endsWith('Ana Souza  2d')).toBe(true)

    const rows = ITEMS.map((item) => formatRow(item, 80, layout))
    expect(rows[0]).toBe(
      `payments-api  !1234  Batch tenant event processing${' '.repeat(17)}Ana Souza  2d`,
    )
    expect(rows[1]?.includes('     draft  João Lima  2d')).toBe(true)
    expect(rows[2]?.startsWith('web-portal    !88    Upgrade router')).toBe(true)
    expect(rows[2]?.includes('approved  Li Wei     2d')).toBe(true)
  })

  test('the organization prefix appears only with several organizations', () => {
    const items = [queueItem(), queueItem({ organization: 'fabrikam', repository: 'site' })]
    expect(formatRow(items[0] as QueueItem, 80, layoutFor(items, true))).toStartWith(
      'contoso/payments-api  ',
    )
    expect(formatRow(items[1] as QueueItem, 80, layoutFor(items, true))).toStartWith(
      'fabrikam/site         ',
    )
    expect(formatRow(items[0] as QueueItem, 80, layoutFor(items, false))).toStartWith(
      'payments-api  ',
    )
  })

  test('wide characters count as two columns', () => {
    const wide = queueItem({
      title: '修正する払い戻しの計算と表示を全部まとめて直す 🚀🚀🚀',
      author: '李伟',
    })
    const layout = layoutFor([wide])
    for (const width of [60, 80]) {
      expect(displayWidth(formatRow(wide, width, layout))).toBe(width)
    }
  })

  test('escape sequences in Azure DevOps text are removed before printing', () => {
    const evil = queueItem({
      title: 'Evil\u001b[2J\u001b[H\u001b]0;pwned\u0007 title\r\u001b[31m',
      author: 'Ana\u001b[1A Souza',
      repository: 'repo\u0008\u009b',
    })
    const row = formatRow(evil, 80, layoutFor([evil]))
    // biome-ignore lint/suspicious/noControlCharactersInRegex: asserting none are left.
    expect(row).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/)
    expect(row).toContain('Evil title')
    expect(row).toContain('Ana Souza')
    expect(row).not.toContain('pwned')
  })

  test('color only wraps the status word, and only when asked', () => {
    const draft = queueItem({ isDraft: true })
    const layout = layoutFor([draft])
    expect(formatRow(draft, 80, layout, { color: true })).toContain('\u001b[2mdraft\u001b[0m')
    expect(formatRow(draft, 80, layout, { color: false })).not.toContain('\u001b')
    expect(displayWidth(formatRow(draft, 80, layout, { color: true }))).toBe(80)
  })

  test('the current branch row says this branch, and you when the user wrote it', () => {
    const mine = queueItem({ id: 1240, currentBranch: true, authoredByMe: true })
    const items = [mine, ...ITEMS]
    const layout = layoutFor(items)
    const row = formatRow(mine, 80, layout)
    expect(row).toContain('this branch  you')
    expect(row).not.toContain('Ana Souza')
    expect(formatRow(ITEMS[0] as QueueItem, 80, layout)).toContain('Ana Souza')
    for (const item of items) expect(displayWidth(formatRow(item, 80, layout))).toBe(80)
    expect(formatRow(mine, 80, layout, { color: true })).toContain('\u001b[36mthis branch\u001b[0m')
  })

  test('a terminal too narrow for the fixed columns still gets a row that does not wrap', () => {
    const layout = layoutFor(ITEMS)
    expect(displayWidth(formatRow(ITEMS[0] as QueueItem, 30, layout))).toBeLessThanOrEqual(30)
  })
})

describe('statusWord', () => {
  test('this branch, draft, conflicts, then the vote', () => {
    expect(statusWord(queueItem({ currentBranch: true, isDraft: true, vote: -5 }))).toBe(
      'this branch',
    )
    expect(statusWord(queueItem({ isDraft: true, vote: 10 }))).toBe('draft')
    expect(statusWord(queueItem({ mergeStatus: 'conflicts', vote: 10 }))).toBe('conflicts')
    expect(statusWord(queueItem({ vote: 10 }))).toBe('approved')
    expect(statusWord(queueItem({ vote: 5 }))).toBe('approved')
    expect(statusWord(queueItem({ vote: -5 }))).toBe('waiting')
    expect(statusWord(queueItem({ vote: -10 }))).toBe('rejected')
    expect(statusWord(queueItem({ vote: 0 }))).toBeNull()
  })
})

describe('formatAge', () => {
  test('plain relative units', () => {
    const ago = (ms: number) => new Date(NOW - ms).toISOString()
    const minute = 60_000
    const day = 24 * 60 * minute
    expect(formatAge(ago(5 * minute), NOW)).toBe('5m')
    expect(formatAge(ago(3 * 60 * minute), NOW)).toBe('3h')
    expect(formatAge(ago(2 * day), NOW)).toBe('2d')
    expect(formatAge(ago(8 * day), NOW)).toBe('1w')
    expect(formatAge(ago(150 * day), NOW)).toBe('5mo')
    expect(formatAge(ago(800 * day), NOW)).toBe('2y')
    expect(formatAge(new Date(NOW + day).toISOString(), NOW)).toBe('0m')
    expect(formatAge('not a date', NOW)).toBe('')
  })
})
