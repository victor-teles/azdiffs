// Saving the title or the description (Plan 020, decision 6): a save never silently
// overwrites someone else's edit. It re-reads the pull request first; when the field no
// longer equals the text the edit started from (nor the text being saved), nothing is sent
// and the editor is told what is there now. "Save mine anyway" sends without that check.
// One save at a time.
import { getPullRequest, type PullRequest, updatePullRequestText } from '@azdiffs/azure-devops'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { clientFor } from '../../lib/azure-devops.ts'
import type { OverviewScope } from '../pr-overview/queries.ts'
import { type PullRequestLocation, pullRequestKeys } from '../pull-request/queries.ts'
import { normalizeTitle } from './edit-text.ts'

export type TextField = 'title' | 'description'

export interface SaveTextInput {
  field: TextField
  /** The field's text when the edit started. */
  base: string
  next: string
  /** Send even if the field changed meanwhile. */
  force: boolean
}

export type SaveTextOutcome =
  | { kind: 'saved' }
  /** Nothing was sent: the field is now `theirs`. */
  | { kind: 'changed'; theirs: string }

/** The title is compared as one trimmed line; the description exactly as Azure DevOps keeps it. */
const comparable = (field: TextField, text: string) =>
  field === 'title' ? normalizeTitle(text) : text

export function useSaveText(location: PullRequestLocation, scope: OverviewScope) {
  const queryClient = useQueryClient()
  const key = pullRequestKeys.detail(location)
  // Released only when the save settled: a double press cannot send twice.
  const lock = useRef(false)

  const store = (updated: PullRequest | null) => {
    if (updated !== null) queryClient.setQueryData<PullRequest>(key, updated)
    void queryClient.invalidateQueries({ queryKey: key })
    // The inbox lists show titles.
    void queryClient.invalidateQueries({ queryKey: ['inbox'] })
  }

  const mutation = useMutation<SaveTextOutcome, unknown, SaveTextInput>({
    retry: false,
    mutationFn: async ({ field, base, next, force }) => {
      const client = clientFor(location.organization)
      if (!force) {
        const latest = await getPullRequest(client, {
          project: location.project,
          pullRequestId: location.pullRequestId,
        })
        const now = comparable(field, latest[field])
        // Already what is being saved: there is nothing of theirs to lose.
        if (now !== comparable(field, base) && now !== comparable(field, next)) {
          queryClient.setQueryData<PullRequest>(key, latest)
          return { kind: 'changed', theirs: latest[field] }
        }
      }
      const updated = await updatePullRequestText(client, {
        project: scope.project,
        repositoryId: scope.repositoryId,
        pullRequestId: scope.pullRequestId,
        [field]: next,
      })
      store(updated)
      return { kind: 'saved' }
    },
    onSettled: () => {
      lock.current = false
    },
  })

  return {
    busy: mutation.isPending,
    save(
      input: SaveTextInput,
      handlers: { onSuccess(outcome: SaveTextOutcome): void; onError(error: unknown): void },
    ) {
      if (lock.current) return
      lock.current = true
      mutation.mutate(input, handlers)
    },
  }
}
