// Decision 6 of Plan 020: the field changed in Azure DevOps while it was being edited.
// Nothing was sent; the reviewer chooses to look at the other text or to send theirs.
import { type ReactNode, useId, useState } from 'react'
import { SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { useT } from '../../../i18n/index.ts'

export function ChangedNotice({
  theirs,
  saveAnyway,
}: {
  theirs: string
  /** The "Save mine anyway" control, when the editor draws it here. */
  saveAnyway?: ReactNode
}) {
  const words = useT().overview.edit
  const [showing, setShowing] = useState(false)
  const id = useId()
  return (
    <div className="space-y-2" data-testid="changed-elsewhere">
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-[13px] text-warning">
          {words.changedElsewhere}
        </p>
        {saveAnyway}
        <button
          type="button"
          className={SMALL_BUTTON}
          aria-expanded={showing}
          aria-controls={id}
          onClick={() => setShowing((value) => !value)}
          data-testid="show-theirs"
        >
          {words.showTheirs}
        </button>
      </div>
      {showing && (
        <figure id={id} className="space-y-1">
          <figcaption className="text-xs text-muted">{words.theirs}</figcaption>
          <pre
            className="azd-scrollbar max-h-60 overflow-auto rounded-[7px] border border-border bg-raised px-2.5 py-2 font-sans text-[13px] whitespace-pre-wrap text-fg"
            data-testid="theirs"
          >
            {theirs}
          </pre>
        </figure>
      )}
    </div>
  )
}
