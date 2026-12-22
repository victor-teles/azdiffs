// The review point in View options: which update is saved, the comparison since it, and
// saving the version on screen. The button names that version, and nothing else here or
// elsewhere moves the point.
import { useId, useRef } from 'react'
import { GHOST_BUTTON, SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { useT } from '../../../i18n/index.ts'
import type { ReviewPointHandle } from '../use-review-point.ts'

export function ReviewPointOptions({
  point,
  shown,
  files,
  onCompare,
  onSave,
}: {
  point: ReviewPointHandle
  /** The update on the right side of the diff; null until that comparison is loaded. */
  shown: number | null
  files: { total: number; viewed: number }
  onCompare(update: number): void
  onSave(): void
}) {
  const words = useT().reviewPoint
  const { state, tabOnly } = point
  const explanationId = useId()
  const actions = useRef<HTMLDivElement>(null)
  // The pressed button goes away: the focus stays among the point's own.
  const andKeepFocus = (action: () => void) => () => {
    action()
    requestAnimationFrame(() =>
      actions.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus(),
    )
  }
  const saved = state.kind === 'unknown' || state.kind === 'none' ? null : state.update
  const unviewed = files.total - files.viewed
  const canSave = shown !== null && point.save !== null
  return (
    <section
      aria-label={words.label}
      className="space-y-2 rounded-[7px] border border-border px-2.5 py-2 text-xs"
      data-testid="review-point"
      data-state={state.kind}
    >
      <p role="status" className="text-muted">
        {words.label}:{' '}
        <span className="text-fg">
          {saved === null
            ? words.none
            : state.kind === 'current'
              ? words.latest(saved)
              : words.update(saved)}
        </span>
        {tabOnly && <span className="mt-0.5 block text-warning">{words.tabOnly}</span>}
      </p>
      {state.kind === 'broken' && <p className="text-warning">{words.broken(state.update)}</p>}
      <div ref={actions} className="space-y-2">
        {state.kind === 'behind' && (
          <button
            type="button"
            onClick={() => onCompare(state.update)}
            className={SMALL_BUTTON}
            data-testid="since-review-point"
          >
            {words.since(state.update)}
          </button>
        )}
        {!(state.kind === 'current' && state.update === shown) && (
          <>
            <p id={explanationId} className="text-muted">
              {shown === null || point.save === null ? (
                words.unavailable
              ) : (
                <>
                  {words.explain(shown)}
                  {unviewed > 0 && ` ${words.unviewed(unviewed, files.total)}`}
                </>
              )}
            </p>
            <button
              type="button"
              disabled={!canSave}
              aria-describedby={explanationId}
              onClick={andKeepFocus(onSave)}
              className={SMALL_BUTTON}
              data-testid="save-review-point"
            >
              {words.save}
            </button>
          </>
        )}
        {saved !== null && (
          <button
            type="button"
            aria-label={words.clearPoint}
            onClick={andKeepFocus(point.clear)}
            className={GHOST_BUTTON}
            data-testid="clear-review-point"
          >
            {words.clear}
          </button>
        )}
      </div>
    </section>
  )
}
