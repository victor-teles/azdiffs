// A full-window preview of an image in a comment, over the page instead of in a new tab.
// A native modal dialog (the page behind is inert, focus stays inside, Esc closes it),
// rendered into `document.body`: images sit inside Markdown paragraphs, where a dialog may
// not be nested, and inside thread cards whose own clicks and keys must not see the preview's.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n/index.ts'
import { trapTab } from './focus-trap.ts'
import { CloseIcon, ExternalIcon } from './ui/icons.tsx'

const CONTROL =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-[7px] text-white/70 transition-colors hover:bg-white/10 hover:text-white'

export function ImagePreview({
  url,
  alt,
  onClose,
}: {
  /** A `blob:` URL of the image's bytes. */
  url: string
  alt: string
  onClose(): void
}) {
  const t = useT()
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const element = dialog.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (element !== null && !element.open) element.showModal()
    // showModal() focuses the first control; the close button is the one to start on.
    close.current?.focus()
    return () => {
      if (element?.open) element.close()
      // The dialog leaves the DOM unmounted, so the browser does not put focus back itself.
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  return createPortal(
    <dialog
      ref={dialog}
      aria-label={alt}
      data-testid="image-preview"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => {
        trapTab(event)
        // Single-key shortcuts of the page behind (j, k, c…) stay quiet while it is open.
        event.stopPropagation()
      }}
      onClick={(event) => {
        event.stopPropagation()
        // Anywhere but the image and the controls closes it.
        if (event.target === event.currentTarget || event.target === stage.current) onClose()
      }}
      className="m-0 hidden h-dvh max-h-none w-dvw max-w-none flex-col overscroll-contain bg-transparent p-0 text-white opacity-100 transition-opacity open:flex duration-150 ease-out backdrop:bg-black/90 starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        <p className="min-w-0 flex-1 truncate text-[13px] text-white/80" title={alt}>
          {alt}
        </p>
        <a
          href={url}
          target="_blank"
          rel="noopener"
          className={CONTROL}
          aria-label={t.common.markdown.openImage(alt)}
          title={t.common.markdown.openImage(alt)}
        >
          <ExternalIcon />
        </a>
        <button
          ref={close}
          type="button"
          onClick={onClose}
          className={CONTROL}
          aria-label={t.common.markdown.closePreview}
          title={t.common.markdown.closePreview}
        >
          <CloseIcon />
        </button>
      </div>
      <div
        ref={stage}
        className="flex min-h-0 flex-1 items-center justify-center px-4 pb-12 sm:px-12"
      >
        <img
          src={url}
          alt={alt}
          className="block max-h-full max-w-full rounded-md object-contain shadow-[0_8px_40px_rgb(0_0_0/0.5)]"
        />
      </div>
    </dialog>,
    document.body,
  )
}
