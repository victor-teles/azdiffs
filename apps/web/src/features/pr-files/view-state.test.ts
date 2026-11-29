import { describe, expect, test } from 'bun:test'
import { parseViewState } from './view-state.ts'

describe('view-state', () => {
  const stored = {
    diffStyle: 'unified',
    overflow: 'wrap',
    panelWidth: 320,
    panelCollapsed: true,
    commentFilter: 'active',
  }

  test('whitespace is hidden only when stored as "hide"', () => {
    expect(parseViewState(JSON.stringify({ ...stored, whitespace: 'hide' })).whitespace).toBe(
      'hide',
    )
    for (const whitespace of [undefined, 'show', 'HIDE', true, 1, null]) {
      expect(parseViewState(JSON.stringify({ ...stored, whitespace })).whitespace).toBe('show')
    }
    expect(parseViewState(null).whitespace).toBe('show')
    expect(parseViewState('not json').whitespace).toBe('show')
  })

  test('the whitespace choice leaves the other fields as stored', () => {
    const expected = { ...stored, diffStyle: 'unified', overflow: 'wrap', commentFilter: 'active' }
    expect(parseViewState(JSON.stringify({ ...stored, whitespace: 'hide' }))).toEqual({
      ...expected,
      whitespace: 'hide',
    } as ReturnType<typeof parseViewState>)
    expect(parseViewState(JSON.stringify(stored))).toEqual({
      ...expected,
      whitespace: 'show',
    } as ReturnType<typeof parseViewState>)
  })
})
