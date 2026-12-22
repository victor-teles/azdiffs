// The text a comment on a point starts with (pure). It comes from an AI tool that read
// untrusted text, and the reviewer edits it before it is sent, so it is escaped only where
// Markdown or Azure DevOps would act on it: nothing in it may link, mention, embed or refer
// to a work item. Code between backticks stays code.
import type { Point } from './points.ts'

export function commentDraft({ findings, toRead }: Point): string {
  const texts = findings.map(
    ({ comment, trigger, consequence }) => comment ?? `${trigger} ${consequence}`,
  )
  // The question about a line that has findings would only repeat them.
  if (texts.length === 0 && toRead !== null) texts.push(toRead.comment ?? toRead.why)
  return texts.map(escapeProse).join('\n\n')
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
      .replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\')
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
