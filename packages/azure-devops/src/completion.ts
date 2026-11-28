// How a pull request is completed: the merge strategies and the one builder of the
// `completionOptions` object every completion and auto-complete request sends.
// Pure; the builder never emits policy bypass or internal fields.

/** `GitPullRequestMergeStrategy`, in the order Azure DevOps lists them. */
export const MERGE_STRATEGIES = ['noFastForward', 'squash', 'rebase', 'rebaseMerge'] as const
export type MergeStrategy = (typeof MERGE_STRATEGIES)[number]

export function isMergeStrategy(value: unknown): value is MergeStrategy {
  return typeof value === 'string' && (MERGE_STRATEGIES as readonly string[]).includes(value)
}

/** Merge (no fast-forward) and squash create one commit whose message the user may write. */
export function strategyTakesCommitMessage(strategy: MergeStrategy): boolean {
  return strategy === 'noFastForward' || strategy === 'squash'
}

/** What the user chose in the completion dialog. */
export interface CompletionChoices {
  mergeStrategy: MergeStrategy
  deleteSourceBranch: boolean
  transitionWorkItems: boolean
  /** Used only for merge and squash; empty or whitespace means the service's default. */
  mergeCommitMessage?: string | null
}

/**
 * The `completionOptions` body. Only these four keys exist on it: the policy bypass
 * fields, the deprecated squash flag and the internal auto-complete trigger are never
 * sent (completion.test.ts asserts their absence).
 */
export interface CompletionOptionsBody {
  mergeStrategy: MergeStrategy
  deleteSourceBranch: boolean
  transitionWorkItems: boolean
  mergeCommitMessage?: string
}

/** The one place `completionOptions` is built. Keys are copied one by one, never spread. */
export function buildCompletionOptions(choices: CompletionChoices): CompletionOptionsBody {
  if (!isMergeStrategy(choices.mergeStrategy)) {
    throw new TypeError('Unknown merge strategy')
  }
  const body: CompletionOptionsBody = {
    mergeStrategy: choices.mergeStrategy,
    deleteSourceBranch: choices.deleteSourceBranch === true,
    transitionWorkItems: choices.transitionWorkItems === true,
  }
  const message = choices.mergeCommitMessage?.trim() ?? ''
  if (strategyTakesCommitMessage(choices.mergeStrategy) && message.length > 0) {
    body.mergeCommitMessage = message
  }
  return body
}

/** `Merged PR {id}: {title}`, the message Azure DevOps proposes. */
export function defaultMergeCommitMessage(pullRequestId: number, title: string): string {
  return `Merged PR ${pullRequestId}: ${title}`
}
