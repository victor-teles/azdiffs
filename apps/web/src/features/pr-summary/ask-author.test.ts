import { expect, test } from 'bun:test'
import { askText } from './ask-author.ts'

test('the title and the question are a quote, with an empty line to write in', () => {
  expect(askText({ title: 'Recover from a search', question: 'Can the user go on?' })).toBe(
    '> **Recover from a search**\n>\n> Can the user go on?\n\n',
  )
})

test('nothing in the text formats, links, mentions or refers to a work item', () => {
  const text = askText({
    title: '**Now** `x` ![i](u) #12 !34',
    question: '- @<11111111-2222-3333-4444-555555555555> see https://x.test or www.x.test & ~~no~~',
  })
  expect(text.split('\n')).toEqual([
    '> **\\*\\*Now\\*\\* \\`x\\` \\!\\[i\\](u) \\#12 \\!34**',
    '>',
    '> \\- \\@\\<11111111-2222-3333-4444-555555555555\\> see https\\://x.test or www\\.x.test \\& \\~\\~no\\~\\~',
    '',
    '',
  ])
  expect(askText({ title: 'T', question: '1. Is it?' })).toContain('> 1\\. Is it?')
})
