// Pure rules of the pull request editors (Plan 020): the title's one line, the
// description's limit, and what the work item search field asks for.
import { PULL_REQUEST_DESCRIPTION_LIMIT } from '@azdiffs/azure-devops'

/** A title is one line: line breaks become spaces, and the ends are trimmed. */
export function normalizeTitle(text: string): string {
  return text.replace(/\r\n|\r|\n/g, ' ').trim()
}

/** From this length the editor shows the count. */
export const DESCRIPTION_COUNT_FROM = 3600

export interface DescriptionCount {
  /** JavaScript string length, as the limit is counted. */
  length: number
  limit: number
  /** Show the count. */
  near: boolean
  /** Saving is refused. */
  over: boolean
}

export function descriptionCount(text: string): DescriptionCount {
  const limit = PULL_REQUEST_DESCRIPTION_LIMIT
  return {
    length: text.length,
    limit,
    near: text.length >= DESCRIPTION_COUNT_FROM,
    over: text.length > limit,
  }
}

export type WorkItemQuery =
  /** Empty field: the work items assigned to the user. */
  | { kind: 'mine' }
  /** Digits, with or without `#`: that id, from any project. */
  | { kind: 'id'; id: number }
  /** Two or more characters: titles containing them. */
  | { kind: 'title'; text: string }
  /** One character that is not a digit: too little to search. */
  | { kind: 'hint' }

export function parseWorkItemQuery(text: string): WorkItemQuery {
  const trimmed = text.trim()
  if (trimmed.length === 0) return { kind: 'mine' }
  const digits = /^#?\s*(\d{1,10})$/.exec(trimmed)
  if (digits !== null) {
    const id = Number(digits[1])
    if (Number.isSafeInteger(id) && id > 0) return { kind: 'id', id }
  }
  if (trimmed.length < 2) return { kind: 'hint' }
  return { kind: 'title', text: trimmed }
}
