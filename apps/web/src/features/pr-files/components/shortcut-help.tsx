import { useEffect, useRef } from 'react'
import { SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { useT } from '../../../i18n/index.ts'
import { SHORTCUTS, type Shortcut } from '../keyboard.ts'

/** The `?` dialog. A native modal dialog: focus stays inside, Esc closes it. */
export function ShortcutHelp({
  open,
  onClose,
  shortcuts = SHORTCUTS,
}: {
  open: boolean
  onClose(): void
  shortcuts?: readonly Shortcut[]
}) {
  const t = useT()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="azd-shortcuts-title"
      className="m-auto w-[22rem] rounded-[12px] border border-border bg-surface p-5 text-fg shadow-[var(--azd-shadow)] backdrop:bg-black/50"
    >
      <h2 id="azd-shortcuts-title" className="mb-4 text-[15px] font-semibold text-fg-strong">
        {t.files.shortcuts.title}
      </h2>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-[13px]">
        {shortcuts.map((shortcut) => (
          <div key={shortcut.keys} className="contents">
            <dt>
              <kbd className="inline-flex h-6 items-center rounded-md border border-border bg-raised px-1.5 font-mono text-xs text-fg">
                {shortcut.keys}
              </kbd>
            </dt>
            <dd className="text-muted">{shortcut.description(t)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-muted">{t.files.shortcuts.typingNote}</p>
      <form method="dialog" className="mt-3 text-right">
        <button type="submit" className={SECONDARY_BUTTON}>
          {t.files.shortcuts.close}
        </button>
      </form>
    </dialog>
  )
}
