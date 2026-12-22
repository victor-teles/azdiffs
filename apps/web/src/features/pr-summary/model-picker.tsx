// Which model the AI tool uses for the next run, for tools that let azdiffs choose. The
// first entry is the tool's own default. What was already made says which model made it.
import { GHOST_BUTTON } from '../../components/ui/controls.tsx'
import { ChevronDownIcon } from '../../components/ui/icons.tsx'
import { MenuButton } from '../../components/ui/menu.tsx'
import { useT } from '../../i18n/index.ts'
import type { SummaryController } from './use-summary.ts'

export function ModelPicker({ summary }: { summary: SummaryController }) {
  const words = useT().summary.model
  const { tool, model, chooseModel, run } = summary
  if (tool.models.length === 0) return null
  const shown = model?.name ?? words.default
  return (
    <MenuButton
      label={words.label}
      align="start"
      entries={[{ id: null, name: words.default }, ...tool.models].map(({ id, name }) => ({
        kind: 'radio' as const,
        label: name,
        checked: id === (model?.id ?? null),
        onSelect: () => chooseModel(id),
      }))}
      trigger={(props) => (
        <button
          type="button"
          {...props}
          className={GHOST_BUTTON}
          disabled={run.kind === 'running'}
          aria-label={words.choose(shown)}
          data-testid="model-picker"
        >
          {shown}
          <ChevronDownIcon className="size-3.5" />
        </button>
      )}
    />
  )
}
