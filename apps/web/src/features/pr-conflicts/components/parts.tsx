// Small pieces of the Conflicts tab: branch chips, origin tags, key hints, code rows.
import type { ReactNode } from 'react'
import { PencilIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import type { ResultLine, Side, WordSegment } from '../merge3.ts'
import type { BranchNames } from '../wording.ts'

const CHIP: Readonly<Record<Side, string>> = {
  source: 'azd-chip-source',
  target: 'azd-chip-target',
}
const DOT: Readonly<Record<Side, string>> = {
  source: 'bg-side-source',
  target: 'bg-side-target',
}
export const ROW: Readonly<Record<Side, string>> = {
  source: 'azd-row-source',
  target: 'azd-row-target',
}
export const MARK: Readonly<Record<Side, string>> = {
  source: 'azd-mark-source',
  target: 'azd-mark-target',
}

/** A branch name with its letter: `(F) scratch/feature`. */
export function BranchChip({
  side,
  names,
  short = false,
}: {
  side: Side
  names: BranchNames
  short?: boolean
}) {
  const name = short ? names.short[side] : names[side]
  return (
    <span
      className={`inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full py-px pr-2 pl-1 font-mono text-xs ${CHIP[side]}`}
      title={names[side]}
    >
      <Letter side={side} names={names} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** The side's letter in a filled circle; the name is spoken instead. */
export function Letter({ side, names }: { side: Side; names: BranchNames }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-grid size-4 shrink-0 place-items-center rounded-full font-sans text-[10px] leading-none font-semibold text-[var(--azd-canvas)] ${DOT[side]}`}
    >
      {names.letters[side]}
    </span>
  )
}

/**
 * Where a result line comes from, in the gutter like a diff's +/−: the branch's letter in its
 * color (spoken as "from {branch}"), a pencil when edited by hand, nothing for the original.
 */
export function OriginTag({ origin, names }: { origin: ResultLine['origin']; names: BranchNames }) {
  const words = useT().conflicts.origin
  if (origin === 'source' || origin === 'target') {
    return (
      <span
        className={`inline-flex w-4 justify-center font-sans text-[11px] font-semibold ${origin === 'source' ? 'text-side-source' : 'text-side-target'}`}
        title={words.from(names[origin])}
      >
        <span aria-hidden="true">{names.letters[origin]}</span>
        <span className="sr-only">{words.fromSpoken(names[origin])}</span>
      </span>
    )
  }
  if (origin === 'edited') {
    return (
      <span className="inline-flex text-muted" title={words.edited}>
        <PencilIcon className="size-3.5" />
        <span className="sr-only">{words.editedSpoken}</span>
      </span>
    )
  }
  return <span aria-hidden="true" className="inline-block size-4" />
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="rounded border border-border-strong px-1 font-mono text-[10px] leading-4 font-normal text-muted"
    >
      {children}
    </span>
  )
}

/** One line of code: number, tag, text (whitespace kept, long lines wrap). */
export function CodeRow({
  number,
  tag,
  tone,
  children,
  dim = false,
  struck = false,
  tagless = false,
}: {
  number?: ReactNode
  tag?: ReactNode
  tone?: string
  children: ReactNode
  dim?: boolean
  struck?: boolean
  /** No origin column (the side columns: their header names the branch). */
  tagless?: boolean
}) {
  return (
    <div
      className={`grid min-h-6 ${tagless ? 'grid-cols-[2.75rem_minmax(0,1fr)]' : 'grid-cols-[2.75rem_1.5rem_minmax(0,1fr)]'} items-start font-mono text-xs leading-6 ${tone ?? ''} ${dim ? 'text-muted' : 'text-fg'}`}
    >
      <span className="pr-2.5 text-right text-[11px] text-muted tabular-nums select-none">
        {number}
      </span>
      {!tagless && <span className="flex h-6 items-center">{tag}</span>}
      <span
        className={`pr-3 break-words whitespace-pre-wrap ${struck ? 'line-through decoration-[var(--azd-muted)] opacity-70' : ''}`}
      >
        {children}
      </span>
    </div>
  )
}

/** A changed line with what this branch changed marked. */
export function Words({ segments, side }: { segments: WordSegment[]; side: Side }) {
  const changed = useT().conflicts.origin.changedSpoken
  return (
    <>
      {segments.map((segment, index) =>
        segment.changed && segment.text.trim().length > 0 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments of one immutable line.
          <mark key={index} className={`text-inherit ${MARK[side]}`}>
            <span className="sr-only">{changed}</span>
            {segment.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments of one immutable line.
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  )
}

/** An empty line still takes a row. */
export function lineText(text: string): string {
  return text.length === 0 ? ' ' : text
}
