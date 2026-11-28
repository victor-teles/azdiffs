import type { Key } from './keys.ts'
import { type Interaction, interact, type Outcome, type PromptIO } from './terminal.ts'

export interface SecretPromptOptions {
  message: string
  /** Returns an error message to show, or null when the value is acceptable. Never echo the value in it. */
  validate?(value: string): string | null
}

/**
 * Reads a secret with echo off: nothing typed or pasted is written to the output, so it
 * never lands in the terminal's scroll-back. Needs an interactive terminal (raw mode);
 * it refuses to run otherwise rather than fall back to echoing input.
 */
export function promptSecret(io: PromptIO, options: SecretPromptOptions): Promise<string> {
  return interact(io, secretInteraction(options))
}

export function secretInteraction(options: SecretPromptOptions): Interaction<string> {
  let chars: string[] = []
  let error: string | null = null
  const prefix = `? ${options.message} `

  return {
    render() {
      const lines = [`${prefix}(input hidden; press Enter when done)`]
      if (error !== null) lines.push(`  ${error}`)
      return { lines, cursor: { row: 0, column: Array.from(prefix).length } }
    },
    handle(key: Key): Outcome<string> {
      error = null
      switch (key.name) {
        case 'char':
          chars.push(...Array.from(key.text))
          return { kind: 'update' }
        case 'backspace':
          chars.pop()
          return { kind: 'update' }
        case 'ctrl-u':
          chars = []
          return { kind: 'update' }
        case 'ctrl-c':
          chars = []
          return { kind: 'cancel', reason: 'ctrl-c' }
        case 'ctrl-d':
          return chars.length === 0 ? { kind: 'cancel', reason: 'closed' } : { kind: 'update' }
        case 'enter': {
          const value = chars.join('').trim()
          error = options.validate?.(value) ?? null
          if (error !== null) return { kind: 'update' }
          chars = []
          return { kind: 'done', value }
        }
        default:
          return { kind: 'update' }
      }
    },
    summary: () => [`${prefix}(received)`],
  }
}
