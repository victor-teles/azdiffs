// Hand-written inbox fixtures: pull request lists for the two saved organizations of the
// shared e2e server. No real organization, person, or code.

export const SECOND_ORGANIZATION = 'second-fixture-org'
export const SECOND_PROJECT = 'Second Project'

const USER = { id: '00000000-0000-4000-8000-00000000a11c', displayName: 'Fixture User' }
const person = (id: string, displayName: string) => ({
  id: `00000000-0000-4000-8000-0000000${id}`,
  displayName,
})
const ADA = person('00ad1', 'Ada Example')
const LIN = person('00ad2', 'Lin Author')
const ANA = person('00ad3', 'Ana Souza')
const BEN = person('00ad4', 'Ben Reviewer')
const AUTHOR = { id: '00000000-0000-4000-8000-0000000000e1', displayName: 'Fixture Author' }

interface Options {
  id: number
  title: string
  project: string
  repository: string
  repositoryId?: string
  author: { id: string; displayName: string }
  reviewers?: { id: string; displayName: string; vote: number; isRequired?: boolean }[]
  created: string
  isDraft?: boolean
  mergeStatus?: string
}

export function listItem(options: Options): Record<string, unknown> {
  return {
    pullRequestId: options.id,
    title: options.title,
    description: 'Cut to 400 characters in lists.',
    status: 'active',
    isDraft: options.isDraft ?? false,
    createdBy: options.author,
    creationDate: options.created,
    sourceRefName: 'refs/heads/feature/fixture',
    targetRefName: 'refs/heads/main',
    mergeStatus: options.mergeStatus ?? 'succeeded',
    reviewers: (options.reviewers ?? []).map((reviewer) => ({
      hasDeclined: false,
      isRequired: false,
      ...reviewer,
    })),
    repository: {
      id: options.repositoryId ?? `repo-${options.repository}`,
      name: options.repository,
      project: { id: `project-${options.project}`, name: options.project },
    },
  }
}

/** The fixture pull request the overview tests use, as a list item. */
const FIXTURE_PR = listItem({
  id: 1234,
  title: 'Add retry with backoff to the fixture client',
  project: 'Fixture Project',
  repository: 'fixture-repo',
  repositoryId: '00000000-0000-4000-8000-0000000000c1',
  author: AUTHOR,
  reviewers: [{ ...USER, vote: 0, isRequired: true }],
  created: '2026-11-20T10:00:00Z',
})

export function defaultInbox(): Record<string, Record<string, unknown>[]> {
  return {
    'fixture-org': [
      FIXTURE_PR,
      listItem({
        id: 1301,
        title: 'Tighten the payment timeout',
        project: 'Fixture Project',
        repository: 'payments-api',
        author: ADA,
        reviewers: [{ ...USER, vote: 10 }],
        created: '2026-11-18T09:00:00Z',
        mergeStatus: 'conflicts',
      }),
      listItem({
        id: 1302,
        title: 'New ledger export',
        project: 'Fixture Project',
        repository: 'payments-api',
        author: LIN,
        reviewers: [{ ...USER, vote: -5 }],
        created: '2026-11-19T09:00:00Z',
        isDraft: true,
      }),
      listItem({
        id: 1310,
        title: 'Remove the legacy retry helper',
        project: 'Fixture Project',
        repository: 'fixture-repo',
        author: USER,
        reviewers: [
          { ...ADA, vote: 10 },
          { ...LIN, vote: -5 },
        ],
        created: '2026-11-21T09:00:00Z',
      }),
      listItem({
        id: 1311,
        title: 'Document the backoff settings',
        project: 'Fixture Project',
        repository: 'docs',
        author: USER,
        created: '2026-11-22T09:00:00Z',
      }),
    ],
    [SECOND_ORGANIZATION]: [
      listItem({
        id: 88,
        title: 'Batch tenant event processing',
        project: SECOND_PROJECT,
        repository: 'events',
        author: ANA,
        reviewers: [{ ...USER, vote: 0 }],
        created: '2026-11-23T09:00:00Z',
      }),
      listItem({
        id: 90,
        title: 'Upgrade the queue client',
        project: SECOND_PROJECT,
        repository: 'events',
        author: USER,
        reviewers: [{ ...BEN, vote: 10 }],
        created: '2026-11-24T09:00:00Z',
      }),
    ],
  }
}
