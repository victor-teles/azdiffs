import { promptSecret, type SecretPromptOptions } from './secret.ts'
import { promptSelect, type SelectPromptOptions } from './select.ts'
import type { PromptIO } from './terminal.ts'
import { promptText, type TextPromptOptions } from './text.ts'

export { type Key, parseKeys } from './keys.ts'
export { sanitizeTerminalText } from './sanitize.ts'
export { promptSecret, type SecretPromptOptions } from './secret.ts'
export {
  DEFAULT_PAGE_SIZE,
  defaultMatches,
  promptSelect,
  type RowContext,
  type SelectItem,
  type SelectPromptOptions,
} from './select.ts'
export {
  type CancelReason,
  type Frame,
  type Interaction,
  interact,
  isPromptCancelled,
  type Outcome,
  PromptCancelledError,
  type PromptInput,
  type PromptIO,
  type PromptOutput,
  terminalWidth,
  truncate,
} from './terminal.ts'
export { promptText, type TextPromptOptions } from './text.ts'
export {
  charWidth,
  displayWidth,
  padEndToWidth,
  padStartToWidth,
  truncateToWidth,
} from './text-width.ts'

/** The prompts bound to one terminal; setup takes this so tests can script answers. */
export interface Prompts {
  text(options: TextPromptOptions): Promise<string>
  secret(options: SecretPromptOptions): Promise<string>
  select<T>(options: SelectPromptOptions<T>): Promise<T>
}

export function terminalPrompts(io: PromptIO): Prompts {
  return {
    text: (options) => promptText(io, options),
    secret: (options) => promptSecret(io, options),
    select: (options) => promptSelect(io, options),
  }
}
