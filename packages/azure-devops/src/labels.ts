// Pull request labels (tags): add and remove by name.
// https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-labels
import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { PullRequestScope } from './iterations.ts'

export interface PullRequestLabelParams extends PullRequestScope {
  name: string
}

function labelsPath(scope: PullRequestScope, ...rest: string[]): (string | number)[] {
  return [
    scope.project,
    '_apis',
    'git',
    'repositories',
    scope.repositoryId,
    'pullRequests',
    scope.pullRequestId,
    'labels',
    ...rest,
  ]
}

const LabelSchema = v.object({ id: v.string(), name: v.string() })

function labelName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length === 0) throw new AzureDevOpsError('unexpected', 'A label needs a name')
  return trimmed
}

/** Adds a label (Azure DevOps creates it in the project when it is new). Sent once. */
export async function addPullRequestLabel(
  client: AzureDevOpsClient,
  { name, ...scope }: PullRequestLabelParams,
): Promise<{ id: string; name: string }> {
  const label = labelName(name)
  const response = await client.json({
    method: 'POST',
    path: labelsPath(scope),
    body: { name: label },
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const parsed = v.safeParse(LabelSchema, response.data)
  // The label was added either way; the answer only names it.
  return parsed.success ? parsed.output : { id: '', name: label }
}

/** Removes a label from the pull request (the project keeps it). The name is one segment. */
export async function removePullRequestLabel(
  client: AzureDevOpsClient,
  { name, ...scope }: PullRequestLabelParams,
): Promise<void> {
  await client.binary({
    method: 'DELETE',
    path: labelsPath(scope, labelName(name)),
    accept: 'application/json',
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
}
