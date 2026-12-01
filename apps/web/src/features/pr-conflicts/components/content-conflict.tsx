// A file both branches changed (or added): the regions, the choices, and Mark resolved
// (Plan 013). Choices live in a reducer, are saved as a browser draft on every change, and
// reach Azure DevOps only through Mark resolved (one PATCH).
import type { ConflictResolution, ContentConflict } from '@azdiffs/azure-devops'
import {
  createRef,
  memo,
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
import { messages, useT } from '../../../i18n/index.ts'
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
import { lineDiff } from '../line-diff.ts'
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
    const words = messages().conflicts.file
    return { reason: blob.kind === 'too-large' ? words.tooLarge : words.notText }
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
  const t = useT()
  const words = t.conflicts.content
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
    ? words.left(remaining)
    : markerLine !== null
      ? words.marker(markerLine)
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
      label={words.wholeFile}
      entries={[
        { kind: 'heading', label: words.wholeFileHeading },
        ...(['source', 'target'] as const).map((side) => ({
          kind: 'radio' as const,
          label: t.conflicts.file.takeFile(names.short[side]),
          checked: choices.wholeFile === side,
          onSelect: () => dispatch({ type: 'whole-file', side }),
          testId: `whole-file-${side}`,
        })),
      ]}
      trigger={(props) => (
        <button type="button" {...props} ref={props.ref} className={GHOST_BUTTON}>
          {words.wholeFile}
          <ChevronDownIcon className="size-3.5" />
        </button>
      )}
    />
  )

  /** Every conflict left gets one side, in one undo step; then on to Mark resolved. */
  const decideRest = (side: Side) => {
    dispatch({ type: 'decide-many', regions: result.undecided, decision: { kind: side } })
    setExpanded(new Set())
    window.setTimeout(() => markRef.current?.focus(), 0)
  }
  const restMenu =
    choices.wholeFile === null && choices.fileEdit === null && result.undecided.length > 1 ? (
      <MenuButton
        label={words.allLeft}
        entries={[
          { kind: 'heading', label: words.allLeftHeading },
          ...(['source', 'target'] as const).map((side) => ({
            label: words.restWith(names.short[side], result.undecided.length),
            onSelect: () => decideRest(side),
            testId: `decide-rest-${side}`,
          })),
        ]}
        trigger={(props) => (
          <button type="button" {...props} ref={props.ref} className={GHOST_BUTTON}>
            {words.allLeft}
            <ChevronDownIcon className="size-3.5" />
          </button>
        )}
      />
    ) : null

  const progress =
    conflicts.length === 0 ? words.clean : words.progress(conflicts.length, decidedCount)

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
              title={t.conflicts.fill.oneTitle}
              data-testid="fill-safe"
            >
              <SparkIcon className="size-3.5" />
              {t.conflicts.fill.one(fills.length)}
            </button>
          )}
          {restMenu}
          {wholeFileMenu}
          <button
            type="button"
            onClick={() => setFileEditing(true)}
            className={GHOST_BUTTON}
            disabled={fileEditing}
          >
            <PencilIcon className="size-3.5" />
            {words.editFile}
          </button>
          <button
            type="button"
            aria-pressed={reviewing}
            onClick={() => setReviewing(!reviewing)}
            className={`${GHOST_BUTTON} aria-pressed:text-fg`}
            disabled={!complete || markerLine !== null}
            title={complete ? undefined : words.decideFirst}
          >
            {words.review(names.short.target)}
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
          {words.setAside(restored.dropped)}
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

interface RegionsProps {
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
}

/** Region callbacks that never change identity, so an unchanged region skips rendering. */
type RegionHandlers = Pick<
  RegionsProps,
  | 'onFocus'
  | 'onDecide'
  | 'onToggleLine'
  | 'onUndo'
  | 'onToggleOriginal'
  | 'onExpand'
  | 'onEdit'
  | 'onEditDone'
>

/**
 * Past this many conflicts (a lockfile), regions off screen skip layout and paint until they
 * scroll into view.
 */
const LAZY_PAINT_CONFLICTS = 40

/** Conflicts drawn at first in a large file; more follow as the reviewer scrolls or moves on. */
const BATCH = 80

function Regions(props: RegionsProps) {
  const { regions, conflicts, choices, names, active, expanded, original, editing } = props
  const words = useT().conflicts.content
  const [limit, setLimit] = useState(BATCH)
  // The conflict keys act on is always drawn, with some after it.
  const shownConflicts = Math.min(conflicts.length, Math.max(limit, active + BATCH / 2))
  const cut = useMemo(() => {
    if (shownConflicts >= conflicts.length) return regions.length
    const end = regions.findIndex(
      (region) => region.kind === 'conflict' && region.index >= shownConflicts,
    )
    return end === -1 ? regions.length : end
  }, [regions, conflicts.length, shownConflicts])
  const more = useRef<HTMLButtonElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: observed again after each batch, so a button still in view loads the next one.
  useEffect(() => {
    const button = more.current
    if (button === null || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((value) => value + BATCH)
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(button)
    return () => observer.disconnect()
  }, [cut])
  const latest = useRef<RegionHandlers>(props)
  latest.current = props
  const handlers = useMemo<RegionHandlers>(
    () => ({
      onFocus: (index) => latest.current.onFocus(index),
      onDecide: (region, decision) => latest.current.onDecide(region, decision),
      onToggleLine: (region, side, index) => latest.current.onToggleLine(region, side, index),
      onUndo: () => latest.current.onUndo(),
      onToggleOriginal: (index) => latest.current.onToggleOriginal(index),
      onExpand: (index) => latest.current.onExpand(index),
      onEdit: (index) => latest.current.onEdit(index),
      onEditDone: () => latest.current.onEditDone(),
    }),
    [],
  )
  const lazy = conflicts.length > LAZY_PAINT_CONFLICTS
  const canUndo = choices.history.length > 0
  return (
    <div className="@container">
      {regions.slice(0, cut).map((region, position) =>
        region.kind === 'clean' ? (
          <CleanRegionView
            // biome-ignore lint/suspicious/noArrayIndexKey: regions of an immutable file.
            key={`clean-${position}`}
            region={region}
            names={names}
            lazy={lazy}
          />
        ) : (
          <ConflictRegionItem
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
            auto={props.autoMark(region.index)}
            showOriginal={original.has(region.index)}
            editing={editing === region.index}
            canUndo={canUndo}
            headerRef={props.headerRef(region.index)}
            handlers={handlers}
            lazy={lazy}
          />
        ),
      )}
      {cut < regions.length && (
        <p className="flex items-center gap-3 px-3.5 py-3 text-xs text-muted">
          {words.showMore(shownConflicts, conflicts.length)}
          <button
            ref={more}
            type="button"
            onClick={() => setLimit((value) => value + BATCH)}
            className={GHOST_BUTTON}
            data-testid="show-more-conflicts"
          >
            {words.showMoreButton}
          </button>
        </p>
      )}
    </div>
  )
}

/** Lets the browser skip an off-screen block (its size is remembered once drawn). */
const LAZY_PAINT = '[content-visibility:auto] [contain-intrinsic-size:auto_9rem]'

const ConflictRegionItem = memo(function ConflictRegionItem({
  region,
  handlers,
  lazy,
  ...rest
}: Omit<
  Parameters<typeof RegionView>[0],
  'intents' | 'onToggleOriginal' | 'onExpand' | 'onEdit' | 'onEditDone'
> & {
  handlers: RegionHandlers
  lazy: boolean
}) {
  const index = region.index
  const intents = useMemo(
    () => ({
      decide: (decision: Decision) => handlers.onDecide(index, decision),
      toggleLine: (side: Side, line: number) => handlers.onToggleLine(index, side, line),
      focus: () => handlers.onFocus(index),
      undo: handlers.onUndo,
    }),
    [handlers, index],
  )
  const view = (
    <RegionView
      {...rest}
      region={region}
      intents={intents}
      onToggleOriginal={() => handlers.onToggleOriginal(index)}
      onExpand={() => handlers.onExpand(index)}
      onEdit={() => handlers.onEdit(index)}
      onEditDone={handlers.onEditDone}
    />
  )
  // The active region is always drawn: keys and focus land on it.
  return lazy && !rest.active ? <div className={LAZY_PAINT}>{view}</div> : view
})

const CONTEXT_LINES = 3

/** Lines nobody changed (collapsed beyond a few), or a one-sided change shown with its branch. */
const CleanRegionView = memo(function CleanRegionView({
  region,
  names,
  lazy,
}: {
  region: Extract<Region, { kind: 'clean' }>
  names: BranchNames
  lazy: boolean
}) {
  const words = useT().conflicts.content
  const [open, setOpen] = useState(false)
  if (region.origin === 'source' || region.origin === 'target') {
    const side = region.origin
    const first = region.baseLine
    const count = region.lines.length
    return (
      <div
        className={`border-b border-border ${lazy ? LAZY_PAINT : ''}`}
        data-testid="clean-change"
      >
        <p className="flex flex-wrap items-center gap-x-2 px-3.5 pt-1.5 pb-1 text-xs text-muted">
          <span className="text-added" aria-hidden="true">
            ✓
          </span>
          {count === 0
            ? words.removedCleanly(first, count, names.short[side])
            : words.mergedCleanly(first, count, names.short[side])}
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
      <div className={`border-b border-border bg-code py-0.5 ${lazy ? LAZY_PAINT : ''}`}>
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
      {region.origin === 'both' ? words.identical(lines.length) : words.unchanged(lines.length)}
      <span className="sr-only">{words.showThem}</span>
    </button>
  )
})

function WholeFileNote({
  side,
  names,
  onUndo,
}: {
  side: Side
  names: BranchNames
  onUndo(): void
}) {
  const words = useT().conflicts.content
  const other: Side = side === 'source' ? 'target' : 'source'
  return (
    <div className="space-y-2 px-3.5 py-3 text-[13px]" data-testid="whole-file-note">
      <p className="text-fg">
        {words.usingWhole(<span className="font-mono">{names[side]}</span>)}
      </p>
      <p className="text-muted">{words.dropsOther(names.short[other])}</p>
      <button type="button" onClick={onUndo} className={SMALL_BUTTON}>
        {words.perConflict}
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
  const words = useT().conflicts.content
  const [text, setText] = useState(() => initial.join('\n'))
  /** The line of the first conflict marker left in the text. */
  const [problem, setProblem] = useState<number | null>(null)
  const id = useId()
  const save = () => {
    const lines = text.length === 0 ? [] : text.replace(/\r\n/g, '\n').split('\n')
    const marker = firstMarkerLine(lines)
    if (marker !== null) {
      setProblem(marker)
      return
    }
    onSave(lines)
  }
  return (
    <div className="space-y-2 p-3.5">
      <label htmlFor={id} className="block text-xs text-muted">
        {words.editorLabel(<span className="font-mono">{'<<<<<<<'}</span>)}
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
          {words.editorMarker(problem)}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted">
          {words.editorKeys(<Kbd>⌘↵</Kbd>, <Kbd>esc</Kbd>)}
        </span>
        <button type="button" onClick={onCancel} className={GHOST_BUTTON}>
          {words.cancel}
        </button>
        <button type="button" onClick={save} className={SMALL_BUTTON}>
          {words.keepThisFile}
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
  const words = useT().conflicts.content
  return (
    <div data-testid="edited-file">
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2 text-xs text-muted">
        <PencilIcon className="size-3.5" />
        {words.editedByHand}
        {markerLine !== null && (
          <span className="text-danger">{words.editedMarker(markerLine)}</span>
        )}
        <button type="button" onClick={onEdit} className={`${GHOST_BUTTON} ml-auto`}>
          {words.edit}
        </button>
        <button type="button" onClick={onDiscard} className={GHOST_BUTTON}>
          {words.discardEdit}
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
  const words = useT().conflicts.content
  const rows: { kind: 'same' | 'removed' | 'added'; text: string }[] = []
  for (const change of lineDiff(target, result)) {
    const kind = change.added ? 'added' : change.removed ? 'removed' : 'same'
    for (const text of change.value) rows.push({ kind, text })
  }
  const changed = rows.some((row) => row.kind !== 'same')
  return (
    <div data-testid="review-diff">
      <p className="px-3.5 py-2 text-xs text-muted">
        {words.reviewIntro(<span className="font-mono">{names.target}</span>)}
      </p>
      {!changed ? (
        <p className="px-3.5 pb-3 text-[13px] text-fg">{words.unchangedFile(names.short.target)}</p>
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
                    {row.kind === 'added'
                      ? words.added
                      : row.kind === 'removed'
                        ? words.removed
                        : ''}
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
