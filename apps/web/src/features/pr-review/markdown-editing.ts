// The composer's Markdown helpers (pure): each takes the text and the selection and
// answers the new text and selection. The composer applies the answer to the textarea in
// a way that keeps the browser's undo history.
import { suggestionInsert } from './suggestions.ts'

export interface EditState {
  text: string
  selectionStart: number
  selectionEnd: number
}

export type WrapAction = 'bold' | 'italic' | 'strikethrough' | 'code'
export type LineAction = 'heading' | 'quote' | 'bulleted-list' | 'numbered-list' | 'task-list'
export type MarkdownAction =
  | WrapAction
  | LineAction
  | 'code-block'
  | 'link'
  | { kind: 'suggestion'; lines: readonly string[] }

const MARKERS: Record<WrapAction, string> = {
  bold: '**',
  italic: '_',
  strikethrough: '~~',
  code: '`',
}

const LINE_PREFIX: Record<Exclude<LineAction, 'numbered-list'>, string> = {
  heading: '### ',
  quote: '> ',
  'bulleted-list': '- ',
  'task-list': '- [ ] ',
}

/** Any list marker at the start of a line (after its indentation). */
const LIST_MARKER = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/

export function applyMarkdownAction(state: EditState, action: MarkdownAction): EditState {
  if (typeof action === 'object') return insertSuggestion(state, action.lines)
  switch (action) {
    case 'bold':
    case 'italic':
    case 'strikethrough':
    case 'code':
      return toggleWrap(state, MARKERS[action])
    case 'link':
      return makeLink(state)
    case 'code-block':
      return codeBlock(state)
    default:
      return toggleLinePrefix(state, action)
  }
}

function ordered(state: EditState): [number, number] {
  return [
    Math.min(state.selectionStart, state.selectionEnd),
    Math.max(state.selectionStart, state.selectionEnd),
  ]
}

/** Wraps the selection in `marker`, or removes it when the selection is already wrapped. */
function toggleWrap(state: EditState, marker: string): EditState {
  const { text } = state
  const [start, end] = ordered(state)
  const selected = text.slice(start, end)
  const m = marker.length
  // Markers just outside the selection (also: the cursor between an empty pair).
  if (
    text.slice(start - m, start) === marker &&
    text.slice(end, end + m) === marker &&
    // `**` around the cursor is bold, not two italics.
    !(marker === '_' && text.slice(start - 2, start) === '__')
  ) {
    return {
      text: text.slice(0, start - m) + selected + text.slice(end + m),
      selectionStart: start - m,
      selectionEnd: end - m,
    }
  }
  // Markers inside the selection.
  if (selected.length >= 2 * m && selected.startsWith(marker) && selected.endsWith(marker)) {
    const inner = selected.slice(m, selected.length - m)
    return {
      text: text.slice(0, start) + inner + text.slice(end),
      selectionStart: start,
      selectionEnd: start + inner.length,
    }
  }
  // Leading and trailing spaces stay outside the markers (`** a**` is not bold).
  const lead = selected.length - selected.trimStart().length
  const trail = selected.length - selected.trimEnd().length
  if (selected.trim().length === 0) {
    return {
      text: `${text.slice(0, start)}${marker}${marker}${text.slice(end)}`,
      selectionStart: start + m,
      selectionEnd: start + m,
    }
  }
  const innerStart = start + lead
  const innerEnd = end - trail
  const inner = text.slice(innerStart, innerEnd)
  return {
    text: `${text.slice(0, innerStart)}${marker}${inner}${marker}${text.slice(innerEnd)}`,
    selectionStart: innerStart + m,
    selectionEnd: innerEnd + m,
  }
}

const URL_PATTERN = /^https?:\/\/\S+$/i

export function isUrl(text: string): boolean {
  return URL_PATTERN.test(text.trim())
}

/** `[selection](url)` with `url` selected; a selected URL becomes the target instead. */
function makeLink(state: EditState): EditState {
  const { text } = state
  const [start, end] = ordered(state)
  const selected = text.slice(start, end)
  if (isUrl(selected)) {
    const inserted = `[](${selected.trim()})`
    return {
      text: text.slice(0, start) + inserted + text.slice(end),
      selectionStart: start + 1,
      selectionEnd: start + 1,
    }
  }
  const inserted = `[${selected}](url)`
  const urlStart = start + selected.length + 3
  return {
    text: text.slice(0, start) + inserted + text.slice(end),
    selectionStart: urlStart,
    selectionEnd: urlStart + 3,
  }
}

/** Pasting a URL over selected text makes a link; null means "paste as usual". */
export function pasteLink(state: EditState, pasted: string): EditState | null {
  const [start, end] = ordered(state)
  const selected = state.text.slice(start, end)
  if (start === end || !isUrl(pasted) || isUrl(selected) || selected.includes('\n')) return null
  const inserted = `[${selected}](${pasted.trim()})`
  const after = start + inserted.length
  return {
    text: state.text.slice(0, start) + inserted + state.text.slice(end),
    selectionStart: after,
    selectionEnd: after,
  }
}

/** The start of the line holding `index`, and the end of the line holding `end`. */
function lineBounds(text: string, start: number, end: number): [number, number] {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  // A selection ending right after a line break does not include the next line.
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const next = text.indexOf('\n', last)
  return [lineStart, next === -1 ? text.length : next]
}

function prefixFor(action: LineAction, index: number): string {
  return action === 'numbered-list' ? `${index + 1}. ` : LINE_PREFIX[action]
}

function hasPrefix(line: string, action: LineAction): boolean {
  if (action === 'numbered-list') return /^\s*\d+[.)] /.test(line)
  if (action === 'bulleted-list') return /^\s*[-*+] (?!\[[ xX]\] )/.test(line)
  if (action === 'task-list') return /^\s*[-*+] \[[ xX]\] /.test(line)
  if (action === 'heading') return /^#{1,6} /.test(line)
  return line.startsWith('>')
}

function removePrefix(line: string, action: LineAction): string {
  if (action === 'heading') return line.replace(/^#{1,6} /, '')
  if (action === 'quote') return line.replace(/^> ?/, '')
  return line.replace(LIST_MARKER, '$1')
}

/** Line helpers apply to every selected line; when every line has the prefix, it comes off. */
function toggleLinePrefix(state: EditState, action: LineAction): EditState {
  const { text } = state
  const [start, end] = ordered(state)
  const [blockStart, blockEnd] = lineBounds(text, start, end)
  const lines = text.slice(blockStart, blockEnd).split('\n')
  // Blank lines inside a multi-line selection are left alone (except for quotes).
  const targets = lines.map(
    (line) => lines.length === 1 || action === 'quote' || line.trim().length > 0,
  )
  const removing = lines.every((line, index) => !targets[index] || hasPrefix(line, action))
  let counter = 0
  const changed = lines.map((line, index) => {
    if (!targets[index]) return line
    if (removing) return removePrefix(line, action)
    const isList =
      action === 'bulleted-list' || action === 'numbered-list' || action === 'task-list'
    const base = isList ? line.replace(LIST_MARKER, '$1') : line
    const indent = isList ? (/^\s*/.exec(base)?.[0] ?? '') : ''
    const prefix = prefixFor(action, counter++)
    return `${indent}${prefix}${base.slice(indent.length)}`
  })
  const replaced = changed.join('\n')
  const newText = text.slice(0, blockStart) + replaced + text.slice(blockEnd)
  if (start === end && lines.length === 1) {
    // A cursor moves with its line's content.
    const delta = replaced.length - (blockEnd - blockStart)
    const cursor = Math.max(blockStart, start + delta)
    return { text: newText, selectionStart: cursor, selectionEnd: cursor }
  }
  return { text: newText, selectionStart: blockStart, selectionEnd: blockStart + replaced.length }
}

/** Puts `block` on its own lines at the selection; answers the block's offset in the new text. */
function insertBlock(text: string, start: number, end: number, block: string) {
  const before = start === 0 || text[start - 1] === '\n' ? '' : '\n'
  const after = end === text.length || text[end] === '\n' ? '' : '\n'
  return {
    text: `${text.slice(0, start)}${before}${block}${after}${text.slice(end)}`,
    offset: start + before.length,
  }
}

/** A fenced code block around the selected text (or an empty one with the cursor inside). */
function codeBlock(state: EditState): EditState {
  const { text } = state
  const [start, end] = ordered(state)
  const selected = text.slice(start, end)
  const fenced = /^```[^\n]*\n([\s\S]*)\n```$/.exec(selected)
  if (fenced !== null) {
    const inner = fenced[1] ?? ''
    return {
      text: text.slice(0, start) + inner + text.slice(end),
      selectionStart: start,
      selectionEnd: start + inner.length,
    }
  }
  const inner = selected.replace(/\n$/, '')
  const block = `\`\`\`\n${inner}\n\`\`\``
  const placed = insertBlock(text, start, end, block)
  const innerStart = placed.offset + 4
  return {
    text: placed.text,
    selectionStart: innerStart,
    selectionEnd: innerStart + inner.length,
  }
}

/** The ```suggestion block with the anchored lines, its content selected. */
function insertSuggestion(state: EditState, lines: readonly string[]): EditState {
  const [start, end] = ordered(state)
  const insert = suggestionInsert(lines)
  const placed = insertBlock(state.text, start, end, insert.text)
  return {
    text: placed.text,
    selectionStart: placed.offset + insert.innerStart,
    selectionEnd: placed.offset + insert.innerEnd,
  }
}

/** Whether `index` is inside a fenced code block (an odd number of fences before it). */
function insideFence(text: string, index: number): boolean {
  const before = text.slice(0, index).split('\n').slice(0, -1)
  let open: string | null = null
  for (const line of before) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence === undefined) continue
    if (open === null) open = fence
    else if (fence[0] === open[0] && fence.length >= open.length && line.trim() === fence) {
      open = null
    }
  }
  return open !== null
}

/**
 * Enter inside a list item: the next line gets the next marker (`- `, `2.`, `- [ ] `).
 * Enter on an empty item ends the list (the marker goes). Null: a plain Enter.
 */
export function continueList(state: EditState): EditState | null {
  const { text } = state
  const [start, end] = ordered(state)
  if (start !== end) return null
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const nextBreak = text.indexOf('\n', start)
  const lineEnd = nextBreak === -1 ? text.length : nextBreak
  const line = text.slice(lineStart, lineEnd)
  if (insideFence(text, lineStart)) return null
  const match = /^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) )/.exec(line)
  if (match === null) return null
  const [marker, indent = '', bullet = '', number, delimiter] = match
  if (start < lineStart + marker.length) return null
  if (line.slice(marker.length).trim().length === 0) {
    // An empty item: end the list.
    return {
      text: text.slice(0, lineStart) + text.slice(lineEnd),
      selectionStart: lineStart,
      selectionEnd: lineStart,
    }
  }
  const next =
    number !== undefined
      ? `${Number(number) + 1}${delimiter ?? '.'} `
      : /\[[ xX]\]/.test(bullet)
        ? `${bullet[0] ?? '-'} [ ] `
        : bullet
  const inserted = `\n${indent}${next}`
  const cursor = start + inserted.length
  return {
    text: text.slice(0, start) + inserted + text.slice(start),
    selectionStart: cursor,
    selectionEnd: cursor,
  }
}

/** The smallest replacement turning `before` into `after`: what the editor inserts. */
export function textChange(
  before: string,
  after: string,
): { start: number; end: number; insert: string } {
  let prefix = 0
  const max = Math.min(before.length, after.length)
  while (prefix < max && before[prefix] === after[prefix]) prefix++
  let suffix = 0
  while (
    suffix < max - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++
  }
  return {
    start: prefix,
    end: before.length - suffix,
    insert: after.slice(prefix, after.length - suffix),
  }
}
