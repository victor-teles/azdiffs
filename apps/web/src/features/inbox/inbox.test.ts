import { afterEach, describe, expect, test } from 'bun:test'
import {
  type PullRequest,
  type Reviewer,
  toCreatedByMe,
  toReviewQueue,
} from '@azdiffs/azure-devops'
import { setLocale } from '../../i18n/locale.ts'
import {
  createdRows,
  filterRows,
  matchesInboxQuery,
  reviewRows,
  rowBadges,
  rowPath,
  switcherRows,
  voteSummary,
} from './inbox.ts'
import { accountLevelCallsAllowed } from './saved-settings.ts'

// Hand-written fixtures only: no real organization, person, or code.
const ME = 'aaaaaaaa-0000-0000-0000-000000000001'
const OTHER = 'bbbbbbbb-0000-0000-0000-000000000002'

function reviewer(id: string, vote = 0, extra: Partial<Reviewer> = {}): Reviewer {
  return { id, displayName: id, vote, isRequired: false, hasDeclined: false, ...extra }
}

function pr(id: number, overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    pullRequestId: id,
    title: `Pull request ${id}`,
    description: '',
    status: 'active',
    isDraft: false,
    author: { id: OTHER, displayName: 'Other Author' },
    creationDate: `2026-11-${String(10 + id).padStart(2, '0')}T00:00:00.000Z`,
    closedDate: null,
    sourceBranch: 'feature',
    targetBranch: 'main',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    lastMergeSourceCommit: null,
    lastMergeTargetCommit: null,
    lastMergeCommit: null,
    reviewers: [reviewer(ME)],
    labels: [],
    repository: { id: 'repo', name: 'payments-api', projectId: 'p', projectName: 'Big Project' },
    supportsIterations: true,
    autoCompleteSetBy: null,
    completionOptions: null,
    mergeFailureMessage: null,
    ...overrides,
  }
}

describe('inbox lists', () => {
  test('To review excludes the user’s own pull requests and keeps the queue order', () => {
    const list = [
      pr(1, { reviewers: [reviewer(ME, 10)] }),
      pr(2, { author: { id: ME, displayName: 'Me' } }),
      pr(3),
      pr(4, { isDraft: true }),
    ]
    const rows = reviewRows('contoso', toReviewQueue(list, ME))
    expect(rows.map((row) => row.pullRequest.pullRequestId)).toEqual([3, 4, 1])
    expect(rows.map((row) => row.vote)).toEqual([0, 0, 10])
  })

  test('Created by me is newest first', () => {
    const mine = { id: ME, displayName: 'Me' }
    const rows = createdRows(
      'contoso',
      toCreatedByMe(
        [pr(1, { author: mine }), pr(5, { author: mine }), pr(3, { author: mine })],
        ME,
      ),
    )
    expect(rows.map((row) => row.pullRequest.pullRequestId)).toEqual([5, 3, 1])
  })

  test('filter by title, repository and id; every word must match', () => {
    const rows = createdRows('contoso', [
      pr(12, { title: 'Add retry with backoff' }),
      pr(34, {
        title: 'Fix login',
        repository: { id: 'r2', name: 'web-portal', projectId: 'p', projectName: 'Web' },
      }),
    ])
    const ids = (query: string) =>
      filterRows(rows, query).map((row) => row.pullRequest.pullRequestId)
    expect(ids('')).toEqual([12, 34])
    expect(ids('RETRY')).toEqual([12])
    expect(ids('portal')).toEqual([34])
    expect(ids('!34')).toEqual([34])
    expect(ids('3')).toEqual([34])
    expect(ids('retry payments')).toEqual([12])
    expect(ids('retry portal')).toEqual([])
    expect(matchesInboxQuery(pr(7), '   ')).toBe(true)
  })

  test('rows open the mirrored overview path', () => {
    const [row] = createdRows('contoso', [pr(9)])
    expect(row && rowPath(row)).toBe('/contoso/Big%20Project/_git/payments-api/pullrequest/9')
  })
})

describe('row details', () => {
  test('vote summary', () => {
    expect(voteSummary(pr(1, { reviewers: [] }))).toBe('No reviewers')
    expect(
      voteSummary(pr(1, { reviewers: [reviewer('a'), reviewer('b', 0, { hasDeclined: true })] })),
    ).toBe('No votes yet')
    expect(
      voteSummary(
        pr(1, {
          reviewers: [reviewer('a', 10), reviewer('b', 5), reviewer('c', -5), reviewer('d', -10)],
        }),
      ),
    ).toBe('2 approved · 1 waiting · 1 rejected')
  })

  test('badges: draft, conflicts and the user’s own vote', () => {
    const [row] = reviewRows('contoso', [
      {
        pullRequest: pr(1, { isDraft: true, mergeStatus: 'conflicts' }),
        vote: -10,
        group: 'changes-requested',
        isRequired: false,
      },
    ])
    expect(row && rowBadges(row).map((badge) => badge.label)).toEqual([
      'Draft',
      'Conflicts',
      'You rejected',
    ])
    const [plain] = reviewRows('contoso', [
      { pullRequest: pr(2), vote: 0, group: 'not-voted', isRequired: false },
    ])
    expect(plain && rowBadges(plain)).toEqual([])
  })
})

describe('row details in another language', () => {
  afterEach(() => setLocale('en'))

  test('pt-BR vote summary counts each vote in its own plural', () => {
    setLocale('pt-BR')
    expect(voteSummary(pr(1, { reviewers: [] }))).toBe('Sem revisores')
    expect(
      voteSummary(
        pr(1, {
          reviewers: [reviewer('a', 10), reviewer('b', 5), reviewer('c', -5), reviewer('d', -10)],
        }),
      ),
    ).toBe('2 aprovações · 1 aguardando · 1 rejeição')
  })

  test('es badges', () => {
    setLocale('es')
    const [row] = reviewRows('contoso', [
      { pullRequest: pr(1, { isDraft: true }), vote: 5, group: 'approved', isRequired: false },
    ])
    expect(row && rowBadges(row).map((badge) => badge.label)).toEqual([
      'Borrador',
      'Aprobaste con sugerencias',
    ])
  })
})

describe('quick switcher rows', () => {
  test('every row once across lists and organizations, filtered, capped', () => {
    const review = reviewRows('contoso', toReviewQueue([pr(1), pr(2)], ME))
    const created = createdRows('contoso', [pr(2), pr(3, { title: 'Rename the queue' })])
    const elsewhere = createdRows('fabrikam', [pr(2)])
    const all = switcherRows([review, created, elsewhere], '')
    expect(all.map((row) => `${row.organization}/${row.pullRequest.pullRequestId}`)).toEqual([
      'contoso/2',
      'contoso/1',
      'contoso/3',
      'fabrikam/2',
    ])
    expect(
      switcherRows([review, created], 'queue').map((row) => row.pullRequest.pullRequestId),
    ).toEqual([3])
    expect(switcherRows([review, created], '', 2)).toHaveLength(2)
  })
})

describe('account-level calls', () => {
  const org = (name: string, method: 'azure-cli' | 'pat') => ({ name, project: null, method })
  test('skipped only when organizations are saved and none uses the Azure CLI', () => {
    expect(accountLevelCallsAllowed({ defaultOrganization: null, organizations: [] })).toBe(true)
    expect(
      accountLevelCallsAllowed({ defaultOrganization: 'a', organizations: [org('a', 'pat')] }),
    ).toBe(false)
    expect(
      accountLevelCallsAllowed({
        defaultOrganization: 'a',
        organizations: [org('a', 'pat'), org('b', 'azure-cli')],
      }),
    ).toBe(true)
  })
})
