// Test support (not bundled): a scripted terminal for the prompts.
import { EventEmitter } from 'node:events'
import type { PromptInput, PromptIO, PromptOutput } from '../prompts/terminal.ts'

export const KEY = {
  enter: '\r',
  up: '\u001b[A',
  down: '\u001b[B',
  right: '\u001b[C',
  left: '\u001b[D',
  home: '\u001b[H',
  end: '\u001b[F',
  pageUp: '\u001b[5~',
  pageDown: '\u001b[6~',
  backspace: '\u007f',
  delete: '\u001b[3~',
  escape: '\u001b',
  ctrlC: '\u0003',
  ctrlU: '\u0015',
} as const

/** One prompt's keys: one chunk, or several chunks arriving one per tick. */
export type Answer = string | readonly string[]

/**
 * A TTY whose user answers each prompt with a script: every `resume()` (one per prompt)
 * delivers the next answer on the next tick. An answer that is an array arrives as
 * separate chunks, one per tick, so each chunk is drawn. Records raw-mode changes.
 */
export class FakeInput extends EventEmitter implements PromptInput {
  readonly isTTY: boolean
  isRaw = false
  readonly rawModes: boolean[] = []
  resumed = 0
  paused = 0
  readonly #answers: Answer[]

  constructor(answers: Answer[] = [], isTTY = true) {
    super()
    this.#answers = [...answers]
    this.isTTY = isTTY
  }

  setRawMode(mode: boolean): this {
    this.isRaw = mode
    this.rawModes.push(mode)
    return this
  }

  resume(): this {
    this.resumed++
    const next = this.#answers.shift()
    if (next === undefined) return this
    const chunks = typeof next === 'string' ? [next] : [...next]
    const emitNext = (): void => {
      const chunk = chunks.shift()
      if (chunk === undefined) return
      this.emit('data', Buffer.from(chunk, 'utf8'))
      setImmediate(emitNext)
    }
    setImmediate(emitNext)
    return this
  }

  pause(): this {
    this.paused++
    return this
  }

  /** Answers still unused. */
  get remaining(): number {
    return this.#answers.length
  }
}

export class FakeOutput extends EventEmitter implements PromptOutput {
  columns: number
  text = ''

  constructor(columns = 80) {
    super()
    this.columns = columns
  }

  write(chunk: string): boolean {
    this.text += chunk
    return true
  }

  /** The output with escape sequences removed. */
  get plain(): string {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: removing escape sequences is the point.
    return this.text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
  }
}

export function fakeTerminal(
  answers: Answer[] = [],
  columns = 80,
): PromptIO & { input: FakeInput; output: FakeOutput } {
  return { input: new FakeInput(answers), output: new FakeOutput(columns) }
}
