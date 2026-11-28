import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import { getAuthenticatedUser, getProfile, listOrganizations } from './identity.ts'
import { getPullRequest, pullRequestWebUrl } from './pull-requests.ts'

// Hand-written fixtures: no real organization, person, or code.
const CONNECTION_DATA = {
  authenticatedUser: {
    id: '11111111-2222-3333-4444-555555555555',
    descriptor: 'Microsoft.IdentityModel.Claims.ClaimsIdentity;fake-tenant\\test.user@example.test',
    providerDisplayName: 'Test User',
    isActive: true,
    properties: { Account: { $type: 'System.String', $value: 'test.user@example.test' } },
  },
  instanceId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
}

const ANONYMOUS_CONNECTION_DATA = {
  authenticatedUser: {
    id: 'aeeeeeee-0000-0000-0000-000000000000',
    descriptor: 'Microsoft.TeamFoundation.UnauthenticatedIdentity;S-1-0-0',
    providerDisplayName: 'Anonymous',
    properties: {},
  },
}

const PULL_REQUEST = {
  pullRequestId: 42,
  title: 'Add retry to the fake payment client',
  description: 'Fixture description',
  status: 'active',
  isDraft: true,
  createdBy: { id: 'author-id', displayName: 'Ada Example', uniqueName: 'ada@example.test' },
  creationDate: '2026-11-20T10:00:00.1234567Z',
  sourceRefName: 'refs/heads/feature/retry',
  targetRefName: 'refs/heads/main',
  mergeStatus: 'succeeded',
  lastMergeSourceCommit: { commitId: 'a'.repeat(40) },
  lastMergeTargetCommit: { commitId: 'b'.repeat(40) },
  reviewers: [{ id: 'r1', displayName: 'Rev Iewer', vote: 10, isRequired: true }],
  labels: [
    { id: 'l1', name: 'needs-tests', active: true },
    { id: 'l2', name: 'old', active: false },
  ],
  repository: {
    id: 'repo-id',
    name: 'fake-repo',
    project: { id: 'proj-id', name: 'Fake Project' },
  },
  supportsIterations: true,
}

function clientReturning(body: unknown, status = 200, organization: string | null = 'contoso') {
  const urls: string[] = []
  const fetchImpl = async (input: string | URL | Request): Promise<Response> => {
    urls.push(String(input))
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  }
  const client = createAzureDevOpsClient({
    organization,
    getAuthorization: () => 'Bearer fake-test-token',
    fetch: fetchImpl,
  })
  return { client, urls }
}

async function kindOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return 'resolved'
  } catch (error) {
    return error instanceof AzureDevOpsError ? error.kind : 'other'
  }
}

describe('getAuthenticatedUser', () => {
  test('maps connectionData to the domain user', async () => {
    const { client, urls } = clientReturning(CONNECTION_DATA)
    expect(await getAuthenticatedUser(client)).toEqual({
      id: '11111111-2222-3333-4444-555555555555',
      displayName: 'Test User',
      uniqueName: 'test.user@example.test',
    })
    expect(urls[0]).toBe(
      'https://dev.azure.com/contoso/_apis/connectionData?api-version=7.1-preview.1',
    )
  })

  test('rejects the anonymous identity as unauthorized', async () => {
    const { client } = clientReturning(ANONYMOUS_CONNECTION_DATA)
    expect(await kindOf(getAuthenticatedUser(client))).toBe('unauthorized')

    const zero = clientReturning({
      authenticatedUser: { id: '00000000-0000-0000-0000-000000000000', providerDisplayName: 'x' },
    })
    expect(await kindOf(getAuthenticatedUser(zero.client))).toBe('unauthorized')
  })

  test('a malformed payload is unexpected', async () => {
    const { client } = clientReturning({ authenticatedUser: { id: 5 } })
    expect(await kindOf(getAuthenticatedUser(client))).toBe('unexpected')
  })
})

describe('getProfile and listOrganizations', () => {
  test('reads the profile from app.vssps', async () => {
    const { client, urls } = clientReturning(
      { id: 'profile-id', displayName: 'Test User', emailAddress: 'test.user@example.test' },
      200,
      null,
    )
    expect(await getProfile(client)).toEqual({
      id: 'profile-id',
      displayName: 'Test User',
      emailAddress: 'test.user@example.test',
    })
    expect(urls[0]).toBe(
      'https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1',
    )
  })

  test('lists organization names from either envelope, sorted', async () => {
    const enveloped = clientReturning(
      {
        count: 2,
        value: [
          { accountId: '2', accountName: 'zeta-org' },
          { accountId: '1', accountName: 'Alpha-Org' },
        ],
      },
      200,
      null,
    )
    expect(await listOrganizations(enveloped.client, 'profile-id')).toEqual([
      'Alpha-Org',
      'zeta-org',
    ])
    expect(enveloped.urls[0]).toBe(
      'https://app.vssps.visualstudio.com/_apis/accounts?memberId=profile-id&api-version=7.1',
    )

    const bare = clientReturning([{ accountId: '1', accountName: 'only' }], 200, null)
    expect(await listOrganizations(bare.client, 'p')).toEqual(['only'])
  })

  test('malformed payloads are unexpected', async () => {
    expect(await kindOf(getProfile(clientReturning({ id: 1 }, 200, null).client))).toBe(
      'unexpected',
    )
    expect(
      await kindOf(listOrganizations(clientReturning({ value: 'x' }, 200, null).client, 'p')),
    ).toBe('unexpected')
  })
})

describe('getPullRequest', () => {
  test('maps the fixture to the domain pull request', async () => {
    const { client, urls } = clientReturning(PULL_REQUEST)
    const pr = await getPullRequest(client, { project: 'Fake Project', pullRequestId: 42 })
    expect(urls[0]).toBe(
      'https://dev.azure.com/contoso/Fake%20Project/_apis/git/pullrequests/42?api-version=7.1',
    )
    expect(pr).toEqual({
      pullRequestId: 42,
      title: 'Add retry to the fake payment client',
      description: 'Fixture description',
      status: 'active',
      isDraft: true,
      author: { id: 'author-id', displayName: 'Ada Example', uniqueName: 'ada@example.test' },
      creationDate: '2026-11-20T10:00:00.123Z',
      closedDate: null,
      sourceBranch: 'feature/retry',
      targetBranch: 'main',
      sourceRefName: 'refs/heads/feature/retry',
      targetRefName: 'refs/heads/main',
      mergeStatus: 'succeeded',
      lastMergeSourceCommit: 'a'.repeat(40),
      lastMergeTargetCommit: 'b'.repeat(40),
      lastMergeCommit: null,
      reviewers: [
        {
          id: 'r1',
          displayName: 'Rev Iewer',
          vote: 10,
          isRequired: true,
          hasDeclined: false,
          isContainer: false,
        },
      ],
      labels: ['needs-tests'],
      repository: {
        id: 'repo-id',
        name: 'fake-repo',
        projectId: 'proj-id',
        projectName: 'Fake Project',
      },
      supportsIterations: true,
      autoCompleteSetBy: null,
      completionOptions: null,
      mergeFailureMessage: null,
    })
  })

  test('the .NET "no date" sentinel and unknown merge statuses are normalized', async () => {
    const { client } = clientReturning({
      ...PULL_REQUEST,
      closedDate: '0001-01-01T00:00:00',
      mergeStatus: 'somethingNew',
    })
    const pr = await getPullRequest(client, { project: 'p', pullRequestId: 42 })
    expect(pr.closedDate).toBeNull()
    expect(pr.mergeStatus).toBe('notSet')
  })

  test('an unknown status or missing field is unexpected; 404 is not-found', async () => {
    const badStatus = clientReturning({ ...PULL_REQUEST, status: 'merged' })
    expect(await kindOf(getPullRequest(badStatus.client, { project: 'p', pullRequestId: 1 }))).toBe(
      'unexpected',
    )
    const { title: _title, ...withoutTitle } = PULL_REQUEST
    const missing = clientReturning(withoutTitle)
    expect(await kindOf(getPullRequest(missing.client, { project: 'p', pullRequestId: 1 }))).toBe(
      'unexpected',
    )
    const notFound = clientReturning({ message: 'TF401180' }, 404)
    expect(await kindOf(getPullRequest(notFound.client, { project: 'p', pullRequestId: 1 }))).toBe(
      'not-found',
    )
  })

  test('pullRequestWebUrl encodes every part', () => {
    expect(
      pullRequestWebUrl({
        organization: 'contoso',
        project: 'Big Project',
        repository: 'api',
        pullRequestId: 3,
      }),
    ).toBe('https://dev.azure.com/contoso/Big%20Project/_git/api/pullrequest/3')
  })
})
