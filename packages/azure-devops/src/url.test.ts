import { describe, expect, test } from 'bun:test'
import {
  type PullRequestRef,
  parsePullRequestUrl,
  parseRemoteUrl,
  type RepositoryRef,
  stayInAzureDevOps,
  staysInAzureDevOps,
  toAppPath,
} from './url.ts'

const payments: PullRequestRef = {
  organization: 'contoso',
  project: 'Payments',
  repository: 'payments-api',
  pullRequestId: 1234,
}

describe('parsePullRequestUrl', () => {
  const accepted: Array<[string, string, PullRequestRef]> = [
    [
      'dev.azure.com with a project',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234',
      payments,
    ],
    [
      'dev.azure.com without a project',
      'https://dev.azure.com/contoso/_git/payments-api/pullrequest/7',
      {
        organization: 'contoso',
        project: 'payments-api',
        repository: 'payments-api',
        pullRequestId: 7,
      },
    ],
    [
      'legacy visualstudio.com host',
      'https://contoso.visualstudio.com/Payments/_git/payments-api/pullrequest/1234',
      payments,
    ],
    [
      'legacy host with DefaultCollection',
      'https://contoso.visualstudio.com/DefaultCollection/Payments/_git/payments-api/pullrequest/1234',
      payments,
    ],
    ['app-relative path', '/contoso/Payments/_git/payments-api/pullrequest/1234', payments],
    [
      'query string and trailing slash',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234/?_a=files&path=/x',
      payments,
    ],
    [
      'app path with a query string',
      '/contoso/Payments/_git/payments-api/pullrequest/1234?tab=files',
      payments,
    ],
    [
      'fragment',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234#discussion',
      payments,
    ],
    [
      'URL-encoded names with spaces',
      'https://dev.azure.com/contoso/Big%20Project/_git/My%20Repo/pullrequest/5',
      { organization: 'contoso', project: 'Big Project', repository: 'My Repo', pullRequestId: 5 },
    ],
    [
      'non-ASCII names',
      '/contoso/Proje%C3%A7%C3%A3o/_git/caf%C3%A9/pullrequest/9',
      { organization: 'contoso', project: 'Projeção', repository: 'café', pullRequestId: 9 },
    ],
    [
      'mixed-case modern host',
      'https://Dev.Azure.COM/contoso/Payments/_git/payments-api/pullrequest/1234',
      payments,
    ],
    [
      'mixed-case legacy host',
      'https://Contoso.VisualStudio.com/Payments/_git/payments-api/pullrequest/1234',
      payments,
    ],
    [
      'surrounding whitespace',
      '  https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234\n',
      payments,
    ],
  ]

  for (const [name, input, expected] of accepted) {
    test(`accepts ${name}`, () => {
      expect(parsePullRequestUrl(input)).toEqual(expected)
    })
  }

  const rejected: Array<[string, string]> = [
    ['empty input', ''],
    ['a plain word', 'payments'],
    ['another host', 'https://github.com/contoso/Payments/_git/payments-api/pullrequest/1'],
    ['a look-alike host', 'https://dev.azure.com.evil.test/contoso/P/_git/r/pullrequest/1'],
    ['a nested legacy subdomain', 'https://a.contoso.visualstudio.com/P/_git/r/pullrequest/1'],
    ['a non-http scheme', 'ftp://dev.azure.com/contoso/P/_git/r/pullrequest/1'],
    ['id 0', 'https://dev.azure.com/contoso/P/_git/r/pullrequest/0'],
    ['a negative id', 'https://dev.azure.com/contoso/P/_git/r/pullrequest/-3'],
    ['a fractional id', 'https://dev.azure.com/contoso/P/_git/r/pullrequest/1.5'],
    ['a non-numeric id', 'https://dev.azure.com/contoso/P/_git/r/pullrequest/abc'],
    [
      'an unsafe integer id',
      'https://dev.azure.com/contoso/P/_git/r/pullrequest/99999999999999999999',
    ],
    ['a missing id', 'https://dev.azure.com/contoso/P/_git/r/pullrequest'],
    ['the repository page', 'https://dev.azure.com/contoso/P/_git/r'],
    ['extra segments', 'https://dev.azure.com/contoso/P/_git/r/pullrequest/1/files'],
    ['a pull request list', 'https://dev.azure.com/contoso/P/_git/r/pullrequests'],
    ['an empty segment', '/contoso//_git/r/pullrequest/1'],
    ['a malformed escape', '/contoso/P%zz/_git/r/pullrequest/1'],
    ['an org-only legacy path missing _git', 'https://contoso.visualstudio.com/P/r/pullrequest/1'],
  ]

  for (const [name, input] of rejected) {
    test(`rejects ${name}`, () => {
      expect(parsePullRequestUrl(input)).toBeNull()
    })
  }
})

describe('toAppPath', () => {
  test('mirrors the Azure DevOps path', () => {
    expect(toAppPath(payments)).toBe('/contoso/Payments/_git/payments-api/pullrequest/1234')
  })

  test('re-encodes every part', () => {
    const ref: PullRequestRef = {
      organization: 'a/b',
      project: 'Big Project',
      repository: '../evil?x#y',
      pullRequestId: 3,
    }
    expect(toAppPath(ref)).toBe('/a%2Fb/Big%20Project/_git/..%2Fevil%3Fx%23y/pullrequest/3')
    expect(parsePullRequestUrl(toAppPath(ref))).toEqual(ref)
  })

  const roundTrips = [
    'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234',
    'https://dev.azure.com/contoso/Big%20Project/_git/My%20Repo/pullrequest/5',
    'https://contoso.visualstudio.com/DefaultCollection/Payments/_git/payments-api/pullrequest/1',
    '/contoso/Proje%C3%A7%C3%A3o/_git/caf%C3%A9/pullrequest/9',
  ]

  for (const input of roundTrips) {
    test(`round-trips ${input}`, () => {
      const ref = parsePullRequestUrl(input)
      if (ref === null) throw new Error('expected a pull request reference')
      expect(parsePullRequestUrl(toAppPath(ref))).toEqual(ref)
    })
  }
})

describe('parseRemoteUrl', () => {
  const repository: RepositoryRef = {
    organization: 'contoso',
    project: 'Payments',
    repository: 'payments-api',
  }

  const accepted: Array<[string, RepositoryRef]> = [
    ['https://dev.azure.com/contoso/Payments/_git/payments-api', repository],
    ['https://contoso@dev.azure.com/contoso/Payments/_git/payments-api', repository],
    [
      'https://dev.azure.com/contoso/_git/Payments',
      { organization: 'contoso', project: 'Payments', repository: 'Payments' },
    ],
    ['https://contoso.visualstudio.com/Payments/_git/payments-api', repository],
    ['https://contoso.visualstudio.com/DefaultCollection/Payments/_git/payments-api', repository],
    [
      'https://dev.azure.com/contoso/My%20Project/_git/My%20Repo',
      { organization: 'contoso', project: 'My Project', repository: 'My Repo' },
    ],
    ['https://dev.azure.com/contoso/Payments/_git/_optimized/payments-api', repository],
    ['https://dev.azure.com/contoso/Payments/_git/_full/payments-api', repository],
    ['git@ssh.dev.azure.com:v3/contoso/Payments/payments-api', repository],
    ['ssh://git@ssh.dev.azure.com/v3/contoso/Payments/payments-api', repository],
    ['ssh://git@ssh.dev.azure.com:22/v3/contoso/Payments/payments-api', repository],
    ['contoso@vs-ssh.visualstudio.com:v3/contoso/Payments/payments-api', repository],
    [
      'git@ssh.dev.azure.com:v3/contoso/My%20Project/My%20Repo',
      { organization: 'contoso', project: 'My Project', repository: 'My Repo' },
    ],
    ['https://dev.azure.com/contoso/Payments/_git/payments-api.git', repository],
    ['https://dev.azure.com/contoso/Payments/_git/payments-api/', repository],
    ['https://contoso.visualstudio.com/Payments/_git/payments-api.git/', repository],
    ['git@ssh.dev.azure.com:v3/contoso/Payments/payments-api.git', repository],
    ['ssh://git@ssh.dev.azure.com/v3/contoso/Payments/payments-api/', repository],
    ['https://Dev.Azure.com/Contoso/Payments/_git/payments-api', repository],
    ['git@SSH.dev.azure.com:v3/Contoso/Payments/payments-api', repository],
    ['  https://dev.azure.com/contoso/Payments/_git/payments-api\n', repository],
  ]

  for (const [input, expected] of accepted) {
    test(`accepts ${input.trim()}`, () => {
      expect(parseRemoteUrl(input)).toEqual(expected)
    })
  }

  test('user info with a token is read past and never returned', () => {
    const token = 'fake-token-in-a-remote-url'
    const parsed = parseRemoteUrl(
      `https://someone:${token}@dev.azure.com/contoso/Payments/_git/payments-api`,
    )
    expect(parsed).toEqual(repository)
    expect(JSON.stringify(parsed)).not.toContain(token)
  })

  const rejected: Array<[string, string]> = [
    ['empty input', ''],
    ['GitHub over https', 'https://github.com/contoso/payments-api.git'],
    ['GitHub over ssh', 'git@github.com:contoso/payments-api.git'],
    ['GitLab', 'https://gitlab.com/contoso/payments-api'],
    ['a file URL', 'file:///home/me/payments-api'],
    ['a bare path', '/home/me/payments-api'],
    ['a relative path', '../payments-api'],
    ['a Windows path', 'C:\\src\\payments-api'],
    ['dev.azure.com without _git', 'https://dev.azure.com/contoso/Payments/payments-api'],
    ['an organization URL', 'https://dev.azure.com/contoso'],
    ['a project URL', 'https://dev.azure.com/contoso/Payments'],
    [
      'a pull request URL',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1',
    ],
    ['a look-alike host', 'https://dev.azure.com.evil.test/contoso/Payments/_git/payments-api'],
    ['a nested legacy subdomain', 'https://a.contoso.visualstudio.com/Payments/_git/r'],
    ['ssh without v3', 'git@ssh.dev.azure.com:contoso/Payments/payments-api'],
    ['ssh with a missing repository', 'git@ssh.dev.azure.com:v3/contoso/Payments'],
    ['ssh to another host', 'git@ssh.example.com:v3/contoso/Payments/payments-api'],
    ['an ftp URL', 'ftp://dev.azure.com/contoso/Payments/_git/payments-api'],
    ['a malformed escape', 'https://dev.azure.com/contoso/P%zz/_git/payments-api'],
  ]

  for (const [name, input] of rejected) {
    test(`rejects ${name}`, () => {
      expect(parseRemoteUrl(input)).toBeNull()
    })
  }
})

describe('stayInAzureDevOps', () => {
  test('adds the marker to a pull request URL', () => {
    const url = stayInAzureDevOps(
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1',
    )
    expect(url).toBe(
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1?azdiffs=stay',
    )
    expect(staysInAzureDevOps(new URL(url))).toBe(true)
  })

  test('keeps the query parameters already there', () => {
    const url = stayInAzureDevOps(
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1?_a=files&path=%2Fsrc%2Fa.ts',
    )
    expect(new URL(url).searchParams.get('path')).toBe('/src/a.ts')
    expect(new URL(url).searchParams.get('_a')).toBe('files')
    expect(staysInAzureDevOps(new URL(url))).toBe(true)
  })

  test('a URL without the marker does not stay', () => {
    expect(
      staysInAzureDevOps(new URL('https://dev.azure.com/contoso/P/_git/r/pullrequest/1?azdiffs=1')),
    ).toBe(false)
  })
})
