import type { Key } from './keys.ts'
import { type Interaction, interact, type Outcome, type PromptIO } from './terminal.ts'

export interface TextPromptOptions {
  message: string
  /** Prefilled, editable value. */
  initial?: string
  /** Returns an error message to show, or null when the value is acceptable. */
  validate?(value: string): string | null
}

/** Asks for one line of text with in-place editing. Resolves with the trimmed value. */
export function promptText(io: PromptIO, options: TextPromptOptions): Promise<string> {
  return interact(io, textInteraction(options))
}

export function textInteraction(options: TextPromptOptions): Interaction<string> {
  const chars = Array.from(options.initial ?? '')
  let cursor = chars.length
  let error: string | null = null
  const prefix = `? ${options.message} `

  return {
    render() {
      const lines = [`${prefix}${chars.join('')}`]
      if (error !== null) lines.push(`  ${error}`)
      return { lines, cursor: { row: 0, column: Array.from(prefix).length + cursor } }
    },
    handle(key: Key): Outcome<string> {
      error = null
      switch (key.name) {
        case 'char': {
          const typed = Array.from(key.text)
          chars.splice(cursor, 0, ...typed)
          cursor += typed.length
          return { kind: 'update' }
        }
        case 'backspace':
          if (cursor > 0) chars.splice(--cursor, 1)
          return { kind: 'update' }
        case 'delete':
          chars.splice(cursor, 1)
          return { kind: 'update' }
        case 'left':
          cursor = Math.max(0, cursor - 1)
          return { kind: 'update' }
        case 'right':
          cursor = Math.min(chars.length, cursor + 1)
          return { kind: 'update' }
        case 'home':
          cursor = 0
          return { kind: 'update' }
        case 'end':
          cursor = chars.length
          return { kind: 'update' }
        case 'ctrl-u':
          chars.splice(0, cursor)
          cursor = 0
          return { kind: 'update' }
        case 'ctrl-c':
          return { kind: 'cancel', reason: 'ctrl-c' }
        case 'ctrl-d':
          return chars.length === 0 ? { kind: 'cancel', reason: 'closed' } : { kind: 'update' }
        case 'enter': {
          const value = chars.join('').trim()
          error = options.validate?.(value) ?? null
          return error === null ? { kind: 'done', value } : { kind: 'update' }
        }
        default:
          return { kind: 'update' }
      }
    },
    summary: (value) => [`${prefix}${value}`],
  }
}
