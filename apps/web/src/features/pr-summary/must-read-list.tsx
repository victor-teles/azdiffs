// "Read this in code" under a behavior: the lines and files of the whole pull request that
// need a person (must-read.ts), each with its reason and the way to it. What is not in the
// list is never called safe.
import { type ReactNode, useId, useState } from 'react'
import { SMALL_BUTTON } from '../../components/ui/controls.tsx'
import { type Messages, useT } from '../../i18n/index.ts'
import type { CitedLine } from './changed-lines.ts'
import { type GuideRecord, type GuideTarget, useGuideSession } from './guide-store.ts'
import type { MustRead } from './must-read.ts'
import { GuideLinkButton } from './review-map-view.tsx'

const SHOWN = 8

export function MustReadList({ record, rows }: { record: GuideRecord; rows: readonly MustRead[] }) {
  const words = useT().guide.mustRead
  const headingId = useId()
  const { opened } = useGuideSession(record)
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, SHOWN)
  return (
    <section
      aria-labelledby={headingId}
      className="@container mt-4 border-t border-border pt-3"
      data-testid="must-read"
    >
      <h3 id={headingId} className="text-[13px] font-medium text-fg">
        {words.heading}
        {rows.length > 0 && (
          <span className="ml-1.5 font-normal tabular-nums text-muted">{rows.length}</span>
        )}
      </h3>
      <p className="mt-0.5 text-xs text-muted">{rows.length === 0 ? words.none : words.text}</p>
      {rows.length > 0 && (
        <ul className="mt-2 overflow-hidden rounded-[10px] border border-border text-[13px]">
          {shown.map((row) => (
            <Row key={row.id} record={record} row={row} opened={opened.has(row.id)} />
          ))}
        </ul>
      )}
      {rows.length > shown.length && (
        <button
          type="button"
          className={`${SMALL_BUTTON} mt-2`}
          onClick={(event) => {
            // This button goes away: the focus moves to the first row it brings.
            const list = event.currentTarget.previousElementSibling
            setAll(true)
            requestAnimationFrame(() =>
              list?.querySelectorAll<HTMLElement>('[data-testid="must-read-open"]')[SHOWN]?.focus(),
            )
          }}
          data-testid="must-read-all"
        >
          {words.showAll(rows.length)}
        </button>
      )}
    </section>
  )
}

function Row({ record, row, opened }: { record: GuideRecord; row: MustRead; opened: boolean }) {
  const t = useT().guide
  const { label, reason, place, target } = rowContent(row, t)
  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 border-t border-border px-3 py-2 first:border-t-0 @min-[560px]:grid-cols-[7.5rem_minmax(0,1fr)_auto]"
      data-testid="must-read-row"
      data-kind={row.kind}
    >
      <span className="col-span-2 text-xs font-medium text-warning @min-[560px]:col-span-1">
        {label}
      </span>
      <span className="min-w-0">
        <span className="block break-words text-fg">{reason}</span>
        {place !== null && (
          <span className="block font-mono text-xs break-all text-muted">{place}</span>
        )}
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <GuideLinkButton record={record} target={target} testId="must-read-open">
          {target.kind === 'line' ? t.viewChange : t.openFile}
        </GuideLinkButton>
        {opened && <span className="text-xs text-muted">{t.mustRead.opened}</span>}
      </span>
    </li>
  )
}

function rowContent(
  row: MustRead,
  words: Messages['guide'],
): { label: string; reason: ReactNode; place: string | null; target: GuideTarget } {
  const { mustRead } = words
  const lineOf = (line: CitedLine) => ({
    place: `${line.path}:${line.line}`,
    target: { kind: 'line', line } as const,
  })
  switch (row.kind) {
    case 'finding':
      return {
        label: words.impact[row.finding.impact],
        reason: row.finding.title,
        ...lineOf(row.finding),
      }
    case 'line':
      return { label: mustRead.topic[row.line.topic], reason: row.line.why, ...lineOf(row.line) }
    case 'unseen':
      return {
        label: mustRead.unseen,
        reason: mustRead.unseenWhy[row.reason],
        place: row.path,
        target: { kind: 'file', path: row.path },
      }
    case 'sensitive':
      return {
        label: mustRead.sensitive,
        reason: mustRead.sensitiveWhy[row.sensitive],
        place: row.path,
        target: { kind: 'file', path: row.path },
      }
    case 'ungrouped':
      return {
        label: mustRead.ungrouped,
        reason: mustRead.ungroupedWhy(row.count),
        place: row.count === 1 ? row.path : null,
        target: { kind: 'file', path: row.path },
      }
  }
}
