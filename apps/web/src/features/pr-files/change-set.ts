// Azure DevOps change entries → the app's own changed-file list (pure).
import type { IterationChange } from '@azdiffs/azure-devops'

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'renamed'

/** A changed file. Paths are repository paths without the leading `/`. */
export interface ChangedFile {
  path: string
  /** The path before a rename. */
  originalPath?: string
  change: ChangeKind
  /** Blob of the new version; absent for a delete. */
  objectId?: string
  /** Blob of the old version, when Azure DevOps reported it. */
  originalObjectId?: string
  /** Identifies the file across iterations (thread contexts carry it). */
  changeTrackingId: number
}

/**
 * The two sides of a comparison and the files that differ. Independent of pull request
 * iterations: a single commit's diff (Plan 007) is a ChangeSet too.
 */
export interface ChangeSet {
  /** The commit on the left: where an old version without a blob id is read from. */
  baseCommit: string | null
  /** The commit on the right. */
  targetCommit: string | null
  /** In tree order (directories before files, natural name order). */
  files: ChangedFile[]
}

/** Maps a comma-separated `changeType` flag set (`"edit, rename"`) to one kind. */
export function changeKind(changeType: string): ChangeKind {
  const flags = new Set(
    changeType
      .split(',')
      .map((flag) => flag.trim().toLowerCase())
      .filter((flag) => flag.length > 0),
  )
  if (flags.has('delete') && !flags.has('undelete')) return 'deleted'
  if (flags.has('add') || flags.has('undelete')) return 'added'
  if (flags.has('rename') || flags.has('sourcerename') || flags.has('targetrename')) {
    return 'renamed'
  }
  return 'modified'
}

/** `/src/a.ts` → `src/a.ts`. */
export function toDisplayPath(repositoryPath: string): string {
  return repositoryPath.replace(/^\/+/, '')
}

/** `src/a.ts` → `/src/a.ts`, the form REST calls and thread contexts use. */
export function toRepositoryPath(path: string): string {
  return path.startsWith('/') ? path : `/${path}`
}

export function toChangedFile(entry: IterationChange): ChangedFile | null {
  const path = toDisplayPath(entry.path)
  if (path.length === 0) return null
  let change = changeKind(entry.changeType)
  const originalPath = entry.originalPath === null ? null : toDisplayPath(entry.originalPath)
  // A rename Azure DevOps reports without the old path can only be shown as an edit.
  if (change === 'renamed' && (originalPath === null || originalPath === path)) change = 'modified'

  const file: ChangedFile = { path, change, changeTrackingId: entry.changeTrackingId }
  if (change === 'renamed' && originalPath !== null) file.originalPath = originalPath
  if (change === 'deleted') {
    // A delete has no new version; whatever blob id is reported is the old one.
    const old = entry.originalObjectId ?? entry.objectId
    if (old !== null) file.originalObjectId = old
    return file
  }
  if (entry.objectId !== null) file.objectId = entry.objectId
  else return null // Not a file version Azure DevOps can serve (a folder or a submodule).
  if (change !== 'added' && entry.originalObjectId !== null) {
    file.originalObjectId = entry.originalObjectId
  }
  return file
}

export interface ChangeSetInput {
  baseCommit: string | null
  targetCommit: string | null
  /** Every page of the iteration's changes, concatenated. */
  entries: readonly IterationChange[]
}

export function buildChangeSet({ baseCommit, targetCommit, entries }: ChangeSetInput): ChangeSet {
  const byPath = new Map<string, ChangedFile>()
  for (const entry of entries) {
    const file = toChangedFile(entry)
    // Pages never overlap, but a repeated path must not produce two items with one id.
    if (file !== null && !byPath.has(file.path)) byPath.set(file.path, file)
  }
  const files = [...byPath.values()].sort((a, b) => compareTreePaths(a.path, b.path))
  return { baseCommit, targetCommit, files }
}

/** Lower-cased runs of text and numbers: `file10` → ['file', 10]. */
function naturalTokens(value: string): (string | number)[] {
  return (
    value.match(/\d+|\D+/g)?.map((token) => (/^\d/.test(token) ? Number(token) : token)) ?? ['']
  )
}

/**
 * Natural, case-insensitive name order, the same as the file tree's default sort
 * (@pierre/trees), so the diff lists files in the order the tree shows them.
 */
function compareNames(left: string, right: string): number {
  const a = naturalTokens(left.toLowerCase())
  const b = naturalTokens(right.toLowerCase())
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const x = a[index] as string | number
    const y = b[index] as string | number
    if (x === y) continue
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1
    return String(x) < String(y) ? -1 : 1
  }
  if (a.length !== b.length) return a.length < b.length ? -1 : 1
  const lowerLeft = left.toLowerCase()
  const lowerRight = right.toLowerCase()
  if (lowerLeft !== lowerRight) return lowerLeft < lowerRight ? -1 : 1
  return left === right ? 0 : left < right ? -1 : 1
}

/** Sibling order in the file tree: directories first, then natural name order. */
export function compareTreeEntries(
  a: { name: string; isDirectory: boolean },
  b: { name: string; isDirectory: boolean },
): number {
  if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
  return compareNames(a.name, b.name)
}

/** Depth-first tree order of two file paths, matching `compareTreeEntries` at every level. */
export function compareTreePaths(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  const depth = Math.min(left.length, right.length)
  for (let index = 0; index < depth; index++) {
    const leftName = left[index] ?? ''
    const rightName = right[index] ?? ''
    if (leftName === rightName) continue
    return compareTreeEntries(
      { name: leftName, isDirectory: index < left.length - 1 },
      { name: rightName, isDirectory: index < right.length - 1 },
    )
  }
  return left.length - right.length
}
