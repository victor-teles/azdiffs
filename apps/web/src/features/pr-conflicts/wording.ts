// How the Conflicts tab names things (pure). Branches, never "ours/theirs" or "source/target"
// alone (Plan 013, principle 1).
import type { Conflict } from '@azdiffs/azure-devops'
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
  switch (conflict.type) {
    case 'editEdit':
      return 'Both changed'
    case 'addAdd':
      return 'Added on both'
    case 'editDelete':
      return `Changed in ${source}, deleted in ${target}`
    case 'deleteEdit':
      return `Deleted in ${source}, changed in ${target}`
    case 'rename1to2':
      return 'Renamed differently on each side'
    case 'rename2to1':
      return 'Two files renamed to the same name'
    case 'renameRename':
      return 'Renamed on both sides'
    case 'renameAdd':
      return `Renamed in ${source}, added in ${target}`
    case 'addRename':
      return `Added in ${source}, renamed in ${target}`
    case 'renameDelete':
      return `Renamed in ${source}, deleted in ${target}`
    case 'deleteRename':
      return `Deleted in ${source}, renamed in ${target}`
    case 'directoryFile':
    case 'fileDirectory':
    case 'directoryChild':
      return 'A file and a folder share this name'
    case 'none':
      return 'A conflict azdiffs cannot read'
  }
}

/** A longer explanation for conflicts azdiffs leaves to Azure DevOps. */
export function unsupportedDetail(conflict: Conflict, names: BranchNames): string {
  if (conflict.kind !== 'unsupported') return ''
  const name = (path: string | null) => (path === null ? null : (path.split('/').at(-1) ?? path))
  const source = name(conflict.sourceNewPath)
  const target = name(conflict.targetNewPath)
  if (conflict.type === 'rename1to2' && source !== null && target !== null) {
    return `${names.short.source} renamed it to ${source}, ${names.short.target} to ${target}.`
  }
  return conflictTypeText(conflict, names)
}

/** How a saved resolution reads ("Kept feature's version"), or null when there is none. */
export function resolutionText(conflict: Conflict, names: BranchNames): string | null {
  const { source, target } = names.short
  if (conflict.kind === 'content') {
    switch (conflict.mergeType) {
      case 'takeSourceContent':
        return `Used ${source}'s file`
      case 'takeTargetContent':
        return `Used ${target}'s file`
      case 'userMerged':
      case 'autoMerged':
        return 'Merged content'
      case 'undecided':
        return null
    }
  }
  if (conflict.kind === 'pickOne') {
    if (conflict.action === 'undecided') return null
    const keeps = (conflict.type === 'editDelete') === (conflict.action === 'pickSourceAction')
    if (keeps) {
      const owner = conflict.type === 'editDelete' ? source : target
      return `Kept the file, ${owner}'s version`
    }
    return 'Deleted the file'
  }
  return null
}

/** Why "Fill safe choices" decided a block, in branch names. */
export function autoText(mark: AutoMark, names: BranchNames): string {
  switch (mark.reason) {
    case 'different-lines':
      return 'The branches changed different lines: combined'
    case 'same-change':
      return `Same change on both; kept ${names.short.target}'s formatting`
    case 'formatting-only': {
      const dropped = mark.dropped ?? 'source'
      const kept = dropped === 'source' ? 'target' : 'source'
      return `${names.short[dropped]} only changed whitespace here; used ${names.short[kept]}`
    }
  }
}

/** "2 min ago", "3 h ago", "Nov 26". */
export function ago(iso: string | null, now: number = Date.now()): string {
  if (iso === null) return ''
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  const minutes = Math.max(0, Math.round((now - time) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
