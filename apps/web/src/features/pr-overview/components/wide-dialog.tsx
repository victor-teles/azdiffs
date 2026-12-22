// A native modal dialog for something to look at: wider than the merge dialogs, as tall as
// the window allows, with its title and a close button. Focus stays inside, Esc closes it,
// and closing puts the focus back on what opened it.
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { trapTab } from '../../../components/focus-trap.ts'
import { IconButton } from '../../../components/ui/controls.tsx'
import { CloseIcon } from '../../../components/ui/icons.tsx'

export function WideDialog({
  title,
  note,
  closeLabel,
  width,
  onClose,
  testId,
  children,
}: {
  title: string
  /** Next to the title: where the content comes from. */
  note?: string
  closeLabel: string
  /** A CSS length; narrow windows keep a margin. */
  width: string
  onClose(): void
  testId: string
  children: ReactNode
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (element !== null && !element.open) element.showModal()
    return () => {
      if (element?.open) element.close()
      // The dialog leaves the DOM unmounted, so the browser does not put focus back itself.
      if (opener?.isConnected) opener.focus()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        trapTab(event)
        // Single-key shortcuts of the page behind stay quiet while it is open.
        event.stopPropagation()
      }}
      onCancel={(event) => {
        // Also hears an image preview opened from inside: that one closes itself.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
      style={{ width: `min(${width}, calc(100vw - 2rem))` }}
      className="m-auto hidden max-h-[calc(100dvh-2rem)] flex-col rounded-[12px] border border-border bg-surface p-0 text-[13px] text-fg shadow-[var(--azd-shadow)] backdrop:bg-black/50 backdrop:backdrop-blur-[2px] open:flex"
      data-testid={testId}
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border py-2.5 pr-3 pl-5">
        <h2 id={titleId} className="text-[15px] font-semibold text-fg-strong">
          {title}
        </h2>
        {note !== undefined && <p className="min-w-0 truncate text-xs text-muted">{note}</p>}
        <div className="ml-auto">
          <IconButton label={closeLabel} size="sm" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
      </header>
      {children}
    </dialog>
  )
}
