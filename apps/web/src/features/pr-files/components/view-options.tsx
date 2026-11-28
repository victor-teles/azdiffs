// The review top bar's "View options" popover: layout, long lines, which comments show,
// and which changes are compared (all, or since an earlier update).
import type { Iteration } from '@azdiffs/azure-devops'
import type { ReactNode } from 'react'
import { IconButton, Segmented } from '../../../components/ui/controls.tsx'
import { KeyboardIcon, SlidersIcon } from '../../../components/ui/icons.tsx'
import { Popover } from '../../../components/ui/menu.tsx'
import { absoluteTime } from '../../../lib/relative-time.ts'
import type { CommentFilter } from '../diff-items.ts'
import type { DiffStyle, Overflow } from '../view-state.ts'

export interface ViewOptionsProps {
  /** A single commit: no comparison picker and no comment filter. */
  readOnly?: boolean
  diffStyle: DiffStyle
  onDiffStyleChange(style: DiffStyle): void
  overflow: Overflow
  onOverflowChange(overflow: Overflow): void
  iterations: readonly Iteration[]
  since: number | null
  onSinceChange(since: number | null): void
  commentFilter: CommentFilter
  onCommentFilterChange(filter: CommentFilter): void
  onShowHelp(): void
}

export function ViewOptions(props: ViewOptionsProps) {
  const latest = props.iterations.at(-1)
  const earlier = props.iterations.filter(
    (iteration) => latest !== undefined && iteration.id < latest.id,
  )
  return (
    <Popover
      label="View options"
      testId="view-options"
      trigger={(trigger) => (
        <IconButton
          {...trigger}
          ref={trigger.ref}
          label="View options"
          framed={true}
          data-testid="view-options-button"
        >
          <SlidersIcon />
        </IconButton>
      )}
    >
      <div className="space-y-3.5">
        {!props.readOnly && (
          <Row label="Changes">
            <select
              aria-label="Changes"
              value={props.since ?? ''}
              onChange={(event) => {
                const value = event.currentTarget.value
                props.onSinceChange(value === '' ? null : Number(value))
              }}
              className="h-7 w-full min-w-0 rounded-md border border-border bg-raised px-1.5 text-xs text-fg hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none"
              data-testid="since-select"
            >
              <option value="">All changes</option>
              {[...earlier].reverse().map((iteration) => (
                <option key={iteration.id} value={iteration.id}>
                  {sinceLabel(iteration)}
                </option>
              ))}
            </select>
          </Row>
        )}
        <Row label="Layout">
          <Segmented<DiffStyle>
            label="Layout"
            value={props.diffStyle}
            onChange={props.onDiffStyleChange}
            stretch={true}
            choices={[
              { value: 'split', label: 'Split' },
              { value: 'unified', label: 'Unified' },
            ]}
          />
        </Row>
        <Row label="Long lines">
          <Segmented<Overflow>
            label="Long lines"
            value={props.overflow}
            onChange={props.onOverflowChange}
            stretch={true}
            choices={[
              { value: 'scroll', label: 'Scroll' },
              { value: 'wrap', label: 'Wrap' },
            ]}
          />
        </Row>
        {!props.readOnly && (
          <Row label="Comments">
            <Segmented<CommentFilter>
              label="Comments"
              value={props.commentFilter}
              onChange={props.onCommentFilterChange}
              stretch={true}
              choices={[
                { value: 'all', label: 'All' },
                { value: 'active', label: 'Active' },
                { value: 'hidden', label: 'Hidden' },
              ]}
            />
          </Row>
        )}
        <div className="border-t border-border pt-2.5">
          <button
            type="button"
            onClick={props.onShowHelp}
            className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-xs text-muted hover:bg-hover hover:text-fg"
          >
            <KeyboardIcon className="size-3.5" />
            Keyboard shortcuts
            <kbd className="ml-auto rounded border border-border px-1 font-mono text-[11px]">?</kbd>
          </button>
        </div>
      </div>
    </Popover>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
      <span aria-hidden="true" className="text-xs text-muted">
        {label}
      </span>
      {children}
    </div>
  )
}

function sinceLabel(iteration: Iteration): string {
  const date = absoluteTime(iteration.createdDate)
  const who = iteration.author?.displayName
  return [`Since update ${iteration.id}`, date, who]
    .filter((part) => part !== undefined && part.length > 0)
    .join(' · ')
}
