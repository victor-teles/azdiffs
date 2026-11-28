// Test support (not bundled): review queue items for the picker tests.
// Hand-written fixtures: no real organization, person, or code.
import { type PullRequest, type ReviewQueueEntry, reviewGroup } from '@azdiffs/azure-devops'
import type { QueueItem } from '../picker/format.ts'

export function queueItem(
  overrides: {
    id?: number
    title?: string
    repository?: string
    author?: string
    organization?: string
    isDraft?: boolean
    mergeStatus?: PullRequest['mergeStatus']
    vote?: number
    created?: string
    currentBranch?: boolean
    authoredByMe?: boolean
  } = {},
): QueueItem {
  const vote = overrides.vote ?? 0
  const pullRequest: PullRequest = {
    pullRequestId: overrides.id ?? 1234,
    title: overrides.title ?? 'Batch tenant event processing',
    description: '',
    status: 'active',
    isDraft: overrides.isDraft ?? false,
    author: { id: 'author', displayName: overrides.author ?? 'Ana Souza' },
    creationDate: overrides.created ?? '2026-11-25T12:00:00.000Z',
    closedDate: null,
    sourceBranch: 'feature',
    targetBranch: 'main',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    mergeStatus: overrides.mergeStatus ?? 'succeeded',
    lastMergeSourceCommit: null,
    lastMergeTargetCommit: null,
    lastMergeCommit: null,
    reviewers: [],
    labels: [],
    repository: {
      id: 'repo',
      name: overrides.repository ?? 'payments-api',
      projectId: 'p',
      projectName: 'Payments',
    },
    supportsIterations: true,
    autoCompleteSetBy: null,
    completionOptions: null,
    mergeFailureMessage: null,
  }
  const entry: ReviewQueueEntry = { pullRequest, vote, group: reviewGroup(vote), isRequired: false }
  return {
    organization: overrides.organization ?? 'contoso',
    entry,
    ...(overrides.currentBranch === undefined ? {} : { currentBranch: overrides.currentBranch }),
    ...(overrides.authoredByMe === undefined ? {} : { authoredByMe: overrides.authoredByMe }),
  }
}
