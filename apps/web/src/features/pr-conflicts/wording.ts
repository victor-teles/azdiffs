// How the Conflicts tab names things (pure). Branches, never "ours/theirs" or "source/target"
// alone (Plan 013, principle 1).
import type { Conflict } from '@azdiffs/azure-devops'
import { formatShortDate } from '../../i18n/format.ts'
import { messages } from '../../i18n/index.ts'
import type { Side } from './merge3.ts'
import type { AutoMark } from './safe.ts'

export interface BranchNames {
  /** Full branch names, e.g. `scratch/feature`. */
  source: string
  target: string
  /** One-letter chips: the first letter of each name's last segment, or S and T if equal. */
  letters: Record<Side, string>
  /** The last path segment, for short labels ("Use feature"). */
  short: Record<Side, string>
}

function lastSegment(branch: string): string {
  const parts = branch.split('/').filter((part) => part.length > 0)
  return parts.at(-1) ?? branch
}

function firstLetter(name: string): string {
  const letter = Array.from(name).find((character) => /\p{L}|\p{N}/u.test(character))
  return (letter ?? '?').toUpperCase()
}

export function branchNames(source: string, target: string): BranchNames {
  const shortSource = lastSegment(source)
  let shortTarget = lastSegment(target)
  if (shortTarget === shortSource) shortTarget = target
  const sourceLetter = firstLetter(shortSource)
  const targetLetter = firstLetter(lastSegment(target))
  const clash = sourceLetter === targetLetter
  return {
    source,
    target,
    letters: { source: clash ? 'S' : sourceLetter, target: clash ? 'T' : targetLetter },
    short: { source: shortSource, target: shortTarget },
  }
}

/** The conflict's kind in words, naming branches by their short names. */
export function conflictTypeText(conflict: Conflict, names: BranchNames): string {
  const { source, target } = names.short
  const type = messages().conflicts.type
  switch (conflict.type) {
    case 'editEdit':
      return type.editEdit
    case 'addAdd':
      return type.addAdd
    case 'editDelete':
      return type.editDelete(source, target)
    case 'deleteEdit':
      return type.deleteEdit(source, target)
    case 'rename1to2':
      return type.rename1to2
    case 'rename2to1':
      return type.rename2to1
    case 'renameRename':
      return type.renameRename
    case 'renameAdd':
      return type.renameAdd(source, target)
    case 'addRename':
      return type.addRename(source, target)
    case 'renameDelete':
      return type.renameDelete(source, target)
    case 'deleteRename':
      return type.deleteRename(source, target)
    case 'directoryFile':
    case 'fileDirectory':
    case 'directoryChild':
      return type.fileAndFolder
    case 'none':
      return type.unreadable
  }
}

/** A longer explanation for conflicts azdiffs leaves to Azure DevOps. */
export function unsupportedDetail(conflict: Conflict, names: BranchNames): string {
  if (conflict.kind !== 'unsupported') return ''
  const name = (path: string | null) => (path === null ? null : (path.split('/').at(-1) ?? path))
  const source = name(conflict.sourceNewPath)
  const target = name(conflict.targetNewPath)
  if (conflict.type === 'rename1to2' && source !== null && target !== null) {
    return messages().conflicts.type.renamedApart(
      names.short.source,
      source,
      names.short.target,
      target,
    )
  }
  return conflictTypeText(conflict, names)
}

/** How a saved resolution reads ("Kept feature's version"), or null when there is none. */
export function resolutionText(conflict: Conflict, names: BranchNames): string | null {
  const { source, target } = names.short
  const words = messages().conflicts.resolution
  if (conflict.kind === 'content') {
    switch (conflict.mergeType) {
      case 'takeSourceContent':
        return words.usedFile(source)
      case 'takeTargetContent':
        return words.usedFile(target)
      case 'userMerged':
      case 'autoMerged':
        return words.merged
      case 'undecided':
        return null
    }
  }
  if (conflict.kind === 'pickOne') {
    if (conflict.action === 'undecided') return null
    const keeps = (conflict.type === 'editDelete') === (conflict.action === 'pickSourceAction')
    if (keeps) {
      const owner = conflict.type === 'editDelete' ? source : target
      return words.keptFile(owner)
    }
    return words.deletedFile
  }
  if (conflict.kind === 'rename') {
    const name = (path: string) => path.split('/').at(-1) ?? path
    switch (conflict.action) {
      case 'keepSourcePath':
        return words.keptName(name(conflict.sourceNewPath))
      case 'keepTargetPath':
        return words.keptName(name(conflict.targetNewPath))
      case 'keepBothFiles':
        return words.keptBoth
      case 'undecided':
        return null
    }
  }
  return null
}

/** Why "Fill safe choices" decided a block, in branch names. */
export function autoText(mark: AutoMark, names: BranchNames): string {
  const auto = messages().conflicts.auto
  switch (mark.reason) {
    case 'different-lines':
      return auto.differentLines
    case 'same-change':
      return auto.sameChange(names.short.target)
    case 'formatting-only': {
      const dropped = mark.dropped ?? 'source'
      const kept = dropped === 'source' ? 'target' : 'source'
      return auto.formattingOnly(names.short[dropped], names.short[kept])
    }
  }
}

/** "2 min ago", "3 h ago", "Nov 26" (in the page's language). */
export function ago(iso: string | null, now: number = Date.now()): string {
  if (iso === null) return ''
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  const words = messages().conflicts.ago
  const minutes = Math.max(0, Math.round((now - time) / 60_000))
  if (minutes < 1) return words.justNow
  if (minutes < 60) return words.minutes(minutes)
  const hours = Math.round(minutes / 60)
  if (hours < 24) return words.hours(hours)
  return formatShortDate(time)
}
