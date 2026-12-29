// What azdiffs knows about the files by itself (pure), whatever the AI tool answered: the
// ones where a small mistake can cost a lot and the ones the tool never saw.
import type { GuideFinding, GuideGroup, OtherFile } from './guide.ts'
import { type SensitiveKind, sensitiveKind } from './path-kinds.ts'

export interface SensitiveFile {
  path: string
  kind: SensitiveKind
}

/** The behavior's files worth opening although no finding is about them. */
export function sensitiveFiles(
  group: GuideGroup,
  findings: readonly GuideFinding[],
): SensitiveFile[] {
  return group.steps.flatMap(({ path }) => {
    const kind = sensitiveKind(path)
    return kind === null || findings.some((finding) => finding.path === path)
      ? []
      : [{ path, kind }]
  })
}

/** Files the AI tool never saw. Generated ones are left out on purpose, so they do not count. */
export function unseenCount(other: readonly OtherFile[]): number {
  return other.filter(({ skipped }) => skipped !== null && skipped !== 'generated').length
}
