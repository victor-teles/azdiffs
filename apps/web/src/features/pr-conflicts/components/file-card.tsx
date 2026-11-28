// The frame every conflicted file shares: a 44px header (name, kind, progress, tools, Mark
// resolved with its reason written out), the body, and a footer with the keys and the next file.
import type { Conflict, ConflictResolution } from '@azdiffs/azure-devops'
import type { ReactNode, RefObject } from 'react'
import { GHOST_BUTTON, PRIMARY_BUTTON } from '../../../components/ui/controls.tsx'
import { ChevronRightIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { type BranchNames, conflictTypeText } from '../wording.ts'
import { Kbd } from './parts.tsx'

/** Mark resolved, as the page runs it: one save at a time. */
export interface SaveControl {
  busy: boolean
  /** The last refusal, in words; the user's choices are kept. */
  problem: string | null
  run(resolution: ConflictResolution): void
}

export function fileName(path: string): { name: string; folder: string } {
  const index = path.lastIndexOf('/')
  return { name: path.slice(index + 1), folder: index > 0 ? path.slice(1, index + 1) : '' }
}

export function FileCard({
  conflict,
  names,
  progress,
  tools,
  save,
  markRef,
  blockedReason,
  onMarkResolved,
  showMark = true,
  footer,
  children,
}: {
  conflict: Conflict
  names: BranchNames
  progress?: string
  tools?: ReactNode
  save: SaveControl
  markRef?: RefObject<HTMLButtonElement | null>
  /** Why Mark resolved is not available yet ("1 conflict left"), or null. */
  blockedReason: string | null
  onMarkResolved(): void
  /** False for files resolved already or resolved elsewhere. */
  showMark?: boolean
  footer: FooterProps
  children: ReactNode
}) {
  const t = useT()
  const { name, folder } = fileName(conflict.path)
  return (
    <article
      aria-label={conflict.path}
      className="overflow-hidden rounded-[10px] bg-surface shadow-[0_0_0_1px_var(--azd-border)]"
      data-testid="conflict-file"
      data-path={conflict.path}
    >
      <header className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border bg-header py-1.5 pr-2.5 pl-3.5">
        <h2 className="flex min-w-0 items-baseline gap-1.5 text-[13px]" title={conflict.path}>
          {folder.length > 0 && <span className="truncate text-muted">{folder}</span>}
          <span className="font-semibold text-fg-strong">{name}</span>
        </h2>
        <span className="rounded-full border border-border bg-raised px-2 py-px text-xs text-warning">
          {conflictTypeText(conflict, names)}
        </span>
        {progress !== undefined && (
          <span className="text-xs text-muted tabular-nums" data-testid="conflict-file-progress">
            {progress}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {tools}
          {showMark && blockedReason !== null && (
            <span className="px-1.5 text-xs text-muted" data-testid="mark-resolved-reason">
              {blockedReason}
            </span>
          )}
          {showMark && (
            <button
              ref={markRef}
              type="button"
              onClick={onMarkResolved}
              disabled={blockedReason !== null || save.busy}
              aria-describedby={blockedReason === null ? undefined : 'azd-mark-reason'}
              className={`${PRIMARY_BUTTON} h-7 px-2.5`}
              data-testid="mark-resolved"
            >
              {save.busy ? t.conflicts.file.saving : t.conflicts.file.mark}
              {!save.busy && (
                <span
                  aria-hidden="true"
                  className="rounded border border-[color-mix(in_srgb,var(--azd-primary-fg)_30%,transparent)] px-1 font-mono text-[10px] leading-4 font-normal opacity-70"
                >
                  ⌘↵
                </span>
              )}
            </button>
          )}
          {showMark && blockedReason !== null && (
            <span id="azd-mark-reason" className="sr-only">
              {blockedReason}
            </span>
          )}
        </div>
      </header>
      {save.problem !== null && (
        <p
          role="alert"
          className="border-b border-border px-3.5 py-2 text-[13px] text-danger"
          data-testid="save-problem"
        >
          {save.problem}
        </p>
      )}
      {children}
      <FileFooter {...footer} />
    </article>
  )
}

export interface FooterProps {
  next: { path: string; onSelect(): void } | null
  /** Shows the key legend for regions (content conflicts only). */
  regionKeys: boolean
}

export function FileFooter({ next, regionKeys }: FooterProps) {
  const t = useT()
  const keys = t.conflicts.file.keys
  return (
    <footer className="flex flex-wrap items-center gap-x-3.5 gap-y-1 bg-header px-3.5 py-2 text-xs text-muted">
      <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
        {regionKeys && (
          <>
            <span>
              <Kbd>n</Kbd> <Kbd>p</Kbd> {keys.regions}
            </span>
            <span>
              <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd> {keys.sides}
            </span>
            <span>
              <Kbd>space</Kbd> {keys.line}
            </span>
          </>
        )}
        <span>
          <Kbd>j</Kbd> <Kbd>k</Kbd> {keys.files}
        </span>
        <span>
          <Kbd>?</Kbd> {keys.all}
        </span>
      </span>
      {next !== null && (
        <button
          type="button"
          onClick={next.onSelect}
          className={`${GHOST_BUTTON} ml-auto h-6`}
          data-testid="next-file"
        >
          {t.conflicts.file.next(fileName(next.path).name)}
          <ChevronRightIcon className="size-3.5" />
        </button>
      )}
    </footer>
  )
}
