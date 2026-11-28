import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { mapWithConcurrency } from './concurrency.ts'
import { AzureDevOpsError } from './errors.ts'
import {
  listPullRequests,
  listPullRequestsForReviewer,
  REVIEWER_CONCURRENCY,
  REVIEWER_PROJECT_CAP,
} from './pull-requests.ts'

// Hand-written fixtures: no real organization, person, or code.
const ME = '11111111-2222-3333-4444-555555555555'

function rawPullRequest(id: number, project = 'Payments', extra: Record<string, unknown> = {}) {
  return {
    pullRequestId: id,
    title: `Fixture pull request ${id}`,
    status: 'active',
    createdBy: { id: 'author-id', displayName: 'Ada Example' },
    creationDate: '2026-11-20T10:00:00Z',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    reviewers: [{ id: ME, displayName: 'Me', vote: 0, hasDeclined: false, isRequired: true }],
    repository: {
      id: `repo-${project}`,
      name: 'api',
      project: { id: `id-${project}`, name: project },
    },
    ...extra,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

/** A fake Azure DevOps that records URLs and how many requests were in flight at once. */
function fakeAzureDevOps(answer: (url: URL) => Response | Promise<Response>) {
  const calls: string[] = []
  let inFlight = 0
  let maxInFlight = 0
  const fetch: FetchLike = async (input) => {
    calls.push(String(input))
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    try {
      await new Promise((resolve) => setTimeout(resolve, 2))
      return await answer(input)
    } finally {
      inFlight--
    }
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
    retry: { sleep: async () => {} },
  })
  return {
    client,
    calls,
    get maxInFlight() {
      return maxInFlight
    },
  }
}

describe('listPullRequests', () => {
  test('encodes the project and every search criterion', async () => {
    const fake = fakeAzureDevOps(() => json({ count: 1, value: [rawPullRequest(1)] }))
    const result = await listPullRequests(fake.client, {
      project: 'Big Project',
      status: 'active',
      reviewerId: ME,
      creatorId: 'a&b=c',
      top: 50,
      skip: 100,
    })
    expect(result.map((pr) => pr.pullRequestId)).toEqual([1])
    expect(fake.calls).toEqual([
      `https://dev.azure.com/contoso/Big%20Project/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${ME}&searchCriteria.creatorId=a%26b%3Dc&$top=50&$skip=100&api-version=7.1`,
    ])
  })

  test('without a project: the organization-wide path', async () => {
    const fake = fakeAzureDevOps(() => json([]))
    await listPullRequests(fake.client)
    expect(fake.calls).toEqual([
      'https://dev.azure.com/contoso/_apis/git/pullrequests?api-version=7.1',
    ])
  })

  test('a repository: the per-repository path, encoded, with sourceRefName', async () => {
    const fake = fakeAzureDevOps(() => json({ value: [rawPullRequest(3)] }))
    await listPullRequests(fake.client, {
      project: 'Big Project',
      repository: 'My Repo',
      status: 'active',
      sourceRefName: 'refs/heads/feature/retry',
      top: 100,
    })
    expect(fake.calls).toEqual([
      'https://dev.azure.com/contoso/Big%20Project/_apis/git/repositories/My%20Repo/pullrequests?searchCriteria.status=active&searchCriteria.sourceRefName=refs%2Fheads%2Ffeature%2Fretry&$top=100&api-version=7.1',
    ])
  })

  test('a repository without a project is refused before any request', async () => {
    const fake = fakeAzureDevOps(() => json({ value: [] }))
    const error = await listPullRequests(fake.client, { repository: 'api' }).catch(
      (caught: unknown) => caught,
    )
    expect(error instanceof AzureDevOpsError && error.kind).toBe('unexpected')
    expect(fake.calls).toEqual([])
  })

  test('one malformed item is skipped; an answer with no readable item is unexpected', async () => {
    const some = fakeAzureDevOps(() => json({ value: [rawPullRequest(1), { pullRequestId: 'x' }] }))
    expect((await listPullRequests(some.client)).map((pr) => pr.pullRequestId)).toEqual([1])

    const none = fakeAzureDevOps(() => json({ value: [{ pullRequestId: 'x' }] }))
    const error = await listPullRequests(none.client).catch((caught: unknown) => caught)
    expect(error instanceof AzureDevOpsError && error.kind).toBe('unexpected')
  })

  test('reviewer flags are read, missing ones default', async () => {
    const fake = fakeAzureDevOps(() =>
      json({
        value: [
          rawPullRequest(1, 'P', {
            reviewers: [{ id: ME, displayName: 'Me', vote: -5, hasDeclined: true }],
          }),
        ],
      }),
    )
    const [pr] = await listPullRequests(fake.client)
    expect(pr?.reviewers).toEqual([
      {
        id: ME,
        displayName: 'Me',
        vote: -5,
        hasDeclined: true,
        isRequired: false,
        isContainer: false,
      },
    ])
  })
})

describe('listPullRequestsForReviewer', () => {
  test('with a project: exactly one request to the per-project endpoint', async () => {
    const fake = fakeAzureDevOps(() => json({ value: [rawPullRequest(7)] }))
    const result = await listPullRequestsForReviewer(fake.client, ME, { project: 'Payments' })
    expect(result.scope).toBe('project')
    expect(result.pullRequests.map((pr) => pr.pullRequestId)).toEqual([7])
    expect(fake.calls).toEqual([
      `https://dev.azure.com/contoso/Payments/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${ME}&$top=100&api-version=7.1`,
    ])
  })

  test('with a project and a repository: the per-repository endpoint', async () => {
    const fake = fakeAzureDevOps(() => json({ value: [rawPullRequest(7)] }))
    const result = await listPullRequestsForReviewer(fake.client, ME, {
      project: 'Payments',
      repository: 'payments-api',
    })
    expect(result.scope).toBe('project')
    expect(fake.calls).toEqual([
      `https://dev.azure.com/contoso/Payments/_apis/git/repositories/payments-api/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${ME}&$top=100&api-version=7.1`,
    ])
  })

  test('a repository without a project fails instead of searching the organization', async () => {
    const fake = fakeAzureDevOps(() => json({ value: [] }))
    const error = await listPullRequestsForReviewer(fake.client, ME, { repository: 'api' }).catch(
      (caught: unknown) => caught,
    )
    expect(error instanceof AzureDevOpsError && error.kind).toBe('unexpected')
    expect(fake.calls).toEqual([])
  })

  test('a full page is followed by the next one with $skip', async () => {
    const page = Array.from({ length: 100 }, (_, index) => rawPullRequest(index + 1))
    const fake = fakeAzureDevOps((url) =>
      json({ value: url.searchParams.get('$skip') === '100' ? [rawPullRequest(500)] : page }),
    )
    const result = await listPullRequestsForReviewer(fake.client, ME, { project: 'Payments' })
    expect(result.pullRequests).toHaveLength(101)
    expect(fake.calls).toHaveLength(2)
    expect(fake.calls[1]).toContain('$top=100&$skip=100')
  })

  test('without a project: the organization-wide path when Azure DevOps answers it', async () => {
    const fake = fakeAzureDevOps(() =>
      json({ value: [rawPullRequest(1, 'Payments'), rawPullRequest(2, 'Web')] }),
    )
    const result = await listPullRequestsForReviewer(fake.client, ME)
    expect(result).toMatchObject({ scope: 'organization', capped: false, failedProjects: [] })
    expect(result.pullRequests.map((pr) => pr.repository.projectName)).toEqual(['Payments', 'Web'])
    expect(fake.calls).toEqual([
      `https://dev.azure.com/contoso/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${ME}&$top=100&api-version=7.1`,
    ])
  })

  test('organization-wide refused: 30 projects, 25 searched, at most 4 at once, cap reported', async () => {
    const projects = Array.from({ length: 30 }, (_, index) => ({
      id: `p${String(index).padStart(2, '0')}`,
      name: `Project ${String(index).padStart(2, '0')}`,
    }))
    const fake = fakeAzureDevOps((url) => {
      const parts = url.pathname.split('/')
      if (url.pathname === '/contoso/_apis/git/pullrequests') return json({ message: 'nope' }, 404)
      if (url.pathname === '/contoso/_apis/projects') return json({ value: projects })
      const project = parts[2] ?? ''
      return json({ value: [rawPullRequest(Number(project.slice(1)), project)] })
    })
    const result = await listPullRequestsForReviewer(fake.client, ME)
    expect(result.scope).toBe('projects')
    expect(result.capped).toBe(true)
    expect(result.projectsSearched).toBe(REVIEWER_PROJECT_CAP)
    expect(result.projectsTotal).toBe(30)
    expect(result.pullRequests).toHaveLength(25)
    const perProject = fake.calls.filter((call) => /\/contoso\/p\d+\/_apis\/git/.test(call))
    expect(perProject).toHaveLength(25)
    expect(perProject.every((call) => call.includes(`searchCriteria.reviewerId=${ME}`))).toBe(true)
    // Sorted by name: projects 25–29 are the ones left out.
    expect(perProject.some((call) => call.includes('/p25/'))).toBe(false)
    expect(fake.maxInFlight).toBeLessThanOrEqual(REVIEWER_CONCURRENCY)
    expect(fake.maxInFlight).toBeGreaterThan(1)
  })

  test('the fallback also follows 400 and 405; one failing project is reported, not fatal', async () => {
    for (const status of [400, 405]) {
      const fake = fakeAzureDevOps((url) => {
        if (url.pathname === '/contoso/_apis/git/pullrequests') return json({}, status)
        if (url.pathname === '/contoso/_apis/projects') {
          return json({
            value: [
              { id: 'a', name: 'A' },
              { id: 'b', name: 'B' },
            ],
          })
        }
        if (url.pathname.startsWith('/contoso/b/')) return json({ message: 'denied' }, 403)
        return json({ value: [rawPullRequest(1, 'A')] })
      })
      const result = await listPullRequestsForReviewer(fake.client, ME)
      expect(result).toMatchObject({ scope: 'projects', capped: false, failedProjects: ['B'] })
      expect(result.pullRequests).toHaveLength(1)
    }
  })

  test('a refused credential on the organization-wide path is not a reason to fall back', async () => {
    const fake = fakeAzureDevOps(() => json({ message: 'TF400813' }, 401))
    const error = await listPullRequestsForReviewer(fake.client, ME).catch(
      (caught: unknown) => caught,
    )
    expect(error instanceof AzureDevOpsError && error.kind).toBe('unauthorized')
    expect(fake.calls).toHaveLength(1)
  })

  test('every project failing fails the whole list', async () => {
    const fake = fakeAzureDevOps((url) => {
      if (url.pathname === '/contoso/_apis/git/pullrequests') return json({}, 404)
      if (url.pathname === '/contoso/_apis/projects')
        return json({ value: [{ id: 'a', name: 'A' }] })
      return json({ message: 'denied' }, 403)
    })
    const error = await listPullRequestsForReviewer(fake.client, ME).catch(
      (caught: unknown) => caught,
    )
    expect(error instanceof AzureDevOpsError && error.kind).toBe('forbidden')
  })
})

describe('mapWithConcurrency', () => {
  test('keeps input order, settles every item, respects the limit', async () => {
    let running = 0
    let peak = 0
    const results = await mapWithConcurrency([5, 1, 3, 2], 2, async (value) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, value))
      running--
      if (value === 3) throw new Error('three')
      return value * 10
    })
    expect(peak).toBe(2)
    expect(results.map((result) => (result.status === 'fulfilled' ? result.value : 'x'))).toEqual([
      50,
      10,
      'x',
      20,
    ])
    expect(await mapWithConcurrency([], 4, async () => 1)).toEqual([])
  })
})
