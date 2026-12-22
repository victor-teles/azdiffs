// Renders Markdown from Azure DevOps (comments, descriptions) as React elements. Raw
// HTML in the source is never parsed or injected: it shows as the literal text it is,
// so a comment cannot add markup or scripts. Plans 006 and 007 reuse this component.
// A caller may render fenced code blocks of its own (Plan 009: ```suggestion blocks) through
// `codeBlock`; this file knows nothing about what they mean.
// Images are links, unless a `MarkdownImagesProvider` says where an image's bytes come from
// (Plan 017: the pull request's own attachments); those show inline from a `blob:` URL, and
// pressing one previews it over the page. `documentImages` lists the images of a document
// (Plan 021: comparing the description's screenshots).
import { queryOptions, useQuery } from '@tanstack/react-query'
import {
  createContext,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import ReactMarkdown, { type Components, defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useT } from '../i18n/index.ts'
import { ImagePreview } from './image-preview.tsx'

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

/** Where inline images come from. Without one, every image is a link. */
export interface MarkdownImageSource {
  /** The URL to load `src` from, or null to keep it a link. */
  resolve(src: string): string | null
  /**
   * The image as a typed Blob, or null when the bytes are not an image that may be shown.
   * Not cancelled when the image unmounts: a thread card remounts when its optimistic copy
   * is replaced, and the read in flight then serves the new one.
   */
  load(url: string): Promise<Blob | null>
}

const ImageSourceContext = createContext<MarkdownImageSource | null>(null)

export function MarkdownImagesProvider({
  source,
  children,
}: {
  source: MarkdownImageSource
  children: ReactNode
}) {
  return <ImageSourceContext.Provider value={source}>{children}</ImageSourceContext.Provider>
}

/** Where the images around here come from; null when every image is a link. */
export function useMarkdownImageSource(): MarkdownImageSource | null {
  return useContext(ImageSourceContext)
}

/** One read per image, shared by every place that shows it. */
export function markdownImageQuery(source: MarkdownImageSource, url: string) {
  return queryOptions({
    queryKey: ['markdown-image', url],
    queryFn: () => source.load(url),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 10 * 60_000,
    // The transport already retries throttling and network failures.
    retry: false,
  })
}

const objectUrls = new WeakMap<Blob, { url: string; users: number }>()

/**
 * A `blob:` URL for the image while it is shown here; null without an image. Every place
 * that shows the same image shares one URL, and the last one to go ends it: an image that
 * moves between two places keeps showing, and is not read from an address that just ended.
 */
export function useObjectUrl(blob: Blob | null): string | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  useEffect(() => {
    if (blob === null) {
      setObjectUrl(null)
      return
    }
    const shared = objectUrls.get(blob) ?? { url: URL.createObjectURL(blob), users: 0 }
    shared.users++
    objectUrls.set(blob, shared)
    setObjectUrl(shared.url)
    return () => {
      shared.users--
      if (shared.users > 0) return
      objectUrls.delete(blob)
      URL.revokeObjectURL(shared.url)
    }
  }, [blob])
  return objectUrl
}

const LINK = 'text-accent underline-offset-2 hover:underline'

/** An image as a link to it, named by its alt text (or inline, see `InlineImage`). */
function MarkdownImage({ src, alt }: { src: unknown; alt: string | undefined }) {
  const t = useT()
  const source = useContext(ImageSourceContext)
  const named = alt !== undefined && alt.length > 0
  const label = named ? t.common.markdown.namedImage(alt) : t.common.markdown.image
  if (typeof src !== 'string' || src.length === 0) return <span>{label}</span>
  const url = source === null ? null : source.resolve(src)
  if (source !== null && url !== null) {
    return (
      <InlineImage
        source={source}
        url={url}
        src={src}
        alt={named ? alt : t.common.markdown.image}
        label={label}
      />
    )
  }
  return (
    <a href={src} target="_blank" rel="noreferrer noopener" className={LINK}>
      {label}
    </a>
  )
}

/**
 * A fixed-height frame (the same before, during and after loading, so a thread card in the
 * virtualized diff never changes height when the image arrives). Pressing the image previews
 * it over the page (Cmd/Ctrl press still opens a tab); until it loads, or when it cannot, the
 * frame holds the usual link.
 */
function InlineImage({
  source,
  url,
  src,
  alt,
  label,
}: {
  source: MarkdownImageSource
  url: string
  src: string
  alt: string
  label: string
}) {
  const query = useQuery(markdownImageQuery(source, url))
  const objectUrl = useObjectUrl(query.data ?? null)
  return (
    <span
      className="my-1.5 flex h-40 w-fit min-w-40 max-w-full items-center justify-center overflow-hidden rounded-md border border-border bg-raised"
      data-testid="markdown-image"
      data-state={objectUrl !== null ? 'loaded' : query.isPending ? 'loading' : 'link'}
    >
      {objectUrl !== null ? (
        <ZoomableImage url={objectUrl} alt={alt} />
      ) : (
        <a
          href={src}
          target="_blank"
          rel="noreferrer noopener"
          className={`px-3 text-xs ${query.isPending ? 'text-muted' : LINK}`}
        >
          {label}
        </a>
      )}
    </span>
  )
}

/** An image that fits its frame and previews over the page when pressed. */
export function ZoomableImage({ url, alt }: { url: string; alt: string }) {
  const words = useT().common.markdown
  const [previewing, setPreviewing] = useState(false)
  return (
    <>
      <a
        href={url}
        target="_blank"
        rel="noopener"
        title={words.previewImage(alt)}
        aria-label={words.previewImage(alt)}
        aria-haspopup="dialog"
        onClick={(event) => {
          // A plain press previews in place; Cmd/Ctrl/Shift or middle press still opens a tab.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          setPreviewing(true)
        }}
        className="flex h-full max-w-full cursor-zoom-in items-center"
      >
        <img
          src={url}
          alt={alt}
          className="block h-auto max-h-full w-auto max-w-full object-contain"
        />
      </a>
      {previewing ? (
        <ImagePreview url={url} alt={alt} onClose={() => setPreviewing(false)} />
      ) : null}
    </>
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

/** An image of a document, as written. */
export interface DocumentImage {
  src: string
  /** The author's alt text, or '' without one. */
  alt: string
}

/**
 * The images `Markdown` would show for this source, in document order: the same parse
 * decides, so an image in a code example or in raw HTML is none here either.
 */
export function documentImages(source: string): DocumentImage[] {
  const images: DocumentImage[] = []
  const visit = (node: HastNode): void => {
    const { src, alt } = node.properties ?? {}
    if (node.tagName === 'img' && typeof src === 'string' && urlTransform(src) !== '') {
      images.push({ src: urlTransform(src), alt: typeof alt === 'string' ? alt.trim() : '' })
    }
    for (const child of node.children ?? []) visit(child)
  }
  ReactMarkdown({
    children: source,
    remarkPlugins: REMARK_PLUGINS,
    rehypePlugins: [() => visit],
  })
  return images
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
