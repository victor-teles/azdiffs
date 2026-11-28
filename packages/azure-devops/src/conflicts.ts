// A pull request's merge conflicts and their resolutions (Plan 013). Azure DevOps keeps a
// resolution on the pull request and uses it when it merges the source into the target; nothing
// is pushed to either branch. The Microsoft Learn pages for this API answered 404 on
// 2026-11-28: routes and shapes come from Microsoft's typed client (azure-devops-extension-api
// 4.250.0, `Git/GitClient.js`, `Git/Git.d.ts`), the wire format from a live read of a pull
// request with six conflicts (enums are camelCase strings; an unresolved conflict has no
// resolution status keys and `resolution: {}`; blob sizes are always 0).
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { PullRequestScope } from './iterations.ts'
import { isoDate, listOf, parseResponse } from './parse.ts'
import type { IdentityRef } from './pull-requests.ts'

/** Still served as preview (the typed client sends `7.2-preview.1`). */
export const CONFLICTS_API_VERSION = '7.1-preview.1'
export const CONFLICTS_PAGE_SIZE = 100
/** More conflicts than this are not listed (a pull request that size is resolved locally). */
export const MAX_CONFLICTS = 1000

/** `GitConflictType`, in the service's numeric order (numbers map by index). */
export const CONFLICT_TYPES = [
  'none',
  'addAdd',
  'addRename',
  'deleteEdit',
  'deleteRename',
  'directoryFile',
  'directoryChild',
  'editDelete',
  'editEdit',
  'fileDirectory',
  'rename1to2',
  'rename2to1',
  'renameAdd',
  'renameDelete',
  'renameRename',
] as const
export type ConflictType = (typeof CONFLICT_TYPES)[number]

export const RESOLUTION_STATUSES = ['unresolved', 'partiallyResolved', 'resolved'] as const
export type ResolutionStatus = (typeof RESOLUTION_STATUSES)[number]

/** `GitResolutionError`; 255 is `otherError`. */
export const RESOLUTION_ERRORS = [
  'none',
  'mergeContentNotFound',
  'pathInUse',
  'invalidPath',
  'unknownAction',
  'unknownMergeType',
] as const
export type ResolutionError = (typeof RESOLUTION_ERRORS)[number] | 'otherError'

export const MERGE_TYPES = [
  'undecided',
  'takeSourceContent',
  'takeTargetContent',
  'autoMerged',
  'userMerged',
] as const
export type ContentMergeType = (typeof MERGE_TYPES)[number]

export const PICK_ACTIONS = ['undecided', 'pickSourceAction', 'pickTargetAction'] as const
export type PickAction = (typeof PICK_ACTIONS)[number]

/** `GitResolutionRename1to2Action`. */
export const RENAME_ACTIONS = [
  'undecided',
  'keepSourcePath',
  'keepTargetPath',
  'keepBothFiles',
] as const
export type RenameAction = (typeof RENAME_ACTIONS)[number]

interface ConflictCommon {
  conflictId: number
  /** Repository path with a leading `/`. */
  path: string
  /** The raw type, kept for wording and for the request body. */
  type: ConflictType
  mergeBaseCommit: string | null
  mergeSourceCommit: string | null
  mergeTargetCommit: string | null
  resolutionStatus: ResolutionStatus
  resolutionError: ResolutionError
  resolvedBy: IdentityRef | null
  /** ISO 8601. */
  resolvedDate: string | null
}

/** Both sides changed (or added) the file's content: resolved with merged content. */
export interface ContentConflict extends ConflictCommon {
  kind: 'content'
  type: 'editEdit' | 'addAdd'
  /** Absent for `addAdd` (no common version). */
  baseBlob: string | null
  sourceBlob: string
  targetBlob: string
  mergeType: ContentMergeType
}

/** One side deleted the file, the other changed it: resolved by picking a side. */
export interface PickOneConflict extends ConflictCommon {
  kind: 'pickOne'
  type: 'editDelete' | 'deleteEdit'
  baseBlob: string | null
  /** The source's version: present for `editDelete` (the source edited). */
  sourceBlob: string | null
  /** The target's version: present for `deleteEdit` (the target edited). */
  targetBlob: string | null
  action: PickAction
}

/**
 * Each branch renamed the file to a different path and both kept the same content
 * (`rename1to2` with equal source and target blobs): resolved by choosing a name, or both.
 * Renames whose contents differ stay `unsupported`.
 */
export interface RenameConflict extends ConflictCommon {
  kind: 'rename'
  type: 'rename1to2'
  baseBlob: string | null
  /** The one content both branches kept. */
  blob: string
  /** With a leading `/`. */
  sourceNewPath: string
  targetNewPath: string
  action: RenameAction
}

/** Any other type (other renames, directory/file): shown, never written from azdiffs. */
export interface UnsupportedConflict extends ConflictCommon {
  kind: 'unsupported'
  sourceNewPath: string | null
  targetNewPath: string | null
}

export type Conflict = ContentConflict | PickOneConflict | RenameConflict | UnsupportedConflict

/** What a resolution says, independent of its wire shape. */
export type ConflictResolution =
  | { kind: 'takeSource' }
  | { kind: 'takeTarget' }
  /** The merged file, exactly as it must be written. */
  | { kind: 'userMerged'; content: Uint8Array }
  | { kind: 'pickSource' }
  | { kind: 'pickTarget' }
  /** A `rename1to2` with one content: which path the target keeps, or both. */
  | { kind: 'rename'; keep: 'source' | 'target' | 'both' }

/**
 * How `userMergedContent` travels. The typed client declares it `number[]`; the service is
 * .NET, which serializes `byte[]` as a base64 string. Base64 is sent; the live resolve check
 * (`AZDO_ONLY=resolve`) settles it (Plan 013, L2).
 */
export type UserMergedEncoding = 'base64' | 'array'
export const USER_MERGED_ENCODING: UserMergedEncoding = 'base64'

/** An enum on the wire: its camelCase name (observed live) or its number; often absent. */
const EnumSchema = v.optional(v.nullable(v.union([v.string(), v.number()])))
type RawEnum = v.InferOutput<typeof EnumSchema>

function enumValue<const T extends readonly string[]>(
  names: T,
  value: RawEnum,
  fallback: T[number],
): T[number] {
  if (typeof value === 'number') return names[value] ?? fallback
  if (typeof value !== 'string') return fallback
  return names.find((name) => name.toLowerCase() === value.toLowerCase()) ?? fallback
}

function resolutionError(value: RawEnum): ResolutionError {
  if (value === undefined || value === null) return 'none'
  if (typeof value === 'number') return RESOLUTION_ERRORS[value] ?? 'otherError'
  const match = RESOLUTION_ERRORS.find((name) => name.toLowerCase() === value.toLowerCase())
  return match ?? 'otherError'
}

const BlobSchema = v.optional(v.nullable(v.object({ objectId: v.optional(v.string()) })))
const CommitSchema = v.optional(v.nullable(v.object({ commitId: v.optional(v.string()) })))

const ConflictSchema = v.object({
  conflictId: v.number(),
  conflictPath: v.optional(v.nullable(v.string())),
  conflictType: EnumSchema,
  mergeBaseCommit: CommitSchema,
  mergeSourceCommit: CommitSchema,
  mergeTargetCommit: CommitSchema,
  resolutionStatus: EnumSchema,
  resolutionError: EnumSchema,
  resolvedBy: v.optional(
    v.nullable(
      v.object({
        id: v.string(),
        displayName: v.optional(v.string(), ''),
        uniqueName: v.optional(v.string()),
      }),
    ),
  ),
  resolvedDate: v.optional(v.nullable(v.string())),
  baseBlob: BlobSchema,
  sourceBlob: BlobSchema,
  targetBlob: BlobSchema,
  sourceNewPath: v.optional(v.nullable(v.string())),
  targetNewPath: v.optional(v.nullable(v.string())),
  resolution: v.optional(
    v.nullable(
      v.object({
        mergeType: EnumSchema,
        action: EnumSchema,
      }),
    ),
  ),
})

const BLOB_ID = /^[0-9a-f]{40}$/i

function blobId(blob: v.InferOutput<typeof BlobSchema>): string | null {
  const id = blob?.objectId
  return id !== undefined && BLOB_ID.test(id) ? id.toLowerCase() : null
}

function commitId(commit: v.InferOutput<typeof CommitSchema>): string | null {
  const id = commit?.commitId
  return id !== undefined && BLOB_ID.test(id) ? id.toLowerCase() : null
}

/** One conflict from a response body. Types azdiffs cannot write become `unsupported`. */
export function parseConflict(data: unknown): Conflict {
  return toConflict(parseResponse(ConflictSchema, data, 'conflict'))
}

function toConflict(raw: v.InferOutput<typeof ConflictSchema>): Conflict {
  const type = enumValue(CONFLICT_TYPES, raw.conflictType, 'none')
  const common: ConflictCommon = {
    conflictId: raw.conflictId,
    path: raw.conflictPath ?? '',
    type,
    mergeBaseCommit: commitId(raw.mergeBaseCommit),
    mergeSourceCommit: commitId(raw.mergeSourceCommit),
    mergeTargetCommit: commitId(raw.mergeTargetCommit),
    resolutionStatus: enumValue(RESOLUTION_STATUSES, raw.resolutionStatus, 'unresolved'),
    resolutionError: resolutionError(raw.resolutionError),
    resolvedBy:
      raw.resolvedBy === null || raw.resolvedBy === undefined
        ? null
        : {
            id: raw.resolvedBy.id,
            displayName: raw.resolvedBy.displayName,
            ...(raw.resolvedBy.uniqueName === undefined
              ? {}
              : { uniqueName: raw.resolvedBy.uniqueName }),
          },
    resolvedDate: isoDate(raw.resolvedDate),
  }
  const base = blobId(raw.baseBlob)
  const source = blobId(raw.sourceBlob)
  const target = blobId(raw.targetBlob)
  const unsupported = (): UnsupportedConflict => ({
    ...common,
    kind: 'unsupported',
    sourceNewPath: raw.sourceNewPath ?? null,
    targetNewPath: raw.targetNewPath ?? null,
  })
  if (common.path.length === 0) return unsupported()
  if (type === 'editEdit' || type === 'addAdd') {
    if (source === null || target === null) return unsupported()
    if (type === 'editEdit' && base === null) return unsupported()
    return {
      ...common,
      kind: 'content',
      type,
      baseBlob: base,
      sourceBlob: source,
      targetBlob: target,
      mergeType: enumValue(MERGE_TYPES, raw.resolution?.mergeType, 'undecided'),
    }
  }
  if (type === 'rename1to2') {
    const sourceNewPath = raw.sourceNewPath ?? null
    const targetNewPath = raw.targetNewPath ?? null
    if (
      source === null ||
      source !== target ||
      sourceNewPath === null ||
      targetNewPath === null ||
      sourceNewPath === targetNewPath
    ) {
      return unsupported()
    }
    return {
      ...common,
      kind: 'rename',
      type,
      baseBlob: base,
      blob: source,
      sourceNewPath,
      targetNewPath,
      action: enumValue(RENAME_ACTIONS, raw.resolution?.action, 'undecided'),
    }
  }
  if (type === 'editDelete' || type === 'deleteEdit') {
    const kept = type === 'editDelete' ? source : target
    if (kept === null) return unsupported()
    return {
      ...common,
      kind: 'pickOne',
      type,
      baseBlob: base,
      sourceBlob: source,
      targetBlob: target,
      action: enumValue(PICK_ACTIONS, raw.resolution?.action, 'undecided'),
    }
  }
  return unsupported()
}

export type ListConflictsParams = PullRequestScope

/**
 * The pull request's current (non-obsolete) conflicts, resolved ones included, in the
 * service's order. Pages of `CONFLICTS_PAGE_SIZE` up to `MAX_CONFLICTS`.
 */
export async function listConflicts(
  client: AzureDevOpsClient,
  { project, repositoryId, pullRequestId, signal }: ListConflictsParams,
): Promise<Conflict[]> {
  const conflicts: Conflict[] = []
  for (let skip = 0; skip < MAX_CONFLICTS; skip += CONFLICTS_PAGE_SIZE) {
    const response = await client.json({
      path: conflictsPath(project, repositoryId, pullRequestId),
      apiVersion: CONFLICTS_API_VERSION,
      query: { $skip: skip, $top: CONFLICTS_PAGE_SIZE, includeObsolete: false },
      ...(signal === undefined ? {} : { signal }),
    })
    const page = parseResponse(listOf(ConflictSchema), response.data, 'conflict list')
    conflicts.push(...page.map(toConflict))
    if (page.length < CONFLICTS_PAGE_SIZE) break
  }
  return conflicts
}

export interface ResolveConflictParams extends PullRequestScope {
  conflictId: number
  conflictType: ConflictType
  resolution: ConflictResolution
  encoding?: UserMergedEncoding
}

/** Base64 of raw bytes without spreading large arrays into one call. */
function base64Of(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/** The one place a resolution body is built (exported for tests and the live check). */
export function resolveConflictBody(
  conflictId: number,
  conflictType: ConflictType,
  resolution: ConflictResolution,
  encoding: UserMergedEncoding = USER_MERGED_ENCODING,
) {
  // Without `resolutionStatus` Azure DevOps stores the choice but leaves the conflict unresolved.
  return {
    conflictId,
    conflictType,
    resolutionStatus: 'resolved' as const,
    resolution: resolutionBody(resolution, encoding),
  }
}

function resolutionBody(resolution: ConflictResolution, encoding: UserMergedEncoding) {
  switch (resolution.kind) {
    case 'takeSource':
      return { mergeType: 'takeSourceContent' }
    case 'takeTarget':
      return { mergeType: 'takeTargetContent' }
    case 'userMerged':
      return {
        mergeType: 'userMerged',
        userMergedContent:
          encoding === 'base64' ? base64Of(resolution.content) : Array.from(resolution.content),
      }
    case 'pickSource':
      return { action: 'pickSourceAction' }
    case 'pickTarget':
      return { action: 'pickTargetAction' }
    case 'rename':
      // `GitResolutionRename1to2` is a merge-content resolution plus the path action; the
      // content is the same on both sides, so the content choice follows the kept name.
      return {
        action:
          resolution.keep === 'source'
            ? 'keepSourcePath'
            : resolution.keep === 'target'
              ? 'keepTargetPath'
              : 'keepBothFiles',
        mergeType: resolution.keep === 'target' ? 'takeTargetContent' : 'takeSourceContent',
      }
  }
}

const CONTENT_RESOLUTIONS = new Set(['takeSource', 'takeTarget', 'userMerged'])

/**
 * Saves one conflict's resolution. A PATCH: the transport sends it once and never retries.
 * Returns the conflict as Azure DevOps stored it; a `resolutionError` other than `none`
 * is thrown as `unexpected`, so the caller keeps the user's choices.
 */
export async function resolveConflict(
  client: AzureDevOpsClient,
  {
    project,
    repositoryId,
    pullRequestId,
    conflictId,
    conflictType,
    resolution,
    encoding,
    signal,
  }: ResolveConflictParams,
): Promise<Conflict> {
  const content = conflictType === 'editEdit' || conflictType === 'addAdd'
  const pick = conflictType === 'editDelete' || conflictType === 'deleteEdit'
  const rename = conflictType === 'rename1to2'
  if (!Number.isSafeInteger(conflictId) || conflictId <= 0) {
    throw new AzureDevOpsError('unexpected', 'Refusing to resolve without a conflict id')
  }
  if (
    (!content && !pick && !rename) ||
    (content && !CONTENT_RESOLUTIONS.has(resolution.kind)) ||
    (pick && resolution.kind !== 'pickSource' && resolution.kind !== 'pickTarget') ||
    (rename && resolution.kind !== 'rename')
  ) {
    throw new AzureDevOpsError('unexpected', `azdiffs cannot resolve a ${conflictType} conflict`)
  }
  const response = await client.json({
    method: 'PATCH',
    path: [...conflictsPath(project, repositoryId, pullRequestId), conflictId],
    apiVersion: CONFLICTS_API_VERSION,
    body: resolveConflictBody(conflictId, conflictType, resolution, encoding),
    ...(signal === undefined ? {} : { signal }),
  })
  const conflict = parseConflict(response.data)
  if (conflict.resolutionError !== 'none') {
    throw new AzureDevOpsError(
      'unexpected',
      `Azure DevOps could not apply this resolution (${conflict.resolutionError})`,
    )
  }
  return conflict
}

function conflictsPath(project: string, repositoryId: string, pullRequestId: number) {
  return [
    project,
    '_apis',
    'git',
    'repositories',
    repositoryId,
    'pullRequests',
    pullRequestId,
    'conflicts',
  ] as const
}
