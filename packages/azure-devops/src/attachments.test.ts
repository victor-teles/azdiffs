import { describe, expect, test } from 'bun:test'
import {
  attachmentFetchUrl,
  createPullRequestAttachment,
  getAttachmentBytes,
} from './attachments.ts'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { AzureDevOpsError } from './errors.ts'

// Hand-written fixtures only: no real organization, person, or code.

const PATH = '_apis/git/repositories/repo-1/pullRequests/7/attachments/shot-abc123.png'
const URL_OK = `https://dev.azure.com/contoso/proj-1/${PATH}`

function setup(answer: () => Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch: FetchLike = async (input, init) => {
    calls.push({ url: String(input), init })
    return answer()
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-test-token',
    fetch,
  })
  return { client, calls }
}

const created = (url: unknown) => () =>
  new Response(JSON.stringify({ id: 1, displayName: 'shot-abc123.png', url }), {
    status: 201,
    headers: { 'content-type': 'application/json' },
  })

const scope = { project: 'Payments', repositoryId: 'repo-1', pullRequestId: 7 }

describe('createPullRequestAttachment', () => {
  test('POSTs the bytes as octet-stream and answers the URL', async () => {
    const { client, calls } = setup(created(URL_OK))
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const result = await createPullRequestAttachment(client, {
      ...scope,
      fileName: 'shot-abc123.png',
      bytes,
    })
    expect(result).toEqual({ url: URL_OK })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(
      'https://dev.azure.com/contoso/Payments/_apis/git/repositories/repo-1/pullRequests/7/attachments/shot-abc123.png?api-version=7.1',
    )
    expect(calls[0]?.init.method).toBe('POST')
    expect(calls[0]?.init.body).toBe(bytes)
    expect(new Headers(calls[0]?.init.headers).get('content-type')).toBe('application/octet-stream')
  })

  test('the file name is percent-encoded in the path', async () => {
    const { client, calls } = setup(created(URL_OK))
    await createPullRequestAttachment(client, {
      ...scope,
      fileName: 'my shot#1.png',
      bytes: new Uint8Array(1),
    })
    expect(calls[0]?.url).toContain('/attachments/my%20shot%231.png?')
  })

  test.each([
    ['no url', undefined],
    ['an empty url', ''],
    ['another host', `https://example.test/${PATH}`],
    ['another organization', `https://dev.azure.com/fabrikam/proj-1/${PATH}`],
  ])('%s is refused', async (_, url) => {
    const { client } = setup(created(url))
    const outcome = await createPullRequestAttachment(client, {
      ...scope,
      fileName: 'x.png',
      bytes: new Uint8Array(1),
    }).catch((error: unknown) => error)
    expect(outcome).toBeInstanceOf(AzureDevOpsError)
    expect((outcome as AzureDevOpsError).kind).toBe('unexpected')
  })
})

describe('getAttachmentBytes', () => {
  test('reads the bytes of an attachment URL', async () => {
    const { client, calls } = setup(() => new Response(new Uint8Array([1, 2, 3])))
    const bytes = await getAttachmentBytes(client, URL_OK)
    expect([...new Uint8Array(bytes)]).toEqual([1, 2, 3])
    expect(calls[0]?.url).toBe(`${URL_OK}?api-version=7.1`)
  })

  test('refuses any other URL without a request', async () => {
    const { client, calls } = setup(() => new Response(''))
    for (const url of [
      `https://example.test/${PATH}`,
      `https://contoso.visualstudio.com/proj-1/${PATH}`,
    ]) {
      const outcome = await getAttachmentBytes(client, url).catch((error: unknown) => error)
      expect(outcome).toBeInstanceOf(AzureDevOpsError)
    }
    expect(calls).toHaveLength(0)
  })
})

describe('attachmentFetchUrl', () => {
  test.each([
    ['with a project', URL_OK, URL_OK],
    [
      'without a project',
      `https://dev.azure.com/contoso/${PATH}`,
      `https://dev.azure.com/contoso/${PATH}`,
    ],
    [
      'the organization in another case',
      `https://dev.azure.com/Contoso/proj-1/${PATH}`,
      `https://dev.azure.com/Contoso/proj-1/${PATH}`,
    ],
    ['its query dropped', `${URL_OK}?api-version=7.1&download=true`, URL_OK],
    ['the legacy host, rewritten', `https://contoso.visualstudio.com/proj-1/${PATH}`, URL_OK],
    ['the legacy host in another case', `https://CONTOSO.visualstudio.com/proj-1/${PATH}`, URL_OK],
  ])('accepts %s', (_, src, expected) => {
    expect(attachmentFetchUrl(src, 'contoso')).toBe(expected)
  })

  test.each([
    ['another organization', `https://dev.azure.com/fabrikam/proj-1/${PATH}`],
    ['another legacy organization', `https://fabrikam.visualstudio.com/proj-1/${PATH}`],
    ['another host', `https://example.test/contoso/proj-1/${PATH}`],
    ['a look-alike host', `https://dev.azure.com.example.test/contoso/proj-1/${PATH}`],
    ['http', `http://dev.azure.com/contoso/proj-1/${PATH}`],
    ['a port', `https://dev.azure.com:8443/contoso/proj-1/${PATH}`],
    ['user info', `https://user:pass@dev.azure.com/contoso/proj-1/${PATH}`],
    [
      'a parent segment leaving the organization',
      `https://dev.azure.com/contoso/%2e%2e/fabrikam/p/${PATH}`,
    ],
    ['two project segments', `https://dev.azure.com/contoso/a/b/${PATH}`],
    ['a work item attachment', 'https://dev.azure.com/contoso/proj-1/_apis/wit/attachments/abc'],
    ['a blob', 'https://dev.azure.com/contoso/proj-1/_apis/git/repositories/r/blobs/abc'],
    ['a deeper path', `${URL_OK}/more`],
    ['a data URL', 'data:image/png;base64,iVBORw0KGgo='],
    ['a relative URL', `/contoso/proj-1/${PATH}`],
    ['garbage', 'not a url'],
  ])('rejects %s', (_, src) => {
    expect(attachmentFetchUrl(src, 'contoso')).toBeNull()
  })

  test('an empty organization matches nothing', () => {
    expect(attachmentFetchUrl(URL_OK, '')).toBeNull()
  })
})
