import { describe, expect, test } from 'bun:test'
import { azdiffsUrl, readAzureLink } from './redirect.ts'

const BASE = '/contoso/Payments/_git/payments-api/pullrequest/1234'
const KEY = BASE.toLowerCase()

describe('readAzureLink', () => {
  const pullRequests: [string, string, string][] = [
    ['a dev.azure.com link', `https://dev.azure.com${BASE}`, BASE],
    ['a trailing slash', `https://dev.azure.com${BASE}/`, BASE],
    ['the Files tab', `https://dev.azure.com${BASE}?_a=files&path=/src/a.ts`, `${BASE}/files`],
    ['the Commits tab', `https://dev.azure.com${BASE}?_a=commits`, `${BASE}/commits`],
    ['the Overview tab', `https://dev.azure.com${BASE}?_a=overview`, BASE],
    ['an unknown tab', `https://dev.azure.com${BASE}?_a=updates`, BASE],
    ['a fragment', `https://dev.azure.com${BASE}#discussion`, BASE],
    [
      'a legacy visualstudio.com link',
      'https://contoso.visualstudio.com/Payments/_git/payments-api/pullrequest/1234',
      BASE,
    ],
    [
      'a legacy DefaultCollection link',
      'https://contoso.visualstudio.com/DefaultCollection/Payments/_git/payments-api/pullrequest/1234',
      BASE,
    ],
    [
      'a repository named like its project',
      'https://dev.azure.com/contoso/_git/payments/pullrequest/7',
      '/contoso/payments/_git/payments/pullrequest/7',
    ],
    [
      'an encoded project name',
      'https://dev.azure.com/contoso/Fixture%20Project/_git/r/pullRequest/9',
      '/contoso/Fixture%20Project/_git/r/pullrequest/9',
    ],
  ]

  for (const [name, input, appPath] of pullRequests) {
    test(`maps ${name}`, () => {
      expect(readAzureLink(input)).toMatchObject({ kind: 'pull-request', appPath })
    })
  }

  test('the key ignores the tab and the letter case', () => {
    const a = readAzureLink(`https://dev.azure.com${BASE}?_a=files`)
    const b = readAzureLink(
      `https://dev.azure.com/Contoso/payments/_git/Payments-API/pullrequest/1234`,
    )
    expect(a.kind !== 'other' && a.key).toBe(KEY)
    expect(b.kind !== 'other' && b.key).toBe(KEY)
  })

  test('a link azdiffs marked stays in Azure DevOps', () => {
    expect(readAzureLink(`https://dev.azure.com${BASE}?_a=files&azdiffs=stay`)).toEqual({
      kind: 'stay',
      key: KEY,
    })
  })

  const others: [string, string][] = [
    [
      'the pull request list',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequests',
    ],
    [
      'a new pull request',
      'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequestcreate',
    ],
    ['a commit', 'https://dev.azure.com/contoso/Payments/_git/payments-api/commit/abc'],
    ['a work item', 'https://dev.azure.com/contoso/Payments/_workitems/edit/12'],
    ['a look-alike host', `https://dev.azure.com.evil.test${BASE}`],
    ['not a URL', 'pullrequest 1234'],
  ]

  for (const [name, input] of others) {
    test(`ignores ${name}`, () => {
      expect(readAzureLink(input)).toEqual({ kind: 'other' })
    })
  }
})

test('azdiffsUrl joins the server origin and the app path', () => {
  expect(azdiffsUrl('http://127.0.0.1:5000', BASE)).toBe(`http://127.0.0.1:5000${BASE}`)
})
