// Renders Markdown from Azure DevOps (comments, descriptions) as React elements. Raw
// HTML in the source is never parsed or injected: it shows as the literal text it is,
// so a comment cannot add markup or scripts. Plans 006 and 007 reuse this component.
// A caller may render fenced code blocks of its own (Plan 009: ```suggestion blocks) through
// `codeBlock`; this file knows nothing about what they mean.
import { memo, type ReactNode, useMemo } from 'react'
import ReactMarkdown, { type Components, defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useT } from '../i18n/index.ts'

interface MarkdownNode {
  type: string
  value?: string
  children?: MarkdownNode[]
}

const HTML_COMMENT = /<!--[\s\S]*?-->/g

/** Removes HTML comments (`<!-- … -->`, any number of lines), as Azure DevOps does. */
export function withoutHtmlComments(html: string): string {
  return html.replace(HTML_COMMENT, '')
}

/**
 * Raw HTML in the source is shown as the literal text it is, never as markup. HTML
 * comments are hidden, as Azure DevOps hides them (code spans and blocks keep theirs:
 * they are not `html` nodes).
 */
function remarkHtmlAsText() {
  const visit = (node: MarkdownNode): void => {
    if (node.children !== undefined) {
      node.children = node.children.filter((child) => {
        if (child.type !== 'html') return true
        const value = withoutHtmlComments(child.value ?? '')
        if (value.trim().length === 0) return false
        child.type = 'text'
        child.value = value
        return true
      })
    }
    for (const child of node.children ?? []) visit(child)
  }
  return visit
}

const REMARK_PLUGINS = [remarkGfm, remarkHtmlAsText]

/** A fenced code block, for a caller's own rendering. */
export interface CodeBlockInfo {
  /** The info string's first word (`ts`, `suggestion`), or '' without one. */
  language: string
  /** The block's text as written (its last line break included, when it has content). */
  text: string
  /** 0 for the first block of this language in the document, 1 for the next, … */
  index: number
}

/** Renders a block, or answers null to keep the default rendering. */
export type CodeBlockRenderer = (block: CodeBlockInfo) => ReactNode | null

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const BLOCK_INDEX = 'dataAzdBlockIndex'

function languageOf(code: HastNode): string {
  const className = code.properties?.className
  const classes = Array.isArray(className) ? className : []
  const language = classes.find(
    (name): name is string => typeof name === 'string' && name.startsWith('language-'),
  )
  return language === undefined ? '' : language.slice('language-'.length).toLowerCase()
}

/** Numbers each fenced block per language, in document order (stable across renders). */
function rehypeNumberCodeBlocks() {
  return (tree: HastNode) => {
    const counts = new Map<string, number>()
    const visit = (node: HastNode): void => {
      if (node.type === 'element' && node.tagName === 'pre') {
        const code = node.children?.find((child) => child.tagName === 'code')
        if (code !== undefined) {
          const language = languageOf(code)
          const index = counts.get(language) ?? 0
          counts.set(language, index + 1)
          code.properties = { ...code.properties, [BLOCK_INDEX]: index }
        }
      }
      for (const child of node.children ?? []) visit(child)
    }
    visit(tree)
  }
}

const REHYPE_PLUGINS = [rehypeNumberCodeBlocks]

function textOf(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textOf).join('')
}

/** An image as a link to it, named by its alt text. */
function MarkdownImage({ src, alt }: { src: unknown; alt: string | undefined }) {
  const t = useT()
  const label =
    alt !== undefined && alt.length > 0
      ? t.common.markdown.namedImage(alt)
      : t.common.markdown.image
  return typeof src === 'string' && src.length > 0 ? (
    <a
      href={src}
      target="_blank"
      rel="noreferrer noopener"
      className="text-accent underline-offset-2 hover:underline"
    >
      {label}
    </a>
  ) : (
    <span>{label}</span>
  )
}

function PreBlock({ children }: { children?: ReactNode }) {
  return (
    <pre className="my-1.5 overflow-x-auto rounded border border-border bg-raised p-2 font-mono text-xs">
      {children}
    </pre>
  )
}

const COMPONENTS: Components = {
  a: ({ href, children }) =>
    href === undefined || href.length === 0 ? (
      <span>{children}</span>
    ) : (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className="text-accent underline-offset-2 hover:underline"
      >
        {children}
      </a>
    ),
  // Images on Azure DevOps need an authenticated request (and the page's policy allows
  // no remote images), so every image is shown as a link to it.
  img: ({ src, alt }) => <MarkdownImage src={src} alt={alt} />,
  pre: ({ children }) => <PreBlock>{children}</PreBlock>,
  code: ({ children, className }) => (
    <code
      className={
        className === undefined
          ? 'rounded bg-raised px-1 py-px font-mono text-[0.92em]'
          : `${className} font-mono`
      }
    >
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="my-1.5 overflow-x-auto">
      <table className="border-collapse text-xs [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-0.5 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-0.5">
        {children}
      </table>
    </div>
  ),
}

/** Only http(s) and mailto links survive; anything else (javascript:, data:) is removed. */
function urlTransform(url: string): string {
  const safe = defaultUrlTransform(url)
  return /^(https?:|mailto:|#)/i.test(safe) ? safe : ''
}

function withCodeBlocks(codeBlock: CodeBlockRenderer): Components {
  return {
    ...COMPONENTS,
    pre: ({ node: element, children }) => {
      const node = element as HastNode | undefined
      const code = node?.children?.find((child) => child.tagName === 'code')
      if (code !== undefined) {
        const rendered = codeBlock({
          language: languageOf(code),
          text: textOf(code),
          index: Number(code.properties?.[BLOCK_INDEX] ?? 0),
        })
        if (rendered !== null) return <>{rendered}</>
      }
      return <PreBlock>{children}</PreBlock>
    },
  }
}

export const Markdown = memo(function Markdown({
  source,
  codeBlock,
}: {
  source: string
  codeBlock?: CodeBlockRenderer | undefined
}) {
  const components = useMemo(
    () => (codeBlock === undefined ? COMPONENTS : withCodeBlocks(codeBlock)),
    [codeBlock],
  )
  return (
    <div className="azd-markdown min-w-0 break-words text-[13px] leading-relaxed text-fg">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={components}
        urlTransform={urlTransform}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
})
