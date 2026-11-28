import { describe, expect, test } from 'bun:test'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  AZURE_DEVOPS_RESOURCE,
  AzCliError,
  type AzRunner,
  type AzRunResult,
  azErrorLine,
  getAzCliAccessToken,
  isValidTenant,
  parseLocalTimestamp,
  runProcess,
} from './index.ts'

const FAKE_TOKEN = 'fake-cli-access-token-for-tests-only-0123456789abcdef0123456789'
const NOW = Date.UTC(2026, 10, 26, 12, 0, 0)

interface Invocation {
  executable: string
  args: readonly string[]
  timeoutMs: number
}

function runner(result: AzRunResult) {
  const invocations: Invocation[] = []
  const run: AzRunner = async (executable, args, { timeoutMs }) => {
    invocations.push({ executable, args, timeoutMs })
    return result
  }
  return { run, invocations }
}

function exited(stdout: string, code = 0, stderr = ''): AzRunResult {
  return { kind: 'exited', code, stdout, stderr }
}

async function failure(promise: Promise<unknown>): Promise<AzCliError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof AzCliError) return error
    throw error
  }
  throw new Error('expected a failure')
}

describe('getAzCliAccessToken', () => {
  test('uses the exact argument list and prefers expires_on (epoch seconds)', async () => {
    const expiresOn = Math.floor(NOW / 1000) + 3600
    const { run, invocations } = runner(
      exited(
        JSON.stringify({
          accessToken: FAKE_TOKEN,
          expiresOn: '1999-01-01 00:00:00.000000',
          expires_on: expiresOn,
          subscription: 'sub',
          tenant: 'tenant-guid',
          tokenType: 'Bearer',
        }),
      ),
    )
    const token = await getAzCliAccessToken({ run, now: () => NOW, executable: 'az' })
    expect(token).toEqual({
      accessToken: FAKE_TOKEN,
      expiresAt: expiresOn * 1000,
      tenantId: 'tenant-guid',
    })
    expect(invocations).toEqual([
      {
        executable: 'az',
        args: [
          'account',
          'get-access-token',
          '--resource',
          AZURE_DEVOPS_RESOURCE,
          '--output',
          'json',
        ],
        timeoutMs: 30_000,
      },
    ])
  })

  test('appends --tenant when given', async () => {
    const { run, invocations } = runner(
      exited(JSON.stringify({ accessToken: FAKE_TOKEN, expires_on: NOW / 1000 + 60, tenant: 't' })),
    )
    await getAzCliAccessToken({ run, now: () => NOW, tenant: 'contoso.onmicrosoft.com' })
    expect(invocations[0]?.args).toEqual([
      'account',
      'get-access-token',
      '--resource',
      AZURE_DEVOPS_RESOURCE,
      '--output',
      'json',
      '--tenant',
      'contoso.onmicrosoft.com',
    ])
  })

  test('refuses an invalid tenant before running anything', async () => {
    const { run, invocations } = runner(exited('{}'))
    const error = await failure(getAzCliAccessToken({ run, tenant: 'x; rm -rf /' }))
    expect(error.kind).toBe('failed')
    expect(invocations).toHaveLength(0)
  })

  test('falls back to expiresOn as local time', async () => {
    const { run } = runner(
      exited(
        JSON.stringify({
          accessToken: FAKE_TOKEN,
          expiresOn: '2026-11-26 15:04:05.123456',
          tenant: 't',
        }),
      ),
    )
    const token = await getAzCliAccessToken({ run, now: () => NOW })
    expect(token.expiresAt).toBe(new Date(2026, 10, 26, 15, 4, 5, 123).getTime())
  })

  test('maps a missing executable to not-installed', async () => {
    const { run } = runner({ kind: 'not-found' })
    expect((await failure(getAzCliAccessToken({ run }))).kind).toBe('not-installed')
  })

  test('maps "please run az login" to not-logged-in with the error line', async () => {
    const { run } = runner(
      exited('', 1, "WARNING: something\nERROR: Please run 'az login' to setup account.\n"),
    )
    const error = await failure(getAzCliAccessToken({ run }))
    expect(error.kind).toBe('not-logged-in')
    expect(error.message).toBe("Please run 'az login' to setup account.")
  })

  test('maps a timeout', async () => {
    const { run } = runner({ kind: 'timeout' })
    expect((await failure(getAzCliAccessToken({ run }))).kind).toBe('timeout')
  })

  test('maps any other non-zero exit to failed', async () => {
    const { run } = runner(exited('', 2, 'ERROR: The command failed with an unexpected error.'))
    const error = await failure(getAzCliAccessToken({ run }))
    expect(error.kind).toBe('failed')
    expect(error.message).toBe('The command failed with an unexpected error.')
  })

  test('malformed output is failed and never echoes the output', async () => {
    for (const stdout of [
      `not json ${FAKE_TOKEN}`,
      JSON.stringify({ accessToken: FAKE_TOKEN }),
      JSON.stringify({ accessToken: FAKE_TOKEN, tenant: 't', expiresOn: 'garbage' }),
      JSON.stringify({ accessToken: FAKE_TOKEN, tenant: 't', expires_on: 1, tokenType: 'Bearer' }),
      JSON.stringify({ accessToken: FAKE_TOKEN, tenant: 't', expires_on: 9e9, tokenType: 'pop' }),
    ]) {
      const { run } = runner(exited(stdout))
      const error = await failure(getAzCliAccessToken({ run, now: () => NOW }))
      expect(error.kind).toBe('failed')
      expect(error.message).not.toContain(FAKE_TOKEN)
      expect(error.message).not.toContain('fake-cli')
    }
  })

  test('token-shaped text in stderr is redacted', async () => {
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.ZmFrZS1zaWduYXR1cmU'
    const { run } = runner(exited('', 1, `ERROR: bad token ${jwt} and ${FAKE_TOKEN}`))
    const error = await failure(getAzCliAccessToken({ run }))
    expect(error.message).not.toContain(jwt)
    expect(error.message).not.toContain(FAKE_TOKEN)
    expect(error.message).toContain('[redacted]')
  })
})

describe('helpers', () => {
  test('isValidTenant accepts GUIDs and domains only', () => {
    expect(isValidTenant('72f988bf-86f1-41af-91ab-2d7cd011db47')).toBe(true)
    expect(isValidTenant('contoso.onmicrosoft.com')).toBe(true)
    expect(isValidTenant('contoso')).toBe(false)
    expect(isValidTenant('--help')).toBe(false)
    expect(isValidTenant('a b.com')).toBe(false)
    expect(isValidTenant('x.com&calc')).toBe(false)
  })

  test('parseLocalTimestamp rejects garbage', () => {
    expect(Number.isNaN(parseLocalTimestamp('soon'))).toBe(true)
  })

  test('azErrorLine strips control characters and falls back to a message', () => {
    expect(azErrorLine('\u001b[31mERROR: boom\u001b[0m\u0007')).toBe('boom')
    expect(azErrorLine('')).toBe('The Azure CLI failed without an error message')
  })
})

describe('runProcess (real spawn, no shell)', () => {
  test('reports a missing executable as not-found', async () => {
    expect(await runProcess('/nonexistent/azdiffs-az', [], { timeoutMs: 5000 })).toEqual({
      kind: 'not-found',
    })
  })

  test('collects output and exit code, passing arguments verbatim', async () => {
    if (process.platform === 'win32') return
    const dir = await mkdtemp(join(tmpdir(), 'azdiffs-az-'))
    try {
      const script = join(dir, 'fake-az')
      await writeFile(script, `#!/bin/sh\nprintf '%s|' "$@"\necho oops >&2\nexit 3\n`)
      await chmod(script, 0o755)
      const result = await runProcess(script, ['a b', '$(echo x)', ';'], { timeoutMs: 5000 })
      expect(result).toEqual({
        kind: 'exited',
        code: 3,
        stdout: 'a b|$(echo x)|;|',
        stderr: 'oops\n',
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('times out', async () => {
    if (process.platform === 'win32') return
    expect(await runProcess('sleep', ['5'], { timeoutMs: 100 })).toEqual({ kind: 'timeout' })
  })
})
