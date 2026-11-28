// What renders inside the diff under a line or above a file: comment threads, a new
// thread's composer, and the file-level note (loading, binary, large, failed) with any
// threads that have no rendered line.
import { SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { NewThreadComposer } from '../../pr-review/components/new-thread-composer.tsx'
import { ThreadCard } from '../../pr-review/components/thread-card.tsx'
import type { DiffAnnotation, FileNotice, OffDiffThreads } from '../diff-items.ts'

export interface FileActions {
  retry(): void
  loadLarge(): void
  load(): void
}

export function AnnotationView({
  annotation,
  actions,
  returnFocus,
}: {
  annotation: DiffAnnotation
  actions: FileActions
  /** Where focus goes when a composer is cancelled. */
  returnFocus?: () => void
}) {
  switch (annotation.kind) {
    case 'composer':
      return (
        <div className="azd-annotation px-3 py-2">
          <NewThreadComposer
            entry={annotation.entry}
            {...(returnFocus === undefined ? {} : { returnFocus })}
          />
        </div>
      )
    case 'threads':
      return (
        <div className="azd-annotation space-y-2 px-3 py-2" data-testid="line-threads">
          {annotation.threads.map((thread) => (
            <ThreadCard key={thread.id} thread={thread} />
          ))}
        </div>
      )
    case 'file':
      return (
        <div className="azd-annotation space-y-2 px-3 py-2" data-testid="file-annotation">
          {annotation.notice !== null && <Notice notice={annotation.notice} actions={actions} />}
          {annotation.threads.length > 0 && (
            <section aria-label="Comments on this file" className="space-y-2">
              {annotation.threads.map((thread) => (
                <ThreadCard key={thread.id} thread={thread} label="Comment on this file" />
              ))}
            </section>
          )}
          {annotation.offDiff.map((group) => (
            <OffDiffGroup key={`${group.side}:${group.lineNumber}`} group={group} />
          ))}
        </div>
      )
    default:
      return null
  }
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const BUTTON = SMALL_BUTTON

function Notice({ notice, actions }: { notice: FileNotice; actions: FileActions }) {
  switch (notice.kind) {
    case 'loading':
      return (
        <p className="flex items-center gap-2 text-xs text-muted" data-testid="file-loading">
          <span aria-hidden="true" className="azd-pulse h-2 w-24 rounded-full bg-raised" />
          Loading file…
        </p>
      )
    case 'not-loaded':
      return (
        <p className="flex items-center gap-3 text-xs text-muted">
          Not loaded yet: this pull request is large, so files load as you reach them.
          <button type="button" className={BUTTON} onClick={actions.load}>
            Load file
          </button>
        </p>
      )
    case 'binary':
      return <p className="text-xs text-muted">Binary file: no diff to show.</p>
    case 'too-large':
      return (
        <p className="flex items-center gap-3 text-xs text-muted">
          {notice.reason === 'size'
            ? `Large file (${formatBytes(notice.bytes)}): the diff is not shown by default.`
            : 'Large file: a line longer than 20,000 characters; the diff is not shown by default.'}
          <button type="button" className={BUTTON} onClick={actions.loadLarge}>
            Load diff
          </button>
        </p>
      )
    case 'error':
      return (
        <p role="alert" className="flex items-center gap-3 text-xs text-danger">
          <span>Could not load this file: {notice.message}</span>
          <button type="button" className={BUTTON} onClick={actions.retry}>
            Retry
          </button>
        </p>
      )
  }
}

function OffDiffGroup({ group }: { group: OffDiffThreads }) {
  const where = `Comment on line ${group.lineNumber}${group.side === 'deletions' ? ' (old version)' : ''}`
  return (
    <section aria-label={where} className="space-y-1">
      <p className="text-xs text-muted">{where}, outside the lines shown</p>
      {group.threads.map((thread) => (
        <ThreadCard key={thread.id} thread={thread} />
      ))}
    </section>
  )
}
