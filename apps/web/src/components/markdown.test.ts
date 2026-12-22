import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ComponentProps, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  type CodeBlockInfo,
  documentImages,
  Markdown,
  type MarkdownImageSource,
  MarkdownImagesProvider,
} from './markdown.tsx'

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

describe('documentImages', () => {
  test('inline, linked and reference images in document order, with their alt text', () => {
    expect(
      documentImages(
        [
          '![Before](https://example.test/a.png)',
          '[![After](https://example.test/b.png)](https://example.test/page)',
          '- item ![](https://example.test/c.png "A title")',
          '![Reference][shot]',
          '[shot]: https://example.test/a.png',
        ].join('\n\n'),
      ),
    ).toEqual([
      { src: 'https://example.test/a.png', alt: 'Before' },
      { src: 'https://example.test/b.png', alt: 'After' },
      { src: 'https://example.test/c.png', alt: '' },
      { src: 'https://example.test/a.png', alt: 'Reference' },
    ])
  })

  test('examples, raw HTML, comments, plain links and unsafe addresses are no images', () => {
    expect(
      documentImages(
        [
          '```md\n![fenced](https://example.test/a.png)\n```',
          '`![code](https://example.test/a.png)`',
          '<img src="https://example.test/a.png">',
          '<!-- ![hidden](https://example.test/a.png) -->',
          '[a link](https://example.test/a.png)',
          '![script](javascript:alert(1)) ![data](data:image/png;base64,AAAA)',
          '![missing][nowhere]',
        ].join('\n\n'),
      ),
    ).toEqual([])
  })
})

describe('Markdown images', () => {
  const ATTACHMENT =
    'https://dev.azure.com/contoso/p/_apis/git/repositories/r/pullRequests/7/attachments/shot.png'
  const source: MarkdownImageSource = {
    resolve: (src) => (src === ATTACHMENT ? src : null),
    load: async () => null,
  }
  const withImages = (markdown: string) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() } as ComponentProps<typeof QueryClientProvider>,
        createElement(
          MarkdownImagesProvider,
          { source } as ComponentProps<typeof MarkdownImagesProvider>,
          createElement(Markdown, { source: markdown }),
        ),
      ),
    )

  test('without a provider every image is a link', () => {
    const html = render(`![shot.png](${ATTACHMENT})`)
    expect(html).not.toContain('<img')
    expect(html).toContain(`href="${ATTACHMENT}"`)
    expect(html).toContain('Image: shot.png')
  })

  test('with a provider, an image it does not resolve stays a link', () => {
    const html = withImages('![remote](https://example.test/x.png)')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('markdown-image')
    expect(html).toContain('href="https://example.test/x.png"')
  })

  test('an image it resolves starts as a fixed frame holding the link', () => {
    const html = withImages(`![shot.png](${ATTACHMENT})`)
    expect(html).toContain('data-testid="markdown-image"')
    expect(html).toContain('data-state="loading"')
    expect(html).toContain('h-40')
    expect(html).not.toContain('<img')
    expect(html).toContain('Image: shot.png')
  })
})
