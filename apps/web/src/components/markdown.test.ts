import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { type CodeBlockInfo, Markdown } from './markdown.tsx'

// Hand-written fixtures only.
const render = (source: string): string => renderToStaticMarkup(createElement(Markdown, { source }))

describe('Markdown', () => {
  test('HTML comments are hidden, including multi-line ones and one on the first line', () => {
    const html = render(
      [
        '<!-- Pull request template: describe the change -->',
        '<!--',
        'Checklist for the author,',
        'over several lines.',
        '-->',
        '## Summary',
        '',
        'Adds retry. <!-- inline note --> Done.',
      ].join('\n'),
    )
    expect(html).not.toContain('template')
    expect(html).not.toContain('Checklist')
    expect(html).not.toContain('inline note')
    expect(html).not.toContain('&lt;!--')
    expect(html).toContain('<h2>Summary</h2>')
    expect(html).toContain('Adds retry.')
    expect(html).toContain('Done.')
  })

  test('other raw HTML still shows as text, and comments in code stay', () => {
    const html = render(
      '<script>alert(1)</script>\n\n`<!-- kept -->`\n\n<b>bold?</b> <!-- gone -->',
    )
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;!-- kept --&gt;')
    expect(html).toContain('&lt;b&gt;')
    expect(html).not.toContain('gone')
  })

  test('a caller renders chosen code blocks itself, numbered per language; others stay', () => {
    const seen: CodeBlockInfo[] = []
    const html = renderToStaticMarkup(
      createElement(Markdown, {
        source: 'a\n\n```suggestion\n  x = 1\n```\n\n```ts\nconst b = 2\n```\n\n```suggestion\n```',
        codeBlock: (block: CodeBlockInfo) => {
          seen.push(block)
          return block.language === 'suggestion'
            ? createElement('aside', null, `#${block.index}`)
            : null
        },
      }),
    )
    expect(seen).toEqual([
      { language: 'suggestion', text: '  x = 1\n', index: 0 },
      { language: 'ts', text: 'const b = 2\n', index: 0 },
      { language: 'suggestion', text: '', index: 1 },
    ])
    expect(html).toContain('<aside>#0</aside>')
    expect(html).toContain('<aside>#1</aside>')
    expect(html).toContain('const b = 2')
    expect(html).not.toContain('data-azd')
  })
})
