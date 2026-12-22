// The question "Ask the author" puts in the discussion's draft (pure): the behavior's title
// and question as a quote, and an empty line to write in. The words come from an AI tool
// that read untrusted text, so nothing in them may format, link, mention or refer to a work
// item once the reviewer sends it.
import type { GuideGroup } from './guide.ts'

export function askText({ title, question }: Pick<GuideGroup, 'title' | 'question'>): string {
  return `> **${plain(title)}**\n>\n> ${plain(question)}\n\n`
}

/** The text with every sign that Markdown or Azure DevOps would act on escaped. */
function plain(text: string): string {
  return text
    .replace(/[\\`*_[\]<>#@!|~&$]/g, (sign) => `\\${sign}`)
    .replace(/:\/\//g, '\\://')
    .replace(/\b(www)\./gi, '$1\\.')
    .replace(/^([-+=])/, '\\$1')
    .replace(/^(\d+)([.)])/, '$1\\$2')
}
