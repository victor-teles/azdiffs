// Casting a vote on the pull request: it shows at once and rolls back if Azure DevOps
// refuses. The header's control and the review's "Wait for author" share it.
import { type PullRequest, type Reviewer, setVote, type Vote } from '@azdiffs/azure-devops'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useT } from '../../i18n/index.ts'
import { clientFor } from '../../lib/azure-devops.ts'
import { type PullRequestLocation, pullRequestKeys } from '../pull-request/queries.ts'
import { useCurrentUser } from '../session/queries.ts'
import { credentialMethod } from '../session/session.ts'
import { sameId, withVote } from './votes.ts'
import { describeWriteError } from './write-errors.ts'

export interface VoteController {
  /** The user's vote; 0 while it is unknown or there is none. */
  current: number
  /** False until the signed-in user is known. */
  ready: boolean
  /** A vote is in flight: another one waits until it settled. */
  busy: boolean
  /** Why the last vote failed, in the page's language. */
  problem: string | null
  cast(vote: Vote): void
}

export function useVote(location: PullRequestLocation, pullRequest: PullRequest): VoteController {
  const t = useT()
  const user = useCurrentUser(location.organization)
  const queryClient = useQueryClient()
  // The failure itself: its words are chosen while rendering, in the page's language.
  const [error, setError] = useState<{ failure: unknown } | null>(null)
  const key = pullRequestKeys.detail(location)

  const mutation = useMutation<
    Reviewer,
    unknown,
    { vote: Vote; previous: number },
    { previous: number }
  >({
    retry: false,
    mutationFn: ({ vote }) =>
      setVote(clientFor(location.organization), {
        project: location.project,
        repositoryId: pullRequest.repository.id,
        pullRequestId: pullRequest.pullRequestId,
        reviewerId: (user.data as NonNullable<typeof user.data>).id,
        vote,
      }),
    onMutate: async ({ vote, previous }) => {
      setError(null)
      await queryClient.cancelQueries({ queryKey: key })
      const me = user.data
      if (me !== undefined) {
        queryClient.setQueryData<PullRequest>(key, (current) =>
          current === undefined ? current : withVote(current, me, vote),
        )
      }
      return { previous }
    },
    onSuccess: (reviewer) => {
      queryClient.setQueryData<PullRequest>(key, (current) =>
        current === undefined ? current : withVote(current, reviewer, reviewer.vote),
      )
    },
    onError: (failure, _variables, context) => {
      const me = user.data
      if (me !== undefined && context !== undefined) {
        queryClient.setQueryData<PullRequest>(key, (current) =>
          current === undefined ? current : withVote(current, me, context.previous),
        )
      }
      setError({ failure })
    },
  })

  const me = user.data
  const current =
    me === undefined
      ? 0
      : (pullRequest.reviewers.find((entry) => sameId(entry.id, me.id))?.vote ?? 0)
  const problem =
    error === null
      ? null
      : describeWriteError(error.failure, {
          repository: pullRequest.repository.name,
          method: credentialMethod(location.organization),
        })
  const text =
    problem === null
      ? null
      : problem.kind === 'sign-in'
        ? t.review.voteControl.signInFailed
        : problem.message
  return {
    current,
    ready: me !== undefined,
    busy: mutation.isPending,
    problem: text,
    cast(vote) {
      if (me === undefined || mutation.isPending || vote === current) return
      mutation.mutate({ vote, previous: current })
    },
  }
}
