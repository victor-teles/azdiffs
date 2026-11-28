import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import type { PullRequestScope } from './iterations.ts'
import { parseResponse } from './parse.ts'
import type { Reviewer } from './pull-requests.ts'

/** A reviewer's vote as Azure DevOps stores it. */
export const VOTES = {
  approved: 10,
  approvedWithSuggestions: 5,
  none: 0,
  waitingForAuthor: -5,
  rejected: -10,
} as const
export type Vote = (typeof VOTES)[keyof typeof VOTES]

const ReviewerSchema = v.object({
  id: v.string(),
  displayName: v.optional(v.string(), ''),
  uniqueName: v.optional(v.string()),
  vote: v.optional(v.number(), 0),
  isRequired: v.optional(v.boolean(), false),
  hasDeclined: v.optional(v.boolean(), false),
})

export interface SetVoteParams extends PullRequestScope {
  /** The current user's id: a vote can only be cast for yourself. */
  reviewerId: string
  vote: Vote
}

/**
 * Casts (or with 0 resets) the user's vote. `PUT` adds the user as a reviewer when
 * needed; `PATCH /reviewers/{id}` cannot set votes. Sent once; never retried.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-reviewers/create-pull-request-reviewer
 */
export async function setVote(
  client: AzureDevOpsClient,
  { reviewerId, vote, ...scope }: SetVoteParams,
): Promise<Reviewer> {
  const response = await client.json({
    method: 'PUT',
    path: [
      scope.project,
      '_apis',
      'git',
      'repositories',
      scope.repositoryId,
      'pullRequests',
      scope.pullRequestId,
      'reviewers',
      reviewerId,
    ],
    body: { vote },
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const reviewer = parseResponse(ReviewerSchema, response.data, 'reviewer')
  return {
    id: reviewer.id,
    displayName: reviewer.displayName,
    ...(reviewer.uniqueName === undefined ? {} : { uniqueName: reviewer.uniqueName }),
    vote: reviewer.vote,
    isRequired: reviewer.isRequired,
    hasDeclined: reviewer.hasDeclined,
  }
}
