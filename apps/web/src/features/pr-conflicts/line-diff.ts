// Line diffs for the Conflicts tab (pure). jsdiff's Myers diff costs O(N·D): on a lockfile with
// thousands of changed lines it took seconds and froze the page. Large inputs are first cut
// at anchors, lines that appear once in each version, in the same order (patience diff, as
// Git's `--patience`), and only the short stretches between anchors go through Myers. Small
// inputs keep the plain Myers diff, so their results do not change.
import { diffArrays } from 'diff'

/** One run of a line diff, shaped like jsdiff's `ArrayChange`. */
export interface LineChange {
  value: string[]
  count: number
  added: boolean
  removed: boolean
}

/** Below this many lines (both versions together), the plain Myers diff is fast enough. */
export const ANCHOR_THRESHOLD = 2000

function myers(a: readonly string[], b: readonly string[]): LineChange[] {
  return diffArrays(a as string[], b as string[]).map((change) => ({
    value: change.value as string[],
    count: change.count ?? change.value.length,
    added: change.added === true,
    removed: change.removed === true,
  }))
}

/** Appends a run, merging it into the previous run of the same kind. */
function push(out: LineChange[], kind: 'same' | 'added' | 'removed', lines: readonly string[]) {
  if (lines.length === 0) return
  const added = kind === 'added'
  const removed = kind === 'removed'
  const last = out.at(-1)
  if (last !== undefined && last.added === added && last.removed === removed) {
    last.value.push(...lines)
    last.count += lines.length
    return
  }
  out.push({ value: [...lines], count: lines.length, added, removed })
}

function append(out: LineChange[], changes: readonly LineChange[]) {
  for (const change of changes) {
    push(out, change.added ? 'added' : change.removed ? 'removed' : 'same', change.value)
  }
}

/**
 * Pairs `[aIndex, bIndex]` of lines that occur exactly once in `a` and once in `b`, keeping
 * the longest run in the same order in both (patience sorting).
 */
export function uniqueAnchors(a: readonly string[], b: readonly string[]): [number, number][] {
  const counts = new Map<string, { a: number; b: number; aIndex: number; bIndex: number }>()
  a.forEach((line, index) => {
    const entry = counts.get(line)
    if (entry === undefined) counts.set(line, { a: 1, b: 0, aIndex: index, bIndex: -1 })
    else entry.a++
  })
  b.forEach((line, index) => {
    const entry = counts.get(line)
    if (entry === undefined) return
    entry.b++
    entry.bIndex = index
  })
  const pairs: [number, number][] = []
  for (const entry of counts.values()) {
    if (entry.a === 1 && entry.b === 1) pairs.push([entry.aIndex, entry.bIndex])
  }
  pairs.sort((x, y) => x[0] - y[0])
  // Longest increasing subsequence on the b index.
  const tails: number[] = []
  const previous = new Array<number>(pairs.length).fill(-1)
  pairs.forEach(([, bIndex], index) => {
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >> 1
      if ((pairs[tails[middle] as number] as [number, number])[1] < bIndex) low = middle + 1
      else high = middle
    }
    if (low > 0) previous[index] = tails[low - 1] as number
    tails[low] = index
  })
  const result: [number, number][] = []
  let cursor = tails.at(-1) ?? -1
  while (cursor !== -1) {
    result.push(pairs[cursor] as [number, number])
    cursor = previous[cursor] as number
  }
  return result.reverse()
}

/** The line diff of `a` → `b`: runs of kept, removed and added lines, in order. */
export function lineDiff(a: readonly string[], b: readonly string[]): LineChange[] {
  if (a.length + b.length < ANCHOR_THRESHOLD) return myers(a, b)
  const out: LineChange[] = []
  // A shared start and end need no diff at all.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  push(out, 'same', a.slice(0, start))
  const middleA = a.slice(start, endA)
  const middleB = b.slice(start, endB)
  let i = 0
  let j = 0
  for (const [anchorA, anchorB] of uniqueAnchors(middleA, middleB)) {
    append(out, myers(middleA.slice(i, anchorA), middleB.slice(j, anchorB)))
    push(out, 'same', [middleA[anchorA] as string])
    i = anchorA + 1
    j = anchorB + 1
  }
  append(out, myers(middleA.slice(i), middleB.slice(j)))
  push(out, 'same', a.slice(endA))
  return out
}
