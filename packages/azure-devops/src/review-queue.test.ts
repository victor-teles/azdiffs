import { describe, expect, test } from 'bun:test'
import type { PullRequest, Reviewer } from './pull-requests.ts'
import { toReviewQueue } from './review-queue.ts'

// Hand-written fixtures: no real organization, person, or code.
const ME = 'AAAAAAAA-0000-0000-0000-000000000001'
const OTHER = 'bbbbbbbb-0000-0000-0000-000000000002'

function reviewer(id: string, vote = 0, extra: Partial<Reviewer> = {}): Reviewer {
  return { id, displayName: id, vote, isRequired: false, hasDeclined: false, ...extra }
}

function pr(
  id: number,
  options: {
    reviewers?: Reviewer[]
    author?: string
    isDraft?: boolean
    created?: string
    repositoryId?: string
  } = {},
): PullRequest {
  return {
    pullRequestId: id,
    title: `PR ${id}`,
    description: '',
    status: 'active',
    isDraft: options.isDraft ?? false,
    author: { id: options.author ?? OTHER, displayName: 'Author' },
    creationDate: options.created ?? '2026-11-01T00:00:00.000Z',
    closedDate: null,
    sourceBranch: 'feature',
    targetBranch: 'main',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    lastMergeSourceCommit: null,
    lastMergeTargetCommit: null,
    lastMergeCommit: null,
    reviewers: options.reviewers ?? [reviewer(ME.toLowerCase())],
    labels: [],
    repository: {
      id: options.repositoryId ?? 'repo',
      name: 'api',
      projectId: 'p',
      projectName: 'P',
    },
    supportsIterations: true,
    autoCompleteSetBy: null,
    completionOptions: null,
    mergeFailureMessage: null,
  }
}

const ids = (pullRequests: PullRequest[]): number[] =>
  toReviewQueue(pullRequests, ME).map((entry) => entry.pullRequest.pullRequestId)

describe('toReviewQueue', () => {
  test('own pull requests, declined ones and ones without me as reviewer are excluded', () => {
    expect(
      ids([
        pr(1),
        pr(2, { author: ME.toLowerCase() }),
        pr(3, { reviewers: [reviewer(ME, 0, { hasDeclined: true })] }),
        pr(4, { reviewers: [reviewer(OTHER)] }),
        pr(5, { reviewers: [] }),
      ]),
    ).toEqual([1])
  })

  test('the user id is compared without regard to case', () => {
    expect(ids([pr(1, { reviewers: [reviewer(ME.toUpperCase())] })])).toEqual([1])
  })

  test('order: not voted, then waiting/rejected, then approved; drafts last in a group; newest first', () => {
    const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T00:00:00.000Z`
    const queue = ids([
      pr(1, { reviewers: [reviewer(ME, 10)], created: at(20) }),
      pr(2, { reviewers: [reviewer(ME, 0)], created: at(1) }),
      pr(3, { reviewers: [reviewer(ME, -5)], created: at(5) }),
      pr(4, { reviewers: [reviewer(ME, 0)], created: at(10), isDraft: true }),
      pr(5, { reviewers: [reviewer(ME, 0)], created: at(3) }),
      pr(6, { reviewers: [reviewer(ME, -10)], created: at(6) }),
      pr(7, { reviewers: [reviewer(ME, 5)], created: at(2) }),
      pr(8, { reviewers: [reviewer(ME, 0)], created: at(30), isDraft: true }),
    ])
    expect(queue).toEqual([5, 2, 8, 4, 6, 3, 1, 7])
  })

  test('entries carry the vote, its group and whether I am required', () => {
    const [entry] = toReviewQueue(
      [pr(1, { reviewers: [reviewer(ME, -5, { isRequired: true })] })],
      ME,
    )
    expect(entry).toMatchObject({ vote: -5, group: 'changes-requested', isRequired: true })
  })

  test('the same pull request twice appears once', () => {
    expect(ids([pr(1), pr(1), pr(1, { repositoryId: 'other' })])).toEqual([1, 1])
  })
})
