import { describe, expect, test } from 'bun:test'
import { AzureDevOpsError, createAzureDevOpsClient, type FetchLike } from '@azdiffs/azure-devops'
import { AzCliError } from '@azdiffs/azure-devops/az-cli'
import { CredentialError } from './credentials.ts'
import type { QueueItem } from './picker/format.ts'
import {
  failureReason,
  loadReviewQueue,
  repositoryTarget,
  resolveTargets,
} from './review-queue-loader.ts'
import { emptySettings, type Settings, withOrganization } from './settings.ts'

// Hand-written fixtures: no real organization, person, or code.
const USER = '11111111-2222-3333-4444-555555555555'

function settingsWith(
  entries: Array<[string, string | null]>,
  defaultOrganization: string | null = entries[0]?.[0] ?? null,
): Settings {
  let settings = emptySettings()
  for (const [organization, project] of entries) {
    settings = withOrganization(
      settings,
      organization,
      { project, auth: { method: 'azure-cli', tenant: null } },
      { token: null, makeDefault: organization === defaultOrganization },
    )
  }
  return settings
}

describe('resolveTargets', () => {
  const settings = settingsWith([
    ['contoso', 'Payments'],
    ['fabrikam', null],
  ])

  test('the default organization and its saved project', () => {
    expect(resolveTargets(settings, { organizations: [], project: undefined })).toEqual({
      kind: 'targets',
      targets: [{ organization: 'contoso', project: 'Payments', repository: null, branch: null }],
    })
  })

  test('--org twice, each with its own saved project', () => {
    expect(
      resolveTargets(settings, { organizations: ['fabrikam', 'Contoso'], project: undefined }),
    ).toEqual({
      kind: 'targets',
      targets: [
        { organization: 'fabrikam', project: null, repository: null, branch: null },
        { organization: 'contoso', project: 'Payments', repository: null, branch: null },
      ],
    })
  })

  test('--project overrides; --all-projects gives null', () => {
    expect(resolveTargets(settings, { organizations: [], project: 'Web' })).toMatchObject({
      targets: [{ organization: 'contoso', project: 'Web' }],
    })
    expect(resolveTargets(settings, { organizations: [], project: null })).toMatchObject({
      targets: [{ organization: 'contoso', project: null, repository: null, branch: null }],
    })
  })

  test('an organization that is not saved gives the setup guidance', () => {
    expect(resolveTargets(settings, { organizations: ['northwind'], project: undefined })).toEqual({
      kind: 'error',
      message: 'northwind is not set up. Run: npx azdiffs setup --org northwind',
    })
  })

  test('no default saved: the first organization by name', () => {
    const noDefault = {
      ...settingsWith([
        ['zeta', null],
        ['alpha', 'A'],
      ]),
      defaultOrganization: null,
    }
    expect(resolveTargets(noDefault, { organizations: [], project: undefined })).toMatchObject({
      targets: [{ organization: 'alpha', project: 'A' }],
    })
  })
})

describe('repositoryTarget', () => {
  const settings = settingsWith([['contoso', 'Web']])
  const context = {
    remote: { organization: 'contoso', project: 'Payments', repository: 'payments-api' },
    branch: 'feature/retry',
  }

  test('a saved organization: its repository and branch, not the saved default project', () => {
    expect(repositoryTarget(settings, context)).toEqual({
      organization: 'contoso',
      project: 'Payments',
      repository: 'payments-api',
      branch: 'feature/retry',
    })
  })

  test('an organization that is not saved: null', () => {
    expect(
      repositoryTarget(settings, { ...context, remote: { ...context.remote, organization: 'x' } }),
    ).toBeNull()
  })
})

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function pullRequest(id: number, vote: number, created: string) {
  return {
    pullRequestId: id,
    title: `PR ${id}`,
    status: 'active',
    createdBy: { id: 'someone', displayName: 'Someone' },
    creationDate: created,
    sourceRefName: 'refs/heads/f',
    targetRefName: 'refs/heads/main',
    reviewers: [{ id: USER, displayName: 'Me', vote }],
    repository: { id: `r${id}`, name: 'api', project: { id: 'p', name: 'P' } },
  }
}

describe('loadReviewQueue', () => {
  test('two organizations where one fails: the other one’s items plus one failure record', async () => {
    const calls: string[] = []
    const fetch: FetchLike = async (input) => {
      calls.push(String(input))
      const organization = input.pathname.split('/')[1]
      if (organization === 'broken') return json({ message: 'TF400813' }, 401)
      if (input.pathname.endsWith('/connectionData')) {
        return json({ authenticatedUser: { id: USER, providerDisplayName: 'Me' } })
      }
      return json({
        value: [
          pullRequest(1, 10, '2026-11-25T00:00:00Z'),
          pullRequest(2, 0, '2026-11-01T00:00:00Z'),
        ],
      })
    }
    const result = await loadReviewQueue({
      targets: [
        { organization: 'contoso', project: 'P', repository: null, branch: null },
        { organization: 'broken', project: null, repository: null, branch: null },
      ],
      getClient: (organization) =>
        createAzureDevOpsClient({ organization, getAuthorization: () => 'Bearer fake', fetch }),
    })
    expect(
      result.items.map((item) => [item.organization, item.entry.pullRequest.pullRequestId]),
    ).toEqual([
      ['contoso', 2],
      ['contoso', 1],
    ])
    expect(result.failures).toEqual([
      {
        organization: 'broken',
        reason: 'sign-in not accepted; run npx azdiffs setup --org broken',
      },
    ])
    expect(calls.filter((call) => call.includes('/broken/'))).toHaveLength(1)
  })

  test('queues of several organizations are merged in queue order', async () => {
    const created: Record<string, string> = {
      a: '2026-11-01T00:00:00Z',
      b: '2026-11-20T00:00:00Z',
    }
    const fetch: FetchLike = async (input) => {
      const organization = input.pathname.split('/')[1] ?? ''
      if (input.pathname.endsWith('/connectionData')) {
        return json({ authenticatedUser: { id: USER, providerDisplayName: 'Me' } })
      }
      return json({
        value: [pullRequest(organization === 'a' ? 1 : 2, 0, created[organization] ?? '')],
      })
    }
    const result = await loadReviewQueue({
      targets: [
        { organization: 'a', project: 'P', repository: null, branch: null },
        { organization: 'b', project: 'P', repository: null, branch: null },
      ],
      getClient: (organization) =>
        createAzureDevOpsClient({ organization, getAuthorization: () => 'Bearer fake', fetch }),
    })
    expect(result.items.map((item) => item.organization)).toEqual(['b', 'a'])
  })

  test('at most four organizations load at once', async () => {
    let running = 0
    let peak = 0
    const fetch: FetchLike = async (input) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return input.pathname.endsWith('/connectionData')
        ? json({ authenticatedUser: { id: USER, providerDisplayName: 'Me' } })
        : json({ value: [] })
    }
    const targets = Array.from({ length: 9 }, (_, index) => ({
      organization: `org${index}`,
      project: 'P',
      repository: null,
      branch: null,
    }))
    const result = await loadReviewQueue({
      targets,
      getClient: (organization) =>
        createAzureDevOpsClient({ organization, getAuthorization: () => 'Bearer fake', fetch }),
    })
    expect(result.failures).toEqual([])
    expect(peak).toBeLessThanOrEqual(4)
    expect(peak).toBeGreaterThan(1)
  })

  test('a capped project search is reported as a note', async () => {
    const projects = Array.from({ length: 27 }, (_, index) => ({
      id: `p${index}`,
      name: `P${index}`,
    }))
    const fetch: FetchLike = async (input) => {
      if (input.pathname.endsWith('/connectionData')) {
        return json({ authenticatedUser: { id: USER, providerDisplayName: 'Me' } })
      }
      if (input.pathname === '/contoso/_apis/git/pullrequests') return json({}, 404)
      if (input.pathname === '/contoso/_apis/projects') return json({ value: projects })
      return json({ value: [] })
    }
    const result = await loadReviewQueue({
      targets: [{ organization: 'contoso', project: null, repository: null, branch: null }],
      getClient: (organization) =>
        createAzureDevOpsClient({ organization, getAuthorization: () => 'Bearer fake', fetch }),
    })
    expect(result.notes).toEqual([
      'contoso: searched the first 25 of 27 projects. Choose one with --project <name>.',
    ])
  })
})

describe('failureReason', () => {
  const target = {
    organization: 'contoso',
    project: 'Pay\u001b[31mments',
    repository: null,
    branch: null,
  }
  test('short reasons for each kind of failure, sanitized', () => {
    expect(failureReason(new AzCliError('not-logged-in', 'x'), target)).toBe(
      'not signed in; run az login',
    )
    expect(failureReason(new CredentialError('pat-missing', 'x'), target)).toBe(
      'no token stored; run npx azdiffs setup --org contoso',
    )
    expect(failureReason(new AzureDevOpsError('not-found', 'x', 404), target)).toBe(
      'project Payments not found',
    )
    expect(failureReason(new AzureDevOpsError('unexpected', 'bad\u001b[2J answer'), target)).toBe(
      'bad answer',
    )
    expect(failureReason(new Error('boom'), target)).toBe('unexpected error')
    expect(
      failureReason(new AzureDevOpsError('not-found', 'x', 404), {
        ...target,
        project: 'Payments',
        repository: 'api',
      }),
    ).toBe('repository Payments/api not found')
  })
})

describe('loadReviewQueue: a repository target', () => {
  const TARGET = {
    organization: 'contoso',
    project: 'Payments',
    repository: 'payments-api',
    branch: 'feature/retry',
  }
  const REPOSITORY_PATH = '/contoso/Payments/_apis/git/repositories/payments-api/pullrequests'

  /** Not reviewed by the user. */
  function otherPullRequest(id: number, created: string, extra: Record<string, unknown> = {}) {
    return { ...pullRequest(id, 0, created), reviewers: [], ...extra }
  }

  function branchPullRequest(id: number, created: string, extra: Record<string, unknown> = {}) {
    return otherPullRequest(id, created, {
      createdBy: { id: USER.toUpperCase(), displayName: 'Me' },
      sourceRefName: 'refs/heads/feature/retry',
      ...extra,
    })
  }

  /** Answers connectionData and the repository's active pull request list. */
  function fake(list: () => Response) {
    const calls: string[] = []
    const fetch: FetchLike = async (input) => {
      calls.push(String(input))
      if (input.pathname.endsWith('/connectionData')) {
        return json({ authenticatedUser: { id: USER, providerDisplayName: 'Me' } })
      }
      return input.pathname === REPOSITORY_PATH ? list() : json({ message: 'no' }, 404)
    }
    return {
      calls,
      getClient: (organization: string) =>
        createAzureDevOpsClient({ organization, getAuthorization: () => 'Bearer fake', fetch }),
    }
  }

  const summary = (items: readonly QueueItem[]) =>
    items.map((item) => [
      item.entry.pullRequest.pullRequestId,
      item.section,
      item.currentBranch === true,
      item.authoredByMe === true,
    ])

  test('one list of every active pull request: this branch, waiting for review, then the others', async () => {
    const api = fake(() =>
      json({
        value: [
          otherPullRequest(50, '2026-11-20T00:00:00Z'),
          branchPullRequest(40, '2026-11-01T00:00:00Z'),
          pullRequest(2, 10, '2026-11-27T00:00:00Z'),
          otherPullRequest(51, '2026-11-24T00:00:00Z', {
            createdBy: { id: USER, displayName: 'Me' },
          }),
          branchPullRequest(41, '2026-11-26T00:00:00Z', {
            reviewers: [{ id: USER, displayName: 'Me', vote: -5, isRequired: true }],
          }),
          pullRequest(1, 0, '2026-11-27T00:00:00Z'),
        ],
      }),
    )
    const result = await loadReviewQueue({ targets: [TARGET], getClient: api.getClient })
    expect(summary(result.items)).toEqual([
      [41, 'branch', true, true],
      [40, 'branch', true, true],
      [1, 'review', false, false],
      [2, 'review', false, false],
      [51, 'other', false, true],
      [50, 'other', false, false],
    ])
    expect(result.items[0]?.entry).toMatchObject({
      vote: -5,
      group: 'changes-requested',
      isRequired: true,
    })
    expect(result.items[1]?.entry).toMatchObject({ vote: 0, group: 'not-voted', isRequired: false })
    expect(api.calls.slice(1)).toEqual([
      'https://dev.azure.com/contoso/Payments/_apis/git/repositories/payments-api/pullrequests?searchCriteria.status=active&$top=100&api-version=7.1',
    ])
    expect(result.notes).toEqual([])
  })

  test('a branch pull request waiting for my review appears once, first', async () => {
    const shared = {
      ...pullRequest(7, 0, '2026-11-20T00:00:00Z'),
      sourceRefName: 'refs/heads/feature/retry',
    }
    const api = fake(() => json({ value: [pullRequest(8, 0, '2026-11-27T00:00:00Z'), shared] }))
    const result = await loadReviewQueue({ targets: [TARGET], getClient: api.getClient })
    expect(summary(result.items)).toEqual([
      [7, 'branch', true, false],
      [8, 'review', false, false],
    ])
  })

  test('the list failing fails the organization', async () => {
    const api = fake(() => json({ message: 'no' }, 404))
    const result = await loadReviewQueue({ targets: [TARGET], getClient: api.getClient })
    expect(result.items).toEqual([])
    expect(result.failures).toEqual([
      { organization: 'contoso', reason: 'repository Payments/payments-api not found' },
    ])
  })

  test('no branch (detached HEAD): no branch section', async () => {
    const api = fake(() => json({ value: [branchPullRequest(40, '2026-11-01T00:00:00Z')] }))
    const result = await loadReviewQueue({
      targets: [{ ...TARGET, branch: null }],
      getClient: api.getClient,
    })
    expect(summary(result.items)).toEqual([[40, 'other', false, true]])
  })
})
