// One conflict region: what each branch did, the choices, and the live result (Plan 013,
// principles 3–8). The card owns the decisions; this renders one region and reports intents.
import { type KeyboardEvent, type ReactNode, type RefObject, useId, useRef, useState } from 'react'
import { GHOST_BUTTON, SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { CheckIcon, PencilIcon, SwapIcon, UndoIcon } from '../../../components/ui/icons.tsx'
import { type Messages, useT } from '../../../i18n/index.ts'
import { type Decision, describeDecision, firstMarkerLine, regionResult } from '../choices.ts'
import {
  type ConflictRegion,
  combine,
  type ResultLine,
  regionTopic,
  type Side,
  sideLines,
  wordChanges,
} from '../merge3.ts'
import type { BranchNames } from '../wording.ts'
import { BranchChip, CodeRow, Kbd, lineText, OriginTag, ROW, Words } from './parts.tsx'

export interface RegionIntents {
  decide(decision: Decision): void
  toggleLine(side: Side, index: number): void
  focus(): void
  undo(): void
}

/** The radio choices of a region, in order. */
type ChoiceKey = 'combine' | 'source' | 'target' | 'both' | 'lines'

function checkedChoice(decision: Decision | undefined): ChoiceKey | null {
  if (decision === undefined || decision.kind === 'edited') return null
  return decision.kind
}

export function RegionView({
  region,
  count,
  decision,
  names,
  active,
  expanded,
  showOriginal,
  editing,
  canUndo,
  headerRef,
  intents,
  onToggleOriginal,
  onExpand,
  onEdit,
  onEditDone,
  auto,
}: {
  region: ConflictRegion
  /** Conflict regions in the file. */
  count: number
  decision: Decision | undefined
  names: BranchNames
  /** The region keys act on (the focus ring). */
  active: boolean
  /** Decided regions collapse to their result unless reopened. */
  expanded: boolean
  showOriginal: boolean
  editing: boolean
  canUndo: boolean
  headerRef: RefObject<HTMLHeadingElement | null>
  intents: RegionIntents
  onToggleOriginal(): void
  onExpand(): void
  onEdit(): void
  onEditDone(): void
  /** Decided by "Fill safe choices": shown with its reason until the user changes it. */
  auto?: string | undefined
}) {
  const t = useT()
  const words = t.conflicts.region
  const headingId = useId()
  const result = decision === undefined ? null : regionResult(region, decision)
  const decided = result !== null
  const combined = combine(region)
  const topic = regionTopic(region)
  const lines = rangeText(t, region)
  const title = decided ? describeDecision(decision as Decision, names.short) : null

  if (decided && !expanded && !editing) {
    return (
      <fieldset
        aria-labelledby={headingId}
        className="min-w-0 border-b border-border"
        data-testid={`conflict-region-${region.index}`}
        data-state="decided"
      >
        <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2">
          <CheckIcon className="size-3.5 text-added" />
          <h3
            id={headingId}
            ref={headerRef}
            tabIndex={-1}
            className="text-[13px] font-medium text-fg outline-none"
          >
            {lines}
            <span className="sr-only">{words.position(region.index + 1, count, true)}</span>
          </h3>
          <span className="text-xs text-muted">{title}</span>
          <button
            type="button"
            onClick={() => {
              onExpand()
              intents.focus()
            }}
            className={`${GHOST_BUTTON} ml-auto`}
          >
            {words.change}
          </button>
        </header>
        <ResultRows lines={result} names={names} startLine={region.baseLine} />
      </fieldset>
    )
  }

  return (
    <fieldset
      aria-labelledby={headingId}
      // Where the keys act, only when there is a choice of block. An outline is painted over the
      // block's rows (an inset shadow would be covered by their backgrounds).
      className={`min-w-0 border-b border-border ${active && count > 1 ? 'outline-2 -outline-offset-2 outline-[var(--azd-accent)]' : ''}`}
      data-testid={`conflict-region-${region.index}`}
      data-state={decided ? 'decided' : 'open'}
      onFocusCapture={intents.focus}
    >
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3.5 py-2">
        {decided ? (
          <CheckIcon className="size-3.5 text-added" />
        ) : (
          <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
        )}
        <h3
          id={headingId}
          ref={headerRef}
          tabIndex={-1}
          className="text-[13px] font-medium text-fg outline-none"
        >
          {lines}
          <span className="sr-only">{words.position(region.index + 1, count, decided)}</span>
        </h3>
        {auto !== undefined && (
          <span
            className="rounded-full border border-border bg-raised px-2 py-px text-xs text-fg"
            data-testid="auto-filled"
          >
            {t.conflicts.auto.label}
            <span className="text-muted"> · {auto}</span>
          </span>
        )}
        <span className={`text-xs text-muted ${auto === undefined ? '' : 'sr-only'}`}>
          {region.hasBase
            ? topic === null
              ? words.bothChanged
              : words.bothChangedTopic(<span className="font-mono text-fg">{topic}</span>)
            : words.differ}
        </span>
        {region.hasBase && (
          <button
            type="button"
            aria-pressed={showOriginal}
            onClick={onToggleOriginal}
            className={`${GHOST_BUTTON} ml-auto aria-pressed:text-fg`}
          >
            {showOriginal ? words.hideOriginal : words.showOriginal} <Kbd>o</Kbd>
          </button>
        )}
      </header>

      {showOriginal && region.hasBase && (
        <div className="border-t border-border bg-canvas" data-testid="conflict-original">
          <p className="px-3.5 pt-1.5 text-xs text-muted">{words.original}</p>
          <div className="pb-1">
            {region.base.length === 0 ? (
              <p className="px-3.5 pb-1 text-xs text-muted">{words.originalEmpty}</p>
            ) : (
              region.base.map((text, index) => (
                <CodeRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines of an immutable region.
                  key={index}
                  number={region.baseLine + index}
                  dim={true}
                  struck={true}
                >
                  {lineText(text)}
                </CodeRow>
              ))
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 border-t border-border @3xl:grid-cols-2">
        <SideColumn
          side="source"
          caption={words.sourceCaption}
          region={region}
          decision={decision}
          names={names}
          onToggle={(index) => intents.toggleLine('source', index)}
        />
        <SideColumn
          side="target"
          caption={words.targetCaption}
          region={region}
          decision={decision}
          names={names}
          onToggle={(index) => intents.toggleLine('target', index)}
        />
      </div>

      <Choices
        region={region}
        decision={decision}
        names={names}
        combineReason={combined.ok ? null : region.hasBase ? combined.reason : null}
        canCombine={combined.ok}
        onDecide={intents.decide}
        onEdit={onEdit}
      />

      <div className="mx-3.5 mb-3.5 overflow-hidden rounded-[8px] shadow-[0_0_0_1px_var(--azd-border-strong)]">
        <div className="flex items-center gap-2 bg-header px-3 py-1.5 text-xs text-muted">
          <span className="font-semibold text-fg">{words.result}</span>
          <span>{words.resultFor(<span className="font-mono">{names.target}</span>)}</span>
          <button
            type="button"
            onClick={intents.undo}
            disabled={!canUndo}
            className={`${GHOST_BUTTON} ml-auto h-6`}
          >
            <UndoIcon className="size-3.5" />
            {words.undo} <Kbd>⌘Z</Kbd>
          </button>
        </div>
        {editing ? (
          <RegionEditor
            initial={(result ?? editSeed(region)).map((line) => line.text)}
            onSave={(edited) => {
              intents.decide({ kind: 'edited', lines: edited })
              onEditDone()
            }}
            onCancel={onEditDone}
          />
        ) : result === null ? (
          <p className="bg-code px-3 py-2.5 text-xs text-muted" data-testid="conflict-result-empty">
            {words.resultEmpty}
          </p>
        ) : (
          <ResultRows lines={result} names={names} startLine={region.baseLine} />
        )}
      </div>
    </fieldset>
  )
}

/** The region's lines in the base (in the target for files added on both sides). */
function lineSpan(region: ConflictRegion): { first: number; count: number } {
  const size = region.hasBase ? region.base.length : region.target.length
  const start = region.baseLine
  return size <= 1 ? { first: Math.max(start, 1), count: size } : { first: start, count: size }
}

/** "Lines 5–6". */
function rangeText(t: Messages, region: ConflictRegion): string {
  const { first, count } = lineSpan(region)
  return t.conflicts.region.lines(first, count)
}

/** What the editor opens with when nothing is decided: both versions, the source first. */
function editSeed(region: ConflictRegion): ResultLine[] {
  return [
    ...region.source.map((text) => ({ text, origin: 'source' as const })),
    ...region.target.map((text) => ({ text, origin: 'target' as const })),
  ]
}

function SideColumn({
  side,
  caption,
  region,
  decision,
  names,
  onToggle,
}: {
  side: Side
  caption: string
  region: ConflictRegion
  decision: Decision | undefined
  names: BranchNames
  onToggle(index: number): void
}) {
  const words = useT().conflicts.region
  const lines = sideLines(region, side)
  const picked =
    decision?.kind === 'lines'
      ? new Set(side === 'source' ? decision.source : decision.target)
      : decision?.kind === side
        ? new Set(lines.filter((line) => line.changed).map((line) => line.index))
        : decision?.kind === 'both' || decision?.kind === 'combine'
          ? new Set(lines.filter((line) => line.changed).map((line) => line.index))
          : new Set<number>()
  return (
    <div className="min-w-0 border-border @3xl:[&+&]:border-l [&+&]:border-t @3xl:[&+&]:border-t-0">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-3 py-1.5 text-xs text-muted">
        <BranchChip side={side} names={names} />
        <span>{caption}</span>
      </div>
      <div className="bg-code py-0.5">
        {lines.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-muted">{words.removedLines}</p>
        ) : (
          lines.map((line) =>
            line.changed ? (
              <label
                key={line.index}
                className={`grid min-h-6 cursor-pointer grid-cols-[2.75rem_minmax(0,1fr)] items-start font-mono text-xs leading-6 text-fg ${ROW[side]}`}
              >
                <span className="flex h-6 items-center justify-end pr-2.5">
                  <input
                    type="checkbox"
                    checked={picked.has(line.index)}
                    onChange={() => onToggle(line.index)}
                    aria-label={words.pick(names[side], line.text.trim() || words.emptyLineName)}
                    className={`size-3.5 ${side === 'source' ? 'accent-[var(--azd-side-source)]' : 'accent-[var(--azd-side-target)]'}`}
                  />
                </span>
                <span className="pr-3 break-words whitespace-pre-wrap">
                  {line.text.length === 0 ? (
                    <span className="text-muted">{words.emptyLine}</span>
                  ) : (
                    <Words segments={wordChanges(line.baseText, line.text)} side={side} />
                  )}
                </span>
              </label>
            ) : (
              <CodeRow key={line.index} dim={true} tagless={true}>
                {lineText(line.text)}
                <span className="ml-2 font-sans text-[11px]">{words.unchanged}</span>
              </CodeRow>
            ),
          )
        )}
      </div>
    </div>
  )
}

function Choices({
  region,
  decision,
  names,
  canCombine,
  combineReason,
  onDecide,
  onEdit,
}: {
  region: ConflictRegion
  decision: Decision | undefined
  names: BranchNames
  canCombine: boolean
  combineReason: string | null
  onDecide(decision: Decision): void
  onEdit(): void
}) {
  const t = useT()
  const words = t.conflicts.region
  const checked = checkedChoice(decision)
  const span = lineSpan(region)
  const bothFirst: Side = decision?.kind === 'both' ? decision.first : 'source'
  const picks = decision?.kind === 'lines' ? decision.source.length + decision.target.length : 0
  const options: {
    key: ChoiceKey
    label: ReactNode
    name: string
    hint?: string
    decision: Decision
  }[] = [
    ...(canCombine
      ? [
          {
            key: 'combine' as const,
            label: (
              <>
                {words.combine}
                <span className="rounded-full bg-[var(--azd-selected)] px-1.5 text-[11px] font-normal text-muted">
                  {words.recommended}
                </span>
              </>
            ),
            name: words.combineName,
            hint: 'c',
            decision: { kind: 'combine' } as const,
          },
        ]
      : []),
    {
      key: 'source',
      label: words.side(names.short.source),
      name: words.sideName(names.short.source, names.source),
      hint: '1',
      decision: { kind: 'source' },
    },
    {
      key: 'target',
      label: words.side(names.short.target),
      name: words.sideName(names.short.target, names.target),
      hint: '2',
      decision: { kind: 'target' },
    },
    {
      key: 'both',
      label: words.both,
      name: words.bothName(names[bothFirst]),
      hint: '3',
      decision: { kind: 'both', first: bothFirst },
    },
    // Reached by ticking lines, never chosen directly: shown checked while it applies.
    ...(checked === 'lines' && decision !== undefined
      ? [
          {
            key: 'lines' as const,
            label: words.picked(picks),
            name: words.picked(picks),
            decision,
          },
        ]
      : []),
  ]
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const focusable = Math.max(
    0,
    options.findIndex((option) => option.key === checked),
  )
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = buttons.current.indexOf(document.activeElement as HTMLButtonElement)
    if (index < 0) return
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % options.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = (index - 1 + options.length) % options.length
    if (next === null) return
    event.preventDefault()
    buttons.current[next]?.focus()
  }
  return (
    <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
      <div
        role="radiogroup"
        aria-label={words.resolve(span.first, span.count)}
        onKeyDown={onKeyDown}
        className="flex flex-wrap items-center gap-2"
      >
        {options.map((option, index) => (
          // biome-ignore lint/a11y/useSemanticElements: a radio group of buttons (WAI-ARIA pattern), each with its key hint.
          <button
            key={option.key}
            ref={(element) => {
              buttons.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={checked === option.key}
            aria-label={option.name}
            tabIndex={index === focusable ? 0 : -1}
            onClick={() => {
              if (option.key !== 'lines') onDecide(option.decision)
            }}
            className={`${SMALL_BUTTON} h-7 gap-1.5 bg-surface px-2.5 text-[12.5px] aria-checked:border-border-strong aria-checked:bg-[var(--azd-selected)] aria-checked:text-fg-strong`}
            data-testid={`choice-${option.key}`}
          >
            {checked === option.key && <CheckIcon className="size-3" />}
            {option.label}
            {option.hint !== undefined && <Kbd>{option.hint}</Kbd>}
          </button>
        ))}
      </div>
      {decision?.kind === 'both' && (
        <button
          type="button"
          onClick={() =>
            onDecide({ kind: 'both', first: decision.first === 'source' ? 'target' : 'source' })
          }
          className={`${GHOST_BUTTON} h-7`}
          data-testid="swap-order"
        >
          <SwapIcon className="size-3.5" />
          {words.first(names.short[decision.first === 'source' ? 'target' : 'source'])}
        </button>
      )}
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <button type="button" onClick={onEdit} className={`${GHOST_BUTTON} h-7`}>
        <PencilIcon className="size-3.5" />
        {words.editResult} <Kbd>e</Kbd>
      </button>
      {combineReason !== null && (
        <span className="ml-auto text-xs text-muted" data-testid="combine-reason">
          {t.conflicts.combine.cannot(combineReason)}
        </span>
      )}
    </div>
  )
}

export function ResultRows({
  lines,
  names,
  startLine,
}: {
  lines: readonly ResultLine[]
  names: BranchNames
  startLine: number
}) {
  const t = useT()
  if (lines.length === 0) {
    return (
      <p className="bg-code px-3 py-2 text-xs text-muted" data-testid="conflict-result">
        {t.conflicts.region.noLines}
      </p>
    )
  }
  return (
    <div className="bg-code py-0.5" data-testid="conflict-result">
      {lines.map((line, index) => (
        <CodeRow
          // biome-ignore lint/suspicious/noArrayIndexKey: a rendered, immutable result.
          key={index}
          number={startLine > 0 ? startLine + index : undefined}
          tone={line.origin === 'source' || line.origin === 'target' ? ROW[line.origin] : ''}
          tag={<OriginTag origin={line.origin} names={names} />}
        >
          {lineText(line.text)}
        </CodeRow>
      ))}
    </div>
  )
}

function RegionEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string[]
  onSave(lines: string[]): void
  onCancel(): void
}) {
  const words = useT().conflicts.region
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
    <div className="space-y-2 bg-code p-2.5">
      <label htmlFor={id} className="sr-only">
        {words.editorLabel}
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
        // biome-ignore lint/a11y/noAutofocus: opened on request (e / Edit result); typing starts here.
        autoFocus={true}
        spellCheck={false}
        rows={Math.min(16, Math.max(3, initial.length + 1))}
        aria-describedby={problem === null ? undefined : `${id}-problem`}
        className="w-full resize-y rounded-[7px] border border-border bg-canvas px-2.5 py-2 font-mono text-xs leading-6 text-fg focus:border-[var(--azd-focus)] focus:outline-none"
        data-testid="region-editor"
      />
      {problem !== null && (
        <p id={`${id}-problem`} role="alert" className="text-xs text-danger">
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
          {words.applyResult}
        </button>
      </div>
    </div>
  )
}
