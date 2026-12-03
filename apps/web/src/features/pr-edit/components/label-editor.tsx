// "Add a label" (Plan 020): one free-text field. Labels have no suggestions (Azure DevOps
// documents no list of a project's labels). One already on the pull request, compared
// without case, is not sent again.
import { useState } from 'react'
import { IconButton, INPUT, SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { PlusIcon } from '../../../components/ui/icons.tsx'
import { Popover } from '../../../components/ui/menu.tsx'
import { useT } from '../../../i18n/index.ts'
import type { LabelEdits } from '../use-rail-edits.ts'

export function LabelAdder({ edits }: { edits: LabelEdits }) {
  const words = useT().overview.labels
  return (
    <Popover
      label={words.add}
      testId="label-adder"
      trigger={(props) => (
        <IconButton {...props} label={words.add} size="sm" data-testid="add-label">
          <PlusIcon className="size-4" />
        </IconButton>
      )}
    >
      {(close) => <LabelForm edits={edits} onAdded={close} />}
    </Popover>
  )
}

function LabelForm({ edits, onAdded }: { edits: LabelEdits; onAdded(): void }) {
  const words = useT().overview.labels
  const [name, setName] = useState('')
  const [duplicate, setDuplicate] = useState(false)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const outcome = edits.add(name)
        if (outcome === 'duplicate') setDuplicate(true)
        else if (outcome === 'sent') onAdded()
      }}
      className="space-y-2"
    >
      <div className="flex gap-2">
        <input
          aria-label={words.nameLabel}
          aria-invalid={duplicate}
          value={name}
          maxLength={200}
          onChange={(event) => {
            setName(event.currentTarget.value)
            setDuplicate(false)
          }}
          className={INPUT}
          data-testid="label-name"
        />
        <button
          type="submit"
          disabled={name.trim().length === 0}
          className={SECONDARY_BUTTON}
          data-testid="label-add"
        >
          {words.addButton}
        </button>
      </div>
      {duplicate && (
        <p role="alert" className="text-xs text-muted" data-testid="label-duplicate">
          {words.alreadyAdded}
        </p>
      )}
    </form>
  )
}
