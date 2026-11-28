// A file both branches changed (or added): the regions, the choices, and Mark resolved
// (Plan 013). Choices live in a reducer, are saved as a browser draft on every change, and
// reach Azure DevOps only through Mark resolved (one PATCH).
import type { ConflictResolution, ContentConflict } from '@azdiffs/azure-devops'
import { diffArrays } from 'diff'
import {
  createRef,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import { GHOST_BUTTON, SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { ChevronDownIcon, PencilIcon, SparkIcon } from '../../../components/ui/icons.tsx'
import { MenuButton } from '../../../components/ui/menu.tsx'
import { isTypingTarget, useShortcuts } from '../../pr-files/keyboard.ts'
import { type TextFile, writeTextFile } from '../../pr-review/suggestions.ts'
import {
  type ChoicesState,
  changedRegion,
  type Decision,
  fileResult,
  firstMarkerLine,
  initialChoices,
  isComplete,
  nextUndecided,
  reduce,
  regionResult,
} from '../choices.ts'
import { type ConflictDraftStore, fromDraft, toDraft } from '../drafts.ts'
import {
  type ConflictRegion,
  conflictRegions,
  type Region,
  type Side,
  splitFile,
} from '../merge3.ts'
import type { BlobText } from '../queries.ts'
import { safeFills } from '../safe.ts'
import { autoText, type BranchNames } from '../wording.ts'
import { FileCard, type FooterProps, type SaveControl } from './file-card.tsx'
import { CodeRow, Kbd, lineText, ROW } from './parts.tsx'
import { RegionView, ResultRows } from './region-view.tsx'

export interface TextSides {
  base: TextFile | null
  source: TextFile
  target: TextFile
}

/** Ready when every version is UTF-8 text within the size limit. */
export function textSides(
  conflict: ContentConflict,
  base: BlobText | undefined,
  source: BlobText | undefined,
  target: BlobText | undefined,
): TextSides | 'loading' | { reason: string } {
  if (source === undefined || target === undefined) return 'loading'
  if (conflict.baseBlob !== null && base === undefined) return 'loading'
  for (const blob of [base, source, target]) {
    if (blob === undefined || blob.kind === 'text') continue
    return {
      reason:
        blob.kind === 'too-large'
          ? 'This file is larger than 8 MB, so it can only be taken whole.'
          : 'This file is not UTF-8 text, so it can only be taken whole.',
    }
  }
  if (source.kind !== 'text' || target.kind !== 'text') return 'loading'
  return {
    base: base?.kind === 'text' ? base.file : null,
    source: source.file,
    target: target.file,
  }
}

export function ContentConflictEditor({
  conflict,
  sides,
  names,
  store,
  save,
  footer,
}: {
  conflict: ContentConflict
  sides: TextSides
  names: BranchNames
  store: ConflictDraftStore
  save: SaveControl
  footer: FooterProps
}) {
  const regions = useMemo<Region[]>(
    () => splitFile(sides.base?.lines ?? null, sides.source.lines, sides.target.lines),
    [sides],
  )
  const conflicts = useMemo(() => conflictRegions(regions), [regions])
  const fileKey = `${conflict.baseBlob ?? ''}:${conflict.sourceBlob}:${conflict.targetBlob}`
  const [restored] = useState(() => {
    const draft = store.read(conflict.path)
    return draft === null ? null : fromDraft(draft, fileKey, conflicts)
  })
  const [state, dispatch] = useReducer(
    reduce,
    restored?.choices,
    (choices): ChoicesState => initialChoices(choices),
  )
  const choices = state.current

  // The draft follows every change (an external store: storage).
  useEffect(() => {
    store.write(conflict.path, toDraft(fileKey, conflicts, choices))
  }, [store, conflict.path, fileKey, conflicts, choices])

  const [active, setActive] = useState<number>(() => nextUndecided(conflicts, choices, -1) ?? 0)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
  const [original, setOriginal] = useState<ReadonlySet<number>>(new Set())
  const [editing, setEditing] = useState<number | null>(null)
  const [fileEditing, setFileEditing] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const headers = useRef(new Map<number, RefObject<HTMLHeadingElement | null>>())
  const headerRef = (index: number) => {
    let ref = headers.current.get(index)
    if (ref === undefined) {
      ref = createRef<HTMLHeadingElement>()
      headers.current.set(index, ref)
    }
    return ref
  }
  const markRef = useRef<HTMLButtonElement>(null)

  const focusRegion = (index: number) => {
    setActive(index)
    window.setTimeout(() => {
      const element = headers.current.get(index)?.current
      element?.focus({ preventScroll: true })
      element?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    }, 0)
  }

  const result = fileResult(regions, choices, {
    source: sides.source.lines,
    target: sides.target.lines,
    labels: { source: names.source, target: names.target },
  })
  const complete = isComplete(conflicts, choices)
  const markerLine = choices.fileEdit === null ? null : firstMarkerLine(choices.fileEdit)
  const remaining = complete ? 0 : result.undecided.length
  const decidedCount = conflicts.length - result.undecided.length
  const fills = safeFills(conflicts, choices)

  /** Pre-fills the safe blocks (one undo reverts them all), then goes to what is left. */
  const fill = () => {
    if (fills.length === 0) return
    const next = reduce(state, { type: 'fill', fills })
    dispatch({ type: 'fill', fills })
    const following = nextUndecided(conflicts, next.current, -1)
    if (following === null) window.setTimeout(() => markRef.current?.focus(), 0)
    else focusRegion(following)
  }

  const decide = (region: number, decision: Decision) => {
    const target = conflicts.find((entry) => entry.index === region)
    // Keys on a file without conflicts, or Combine where it cannot apply, change nothing.
    if (target === undefined || regionResult(target, decision) === null) return
    const next = reduce(state, { type: 'decide', region, decision })
    dispatch({ type: 'decide', region, decision })
    setExpanded((previous) => {
      const copy = new Set(previous)
      copy.delete(region)
      return copy
    })
    const following = nextUndecided(conflicts, next.current, region)
    if (following === null) {
      window.setTimeout(() => markRef.current?.focus(), 0)
    } else {
      focusRegion(following)
    }
  }

  const resolution = (): ConflictResolution | null => {
    if (choices.wholeFile === 'source') return { kind: 'takeSource' }
    if (choices.wholeFile === 'target') return { kind: 'takeTarget' }
    if (!complete || markerLine !== null) return null
    // Line endings, BOM and the final line break follow the target's version.
    const content = writeTextFile({ ...sides.target, lines: result.lines.map((line) => line.text) })
    return { kind: 'userMerged', content }
  }

  const markResolved = () => {
    const chosen = resolution()
    if (chosen === null || save.busy) return
    save.run(chosen)
  }

  const blockedReason = !complete
    ? `${remaining} ${remaining === 1 ? 'conflict' : 'conflicts'} left`
    : markerLine !== null
      ? `Line ${markerLine} is a conflict marker`
      : null

  useShortcuts(
    {
      n: () => {
        if (conflicts.length > 0) focusRegion((active + 1) % conflicts.length)
      },
      p: () => {
        if (conflicts.length > 0) focusRegion((active - 1 + conflicts.length) % conflicts.length)
      },
      c: () => decide(active, { kind: 'combine' }),
      '1': () => decide(active, { kind: 'source' }),
      '2': () => decide(active, { kind: 'target' }),
      '3': () => decide(active, { kind: 'both', first: 'source' }),
      e: () => setEditing(active),
      o: () =>
        setOriginal((previous) => {
          const copy = new Set(previous)
          if (copy.has(active)) copy.delete(active)
          else copy.add(active)
          return copy
        }),
    },
    editing === null && !fileEditing && choices.wholeFile === null && choices.fileEdit === null,
  )

  /** Undo, and put focus back on the conflict the undone choice was about. */
  const undo = () => {
    const previous = state.history.at(-1)
    if (previous === undefined) return
    const region = changedRegion(previous, choices)
    dispatch({ type: 'undo' })
    if (region !== null) {
      setExpanded((open) => new Set(open).add(region))
      focusRegion(region)
    }
  }

  // ⌘↵ marks the file resolved; ⌘Z undoes the last choice (outside fields).
  const latest = useRef({ markResolved, undo, canUndo: state.history.length > 0 })
  latest.current = { markResolved, undo, canUndo: state.history.length > 0 }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return
      if (event.key === 'Enter' && !isTypingTarget(event)) {
        event.preventDefault()
        latest.current.markResolved()
      } else if (event.key.toLowerCase() === 'z' && !event.shiftKey && !isTypingTarget(event)) {
        if (!latest.current.canUndo) return
        event.preventDefault()
        latest.current.undo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const wholeFileMenu = (
    <MenuButton
      label="Take whole file"
      entries={[
        { kind: 'heading', label: 'Drops the other side’s changes to this file' },
        ...(['source', 'target'] as const).map((side) => ({
          kind: 'radio' as const,
          label: `Use ${names.short[side]}'s file`,
          checked: choices.wholeFile === side,
          onSelect: () => dispatch({ type: 'whole-file', side }),
          testId: `whole-file-${side}`,
        })),
      ]}
      trigger={(props) => (
        <button type="button" {...props} ref={props.ref} className={GHOST_BUTTON}>
          Take whole file
          <ChevronDownIcon className="size-3.5" />
        </button>
      )}
    />
  )

  const progress =
    conflicts.length === 0
      ? 'Merges cleanly'
      : `${conflicts.length} ${conflicts.length === 1 ? 'conflict' : 'conflicts'} · ${decidedCount} decided`

  return (
    <FileCard
      conflict={conflict}
      names={names}
      progress={progress}
      tools={
        <>
          {fills.length > 0 && (
            <button
              type="button"
              onClick={fill}
              className={GHOST_BUTTON}
              title="Pre-fill the blocks one rule can decide; review them, then Mark resolved"
              data-testid="fill-safe"
            >
              <SparkIcon className="size-3.5" />
              Fill safe choices ({fills.length})
            </button>
          )}
          {wholeFileMenu}
          <button
            type="button"
            onClick={() => setFileEditing(true)}
            className={GHOST_BUTTON}
            disabled={fileEditing}
          >
            <PencilIcon className="size-3.5" />
            Edit file
          </button>
          <button
            type="button"
            aria-pressed={reviewing}
            onClick={() => setReviewing(!reviewing)}
            className={`${GHOST_BUTTON} aria-pressed:text-fg`}
            disabled={!complete || markerLine !== null}
            title={complete ? undefined : 'Decide every conflict first'}
          >
            Review what {names.short.target} gets
          </button>
        </>
      }
      save={save}
      markRef={markRef}
      blockedReason={blockedReason}
      onMarkResolved={markResolved}
      footer={footer}
    >
      {restored !== null && restored.dropped > 0 && (
        <p className="border-b border-border px-3.5 py-2 text-xs text-muted" role="status">
          {restored.dropped} earlier{' '}
          {restored.dropped === 1 ? 'choice no longer fits' : 'choices no longer fit'} after new
          commits and {restored.dropped === 1 ? 'was' : 'were'} set aside.
        </p>
      )}
      {reviewing && complete && markerLine === null ? (
        <ReviewDiff
          target={sides.target.lines}
          result={result.lines.map((line) => line.text)}
          names={names}
        />
      ) : choices.wholeFile !== null ? (
        <WholeFileNote
          side={choices.wholeFile}
          names={names}
          onUndo={() => dispatch({ type: 'whole-file', side: null })}
        />
      ) : fileEditing ? (
        <FileEditor
          initial={result.lines.map((line) => line.text)}
          onSave={(lines) => {
            dispatch({ type: 'edit-file', lines })
            setFileEditing(false)
          }}
          onCancel={() => setFileEditing(false)}
        />
      ) : choices.fileEdit !== null ? (
        <EditedFile
          lines={choices.fileEdit}
          names={names}
          markerLine={markerLine}
          onEdit={() => setFileEditing(true)}
          onDiscard={() => dispatch({ type: 'edit-file', lines: null })}
        />
      ) : (
        <Regions
          regions={regions}
          conflicts={conflicts}
          choices={state}
          names={names}
          active={active}
          expanded={expanded}
          original={original}
          editing={editing}
          headerRef={headerRef}
          onFocus={setActive}
          onDecide={decide}
          onToggleLine={(region, side, index) =>
            dispatch({ type: 'toggle-line', region, side, index })
          }
          onUndo={undo}
          onToggleOriginal={(index) =>
            setOriginal((previous) => {
              const copy = new Set(previous)
              if (copy.has(index)) copy.delete(index)
              else copy.add(index)
              return copy
            })
          }
          onExpand={(index) => setExpanded((previous) => new Set(previous).add(index))}
          onEdit={(index) => setEditing(index)}
          onEditDone={() => setEditing(null)}
          autoMark={(index) => {
            const mark = choices.auto?.[index]
            return mark === undefined ? undefined : autoText(mark, names)
          }}
        />
      )}
    </FileCard>
  )
}

function Regions({
  regions,
  conflicts,
  choices,
  names,
  active,
  expanded,
  original,
  editing,
  headerRef,
  onFocus,
  onDecide,
  onToggleLine,
  onUndo,
  onToggleOriginal,
  onExpand,
  onEdit,
  onEditDone,
  autoMark,
}: {
  regions: readonly Region[]
  conflicts: readonly ConflictRegion[]
  choices: ChoicesState
  names: BranchNames
  active: number
  expanded: ReadonlySet<number>
  original: ReadonlySet<number>
  editing: number | null
  headerRef(index: number): RefObject<HTMLHeadingElement | null>
  onFocus(index: number): void
  onDecide(region: number, decision: Decision): void
  onToggleLine(region: number, side: Side, index: number): void
  onUndo(): void
  onToggleOriginal(index: number): void
  onExpand(index: number): void
  onEdit(index: number): void
  onEditDone(): void
  autoMark(index: number): string | undefined
}) {
  return (
    <div className="@container">
      {regions.map((region, position) =>
        region.kind === 'clean' ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: regions of an immutable file.
          <CleanRegionView key={`clean-${position}`} region={region} names={names} />
        ) : (
          <RegionView
            key={`conflict-${region.index}`}
            region={region}
            count={conflicts.length}
            decision={choices.current.decisions[region.index]}
            names={names}
            active={active === region.index}
            expanded={
              expanded.has(region.index) ||
              active === region.index ||
              choices.current.auto?.[region.index] !== undefined
            }
            auto={autoMark(region.index)}
            showOriginal={original.has(region.index)}
            editing={editing === region.index}
            canUndo={choices.history.length > 0}
            headerRef={headerRef(region.index)}
            intents={{
              decide: (decision) => onDecide(region.index, decision),
              toggleLine: (side, index) => onToggleLine(region.index, side, index),
              focus: () => onFocus(region.index),
              undo: onUndo,
            }}
            onToggleOriginal={() => onToggleOriginal(region.index)}
            onExpand={() => onExpand(region.index)}
            onEdit={() => onEdit(region.index)}
            onEditDone={onEditDone}
          />
        ),
      )}
    </div>
  )
}

const CONTEXT_LINES = 3

/** Lines nobody changed (collapsed beyond a few), or a one-sided change shown with its branch. */
function CleanRegionView({
  region,
  names,
}: {
  region: Extract<Region, { kind: 'clean' }>
  names: BranchNames
}) {
  const [open, setOpen] = useState(false)
  if (region.origin === 'source' || region.origin === 'target') {
    const side = region.origin
    const first = region.baseLine
    const label =
      region.lines.length <= 1
        ? `Line ${first}`
        : `Lines ${first}–${first + region.lines.length - 1}`
    return (
      <div className="border-b border-border" data-testid="clean-change">
        <p className="flex flex-wrap items-center gap-x-2 px-3.5 pt-1.5 pb-1 text-xs text-muted">
          <span className="text-added" aria-hidden="true">
            ✓
          </span>
          {region.lines.length === 0
            ? `${label} removed cleanly by ${names.short[side]}`
            : `${label} merged cleanly from ${names.short[side]}`}
        </p>
        <div className="bg-code pb-0.5">
          {region.lines.map((text, index) => (
            <CodeRow
              // biome-ignore lint/suspicious/noArrayIndexKey: lines of an immutable region.
              key={index}
              tone={ROW[side]}
            >
              {lineText(text)}
            </CodeRow>
          ))}
        </div>
      </div>
    )
  }
  const lines = region.lines
  if (lines.length <= CONTEXT_LINES || open) {
    return (
      <div className="border-b border-border bg-code py-0.5">
        {lines.map((text, index) => (
          <CodeRow
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of an immutable region.
            key={index}
            number={region.baseLine > 0 ? region.baseLine + index : undefined}
            dim={true}
          >
            {lineText(text)}
          </CodeRow>
        ))}
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="flex w-full items-center gap-2 border-b border-border bg-canvas px-3.5 py-1.5 text-left text-xs text-muted hover:text-fg"
    >
      <span aria-hidden="true">⋯</span>
      {lines.length} {region.origin === 'both' ? 'identical' : 'unchanged'} lines
      <span className="sr-only">, show them</span>
    </button>
  )
}

function WholeFileNote({
  side,
  names,
  onUndo,
}: {
  side: Side
  names: BranchNames
  onUndo(): void
}) {
  const other: Side = side === 'source' ? 'target' : 'source'
  return (
    <div className="space-y-2 px-3.5 py-3 text-[13px]" data-testid="whole-file-note">
      <p className="text-fg">
        Using <span className="font-mono">{names[side]}</span>'s whole file.
      </p>
      <p className="text-muted">
        This drops {names.short[other]}'s changes to this file, including the ones that merged
        cleanly.
      </p>
      <button type="button" onClick={onUndo} className={SMALL_BUTTON}>
        Choose per conflict instead
      </button>
    </div>
  )
}

function FileEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string[]
  onSave(lines: string[]): void
  onCancel(): void
}) {
  const [text, setText] = useState(() => initial.join('\n'))
  const [problem, setProblem] = useState<string | null>(null)
  const id = useId()
  const save = () => {
    const lines = text.length === 0 ? [] : text.replace(/\r\n/g, '\n').split('\n')
    const marker = firstMarkerLine(lines)
    if (marker !== null) {
      setProblem(`Line ${marker} is a conflict marker. Remove the markers to keep the edit.`)
      return
    }
    onSave(lines)
  }
  return (
    <div className="space-y-2 p-3.5">
      <label htmlFor={id} className="block text-xs text-muted">
        The whole merged file. Undecided conflicts show Git markers (
        <span className="font-mono">{'<<<<<<<'}</span>); remove them before saving.
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setProblem(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
        // biome-ignore lint/a11y/noAutofocus: opened on request (Edit file).
        autoFocus={true}
        spellCheck={false}
        rows={Math.min(28, Math.max(8, initial.length + 1))}
        className="w-full resize-y rounded-[7px] border border-border bg-canvas px-2.5 py-2 font-mono text-xs leading-6 text-fg focus:border-[var(--azd-focus)] focus:outline-none"
        data-testid="file-editor"
      />
      {problem !== null && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted">
          <Kbd>⌘↵</Kbd> keep · <Kbd>esc</Kbd> cancel
        </span>
        <button type="button" onClick={onCancel} className={GHOST_BUTTON}>
          Cancel
        </button>
        <button type="button" onClick={save} className={SMALL_BUTTON}>
          Keep this file
        </button>
      </div>
    </div>
  )
}

function EditedFile({
  lines,
  names,
  markerLine,
  onEdit,
  onDiscard,
}: {
  lines: string[]
  names: BranchNames
  markerLine: number | null
  onEdit(): void
  onDiscard(): void
}) {
  return (
    <div data-testid="edited-file">
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2 text-xs text-muted">
        <PencilIcon className="size-3.5" />
        Edited by hand
        {markerLine !== null && (
          <span className="text-danger">· line {markerLine} is a conflict marker</span>
        )}
        <button type="button" onClick={onEdit} className={`${GHOST_BUTTON} ml-auto`}>
          Edit
        </button>
        <button type="button" onClick={onDiscard} className={GHOST_BUTTON}>
          Discard edit
        </button>
      </div>
      <ResultRows
        lines={lines.map((text) => ({ text, origin: 'edited' as const }))}
        names={names}
        startLine={1}
      />
    </div>
  )
}

/** The merged file against the target's version: what the target branch will get. */
function ReviewDiff({
  target,
  result,
  names,
}: {
  target: readonly string[]
  result: readonly string[]
  names: BranchNames
}) {
  const rows: { kind: 'same' | 'removed' | 'added'; text: string }[] = []
  for (const change of diffArrays(target as string[], result as string[])) {
    const kind = change.added ? 'added' : change.removed ? 'removed' : 'same'
    for (const text of change.value as string[]) rows.push({ kind, text })
  }
  const changed = rows.some((row) => row.kind !== 'same')
  return (
    <div data-testid="review-diff">
      <p className="px-3.5 py-2 text-xs text-muted">
        Changes to <span className="font-mono">{names.target}</span>'s version of this file.
      </p>
      {!changed ? (
        <p className="px-3.5 pb-3 text-[13px] text-fg">
          The file stays as it is in {names.short.target}.
        </p>
      ) : (
        <div className="bg-code py-0.5">
          {rows.map((row, index) => (
            <CodeRow
              // biome-ignore lint/suspicious/noArrayIndexKey: a rendered, immutable diff.
              key={index}
              tone={
                row.kind === 'added'
                  ? 'bg-[color-mix(in_srgb,var(--azd-added)_12%,transparent)]'
                  : row.kind === 'removed'
                    ? 'bg-[color-mix(in_srgb,var(--azd-deleted)_12%,transparent)]'
                    : ''
              }
              tag={
                <span
                  className={
                    row.kind === 'added'
                      ? 'text-added'
                      : row.kind === 'removed'
                        ? 'text-deleted'
                        : ''
                  }
                >
                  {row.kind === 'added' ? '+' : row.kind === 'removed' ? '−' : ''}
                  <span className="sr-only">
                    {row.kind === 'added' ? 'Added: ' : row.kind === 'removed' ? 'Removed: ' : ''}
                  </span>
                </span>
              }
              dim={row.kind === 'same'}
            >
              {lineText(row.text)}
            </CodeRow>
          ))}
        </div>
      )}
    </div>
  )
}
