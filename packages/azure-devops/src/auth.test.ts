import { describe, expect, test } from 'bun:test'
import { isBasicAuthorization, looksLikePersonalAccessToken, patAuthorization } from './auth.ts'
import { createAzureDevOpsClient, type FetchLike } from './client.ts'
import { AzureDevOpsError } from './errors.ts'

// Obviously fake tokens.
const FAKE_PAT = 'fake-pat-for-tests'
const FAKE_SHAPED_PAT = `${'f'.repeat(76)}AZDO${'x'.repeat(4)}`

describe('patAuthorization', () => {
  test('is Basic with an empty user name: base64(":" + pat)', () => {
    expect(patAuthorization(FAKE_PAT)).toBe(
      `Basic ${Buffer.from(`:${FAKE_PAT}`).toString('base64')}`,
    )
    expect(patAuthorization(FAKE_PAT)).toBe('Basic OmZha2UtcGF0LWZvci10ZXN0cw==')
  })

  test('encodes non-ASCII input as UTF-8 instead of throwing', () => {
    expect(patAuthorization('é')).toBe(`Basic ${Buffer.from(':é').toString('base64')}`)
  })

  test('isBasicAuthorization tells PAT headers from bearer tokens', () => {
    expect(isBasicAuthorization(patAuthorization(FAKE_PAT))).toBe(true)
    expect(isBasicAuthorization('basic abc')).toBe(true)
    expect(isBasicAuthorization('Bearer abc')).toBe(false)
  })
})

describe('looksLikePersonalAccessToken', () => {
  test('84 characters with AZDO at positions 76–80', () => {
    expect(FAKE_SHAPED_PAT).toHaveLength(84)
    expect(looksLikePersonalAccessToken(FAKE_SHAPED_PAT)).toBe(true)
  })

  test('anything else only earns a warning', () => {
    expect(looksLikePersonalAccessToken(FAKE_PAT)).toBe(false)
    expect(looksLikePersonalAccessToken(`${'f'.repeat(76)}AZDX${'x'.repeat(4)}`)).toBe(false)
    expect(looksLikePersonalAccessToken(`${FAKE_SHAPED_PAT}x`)).toBe(false)
  })
})

describe('transport with a PAT', () => {
  function clientWith(organization: string | null) {
    const calls: string[] = []
    const fetch: FetchLike = async (input) => {
      calls.push(String(input))
      return new Response('{}', { headers: { 'content-type': 'application/json' } })
    }
    const client = createAzureDevOpsClient({
      organization,
      getAuthorization: () => patAuthorization(FAKE_PAT),
      fetch,
    })
    return { client, calls }
  }

  test('is sent to dev.azure.com', async () => {
    const { client, calls } = clientWith('contoso')
    await client.json({ path: ['_apis', 'connectionData'] })
    expect(calls).toEqual(['https://dev.azure.com/contoso/_apis/connectionData?api-version=7.1'])
  })

  test('is never sent to app.vssps.visualstudio.com', async () => {
    const { client, calls } = clientWith(null)
    for (const request of [
      { base: 'account' as const, path: ['_apis', 'profile', 'profiles', 'me'] },
      { url: 'https://app.vssps.visualstudio.com/_apis/accounts' },
    ]) {
      const error = await client.json(request).catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(AzureDevOpsError)
      expect(error instanceof AzureDevOpsError && error.kind).toBe('unexpected')
      expect(error instanceof Error && error.message).not.toContain(FAKE_PAT)
    }
    expect(calls).toEqual([])
  })
})
