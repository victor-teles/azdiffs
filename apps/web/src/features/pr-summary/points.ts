// The points of a review (pure): the changed lines a reviewer may want to raise with the
// author, one point per line with everything the analysis says about it. What azdiffs knows
// by itself stays next to them, whatever the AI tool answered: the files it never saw, the
// ones in no behavior, and those where a small mistake can cost a lot.
import { type CitedLine, lineId } from './changed-lines.ts'
import {
  type GuideFinding,
  type GuideGroup,
  type LineToRead,
  type OtherFile,
  type ReviewGuide,
  TOPICS,
} from './guide.ts'
import { type SensitiveKind, sensitiveKind } from './path-kinds.ts'

/** At least one finding, or a line that is worth reading. */
export interface Point {
  /** The line's `lineId`. */
  id: string
  line: CitedLine
  /** Most serious first. */
  findings: GuideFinding[]
  toRead: LineToRead | null
}

/** One behavior's points: by its most serious finding, then the lines to read by topic. */
export function pointsOf(guide: ReviewGuide, groupId: string): Point[] {
  const points = new Map<string, Point>()
  const at = (line: CitedLine): Point => {
    const id = lineId(line)
    const { path, side, quote } = line
    const created = { id, line: { path, side, line: line.line, quote }, findings: [], toRead: null }
    const point = points.get(id) ?? created
    points.set(id, point)
    return point
  }
  for (const finding of guide.findings) {
    if (finding.groupId === groupId) at(finding).findings.push(finding)
  }
  for (const topic of TOPICS) {
    for (const line of guide.linesToRead) {
      if (line.groupId !== groupId || line.topic !== topic) continue
      const point = at(line)
      point.toRead ??= line
    }
  }
  return [...points.values()]
}

export interface SensitiveFile {
  path: string
  kind: SensitiveKind
}

/** The behavior's files worth opening although no point is about them. */
export function sensitiveFiles(group: GuideGroup, points: readonly Point[]): SensitiveFile[] {
  return group.steps.flatMap(({ path }) => {
    const kind = sensitiveKind(path)
    return kind === null || points.some((point) => point.line.path === path) ? [] : [{ path, kind }]
  })
}

/** Files the AI tool never saw. Generated ones are left out on purpose, so they do not count. */
export function unseenCount(other: readonly OtherFile[]): number {
  return other.filter(({ skipped }) => skipped !== null && skipped !== 'generated').length
}
