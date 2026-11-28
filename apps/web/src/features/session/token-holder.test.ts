import { describe, expect, test } from 'bun:test'
import { createTokenHolder, REFRESH_WINDOW_MS, type TokenGrant } from './token-holder.ts'

function controlled(expiresInMs: number | null) {
  let clock = 1_000_000
  const requests: Array<string | null> = []
  const holder = createTokenHolder(
    async (organization) => {
      requests.push(organization)
      const grant: TokenGrant = {
        authorization: `Bearer fake-token-${requests.length}`,
        expiresAt: expiresInMs === null ? null : clock + expiresInMs,
        method: 'azure-cli',
      }
      return grant
    },
    () => clock,
  )
  return {
    holder,
    requests,
    advance: (ms: number) => {
      clock += ms
    },
  }
}

describe('token holder', () => {
  test('reuses a fresh value and refreshes inside the 5-minute window', async () => {
    const c = controlled(60 * 60_000)
    expect(await c.holder.getAuthorization('contoso')).toBe('Bearer fake-token-1')
    c.advance(54 * 60_000)
    expect(await c.holder.getAuthorization('contoso')).toBe('Bearer fake-token-1')
    c.advance(2 * 60_000) // 4 minutes left
    expect(await c.holder.getAuthorization('contoso')).toBe('Bearer fake-token-2')
    expect(c.requests).toEqual(['contoso', 'contoso'])
  })

  test('keeps one credential per organization, case-insensitively, plus the account-level one', async () => {
    const c = controlled(60 * 60_000)
    await c.holder.getAuthorization('Contoso')
    await c.holder.getAuthorization('contoso')
    await c.holder.getAuthorization('fabrikam')
    await c.holder.getAuthorization(null)
    expect(c.requests).toEqual(['Contoso', 'fabrikam', null])
    expect(c.holder.method('CONTOSO')).toBe('azure-cli')
    expect(c.holder.method('unknown')).toBeNull()
  })

  test('concurrent callers share one request', async () => {
    const c = controlled(60 * 60_000)
    const values = await Promise.all([
      c.holder.getAuthorization('contoso'),
      c.holder.getAuthorization('contoso'),
      c.holder.getAuthorization('contoso'),
    ])
    expect(new Set(values).size).toBe(1)
    expect(c.requests).toHaveLength(1)
  })

  test('discarding the rejected value forces a fresh request; a stale discard is ignored', async () => {
    const c = controlled(60 * 60_000)
    const first = await c.holder.getAuthorization('contoso')
    c.holder.discard('contoso', first)
    const second = await c.holder.getAuthorization('contoso')
    expect(second).not.toBe(first)
    c.holder.discard('contoso', first)
    expect(await c.holder.getAuthorization('contoso')).toBe(second)
    expect(c.requests).toHaveLength(2)
  })

  test('a credential without expiry stays; failures are not cached', async () => {
    const c = controlled(null)
    await c.holder.getAuthorization('contoso')
    c.advance(10 * REFRESH_WINDOW_MS)
    await c.holder.getAuthorization('contoso')
    expect(c.requests).toHaveLength(1)

    let calls = 0
    const flaky = createTokenHolder(async () => {
      calls++
      if (calls === 1) throw new Error('down')
      return { authorization: 'Bearer fake', expiresAt: null, method: 'azure-cli' }
    })
    await expect(flaky.getAuthorization('x')).rejects.toThrow('down')
    expect(await flaky.getAuthorization('x')).toBe('Bearer fake')
  })
})
