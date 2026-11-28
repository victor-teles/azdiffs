import { describe, expect, test } from 'bun:test'
import {
  applyMarkdownAction,
  continueList,
  type EditState,
  type MarkdownAction,
  pasteLink,
  textChange,
} from './markdown-editing.ts'

/** `|` marks the cursor; `[` and `]` a selection (text with neither is a cursor at the end). */
function state(marked: string): EditState {
  const cursor = marked.indexOf('|')
  if (cursor !== -1) {
    const text = marked.replace('|', '')
    return { text, selectionStart: cursor, selectionEnd: cursor }
  }
  const start = marked.indexOf('[[')
  const end = marked.indexOf(']]')
  const text = marked.replace('[[', '').replace(']]', '')
  return { text, selectionStart: start, selectionEnd: end - 2 }
}

function show(result: EditState | null): string | null {
  if (result === null) return null
  const { text, selectionStart: a, selectionEnd: b } = result
  if (a === b) return `${text.slice(0, a)}|${text.slice(a)}`
  return `${text.slice(0, a)}[[${text.slice(a, b)}]]${text.slice(b)}`
}

const run = (marked: string, action: MarkdownAction) =>
  show(applyMarkdownAction(state(marked), action))

describe('wrap helpers', () => {
  test.each([
    ['bold', 'a [[word]] b', 'a **[[word]]** b'],
    ['italic', 'a [[word]] b', 'a _[[word]]_ b'],
    ['strikethrough', 'a [[word]] b', 'a ~~[[word]]~~ b'],
    ['code', 'a [[word]] b', 'a `[[word]]` b'],
  ] as const)('%s wraps the selection', (action, input, output) => {
    expect(run(input, action)).toBe(output)
  })

  test('an empty selection inserts the markers with the cursor between them', () => {
    expect(run('a |', 'bold')).toBe('a **|**')
    expect(run('x|', 'code')).toBe('x`|`')
  })

  test('toggles off: markers outside the selection, inside it, and around the cursor', () => {
    expect(run('a **[[word]]** b', 'bold')).toBe('a [[word]] b')
    expect(run('a [[**word**]] b', 'bold')).toBe('a [[word]] b')
    expect(run('a **|**', 'bold')).toBe('a |')
    expect(run('~~[[gone]]~~', 'strikethrough')).toBe('[[gone]]')
  })

  test('spaces at the edges of the selection stay outside the markers', () => {
    expect(run('a[[ word ]]b', 'bold')).toBe('a **[[word]]** b')
  })

  test('a multi-line selection is wrapped as a whole', () => {
    expect(run('[[one\ntwo]]', 'italic')).toBe('_[[one\ntwo]]_')
  })
})

describe('line helpers', () => {
  test('a heading, a quote and list markers on the cursor line keep the cursor in place', () => {
    expect(run('Title|', 'heading')).toBe('### Title|')
    expect(run('said |this', 'quote')).toBe('> said |this')
    expect(run('item|', 'bulleted-list')).toBe('- item|')
    expect(run('item|', 'numbered-list')).toBe('1. item|')
    expect(run('item|', 'task-list')).toBe('- [ ] item|')
  })

  test('every selected line, numbered in order, blank lines skipped', () => {
    expect(run('[[a\nb\n\nc]]', 'numbered-list')).toBe('[[1. a\n2. b\n\n3. c]]')
    expect(run('x\n[[a\nb]]\ny', 'bulleted-list')).toBe('x\n[[- a\n- b]]\ny')
    expect(run('[[a\n\nb]]', 'quote')).toBe('[[> a\n> \n> b]]')
  })

  test('a partial selection covers whole lines', () => {
    expect(run('ab[[c\nd]]e', 'task-list')).toBe('[[- [ ] abc\n- [ ] de]]')
  })

  test('toggles off when every line has the prefix', () => {
    expect(run('[[- a\n- b]]', 'bulleted-list')).toBe('[[a\nb]]')
    expect(run('[[1. a\n2. b]]', 'numbered-list')).toBe('[[a\nb]]')
    expect(run('### Title|', 'heading')).toBe('Title|')
    expect(run('> quote|', 'quote')).toBe('quote|')
  })

  test('switching list kinds replaces the marker', () => {
    expect(run('[[- a\n- b]]', 'numbered-list')).toBe('[[1. a\n2. b]]')
    expect(run('[[1. a]]', 'task-list')).toBe('[[- [ ] a]]')
  })
})

describe('code block, link, suggestion', () => {
  test('a code block around the selection, on its own lines', () => {
    expect(run('see [[x = 1]] here', 'code-block')).toBe('see \n```\n[[x = 1]]\n```\n here')
    expect(run('|', 'code-block')).toBe('```\n|\n```')
    expect(run('[[```\nx\n```]]', 'code-block')).toBe('[[x]]')
  })

  test('link: [selection](url) with url selected', () => {
    expect(run('see [[docs]]', 'link')).toBe('see [docs]([[url]])')
    expect(run('|', 'link')).toBe('[]([[url]])')
  })

  test('link on a selected URL puts the cursor in the brackets', () => {
    expect(run('[[https://example.test/a]]', 'link')).toBe('[|](https://example.test/a)')
  })

  test('a suggestion block on its own lines with its content selected', () => {
    expect(run('Try this:|', { kind: 'suggestion', lines: ['  return 1', '}'] })).toBe(
      'Try this:\n```suggestion\n[[  return 1\n}]]\n```',
    )
    expect(run('|', { kind: 'suggestion', lines: [''] })).toBe('```suggestion\n|\n```')
  })
})

describe('paste and Enter', () => {
  test('pasting a URL over a selection makes a link', () => {
    expect(show(pasteLink(state('see [[docs]] now'), 'https://example.test/d'))).toBe(
      'see [docs](https://example.test/d)| now',
    )
  })

  test('pasting text, or a URL without a selection or over a URL, pastes as usual', () => {
    expect(pasteLink(state('see [[docs]]'), 'not a url')).toBeNull()
    expect(pasteLink(state('see |'), 'https://example.test')).toBeNull()
    expect(pasteLink(state('[[https://a.test]]'), 'https://b.test')).toBeNull()
  })

  test('Enter continues bullets, numbers and tasks', () => {
    expect(show(continueList(state('- one|')))).toBe('- one\n- |')
    expect(show(continueList(state('  * one|')))).toBe('  * one\n  * |')
    expect(show(continueList(state('1. one|')))).toBe('1. one\n2. |')
    expect(show(continueList(state('9) one|')))).toBe('9) one\n10) |')
    expect(show(continueList(state('- [x] done|')))).toBe('- [x] done\n- [ ] |')
  })

  test('Enter on an empty item ends the list', () => {
    expect(show(continueList(state('- one\n- |')))).toBe('- one\n|')
    expect(show(continueList(state('1. one\n2. |')))).toBe('1. one\n|')
  })

  test('Enter elsewhere is a plain Enter', () => {
    expect(continueList(state('plain|'))).toBeNull()
    expect(continueList(state('- [[a]]'))).toBeNull()
    expect(continueList(state('```\n- in code|'))).toBeNull()
    expect(continueList(state('|- before the marker'))).toBeNull()
  })

  test('Enter in the middle of an item moves the rest to the new item', () => {
    expect(show(continueList(state('- one| two')))).toBe('- one\n- | two')
  })
})

describe('textChange', () => {
  test('the smallest replacement between two texts', () => {
    expect(textChange('a b', 'a **b')).toEqual({ start: 2, end: 2, insert: '**' })
    expect(textChange('a **b', 'a b')).toEqual({ start: 2, end: 4, insert: '' })
    expect(textChange('a word b', 'a **word** b')).toEqual({ start: 2, end: 6, insert: '**word**' })
    expect(textChange('same', 'same')).toEqual({ start: 4, end: 4, insert: '' })
  })
})
