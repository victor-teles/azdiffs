// "Compare screenshots" under the description: two of its images side by side. They are
// what the author uploaded; nothing here knows which version they show. The bytes are the
// ones the description already loaded, through the same checks.
import { useQueries } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import {
  type DocumentImage,
  type MarkdownImageSource,
  markdownImageQuery,
  useMarkdownImageSource,
  useObjectUrl,
  ZoomableImage,
} from '../../../components/markdown.tsx'
import { SECONDARY_BUTTON, SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { useT } from '../../../i18n/index.ts'
import {
  availablePair,
  distinctScreenshots,
  type Pair,
  type Screenshot,
  withSide,
} from '../screenshots.ts'
import { WideDialog } from './wide-dialog.tsx'

export function CompareScreenshots({
  images,
  onDiscuss,
}: {
  /** The description's images, as its Markdown was parsed. */
  images: readonly DocumentImage[]
  onDiscuss(): void
}) {
  const source = useMarkdownImageSource()
  const screenshots =
    source === null ? [] : distinctScreenshots(images, (src) => source.resolve(src))
  // One image has nothing to be compared with.
  if (source === null || screenshots.length < 2) return null
  return <CompareButton source={source} screenshots={screenshots} onDiscuss={onDiscuss} />
}

/** An image and its bytes; null when they could not be loaded. */
interface Loaded extends Screenshot {
  blob: Blob | null
}

function CompareButton({
  source,
  screenshots,
  onDiscuss,
}: {
  source: MarkdownImageSource
  screenshots: readonly Screenshot[]
  onDiscuss(): void
}) {
  const words = useT().overview.screenshots
  const [open, setOpen] = useState(false)
  const reads = useQueries({
    queries: screenshots.map(({ url }) => markdownImageQuery(source, url)),
  })
  // Bytes that are not an image are no screenshot at all; a failed read may be one.
  const settled = screenshots.flatMap((screenshot, index): Loaded[] => {
    const read = reads[index]
    if (read?.isError) return [{ ...screenshot, blob: null }]
    return read?.data ? [{ ...screenshot, blob: read.data }] : []
  })
  const comparable = settled.filter((image) => image.blob !== null).length >= 2
  // The description changed under the open dialog.
  useEffect(() => {
    if (!comparable) setOpen(false)
  }, [comparable])
  if (!comparable) return null
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={SMALL_BUTTON}
        data-testid="compare-screenshots"
      >
        {words.open}
      </button>
      {open && (
        <CompareDialog
          images={settled}
          onClose={() => setOpen(false)}
          onDiscuss={() => {
            setOpen(false)
            onDiscuss()
          }}
        />
      )}
    </>
  )
}

function CompareDialog({
  images,
  onClose,
  onDiscuss,
}: {
  images: readonly Loaded[]
  onClose(): void
  onDiscuss(): void
}) {
  const words = useT().overview.screenshots
  const [chosen, setChosen] = useState<Pair | null>(null)
  // Loaded images first: a failed one is shown only when it is chosen.
  const order = [...images].sort((a, b) => Number(a.blob === null) - Number(b.blob === null))
  const pair = availablePair(
    chosen,
    order.map((image) => image.url),
  )
  if (pair === null) return null
  return (
    <WideDialog
      title={words.open}
      note={words.source}
      closeLabel={words.close}
      width="80rem"
      onClose={onClose}
      testId="compare-dialog"
    >
      <div className="azd-scrollbar grid min-h-0 flex-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
        {([0, 1] as const).map((side) => (
          <Side
            // The frame follows its side, so swapping moves the images only.
            key={side}
            side={side}
            images={images}
            image={images.find((image) => image.url === pair[side]) as Loaded}
            onChoose={(url) => setChosen(withSide(pair, side, url))}
          />
        ))}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-5 py-3">
        <p className="min-w-0 flex-1 basis-60 text-xs text-muted">{words.caution}</p>
        <button
          type="button"
          className={SECONDARY_BUTTON}
          onClick={() => setChosen([pair[1], pair[0]])}
          data-testid="swap-screenshots"
        >
          {words.swap}
        </button>
        <button
          type="button"
          className={SECONDARY_BUTTON}
          onClick={onDiscuss}
          data-testid="discuss-screenshots"
        >
          {words.discuss}
        </button>
      </footer>
    </WideDialog>
  )
}

function Side({
  side,
  images,
  image,
  onChoose,
}: {
  side: 0 | 1
  images: readonly Loaded[]
  image: Loaded
  onChoose(url: string): void
}) {
  const words = useT().overview.screenshots
  const selectId = useId()
  const objectUrl = useObjectUrl(image.blob)
  const name = side === 0 ? 'A' : 'B'
  const captionOf = ({ alt, position }: Screenshot) => (alt === '' ? words.unnamed(position) : alt)
  const caption = captionOf(image)
  return (
    <figure className="flex min-w-0 flex-col gap-2" data-testid={`screenshot-${name}`}>
      <figcaption className="flex min-w-0 items-center gap-2">
        <label htmlFor={selectId} className="shrink-0 font-medium text-fg">
          {words.side(name)}
        </label>
        <select
          id={selectId}
          value={image.url}
          onChange={(event) => onChoose(event.currentTarget.value)}
          className="h-7 min-w-0 flex-1 truncate rounded-md border border-border bg-raised px-1.5 text-xs text-fg hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none"
        >
          {images.map((option) => (
            <option key={option.url} value={option.url}>
              {words.option(option.position, captionOf(option))}
            </option>
          ))}
        </select>
      </figcaption>
      <div className="flex h-[min(56dvh,40rem)] items-center justify-center overflow-hidden rounded-[10px] border border-border bg-raised">
        {objectUrl !== null ? (
          <ZoomableImage url={objectUrl} alt={caption} />
        ) : (
          image.blob === null && (
            <p role="status" className="px-4 text-center text-muted">
              {words.failed}{' '}
              <a
                href={image.src}
                target="_blank"
                rel="noreferrer noopener"
                className="text-accent underline-offset-2 hover:underline"
              >
                {words.openOriginal}
              </a>
            </p>
          )
        )}
      </div>
    </figure>
  )
}
