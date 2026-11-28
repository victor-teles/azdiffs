import { StringDecoder } from 'node:string_decoder'
import { type Key, parseKeys } from './keys.ts'
import { truncateToWidth } from './text-width.ts'

/** The part of `process.stdin` the prompts use; tests pass a fake. */
export interface PromptInput {
  readonly isTTY?: boolean
  readonly isRaw?: boolean
  setRawMode?(mode: boolean): unknown
  on(event: 'data' | 'end', listener: (chunk: Buffer | string) => void): unknown
  off(event: 'data' | 'end', listener: (chunk: Buffer | string) => void): unknown
  resume(): unknown
  pause(): unknown
}

/** The part of `process.stdout` the prompts use; tests pass a fake. */
export interface PromptOutput {
  write(text: string): unknown
  readonly columns?: number
  on?(event: 'resize', listener: () => void): unknown
  off?(event: 'resize', listener: () => void): unknown
}

export interface PromptIO {
  input: PromptInput
  output: PromptOutput
}

export type CancelReason = 'ctrl-c' | 'escape' | 'closed'

/** The user left a prompt (Ctrl+C, Esc in a list, or the input closed). */
export class PromptCancelledError extends Error {
  override readonly name = 'PromptCancelledError'
  readonly reason: CancelReason

  constructor(reason: CancelReason) {
    super(`Prompt cancelled (${reason})`)
    this.reason = reason
  }
}

export function isPromptCancelled(error: unknown): error is PromptCancelledError {
  return error instanceof PromptCancelledError
}

/** What a prompt shows: lines, and where the cursor goes (absent: cursor hidden after the last line). */
export interface Frame {
  lines: string[]
  cursor?: { row: number; column: number }
}

export type Outcome<T> =
  | { kind: 'update' }
  | { kind: 'done'; value: T }
  | { kind: 'cancel'; reason: CancelReason }

export interface Interaction<T> {
  render(width: number): Frame
  handle(key: Key): Outcome<T>
  /** The lines left on screen once the prompt is answered. */
  summary(value: T): string[]
  /** Hide the terminal cursor while the prompt runs (lists). */
  hideCursor?: boolean
}

const HIDE_CURSOR = '\u001b[?25l'
const SHOW_CURSOR = '\u001b[?25h'
const CLEAR_TO_END = '\u001b[J'
const DEFAULT_WIDTH = 80

export function terminalWidth(output: PromptOutput): number {
  const columns = output.columns
  return columns !== undefined && columns > 0 ? columns : DEFAULT_WIDTH
}

/**
 * Shortens a line to `width` terminal columns, ending it with `…` when cut. Wide
 * characters count as two columns; the prompts' own color sequences count as none.
 */
export function truncate(text: string, width: number): string {
  return truncateToWidth(text, width)
}

/**
 * Runs one prompt in raw mode. Raw mode is switched off, listeners removed, the input
 * paused and the cursor shown again on every exit path: an answer, a cancel, a closed
 * input, or an error thrown while handling a key.
 */
export function interact<T>(io: PromptIO, interaction: Interaction<T>): Promise<T> {
  const { input, output } = io
  if (input.isTTY !== true || typeof input.setRawMode !== 'function') {
    return Promise.reject(new Error('This prompt needs an interactive terminal'))
  }

  return new Promise<T>((resolve, reject) => {
    const decoder = new StringDecoder('utf8')
    const wasRaw = input.isRaw === true
    let rowsAbove = 0
    let finished = false

    const draw = (): void => {
      const width = terminalWidth(output)
      const frame = interaction.render(width)
      const lines = frame.lines.map((line) => truncate(line, width - 1))
      let text = rowsAbove > 0 ? `\u001b[${rowsAbove}A` : ''
      text += `\r${CLEAR_TO_END}${lines.join('\n')}`
      const lastRow = lines.length - 1
      if (frame.cursor === undefined) {
        rowsAbove = lastRow
      } else {
        const up = lastRow - frame.cursor.row
        if (up > 0) text += `\u001b[${up}A`
        const column = Math.min(frame.cursor.column, width - 1)
        text += `\r${column > 0 ? `\u001b[${column}C` : ''}`
        rowsAbove = frame.cursor.row
      }
      output.write(text)
    }

    const clear = (): void => {
      output.write(`${rowsAbove > 0 ? `\u001b[${rowsAbove}A` : ''}\r${CLEAR_TO_END}`)
      rowsAbove = 0
    }

    const restore = (): void => {
      input.off('data', onData)
      input.off('end', onEnd)
      output.off?.('resize', draw)
      try {
        input.setRawMode?.(wasRaw)
      } finally {
        input.pause()
        if (interaction.hideCursor === true) output.write(SHOW_CURSOR)
      }
    }

    const finish = (outcome: Exclude<Outcome<T>, { kind: 'update' }>): void => {
      if (finished) return
      finished = true
      try {
        if (outcome.kind === 'done') {
          clear()
          const width = terminalWidth(output)
          const summary = interaction
            .summary(outcome.value)
            .map((line) => truncate(line, width - 1))
          if (summary.length > 0) output.write(`${summary.join('\n')}\n`)
        } else {
          output.write('\n')
        }
      } finally {
        restore()
      }
      if (outcome.kind === 'done') resolve(outcome.value)
      else reject(new PromptCancelledError(outcome.reason))
    }

    const fail = (error: unknown): void => {
      if (finished) return
      finished = true
      try {
        output.write('\n')
      } finally {
        restore()
      }
      reject(error)
    }

    function onData(chunk: Buffer | string): void {
      if (finished) return
      try {
        const text = typeof chunk === 'string' ? chunk : decoder.write(chunk)
        for (const key of parseKeys(text)) {
          const outcome = interaction.handle(key)
          if (outcome.kind === 'update') continue
          finish(outcome)
          return
        }
        draw()
      } catch (error) {
        fail(error)
      }
    }

    function onEnd(): void {
      finish({ kind: 'cancel', reason: 'closed' })
    }

    try {
      input.setRawMode?.(true)
      if (interaction.hideCursor === true) output.write(HIDE_CURSOR)
      input.on('data', onData)
      input.on('end', onEnd)
      output.on?.('resize', draw)
      input.resume()
      draw()
    } catch (error) {
      fail(error)
    }
  })
}
