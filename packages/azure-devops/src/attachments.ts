// Pull request attachments: the images pasted into comments. `attachmentFetchUrl` is the only
// gate between a Markdown image written by anyone and a request that carries the reader's
// credential, so it accepts exactly one shape on one organization.
import * as v from 'valibot'
import { AZURE_DEVOPS_ORIGIN, type AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { PullRequestScope } from './iterations.ts'
import { parseResponse } from './parse.ts'

/** `[project/]_apis/git/repositories/{repo}/pullRequests/{id}/attachments/{name}` */
const ATTACHMENT_PATH =
  /^(?:[^/]+\/)?_apis\/git\/repositories\/[^/]+\/pullRequests\/\d+\/attachments\/[^/]+$/i

/**
 * The URL to fetch an image from when `src` is a Git pull request attachment of
 * `organization`, on `dev.azure.com` or the organization's legacy `visualstudio.com` host
 * (rewritten to `dev.azure.com`, the only host credentials go to). Null for anything else.
 */
export function attachmentFetchUrl(src: string, organization: string): string | null {
  let url: URL
  try {
    url = new URL(src)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '')
    return null
  const org = organization.toLowerCase()
  if (org.length === 0) return null
  const segments = url.pathname.split('/').slice(1)
  let orgSegment: string
  if (url.hostname === 'dev.azure.com') {
    const first = segments.shift()
    if (first === undefined || safeDecode(first)?.toLowerCase() !== org) return null
    orgSegment = first
  } else if (url.hostname === `${org}.visualstudio.com`) {
    orgSegment = encodeURIComponent(organization)
  } else {
    return null
  }
  if (segments.some((segment) => segment === '' || isDotSegment(segment))) return null
  const rest = segments.join('/')
  if (!ATTACHMENT_PATH.test(rest)) return null
  return `${AZURE_DEVOPS_ORIGIN}/${orgSegment}/${rest}`
}

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

function isDotSegment(segment: string): boolean {
  const decoded = safeDecode(segment)
  return decoded === null || decoded === '.' || decoded === '..'
}

const AttachmentSchema = v.object({ url: v.pipe(v.string(), v.minLength(1)) })

export interface CreateAttachmentParams extends PullRequestScope {
  /** The attachment's name in its URL (pick a unique one: what a repeated name does is not documented). */
  fileName: string
  bytes: Uint8Array
}

/**
 * Uploads a file to the pull request and answers the URL to link it by.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-attachments/create
 */
export async function createPullRequestAttachment(
  client: AzureDevOpsClient,
  { fileName, bytes, ...scope }: CreateAttachmentParams,
): Promise<{ url: string }> {
  const response = await client.json({
    method: 'POST',
    path: [
      scope.project,
      '_apis',
      'git',
      'repositories',
      scope.repositoryId,
      'pullRequests',
      scope.pullRequestId,
      'attachments',
      fileName,
    ],
    body: bytes,
    contentType: 'application/octet-stream',
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const { url } = parseResponse(AttachmentSchema, response.data, 'attachment')
  // A link azdiffs could not draw (another host or shape) is not worth writing.
  if (client.organization === null || attachmentFetchUrl(url, client.organization) === null) {
    throw new AzureDevOpsError('unexpected', 'Azure DevOps returned an unexpected attachment URL')
  }
  return { url }
}

/**
 * An attachment's bytes. `url` must be what `attachmentFetchUrl` answers for this
 * client's organization; anything else is refused without a request.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-attachments/get
 */
export async function getAttachmentBytes(
  client: AzureDevOpsClient,
  url: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (client.organization === null || attachmentFetchUrl(url, client.organization) !== url) {
    throw new AzureDevOpsError('unexpected', 'Not an attachment of this organization')
  }
  const response = await client.binary({
    url,
    accept: 'application/octet-stream',
    ...(signal === undefined ? {} : { signal }),
  })
  return response.data
}
