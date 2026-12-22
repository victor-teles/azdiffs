// "Read this in code" (pure): the changed lines and files of the whole pull request that a
// person should read even when the stories look right. The AI tool can only add to it. What
// azdiffs knows by itself always stays: serious findings, files the tool never saw, files
// in no behavior, and files where a small mistake can cost a lot.
import { lineId } from './changed-lines.ts'
import type { SkipReason } from './collect.ts'
import { type GuideFinding, type LineToRead, type ReviewGuide, TOPICS } from './guide.ts'
import { type SensitiveKind, sensitiveKind } from './path-kinds.ts'

/** `id` is the line's `lineId`, or the file's path. */
export type MustRead = { id: string } & (
  | { kind: 'finding'; finding: GuideFinding }
  | { kind: 'line'; line: LineToRead }
  | { kind: 'unseen'; path: string; reason: Exclude<SkipReason, 'generated'> }
  | { kind: 'sensitive'; path: string; sensitive: SensitiveKind }
  /** `path` is the first of them, in tree order. */
  | { kind: 'ungrouped'; path: string; count: number }
)

/** Files with source text first: pictures are looked at, not read. */
const UNSEEN_ORDER = ['too-large', 'over-budget', 'unavailable', 'binary'] as const

/**
 * One row per line or file, the most specific reason first. `findings` are the ones the
 * reviewer has neither checked nor dismissed.
 */
export function mustRead(guide: ReviewGuide, findings: readonly GuideFinding[]): MustRead[] {
  const rows = new Map<string, MustRead>()
  const covered = new Set<string>()
  const add = (row: MustRead, path: string) => {
    if (rows.has(row.id)) return
    rows.set(row.id, row)
    covered.add(path)
  }
  for (const finding of findings) {
    if (finding.impact === 'high') {
      add({ id: lineId(finding), kind: 'finding', finding }, finding.path)
    }
  }
  for (const topic of TOPICS) {
    for (const line of guide.linesToRead) {
      if (line.topic === topic) add({ id: lineId(line), kind: 'line', line }, line.path)
    }
  }
  for (const reason of UNSEEN_ORDER) {
    for (const { path, skipped } of guide.other) {
      if (skipped === reason) add({ id: path, kind: 'unseen', path, reason }, path)
    }
  }
  const generated = new Set(
    guide.other.filter((file) => file.skipped === 'generated').map((file) => file.path),
  )
  const grouped = guide.groups.flatMap((group) => group.steps.map((step) => step.path))
  for (const path of [...grouped, ...guide.other.map((file) => file.path)]) {
    if (covered.has(path) || generated.has(path)) continue
    const sensitive = sensitiveKind(path)
    if (sensitive !== null) add({ id: path, kind: 'sensitive', path, sensitive }, path)
  }
  const ungrouped = guide.other.filter(({ path }) => !covered.has(path) && !generated.has(path))
  const first = ungrouped[0]
  if (first !== undefined) {
    const { path } = first
    add({ id: path, kind: 'ungrouped', path, count: ungrouped.length }, path)
  }
  return [...rows.values()]
}
