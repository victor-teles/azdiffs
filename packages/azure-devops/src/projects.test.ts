import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import { listProjects } from './projects.ts'

function json(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  })
}

function clientWith(responses: Response[]) {
  const calls: string[] = []
  const fetch: FetchLike = async (input) => {
    calls.push(String(input))
    const next = responses.shift()
    if (next === undefined) throw new Error('no more responses')
    return next
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
  })
  return { client, calls }
}

describe('listProjects', () => {
  test('follows x-ms-continuationtoken and sorts by name', async () => {
    const { client, calls } = clientWith([
      json(
        {
          count: 2,
          value: [
            { id: '2', name: 'web', state: 'wellFormed' },
            { id: '1', name: 'Api' },
          ],
        },
        { 'x-ms-continuationtoken': '2' },
      ),
      json({ count: 1, value: [{ id: '3', name: 'Billing', state: 'somethingNew' }] }),
    ])
    expect(await listProjects(client)).toEqual([
      { id: '1', name: 'Api', state: 'unchanged' },
      { id: '3', name: 'Billing', state: 'unchanged' },
      { id: '2', name: 'web', state: 'wellFormed' },
    ])
    expect(calls).toEqual([
      'https://dev.azure.com/contoso/_apis/projects?$top=100&api-version=7.1',
      'https://dev.azure.com/contoso/_apis/projects?$top=100&continuationToken=2&api-version=7.1',
    ])
  })

  test('a malformed answer is unexpected', async () => {
    const { client } = clientWith([json({ value: [{ id: 1 }] })])
    const error = await listProjects(client).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(AzureDevOpsError)
    expect(error instanceof AzureDevOpsError && error.kind).toBe('unexpected')
  })

  test('a repeated continuation token ends the loop', async () => {
    const { client, calls } = clientWith([
      json({ value: [{ id: '1', name: 'a' }] }, { 'x-ms-continuationtoken': 'same' }),
      json({ value: [{ id: '2', name: 'b' }] }, { 'x-ms-continuationtoken': 'same' }),
    ])
    expect((await listProjects(client)).map((project) => project.name)).toEqual(['a', 'b'])
    expect(calls).toHaveLength(2)
  })
})
