// The text a comment on a problem starts with (pure). It comes from an AI tool that read
// untrusted text, and the reviewer edits it before it is sent, so it is escaped only where
// Markdown or Azure DevOps would act on it: nothing in it may link, mention, embed or refer
// to a work item. Code between backticks stays code. The code of a fix goes in a suggestion
// block, which the author can commit as it is.
import { suggestionInsert } from '../pr-review/suggestions.ts'
import type { GuideFinding } from './guide.ts'

export function commentDraft({
  title,
  fix,
  comment,
  assumes,
  replacement,
}: Pick<GuideFinding, 'title' | 'fix' | 'comment' | 'assumes' | 'replacement'>): string {
  const text = comment === null ? [title, fix].map(escapeProse).join('\n\n') : escapeProse(comment)
  // A question asks; it does not come with code to commit.
  if (replacement === null || assumes !== null) return text
  return `${text}\n\n${suggestionInsert(replacement.split('\n')).text}`
}

/** One line of prose. */
export function escapeProse(text: string): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part, index) => (index % 2 === 1 ? part : escapeOutsideCode(part)))
    .join('')
    .replace(/^([-+=>]|#(?=[# ]))/, '\\$1')
    .replace(/^(\d+)([.)])(?=\s)/, '$1\\$2')
}

function escapeOutsideCode(text: string): string {
  return (
    text
      // At the end too: code may follow, and a backslash would take its first backtick.
      .replace(/\\(?=[!-/:-@[-`{-~]|$)/g, '\\\\')
      .replace(/[`*[\]<>|$]/g, (sign) => `\\${sign}`)
      .replace(/~(?=~)/g, '\\~')
      // Inside a word an underscore is only an underscore: `snake_case`.
      .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
      // `#123` is a work item, `!123` a pull request, `&lt;` another character.
      .replace(/([#!])(?=\d)/g, '\\$1')
      .replace(/&(?=#?\w+;)/g, '\\&')
      .replace(/(?<=\w)@(?=\w)/g, '\\@')
      .replace(/:\/\//g, '\\://')
      .replace(/\b(www)\./gi, '$1\\.')
  )
}
