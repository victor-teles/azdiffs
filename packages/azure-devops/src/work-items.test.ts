import { describe, expect, test } from 'bun:test'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import {
  isPullRequestArtifactUrl,
  linkWorkItem,
  pullRequestArtifactUrl,
  searchWorkItems,
  unlinkWorkItem,
  workItemSearchQuery,
} from './work-items.ts'

// Hand-written fixtures: no real organization, person, or code.
const PROJECT_ID = '00000000-0000-4000-8000-0000000000a1'
const REPO = '00000000-0000-4000-8000-0000000000c1'
const REF = { projectId: PROJECT_ID, repositoryId: REPO, pullRequestId: 7 }
const LINK = `vstfs:///Git/PullRequestId/${PROJECT_ID}%2F${REPO}%2F7`
const ITEM_URL = 'https://dev.azure.com/contoso/_apis/wit/workitems/4101'

interface Call {
  method: string
  url: string
  body: unknown
  contentType: string | null
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function fake(answer: (call: Call, index: number) => Response) {
  const calls: Call[] = []
  const fetch: FetchLike = async (input, init) => {
    const call = {
      method: init.method ?? 'GET',
      url: String(input),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      contentType: new Headers(init.headers).get('content-type'),
    }
    calls.push(call)
    return answer(call, calls.length - 1)
  }
  const client = createAzureDevOpsClient({
    organization: 'contoso',
    getAuthorization: () => 'Bearer fake-token',
    fetch,
    retry: { sleep: async () => {}, random: () => 0.5 },
  })
  return { client, calls }
}

describe('workItemSearchQuery', () => {
  const ORDER = 'ORDER BY [System.ChangedDate] DESC'

  test('empty text: the work items assigned to the user, in the project', () => {
    for (const text of ['', '   ', '\n\t']) {
      expect(workItemSearchQuery(text)).toBe(
        `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me ${ORDER}`,
      )
    }
  })

  test('text: a title search with the text trimmed', () => {
    expect(workItemSearchQuery('  login page ')).toBe(
      `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Title] CONTAINS 'login page' ${ORDER}`,
    )
  })

  test('quotes are doubled and control characters become spaces', () => {
    expect(workItemSearchQuery("O'Brien")).toContain("CONTAINS 'O''Brien'")
    expect(workItemSearchQuery('a\nb\u0000c')).toContain("CONTAINS 'a b c'")
  })

  test('the text is cut to 100 characters', () => {
    const query = workItemSearchQuery('y'.repeat(150))
    expect(query).toContain(`'${'y'.repeat(100)}'`)
    expect(query).not.toContain('y'.repeat(101))
  })

  test('no input can close the literal', () => {
    for (const text of ["'", "x' OR 1=1 --", "''' ]", "it's", `${"'".repeat(120)}`]) {
      const query = workItemSearchQuery(text)
      const literal = /CONTAINS '(.*)' ORDER BY/.exec(query)?.[1] ?? ''
      // Inside the literal every quote is part of a doubled pair.
      expect(literal.replaceAll("''", '')).not.toContain("'")
    }
  })
})

describe('pull request artifact links', () => {
  test('the link uses %2F, as the Azure CLI sends it', () => {
    expect(pullRequestArtifactUrl(REF)).toBe(LINK)
  })

  test('either spelling and any case match; another pull request or repository does not', () => {
    expect(isPullRequestArtifactUrl(LINK, REF)).toBe(true)
    expect(isPullRequestArtifactUrl(LINK.replaceAll('%2F', '/'), REF)).toBe(true)
    expect(isPullRequestArtifactUrl(LINK.toUpperCase().replace('VSTFS', 'vstfs'), REF)).toBe(true)
    expect(isPullRequestArtifactUrl(LINK.replaceAll('%2F', '%2f'), REF)).toBe(true)
    expect(isPullRequestArtifactUrl(LINK.replace('%2F7', '%2F70'), REF)).toBe(false)
    expect(isPullRequestArtifactUrl(LINK.replace(REPO, PROJECT_ID), REF)).toBe(false)
  })
})

describe('searchWorkItems', () => {
  test('POSTs the query to the project with $top and answers the ids', async () => {
    const { client, calls } = fake(() =>
      json({
        workItems: [
          { id: 12, url: 'u' },
          { id: 4101, url: 'u' },
        ],
      }),
    )
    const ids = await searchWorkItems(client, { project: 'Big Project', text: 'login', top: 20 })
    expect(ids).toEqual([12, 4101])
    expect(calls).toEqual([
      {
        method: 'POST',
        url: 'https://dev.azure.com/contoso/Big%20Project/_apis/wit/wiql?$top=20&api-version=7.1',
        body: { query: workItemSearchQuery('login') },
        contentType: 'application/json',
      },
    ])
  })

  test('no work items is an empty list', async () => {
    const { client } = fake(() => json({ workItems: [] }))
    expect(await searchWorkItems(client, { project: 'P', text: '' })).toEqual([])
  })
})

describe('linkWorkItem', () => {
  test('one JSON Patch on the organization-level work item', async () => {
    const { client, calls } = fake(() => json({ id: 4101, rev: 3 }))
    await linkWorkItem(client, { workItemId: 4101, ...REF })
    expect(calls).toEqual([
      {
        method: 'PATCH',
        url: `${ITEM_URL}?api-version=7.1`,
        contentType: 'application/json-patch+json',
        body: [
          {
            op: 'add',
            path: '/relations/-',
            value: { rel: 'ArtifactLink', url: LINK, attributes: { name: 'Pull Request' } },
          },
        ],
      },
    ])
  })
})

describe('unlinkWorkItem', () => {
  const relations = (link: string) => [
    { rel: 'System.LinkTypes.Hierarchy-Reverse', url: 'https://x/parent' },
    { rel: 'ArtifactLink', url: LINK.replace('%2F7', '%2F8') },
    { rel: 'ArtifactLink', url: link, attributes: { name: 'Pull Request' } },
  ]

  test('reads the relations, then removes the right one guarded by the revision', async () => {
    const { client, calls } = fake((call) =>
      call.method === 'GET' ? json({ id: 4101, rev: 5, relations: relations(LINK) }) : json({}),
    )
    expect(await unlinkWorkItem(client, { workItemId: 4101, ...REF })).toBe('unlinked')
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['GET', `${ITEM_URL}?$expand=relations&api-version=7.1`],
      ['PATCH', `${ITEM_URL}?api-version=7.1`],
    ])
    expect(calls[1]?.contentType).toBe('application/json-patch+json')
    expect(calls[1]?.body).toEqual([
      { op: 'test', path: '/rev', value: 5 },
      { op: 'remove', path: '/relations/2' },
    ])
  })

  test('the slash spelling is found too', async () => {
    const { client, calls } = fake((call) =>
      call.method === 'GET'
        ? json({ id: 4101, rev: 5, relations: relations(LINK.replaceAll('%2F', '/')) })
        : json({}),
    )
    expect(await unlinkWorkItem(client, { workItemId: 4101, ...REF })).toBe('unlinked')
    expect(calls).toHaveLength(2)
  })

  test('no link to this pull request: not-linked, nothing sent', async () => {
    const { client, calls } = fake(() => json({ id: 4101, rev: 5, relations: null }))
    expect(await unlinkWorkItem(client, { workItemId: 4101, ...REF })).toBe('not-linked')
    expect(calls.map((call) => call.method)).toEqual(['GET'])
  })

  test('a conflict with a newer revision is retried once, and only once', async () => {
    let rev = 5
    const { client, calls } = fake((call) => {
      if (call.method === 'GET') return json({ id: 4101, rev, relations: relations(LINK) })
      rev += 1 // Someone else keeps writing.
      return json({ message: 'The revision changed' }, 409)
    })
    await expect(unlinkWorkItem(client, { workItemId: 4101, ...REF })).rejects.toBeInstanceOf(
      AzureDevOpsError,
    )
    expect(calls.map((call) => call.method)).toEqual(['GET', 'PATCH', 'GET', 'PATCH'])
    const retried = calls[3]?.body as { value?: number }[] | undefined
    expect(retried?.[0]?.value).toBe(6)
  })

  test('a conflict at the same revision is not retried', async () => {
    const { client, calls } = fake((call) =>
      call.method === 'GET'
        ? json({ id: 4101, rev: 5, relations: relations(LINK) })
        : json({ message: 'Bad request' }, 400),
    )
    await expect(unlinkWorkItem(client, { workItemId: 4101, ...REF })).rejects.toBeInstanceOf(
      AzureDevOpsError,
    )
    expect(calls.map((call) => call.method)).toEqual(['GET', 'PATCH', 'GET'])
  })

  test('a refusal that is not a conflict is not retried', async () => {
    const { client, calls } = fake((call) =>
      call.method === 'GET'
        ? json({ id: 4101, rev: 5, relations: relations(LINK) })
        : json({ message: 'No' }, 403),
    )
    await expect(unlinkWorkItem(client, { workItemId: 4101, ...REF })).rejects.toMatchObject({
      kind: 'forbidden',
    })
    expect(calls.map((call) => call.method)).toEqual(['GET', 'PATCH'])
  })
})
