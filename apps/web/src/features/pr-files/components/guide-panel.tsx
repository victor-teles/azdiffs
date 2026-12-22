// The review guide in the Files sidebar: the same analysis as the Overview's review, as an
// ordered list of files. Each behavior's steps, then every other changed file with the
// reason when it was not analyzed. "Viewed" is the same mark as in the tree and on the
// file cards; nothing here sets it.
import { type ReactNode, type Ref, useId } from 'react'
import { SECONDARY_BUTTON } from '../../../components/ui/controls.tsx'
import { CheckIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { WarningIcon } from '../../pr-overview/components/parts.tsx'
import { type GuideFinding, guidePaths, nextUnviewed } from '../../pr-summary/guide.ts'
import { type GuideRecord, useGuideSession } from '../../pr-summary/guide-store.ts'
import { openFindings } from '../../pr-summary/review-map-view.tsx'

const ROW =
  'flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-[13px] outline-offset-[-2px] hover:bg-hover aria-[current=true]:bg-[var(--azd-selected)]'

export function GuidePanel({
  record,
  viewed,
  currentPath,
  onOpenFile,
  onOpenFinding,
  ref,
}: {
  record: GuideRecord
  viewed: ReadonlySet<string>
  /** The file on screen. */
  currentPath: string | null
  onOpenFile(path: string): void
  onOpenFinding(finding: GuideFinding): void
  ref?: Ref<HTMLElement>
}) {
  const t = useT()
  const words = t.guide
  const headingId = useId()
  const { groups, other } = record.guide
  const findings = openFindings(record, useGuideSession(record).dismissed)
  const paths = guidePaths(record.guide)
  const next = nextUnviewed(paths, viewed, currentPath)
  const done = paths.filter((path) => viewed.has(path)).length
  const row = (path: string, label: string, note: string | null, title: string) => (
    <button
      type="button"
      aria-current={path === currentPath ? 'true' : undefined}
      onClick={() => onOpenFile(path)}
      title={title}
      className={ROW}
      data-testid="guide-file"
      data-path={path}
    >
      <span className="flex w-3.5 shrink-0 justify-center text-added">
        {viewed.has(path) && (
          <>
            <CheckIcon className="size-3.5" />
            <span className="sr-only">{words.panel.viewed}: </span>
          </>
        )}
      </span>
      <span className="min-w-0 flex-auto truncate text-fg">{label}</span>
      {note !== null && (
        <span className="max-w-[45%] shrink-0 truncate text-xs text-muted">{note}</span>
      )}
    </button>
  )
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={words.panel.guide}
      className="flex min-h-0 flex-1 flex-col focus:outline-none"
      data-testid="guide-panel"
    >
      <div className="flex shrink-0 items-center gap-2 px-2 pb-2">
        <button
          type="button"
          disabled={next === null}
          onClick={() => next !== null && onOpenFile(next)}
          className={SECONDARY_BUTTON}
          data-testid="next-unviewed"
        >
          {words.panel.next}
        </button>
        <span
          className="min-w-0 truncate text-xs tabular-nums text-muted"
          data-testid="guide-progress"
        >
          {next === null ? words.panel.done : words.panel.progress(done, paths.length)}
        </span>
      </div>
      <div className="azd-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-3">
        {groups.map((group) => {
          const groupPaths = group.steps.map((step) => step.path)
          return (
            <section key={group.id} aria-label={group.title} data-testid="guide-group">
              <button
                type="button"
                aria-label={words.panel.openGroup(group.title)}
                onClick={() =>
                  onOpenFile(nextUnviewed(groupPaths, viewed, null) ?? (groupPaths[0] as string))
                }
                className="w-full rounded-md px-2 py-1 text-left outline-offset-[-2px] hover:bg-hover"
              >
                <span className="block text-[13px] font-medium break-words text-fg">
                  {group.title}
                </span>
                <span className="mt-0.5 block text-xs break-words text-muted">
                  {group.question}
                </span>
              </button>
              <ol>
                {group.steps.map((step) => (
                  <li key={step.id}>
                    {row(
                      step.path,
                      step.label,
                      fileName(step.path),
                      `${step.path}\n${step.reason}`,
                    )}
                    {findings
                      .filter((finding) => finding.stepId === step.id)
                      .map((finding) => (
                        <button
                          key={finding.id}
                          type="button"
                          onClick={() => onOpenFinding(finding)}
                          title={finding.title}
                          className={`${ROW} pl-[26px] text-xs`}
                          data-testid="guide-finding"
                        >
                          <WarningIcon className="size-3 text-warning" />
                          <span className="sr-only">
                            {words.impact[finding.impact]}, {words.category[finding.category]}:{' '}
                          </span>
                          <span className="min-w-0 truncate text-muted">{finding.title}</span>
                        </button>
                      ))}
                  </li>
                ))}
              </ol>
            </section>
          )
        })}
        {other.length > 0 && (
          <section aria-labelledby={headingId} data-testid="guide-other">
            <h3 id={headingId} className="px-2 pt-1 text-[13px] font-medium text-fg">
              {words.panel.other}
              <span className="ml-1.5 font-normal tabular-nums text-muted">{other.length}</span>
            </h3>
            <p className="px-2 pb-1 text-xs text-muted">{words.panel.otherText}</p>
            <ul>
              {other.map(({ path, skipped }) => (
                <li key={path}>
                  {row(
                    path,
                    fileName(path),
                    skipped === null ? null : words.skipped[skipped],
                    skipped === null ? path : `${path}\n${words.skipped[skipped]}`,
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  )
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** Above the tree when a guide was asked for but this comparison has none: why, and what to do. */
export function GuideFallback({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="mx-2 mb-2 rounded-[7px] border border-border bg-surface px-2.5 py-2 text-xs text-muted"
      data-testid="guide-fallback"
    >
      {children}
    </p>
  )
}
