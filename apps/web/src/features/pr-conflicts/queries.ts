// Reads of the Conflicts tab: the pull request's conflicts (keyed by its merge commits, so a new
// push reads them again) and file versions by blob id (content addresses, cached for good).
import { type Conflict, getBlobBytes, listConflicts, type PullRequest } from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { clientFor, retryAzureDevOps } from '../../lib/azure-devops.ts'
import type { FilesScope } from '../pr-files/queries.ts'
import { readTextFile, type TextFile } from '../pr-review/suggestions.ts'

/** Files larger than this are resolved by taking one side whole (as the extension does). */
export const MAX_EDITABLE_BYTES = 8 * 1024 * 1024

export const conflictKeys = {
  all: (scope: FilesScope) =>
    [
      'pr-conflicts',
      'list',
      scope.organization.toLowerCase(),
      scope.repositoryId,
      scope.pullRequestId,
    ] as const,
  list: (scope: FilesScope, source: string | null, target: string | null) =>
    [...conflictKeys.all(scope), source, target] as const,
  blob: (scope: FilesScope, objectId: string) =>
    [
      'pr-conflicts',
      'blob',
      scope.organization.toLowerCase(),
      scope.repositoryId,
      objectId,
    ] as const,
}

/** Conflicts exist only while the pull request is active; none are read otherwise. */
export function useConflicts(scope: FilesScope, pullRequest: PullRequest, enabled = true) {
  return useQuery<Conflict[]>({
    queryKey: conflictKeys.list(
      scope,
      pullRequest.lastMergeSourceCommit,
      pullRequest.lastMergeTargetCommit,
    ),
    queryFn: ({ signal }) =>
      listConflicts(clientFor(scope.organization), {
        project: scope.project,
        repositoryId: scope.repositoryId,
        pullRequestId: scope.pullRequestId,
        signal,
      }),
    enabled: enabled && pullRequest.status === 'active',
    retry: retryAzureDevOps,
  })
}

export type BlobText =
  | { kind: 'text'; file: TextFile; bytes: Uint8Array }
  | { kind: 'not-text'; size: number }
  | { kind: 'too-large'; size: number }

export function toBlobText(bytes: Uint8Array): BlobText {
  if (bytes.byteLength > MAX_EDITABLE_BYTES) return { kind: 'too-large', size: bytes.byteLength }
  const read = readTextFile(bytes)
  return read.ok
    ? { kind: 'text', file: read.file, bytes }
    : { kind: 'not-text', size: bytes.byteLength }
}

/** One file version by blob id (content addresses: cached for good). */
export function blobTextQuery(scope: FilesScope, objectId: string) {
  return {
    queryKey: conflictKeys.blob(scope, objectId),
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<BlobText> => {
      const { bytes } = await getBlobBytes(clientFor(scope.organization), {
        project: scope.project,
        repositoryId: scope.repositoryId,
        objectId,
        signal,
      })
      return toBlobText(new Uint8Array(bytes))
    },
    staleTime: Number.POSITIVE_INFINITY,
  }
}

/** One file version, decoded as text when it is UTF-8 and small enough to edit. */
export function useBlobText(scope: FilesScope, objectId: string | null) {
  return useQuery<BlobText>({
    ...blobTextQuery(scope, objectId ?? ''),
    enabled: objectId !== null,
    gcTime: 30 * 60_000,
    retry: retryAzureDevOps,
  })
}

/** Conflicts azdiffs can write, and whether each is resolved. */
export function conflictProgress(conflicts: readonly Conflict[]) {
  const writable = conflicts.filter((conflict) => conflict.kind !== 'unsupported')
  const resolved = writable.filter((conflict) => conflict.resolutionStatus === 'resolved')
  const unsupported = conflicts.filter(
    (conflict) => conflict.kind === 'unsupported' && conflict.resolutionStatus !== 'resolved',
  )
  return {
    total: conflicts.length,
    resolved: resolved.length + (conflicts.length - writable.length - unsupported.length),
    unresolved: conflicts.filter((conflict) => conflict.resolutionStatus !== 'resolved').length,
    unsupported: unsupported.length,
    /** Every conflict is resolved (in azdiffs or elsewhere). */
    done: conflicts.every((conflict) => conflict.resolutionStatus === 'resolved'),
    /** Some conflict carries a saved resolution (completion keeps only merge types that use it). */
    anyResolved: conflicts.some((conflict) => conflict.resolutionStatus === 'resolved'),
  }
}
