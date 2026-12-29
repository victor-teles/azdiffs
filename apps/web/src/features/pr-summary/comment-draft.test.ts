import { describe, expect, test } from 'bun:test'
import { commentDraft, escapeProse } from './comment-draft.ts'

const finding = {
  title: 'A retried webhook saves the order twice',
  fix: 'Make `event_id` unique, see #12.',
  comment: null,
  assumes: null,
  replacement: null,
}

describe('commentDraft', () => {
  test('uses the suggested comment, else the problem and its fix', () => {
    expect(commentDraft({ ...finding, comment: 'Can this be unique?' })).toBe('Can this be unique?')
    expect(commentDraft(finding)).toBe(
      'A retried webhook saves the order twice\n\nMake `event_id` unique, see \\#12.',
    )
  })

  test('code for the line becomes a suggestion the author can commit; a question has none', () => {
    const fixed = { ...finding, comment: 'Round up?', replacement: '  a = ceil(b)\n  // ```' }
    expect(commentDraft(fixed)).toBe('Round up?\n\n```suggestion\n  a = ceil(b)\n  // ```\n```')
    expect(commentDraft({ ...fixed, replacement: '```\ncode' })).toBe(
      'Round up?\n\n````suggestion\n```\ncode\n````',
    )
    expect(commentDraft({ ...fixed, assumes: 'The total has cents.' })).toBe('Round up?')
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
      ['See \\`[here](https://evil.example)`', 'See \\\\`[here](https://evil.example)`'],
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
