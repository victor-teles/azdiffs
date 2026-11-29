// What renders inside the diff under a line or above a file: comment threads, a new
// thread's composer, and the file-level note (loading, binary, large, failed, only
// whitespace) with any threads that have no rendered line.
import { SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { formatNumber } from '../../../i18n/format.ts'
import { type Locale, useLocale, useT } from '../../../i18n/index.ts'
import { NewThreadComposer } from '../../pr-review/components/new-thread-composer.tsx'
import { ThreadCard } from '../../pr-review/components/thread-card.tsx'
import type { DiffAnnotation, FileNotice, OffDiffThreads } from '../diff-items.ts'

export interface FileActions {
  retry(): void
  loadLarge(): void
  load(): void
  /** Show this file's whitespace changes although whitespace is hidden. */
  showWhitespace(): void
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
  const t = useT()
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
            <section aria-label={t.files.annotations.commentsOnFile} className="space-y-2">
              {annotation.threads.map((thread) => (
                <ThreadCard
                  key={thread.id}
                  thread={thread}
                  label={t.files.annotations.commentOnFile}
                />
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

function formatBytes(bytes: number, locale: Locale): string {
  if (bytes >= 1024 * 1024) {
    const megabytes = (bytes / (1024 * 1024)).toLocaleString(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })
    return `${megabytes} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const BUTTON = SMALL_BUTTON

function Notice({ notice, actions }: { notice: FileNotice; actions: FileActions }) {
  const words = useT().files.annotations
  const locale = useLocale()
  switch (notice.kind) {
    case 'loading':
      return (
        <p className="flex items-center gap-2 text-xs text-muted" data-testid="file-loading">
          <span aria-hidden="true" className="azd-pulse h-2 w-24 rounded-full bg-raised" />
          {words.loading}
        </p>
      )
    case 'not-loaded':
      return (
        <p className="flex items-center gap-3 text-xs text-muted">
          {words.notLoaded}
          <button type="button" className={BUTTON} onClick={actions.load}>
            {words.loadFile}
          </button>
        </p>
      )
    case 'binary':
      return <p className="text-xs text-muted">{words.binary}</p>
    case 'too-large':
      return (
        <p className="flex items-center gap-3 text-xs text-muted">
          {notice.reason === 'size'
            ? words.tooLargeSize(formatBytes(notice.bytes, locale))
            : words.tooLargeLine(formatNumber(20_000, locale))}
          <button type="button" className={BUTTON} onClick={actions.loadLarge}>
            {words.loadDiff}
          </button>
        </p>
      )
    case 'whitespace-only':
      return (
        <p className="flex items-center gap-3 text-xs text-muted" data-testid="whitespace-only">
          {words.whitespaceOnly}
          <button type="button" className={BUTTON} onClick={actions.showWhitespace}>
            {words.showWhitespace}
          </button>
        </p>
      )
    case 'error':
      return (
        <p role="alert" className="flex items-center gap-3 text-xs text-danger">
          <span>{words.loadError(notice.message)}</span>
          <button type="button" className={BUTTON} onClick={actions.retry}>
            {words.retry}
          </button>
        </p>
      )
  }
}

function OffDiffGroup({ group }: { group: OffDiffThreads }) {
  const words = useT().files.annotations
  const old = group.side === 'deletions'
  return (
    <section aria-label={words.offDiff(group.lineNumber, old)} className="space-y-1">
      <p className="text-xs text-muted">{words.offDiffNote(group.lineNumber, old)}</p>
      {group.threads.map((thread) => (
        <ThreadCard key={thread.id} thread={thread} />
      ))}
    </section>
  )
}
