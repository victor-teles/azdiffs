// The decisions for one conflicted file (pure): a choice per conflict region, or a whole-file
// choice, or a hand-edited file, with an undo stack. The page renders this state and sends
// keys to `reduce`; `fileResult` turns it into the merged file.
import { messages } from '../../i18n/index.ts'
import {
  type ConflictRegion,
  combine,
  pickedLines,
  type Region,
  type ResultLine,
  type Side,
} from './merge3.ts'
import type { AutoMark, SafeFill } from './safe.ts'

export type Decision =
  | { kind: 'combine' }
  | { kind: 'source' }
  | { kind: 'target' }
  | { kind: 'both'; first: Side }
  /** Indexes of picked changed lines on each side. */
  | { kind: 'lines'; source: number[]; target: number[] }
  | { kind: 'edited'; lines: string[] }

export interface FileChoices {
  /** Per conflict region index. */
  decisions: Readonly<Record<number, Decision>>
  /** "Use {side}'s file": the whole file from one branch, sent without content. */
  wholeFile: Side | null
  /** The whole merged file edited by hand (lines), replacing every region decision. */
  fileEdit: string[] | null
  /** Regions filled by "Fill safe choices", until the user changes them. */
  auto?: Readonly<Record<number, AutoMark>>
}

export interface ChoicesState {
  current: FileChoices
  /** Earlier states, newest last. */
  history: FileChoices[]
}

export type ChoiceAction =
  | { type: 'decide'; region: number; decision: Decision }
  /** One decision for several regions (every conflict left), undone in one step. */
  | { type: 'decide-many'; regions: readonly number[]; decision: Decision }
  | { type: 'toggle-line'; region: number; side: Side; index: number }
  | { type: 'whole-file'; side: Side | null }
  | { type: 'edit-file'; lines: string[] | null }
  | { type: 'fill'; fills: readonly SafeFill[] }
  | { type: 'reset' }
  | { type: 'undo' }

export const EMPTY_CHOICES: FileChoices = { decisions: {}, wholeFile: null, fileEdit: null }
const HISTORY_LIMIT = 100

export function initialChoices(current: FileChoices = EMPTY_CHOICES): ChoicesState {
  return { current, history: [] }
}

function step(state: ChoicesState, next: FileChoices): ChoicesState {
  // No marks, no key: a state without auto-filled regions is the same as one never filled.
  const { auto, ...rest } = next
  const current = auto !== undefined && Object.keys(auto).length > 0 ? next : rest
  return { current, history: [...state.history, state.current].slice(-HISTORY_LIMIT) }
}

export function reduce(state: ChoicesState, action: ChoiceAction): ChoicesState {
  const { current } = state
  switch (action.type) {
    case 'decide':
      return step(state, {
        decisions: { ...current.decisions, [action.region]: action.decision },
        wholeFile: null,
        fileEdit: null,
        auto: without(current.auto, action.region),
      })
    case 'decide-many': {
      if (action.regions.length === 0) return state
      const decisions = { ...current.decisions }
      const auto = { ...current.auto }
      for (const region of action.regions) {
        decisions[region] = action.decision
        delete auto[region]
      }
      return step(state, { decisions, wholeFile: null, fileEdit: null, auto })
    }
    case 'fill': {
      if (action.fills.length === 0) return state
      const decisions = { ...current.decisions }
      const auto = { ...current.auto }
      for (const fill of action.fills) {
        decisions[fill.region] = fill.decision
        auto[fill.region] = { reason: fill.reason, dropped: fill.dropped }
      }
      return step(state, { decisions, wholeFile: null, fileEdit: null, auto })
    }
    case 'toggle-line': {
      const previous = current.decisions[action.region]
      const picks =
        previous?.kind === 'lines'
          ? { source: previous.source, target: previous.target }
          : { source: [], target: [] }
      const list = picks[action.side]
      const toggled = list.includes(action.index)
        ? list.filter((index) => index !== action.index)
        : [...list, action.index].sort((a, b) => a - b)
      const next = { ...picks, [action.side]: toggled }
      const decisions = { ...current.decisions }
      if (next.source.length === 0 && next.target.length === 0) delete decisions[action.region]
      else decisions[action.region] = { kind: 'lines', ...next }
      return step(state, {
        decisions,
        wholeFile: null,
        fileEdit: null,
        auto: without(current.auto, action.region),
      })
    }
    case 'whole-file':
      return step(state, { ...current, wholeFile: action.side, fileEdit: null, auto: {} })
    case 'edit-file':
      return step(state, { ...current, wholeFile: null, fileEdit: action.lines, auto: {} })
    case 'reset':
      return step(state, EMPTY_CHOICES)
    case 'undo': {
      const previous = state.history.at(-1)
      if (previous === undefined) return state
      return { current: previous, history: state.history.slice(0, -1) }
    }
  }
}

function without(
  auto: Readonly<Record<number, AutoMark>> | undefined,
  region: number,
): Record<number, AutoMark> {
  const copy = { ...auto }
  delete copy[region]
  return copy
}

/** The first region whose decision differs between two states (what an undo touches). */
export function changedRegion(before: FileChoices, after: FileChoices): number | null {
  const regions = new Set([
    ...Object.keys(before.decisions).map(Number),
    ...Object.keys(after.decisions).map(Number),
  ])
  for (const region of [...regions].sort((a, b) => a - b)) {
    if (JSON.stringify(before.decisions[region]) !== JSON.stringify(after.decisions[region])) {
      return region
    }
  }
  return null
}

/** The region's result for a decision, or null when the decision cannot apply. */
export function regionResult(region: ConflictRegion, decision: Decision): ResultLine[] | null {
  switch (decision.kind) {
    case 'combine': {
      const combined = combine(region)
      return combined.ok ? combined.lines : null
    }
    case 'source':
      return region.source.map((text) => ({ text, origin: 'source' }))
    case 'target':
      return region.target.map((text) => ({ text, origin: 'target' }))
    case 'both': {
      const source = region.source.map((text) => ({ text, origin: 'source' as const }))
      const target = region.target.map((text) => ({ text, origin: 'target' as const }))
      return decision.first === 'source' ? [...source, ...target] : [...target, ...source]
    }
    case 'lines':
      return pickedLines(region, decision)
    case 'edited':
      return decision.lines.map((text) => ({ text, origin: 'edited' }))
  }
}

export interface FileResult {
  lines: ResultLine[]
  /** Conflict regions without a decision. */
  undecided: number[]
}

/**
 * The merged file: the side's file, the edited file, or the regions put together (undecided
 * regions as Git-style markers, so an editor shows them and saving is refused).
 */
export function fileResult(
  regions: readonly Region[],
  choices: FileChoices,
  sides: { source: readonly string[]; target: readonly string[]; labels: Record<Side, string> },
): FileResult {
  if (choices.wholeFile !== null) {
    const side = choices.wholeFile
    return { lines: sides[side].map((text) => ({ text, origin: side })), undecided: [] }
  }
  if (choices.fileEdit !== null) {
    return { lines: choices.fileEdit.map((text) => ({ text, origin: 'edited' })), undecided: [] }
  }
  const lines: ResultLine[] = []
  const undecided: number[] = []
  for (const region of regions) {
    if (region.kind === 'clean') {
      const origin: ResultLine['origin'] =
        region.origin === 'source' || region.origin === 'target' ? region.origin : 'base'
      lines.push(...region.lines.map((text) => ({ text, origin })))
      continue
    }
    const decision = choices.decisions[region.index]
    const result = decision === undefined ? null : regionResult(region, decision)
    if (result === null) {
      undecided.push(region.index)
      lines.push(...markers(region, sides.labels))
    } else {
      lines.push(...result)
    }
  }
  return { lines, undecided }
}

function markers(region: ConflictRegion, labels: Record<Side, string>): ResultLine[] {
  return [
    { text: `<<<<<<< ${labels.source}`, origin: 'edited' },
    ...region.source.map((text) => ({ text, origin: 'source' as const })),
    { text: '=======', origin: 'edited' },
    ...region.target.map((text) => ({ text, origin: 'target' as const })),
    { text: `>>>>>>> ${labels.target}`, origin: 'edited' },
  ]
}

const MARKER = /^(<{7} |={7}$|>{7} )/

/** The 1-based line of the first Git conflict marker left, or null. */
export function firstMarkerLine(lines: readonly string[]): number | null {
  const index = lines.findIndex((line) => MARKER.test(line))
  return index < 0 ? null : index + 1
}

/** The next undecided region after `from` (wrapping), or null when all are decided. */
export function nextUndecided(
  regions: readonly ConflictRegion[],
  choices: FileChoices,
  from: number,
): number | null {
  if (choices.wholeFile !== null || choices.fileEdit !== null) return null
  const open = regions
    .filter((region) => {
      const decision = choices.decisions[region.index]
      return decision === undefined || regionResult(region, decision) === null
    })
    .map((region) => region.index)
  return open.find((index) => index > from) ?? open[0] ?? null
}

/** Whether every region has a decision that applies (or a whole-file choice or edit). */
export function isComplete(regions: readonly ConflictRegion[], choices: FileChoices): boolean {
  return nextUndecided(regions, choices, -1) === null
}

/** How a decision reads in a collapsed region header. */
export function describeDecision(decision: Decision, labels: Record<Side, string>): string {
  const words = messages().conflicts.decision
  switch (decision.kind) {
    case 'combine':
      return words.combine
    case 'source':
      return words.used(labels.source)
    case 'target':
      return words.used(labels.target)
    case 'both':
      return words.both(labels[decision.first])
    case 'lines':
      return words.lines(decision.source.length + decision.target.length)
    case 'edited':
      return words.edited
  }
}
