import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import type { RepositoryScope } from './content.ts'
import { AzureDevOpsError } from './errors.ts'
import { listOf, parseResponse } from './parse.ts'

const BRANCH_PREFIX = 'refs/heads/'
const COMMIT_ID = /^[0-9a-f]{40}$/i

/**
 * How `newContent.content` is encoded. The Pushes - Create reference (api-version 7.1)
 * defines `ItemContentType` as `rawText` | `base64Encoded`; its examples write
 * `base64encoded` in lower case (the service parses enum names without regard to case).
 * azdiffs sends the defined spelling.
 */
export const PUSH_CONTENT_TYPE = 'base64Encoded'

/** `feature/x` or `refs/heads/feature/x` → `refs/heads/feature/x`. */
export function branchRefName(branch: string): string {
  return branch.startsWith(BRANCH_PREFIX) ? branch : `${BRANCH_PREFIX}${branch}`
}

const RefSchema = v.object({ name: v.string(), objectId: v.string() })

export interface GetBranchHeadParams extends RepositoryScope {
  /** The branch, with or without `refs/heads/`. */
  branch: string
}

/**
 * The commit a branch points to now, or null when the branch does not exist.
 * `filter` is a prefix match (`heads/feature` also finds `heads/feature-2`), so the exact
 * name is picked from the answer.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/refs/list
 */
export async function getBranchHead(
  client: AzureDevOpsClient,
  { branch, ...scope }: GetBranchHeadParams,
): Promise<string | null> {
  const name = branchRefName(branch)
  const response = await client.json({
    path: [scope.project, '_apis', 'git', 'repositories', scope.repositoryId, 'refs'],
    query: { filter: name.slice('refs/'.length) },
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const refs = parseResponse(listOf(RefSchema), response.data, 'ref list')
  const match = refs.find((entry) => entry.name === name)
  if (match === undefined) return null
  if (!COMMIT_ID.test(match.objectId)) {
    throw new AzureDevOpsError('unexpected', 'Azure DevOps returned an unexpected ref list')
  }
  return match.objectId.toLowerCase()
}

export interface PushFileEditParams extends RepositoryScope {
  /** The branch the commit goes to, with or without `refs/heads/`. */
  branch: string
  /**
   * The commit the branch must still point to. Azure DevOps refuses the push when the
   * branch has moved, so nothing is overwritten.
   */
  oldObjectId: string
  /** The file's repository path (leading `/`). */
  path: string
  /** The complete new file, base64-encoded. */
  contentBase64: string
  /** The commit message. */
  message: string
}

export interface PushResult {
  pushId: number | null
  /** The new commit. */
  commitId: string
}

const PushSchema = v.object({
  pushId: v.optional(v.nullable(v.number())),
  commits: v.optional(v.array(v.object({ commitId: v.string() })), []),
  refUpdates: v.optional(
    v.array(v.object({ name: v.optional(v.string()), newObjectId: v.optional(v.string()) })),
    [],
  ),
})

/** The request body of one single-file edit (exported for tests and the live check). */
export function pushFileEditBody(
  params: Pick<PushFileEditParams, 'branch' | 'oldObjectId' | 'path' | 'contentBase64' | 'message'>,
) {
  return {
    refUpdates: [{ name: branchRefName(params.branch), oldObjectId: params.oldObjectId }],
    commits: [
      {
        comment: params.message,
        changes: [
          {
            changeType: 'edit',
            item: { path: params.path },
            newContent: { content: params.contentBase64, contentType: PUSH_CONTENT_TYPE },
          },
        ],
      },
    ],
  }
}

/**
 * One commit that replaces one file's content on a branch, guarded by `oldObjectId`.
 * A POST: the transport sends it once and never retries it.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pushes/create
 */
export async function pushFileEdit(
  client: AzureDevOpsClient,
  { project, repositoryId, signal, ...params }: PushFileEditParams,
): Promise<PushResult> {
  if (!COMMIT_ID.test(params.oldObjectId)) {
    throw new AzureDevOpsError('unexpected', 'Refusing to push without the current commit id')
  }
  if (!params.path.startsWith('/') || params.path.length < 2) {
    throw new AzureDevOpsError('unexpected', 'Refusing to push without a file path')
  }
  if (branchRefName(params.branch).length <= BRANCH_PREFIX.length) {
    throw new AzureDevOpsError('unexpected', 'Refusing to push without a branch')
  }
  const response = await client.json({
    method: 'POST',
    path: [project, '_apis', 'git', 'repositories', repositoryId, 'pushes'],
    body: pushFileEditBody(params),
    ...(signal === undefined ? {} : { signal }),
  })
  const push = parseResponse(PushSchema, response.data, 'push')
  const name = branchRefName(params.branch)
  const commitId =
    push.refUpdates.find((update) => update.name === name)?.newObjectId ??
    push.commits.at(-1)?.commitId
  if (commitId === undefined || !COMMIT_ID.test(commitId)) {
    throw new AzureDevOpsError('unexpected', 'Azure DevOps returned an unexpected push')
  }
  return { pushId: push.pushId ?? null, commitId: commitId.toLowerCase() }
}

/** Whether a refused push means the branch moved (another push won). */
export function isStaleBranchError(error: unknown): boolean {
  if (!(error instanceof AzureDevOpsError)) return false
  if (error.status === 409) return true
  return /TF401028|has already been updated/i.test(error.message)
}
