// A native modal dialog shown while mounted: focus stays inside (the page behind is
// inert), Esc closes it unless an action is in flight, and the caller puts focus back.
import { type ReactNode, useEffect, useRef } from 'react'
import { trapTab } from '../../../components/focus-trap.ts'

export function Modal({
  titleId,
  busy,
  onClose,
  testId,
  children,
}: {
  titleId: string
  /** While true, Esc does not close the dialog. */
  busy: boolean
  onClose(): void
  testId: string
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element !== null && !element.open) element.showModal()
    return () => {
      if (element?.open) element.close()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onKeyDown={trapTab}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-[12px] border border-border bg-surface p-5 text-[14px] text-fg shadow-[var(--azd-shadow)] backdrop:bg-black/50 backdrop:backdrop-blur-[2px]"
      data-testid={testId}
    >
      {children}
    </dialog>
  )
}

export {
  DANGER_BUTTON,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
} from '../../../components/ui/controls.tsx'
