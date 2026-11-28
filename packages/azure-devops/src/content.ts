import type { AzureDevOpsClient } from './client.ts'
import type { CallOptions } from './identity.ts'

export interface RepositoryScope extends CallOptions {
  project: string
  repositoryId: string
}

/** Raw file bytes and the content type Azure DevOps reported. */
export interface FileBytes {
  bytes: ArrayBuffer
  contentType: string | null
}

/**
 * A file version by blob id. Blob ids are content addresses, so a result can be cached forever.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/blobs/get-blob
 */
export async function getBlobBytes(
  client: AzureDevOpsClient,
  { objectId, ...scope }: RepositoryScope & { objectId: string },
): Promise<FileBytes> {
  const response = await client.binary({
    path: [scope.project, '_apis', 'git', 'repositories', scope.repositoryId, 'blobs', objectId],
    query: { $format: 'octetstream' },
    accept: 'application/octet-stream',
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  return { bytes: response.data, contentType: response.headers.get('content-type') }
}

/**
 * A file at a commit, for changes that carry no blob id for the side being shown.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/items/get
 */
export async function getItemBytesAtCommit(
  client: AzureDevOpsClient,
  { path, commitId, ...scope }: RepositoryScope & { path: string; commitId: string },
): Promise<FileBytes> {
  const response = await client.binary({
    path: [scope.project, '_apis', 'git', 'repositories', scope.repositoryId, 'items'],
    query: {
      path,
      'versionDescriptor.version': commitId,
      'versionDescriptor.versionType': 'commit',
      $format: 'octetStream',
      download: false,
    },
    accept: 'application/octet-stream',
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  return { bytes: response.data, contentType: response.headers.get('content-type') }
}
