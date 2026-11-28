// "Fill safe choices" (pure): decisions azdiffs may pre-fill because one rule says what the
// result must be. They are never saved on their own: the user reviews them (they stay open and
// marked) and saves with Mark resolved. A line both branches changed differently is never
// filled: only the user knows which value the target should keep.
import { type Decision, type FileChoices, regionResult } from './choices.ts'
import { type ConflictRegion, combine, type Side } from './merge3.ts'

export type SafeReason =
  /** Each branch changed lines the other did not touch: combine them. */
  | 'different-lines'
  /** Both branches made the same change; only whitespace differs: keep the target's. */
  | 'same-change'
  /** One branch only changed whitespace, the other changed content: keep the content. */
  | 'formatting-only'

export interface AutoMark {
  reason: SafeReason
  /** For `formatting-only`: the branch whose whitespace change was dropped. */
  dropped: Side | null
}

export interface SafeChoice extends AutoMark {
  decision: Decision
}

/** A line with all whitespace removed (Git's `-w`). */
const bare = (lines: readonly string[]) => lines.map((line) => line.replace(/\s+/g, ''))
const sameBare = (a: readonly string[], b: readonly string[]) => {
  const x = bare(a)
  const y = bare(b)
  return x.length === y.length && x.every((line, index) => line === y[index])
}

/** The safe decision for a region, or null when the user has to decide. */
export function safeChoice(region: ConflictRegion): SafeChoice | null {
  if (combine(region).ok) {
    return { decision: { kind: 'combine' }, reason: 'different-lines', dropped: null }
  }
  if (sameBare(region.source, region.target)) {
    return { decision: { kind: 'target' }, reason: 'same-change', dropped: null }
  }
  if (!region.hasBase) return null
  const sourceFormatting = sameBare(region.source, region.base)
  const targetFormatting = sameBare(region.target, region.base)
  if (sourceFormatting && !targetFormatting) {
    return { decision: { kind: 'target' }, reason: 'formatting-only', dropped: 'source' }
  }
  if (targetFormatting && !sourceFormatting) {
    return { decision: { kind: 'source' }, reason: 'formatting-only', dropped: 'target' }
  }
  return null
}

export interface SafeFill extends SafeChoice {
  region: number
}

/** Safe decisions for the regions still undecided (none while a whole-file choice or edit holds). */
export function safeFills(regions: readonly ConflictRegion[], choices: FileChoices): SafeFill[] {
  if (choices.wholeFile !== null || choices.fileEdit !== null) return []
  const fills: SafeFill[] = []
  for (const region of regions) {
    const current = choices.decisions[region.index]
    if (current !== undefined && regionResult(region, current) !== null) continue
    const safe = safeChoice(region)
    if (safe !== null) fills.push({ ...safe, region: region.index })
  }
  return fills
}
