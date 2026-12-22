import { describe, expect, test } from 'bun:test'
import { commentDraft, escapeProse } from './comment-draft.ts'
import type { GuideFinding, LineToRead } from './guide.ts'

const line = { path: 'src/a.ts', side: 'additions', line: 3, quote: 'x' } as const
const finding = (comment: string | null) =>
  ({
    ...line,
    trigger: 'A webhook arrives twice.',
    consequence: 'Two rows are saved.',
    comment,
  }) as GuideFinding
const toRead = (comment: string | null) =>
  ({ ...line, topic: 'access', why: 'Decides who may export.', comment }) as LineToRead

describe('commentDraft', () => {
  test('uses the suggested comments, and the fields when there is none', () => {
    const point = { id: 'x', line, toRead: null }
    expect(commentDraft({ ...point, findings: [finding('Can this be unique?')] })).toBe(
      'Can this be unique?',
    )
    expect(commentDraft({ ...point, findings: [finding('First.'), finding(null)] })).toBe(
      'First.\n\nA webhook arrives twice. Two rows are saved.',
    )
  })

  test('a line to read brings its question only when the line has no finding', () => {
    const point = { id: 'x', line, toRead: toRead('Who may call this?') }
    expect(commentDraft({ ...point, findings: [] })).toBe('Who may call this?')
    expect(commentDraft({ ...point, findings: [], toRead: toRead(null) })).toBe(
      'Decides who may export.',
    )
    expect(commentDraft({ ...point, findings: [finding('Fix it.')] })).toBe('Fix it.')
  })
})

describe('escapeProse', () => {
  test('ordinary prose and code stay as they are', () => {
    for (const text of [
      'The check in `verify_signature(<T>)` runs after `save()`, so a retry is saved twice.',
      'Can snake_case_name be null? 50% of calls (about 3) say so: yes!',
      'É possível reativar a verificação? Não achei o teste.',
    ]) {
      expect(escapeProse(text)).toBe(text)
    }
  })

  test('nothing links, mentions, embeds, formats or refers to a work item', () => {
    for (const [text, escaped] of [
      ['Fixes #123 and !45', 'Fixes \\#123 and \\!45'],
      ['See [here](https://evil.example)', 'See \\[here\\](https\\://evil.example)'],
      ['![x](//evil.example/p.png)', '!\\[x\\](//evil.example/p.png)'],
      ['Ask @<9f0c> or a@b.example', 'Ask @\\<9f0c\\> or a\\@b.example'],
      ['<img src=x> www.evil.example', '\\<img src=x\\> www\\.evil.example'],
      ['**bold** _it_ ~~no~~ $x$ a|b', '\\*\\*bold\\*\\* \\_it\\_ \\~~no\\~~ \\$x\\$ a\\|b'],
      ['an open ` tick and \\*', 'an open \\` tick and \\\\\\*'],
      ['&lt;script&gt;', '\\&lt;script\\&gt;'],
      ['# Title', '\\# Title'],
      ['1. One', '1\\. One'],
      ['> quote', '\\> quote'],
      ['- item', '\\- item'],
    ] as const) {
      expect(escapeProse(text)).toBe(escaped)
    }
  })
})
