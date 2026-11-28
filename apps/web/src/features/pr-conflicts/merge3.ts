// Three-way line merge for the Conflicts tab (pure). A file is split into clean regions (the
// same in both branches, or changed by one branch only) and conflict regions (changed by both,
// differently), the way Git reports them: edits on adjacent lines conflict too. Inside a
// conflict region the per-branch edits ("hunks") are kept, so the page can show what each
// branch changed, combine edits that touch different lines, and build a result from lines
// picked on either side.
import { diffArrays, diffWordsWithSpace } from 'diff'
import { messages } from '../../i18n/index.ts'

export type Side = 'source' | 'target'

/** An edit of one branch inside a conflict region: base lines [start, end) became `lines`. */
export interface Hunk {
  start: number
  end: number
  lines: string[]
}

export interface CleanRegion {
  kind: 'clean'
  /** Who changed it: nobody, one branch, or both the same way. */
  origin: 'unchanged' | 'source' | 'target' | 'both'
  lines: string[]
  /** 1-based line in the base where the region starts (0 when there is no base). */
  baseLine: number
}

export interface ConflictRegion {
  kind: 'conflict'
  /** Index among the file's conflict regions. */
  index: number
  base: string[]
  source: string[]
  target: string[]
  /** 1-based line in the base where the region starts (in the target for added files). */
  baseLine: number
  sourceHunks: Hunk[]
  targetHunks: Hunk[]
  /** False when the file has no common version (added on both sides). */
  hasBase: boolean
}

export type Region = CleanRegion | ConflictRegion

/** Where each line of `next` comes from in `base`: the base index, or -1 for a new line. */
function matches(base: readonly string[], next: readonly string[]): number[] {
  const baseToNext: number[] = new Array(base.length).fill(-1)
  let b = 0
  let n = 0
  for (const change of diffArrays(base as string[], next as string[])) {
    const count = change.count ?? change.value.length
    if (change.added) n += count
    else if (change.removed) b += count
    else {
      for (let k = 0; k < count; k++) baseToNext[b + k] = n + k
      b += count
      n += count
    }
  }
  return baseToNext
}

/** The edits that turn `base` into `next`, as hunks over base indexes. */
export function hunksOf(base: readonly string[], next: readonly string[]): Hunk[] {
  const hunks: Hunk[] = []
  let b = 0
  let current: Hunk | null = null
  for (const change of diffArrays(base as string[], next as string[])) {
    const count = change.count ?? change.value.length
    if (!change.added && !change.removed) {
      if (current !== null) hunks.push(current)
      current = null
      b += count
      continue
    }
    current ??= { start: b, end: b, lines: [] }
    if (change.removed) {
      b += count
      current.end = b
    } else {
      current.lines.push(...(change.value as string[]))
    }
  }
  if (current !== null) hunks.push(current)
  return hunks
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index])
}

/** Splits a file changed on both sides into clean and conflict regions. */
export function merge3(
  base: readonly string[],
  source: readonly string[],
  target: readonly string[],
): Region[] {
  const toSource = matches(base, source)
  const toTarget = matches(base, target)
  const regions: Region[] = []
  let conflicts = 0
  let unchanged: string[] = []
  let unchangedStart = 1

  const flushUnchanged = () => {
    if (unchanged.length > 0) {
      regions.push({
        kind: 'clean',
        origin: 'unchanged',
        lines: unchanged,
        baseLine: unchangedStart,
      })
    }
    unchanged = []
  }

  // Walk "stable" base lines (kept by both branches); between two of them is a chunk.
  let b = 0
  let s = 0
  let t = 0
  while (b <= base.length) {
    let next = b
    while (next < base.length && ((toSource[next] ?? -1) < 0 || (toTarget[next] ?? -1) < 0)) next++
    const sEnd = next < base.length ? (toSource[next] ?? source.length) : source.length
    const tEnd = next < base.length ? (toTarget[next] ?? target.length) : target.length
    const chunkBase = base.slice(b, next)
    const chunkSource = source.slice(s, sEnd)
    const chunkTarget = target.slice(t, tEnd)
    if (chunkBase.length > 0 || chunkSource.length > 0 || chunkTarget.length > 0) {
      const sourceSame = same(chunkSource, chunkBase)
      const targetSame = same(chunkTarget, chunkBase)
      if (sourceSame && targetSame) {
        // Nothing changed here (cannot happen between stable lines, kept for safety).
        if (unchanged.length === 0) unchangedStart = b + 1
        unchanged.push(...chunkBase)
      } else if (sourceSame || targetSame || same(chunkSource, chunkTarget)) {
        flushUnchanged()
        const origin = sourceSame ? 'target' : targetSame ? 'source' : 'both'
        regions.push({
          kind: 'clean',
          origin,
          lines: sourceSame ? chunkTarget : chunkSource,
          baseLine: b + 1,
        })
      } else {
        flushUnchanged()
        regions.push({
          kind: 'conflict',
          index: conflicts++,
          base: chunkBase,
          source: chunkSource,
          target: chunkTarget,
          baseLine: b + 1,
          sourceHunks: hunksOf(chunkBase, chunkSource),
          targetHunks: hunksOf(chunkBase, chunkTarget),
          hasBase: true,
        })
      }
    }
    if (next >= base.length) break
    if (unchanged.length === 0) unchangedStart = next + 1
    unchanged.push(base[next] ?? '')
    b = next + 1
    s = sEnd + 1
    t = tEnd + 1
  }
  flushUnchanged()
  return regions
}

/**
 * A file added on both sides (no common version): runs that are equal on both sides are
 * clean, every differing run is a conflict region without a base.
 */
export function merge2(source: readonly string[], target: readonly string[]): Region[] {
  const regions: Region[] = []
  let conflicts = 0
  let pendingSource: string[] = []
  let pendingTarget: string[] = []
  let targetLine = 1
  let pendingStart = 1
  const flush = () => {
    if (pendingSource.length === 0 && pendingTarget.length === 0) return
    regions.push({
      kind: 'conflict',
      index: conflicts++,
      base: [],
      source: pendingSource,
      target: pendingTarget,
      baseLine: pendingStart,
      sourceHunks: pendingSource.length > 0 ? [{ start: 0, end: 0, lines: pendingSource }] : [],
      targetHunks: pendingTarget.length > 0 ? [{ start: 0, end: 0, lines: pendingTarget }] : [],
      hasBase: false,
    })
    pendingSource = []
    pendingTarget = []
  }
  for (const change of diffArrays(source as string[], target as string[])) {
    const lines = change.value as string[]
    if (change.removed || change.added) {
      if (pendingSource.length === 0 && pendingTarget.length === 0) pendingStart = targetLine
      if (change.removed) pendingSource.push(...lines)
      else {
        pendingTarget.push(...lines)
        targetLine += lines.length
      }
      continue
    }
    flush()
    regions.push({ kind: 'clean', origin: 'both', lines, baseLine: 0 })
    targetLine += lines.length
  }
  flush()
  return regions
}

/** A conflicted file split into regions: three-way with a common version, else two-way. */
export function splitFile(
  base: readonly string[] | null,
  source: readonly string[],
  target: readonly string[],
): Region[] {
  return base === null ? merge2(source, target) : merge3(base, source, target)
}

/** The conflict regions of a split file. */
export function conflictRegions(regions: readonly Region[]): ConflictRegion[] {
  return regions.filter((region): region is ConflictRegion => region.kind === 'conflict')
}

// --- Inside a conflict region -------------------------------------------------------

/** A line of one side of a region, with whether that branch changed it. */
export interface SideLine {
  /** Index in the side's lines. */
  index: number
  text: string
  changed: boolean
  /** The base line it replaces, when one lines up with it (for word highlights). */
  baseText: string | null
}

/** The side's lines with the branch's edits marked (and paired with base lines). */
export function sideLines(region: ConflictRegion, side: Side): SideLine[] {
  const lines = side === 'source' ? region.source : region.target
  const hunks = side === 'source' ? region.sourceHunks : region.targetHunks
  const result: SideLine[] = []
  let b = 0
  let index = 0
  const pushUnchanged = (until: number) => {
    while (b < until) {
      result.push({ index, text: lines[index] ?? '', changed: false, baseText: null })
      b++
      index++
    }
  }
  for (const hunk of hunks) {
    pushUnchanged(hunk.start)
    hunk.lines.forEach((text, k) => {
      const paired = hunk.start + k < hunk.end ? (region.base[hunk.start + k] ?? null) : null
      result.push({ index, text, changed: true, baseText: paired })
      index++
    })
    b = hunk.end
  }
  pushUnchanged(region.base.length)
  return result
}

export type CombineResult = { ok: true; lines: ResultLine[] } | { ok: false; reason: string }

export interface ResultLine {
  text: string
  origin: Side | 'base' | 'edited'
}

function overlaps(a: Hunk, b: Hunk): boolean {
  if (a.start === a.end || b.start === b.end) return a.start <= b.end && b.start <= a.end
  return a.start < b.end && b.start < a.end
}

/**
 * Each branch's own edits on top of the base, when no base line was edited by both (Git
 * flags adjacent edits as a conflict; they can be combined). Otherwise the reason, naming the
 * first line both changed.
 */
export function combine(region: ConflictRegion): CombineResult {
  if (!region.hasBase) {
    return { ok: false, reason: messages().conflicts.combine.noBase }
  }
  for (const a of region.sourceHunks) {
    for (const b of region.targetHunks) {
      if (overlaps(a, b)) {
        const line = region.baseLine + Math.max(a.start, b.start)
        return { ok: false, reason: messages().conflicts.combine.sameLine(line) }
      }
    }
  }
  const edits = [
    ...region.sourceHunks.map((hunk) => ({ hunk, origin: 'source' as const })),
    ...region.targetHunks.map((hunk) => ({ hunk, origin: 'target' as const })),
  ].sort((x, y) => x.hunk.start - y.hunk.start || (x.origin === 'source' ? -1 : 1))
  const lines: ResultLine[] = []
  let b = 0
  for (const { hunk, origin } of edits) {
    while (b < hunk.start) lines.push({ text: region.base[b++] ?? '', origin: 'base' })
    for (const text of hunk.lines) lines.push({ text, origin })
    b = Math.max(b, hunk.end)
  }
  while (b < region.base.length) lines.push({ text: region.base[b++] ?? '', origin: 'base' })
  return { ok: true, lines }
}

/** Which changed lines of each side were picked (indexes into the side's lines). */
export interface LinePicks {
  source: readonly number[]
  target: readonly number[]
}

/**
 * The region built from picked lines. Each changed line lines up with a base position; at a
 * position with picks, the picks replace the base line (the source's first), elsewhere the
 * base line stays. Without a base, the picks in order ({source} first).
 */
export function pickedLines(region: ConflictRegion, picks: LinePicks): ResultLine[] {
  const placed: { position: number; order: number; line: ResultLine }[] = []
  const place = (side: Side) => {
    const hunks = side === 'source' ? region.sourceHunks : region.targetHunks
    const chosen = new Set(side === 'source' ? picks.source : picks.target)
    let index = 0
    let b = 0
    for (const hunk of hunks) {
      index += hunk.start - b
      hunk.lines.forEach((text, k) => {
        if (chosen.has(index)) {
          const position =
            hunk.start === hunk.end
              ? hunk.start - 0.5
              : hunk.start + Math.min(k, hunk.end - hunk.start - 1)
          placed.push({
            position,
            order: (side === 'source' ? 0 : 1) * 1e6 + index,
            line: { text, origin: side },
          })
        }
        index++
      })
      b = hunk.end
    }
  }
  place('source')
  place('target')
  if (!region.hasBase) {
    return placed.sort((x, y) => x.order - y.order).map((entry) => entry.line)
  }
  placed.sort((x, y) => x.position - y.position || x.order - y.order)
  const lines: ResultLine[] = []
  let cursor = 0
  const takeWhile = (test: (position: number) => boolean): ResultLine[] => {
    const taken: ResultLine[] = []
    while (cursor < placed.length) {
      const entry = placed[cursor]
      if (entry === undefined || !test(entry.position)) break
      taken.push(entry.line)
      cursor++
    }
    return taken
  }
  for (let b = 0; b <= region.base.length; b++) {
    // Lines inserted before base line b, then what replaces it (or the base line itself).
    lines.push(...takeWhile((position) => position < b))
    if (b === region.base.length) break
    const replacing = takeWhile((position) => position === b)
    if (replacing.length > 0) lines.push(...replacing)
    else lines.push({ text: region.base[b] ?? '', origin: 'base' })
  }
  return lines
}

/** Segments of a changed line: what this branch changed against the base, word by word. */
export interface WordSegment {
  text: string
  changed: boolean
}

export function wordChanges(baseText: string | null, text: string): WordSegment[] {
  if (baseText === null) return [{ text, changed: true }]
  const segments: WordSegment[] = []
  for (const part of diffWordsWithSpace(baseText, text)) {
    if (part.removed) continue
    const last = segments.at(-1)
    const changed = part.added === true
    if (last !== undefined && last.changed === changed) last.text += part.value
    else segments.push({ text: part.value, changed })
  }
  return segments
}

const KEY = /^\s*["']?([A-Za-z_][\w.-]*)["']?\s*[:=]/
const DECLARATION =
  /\b(?:function|def|class|const|let|var|fn|func|type|interface)\s+([A-Za-z_$][\w$]*)/

function keyOf(line: string): string | null {
  return KEY.exec(line)?.[1] ?? DECLARATION.exec(line)?.[1] ?? null
}

/** "Both branches changed `api_url`" when both first edits name the same key or symbol. */
export function regionTopic(region: ConflictRegion): string | null {
  const first = (side: Side) => sideLines(region, side).find((line) => line.changed)?.text ?? null
  const source = first('source')
  const target = first('target')
  if (source === null || target === null) return null
  const key = keyOf(source)
  return key !== null && key === keyOf(target) ? key : null
}
