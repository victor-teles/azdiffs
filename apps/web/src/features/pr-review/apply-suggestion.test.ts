import { describe, expect, test } from 'bun:test'
import { AzureDevOpsError } from '@azdiffs/azure-devops'
import { type ApplySuggestionCalls, runApplySuggestion } from './apply-suggestion.ts'

// Hand-written fixtures only.
const HEAD = 'a'.repeat(40)
const FILE = 'one\ntwo\nthree\n'

function calls(overrides: Partial<ApplySuggestionCalls> = {}) {
  const log: string[] = []
  const pushes: { oldObjectId: string; contentBase64: string; message: string }[] = []
  const value: ApplySuggestionCalls = {
    branchHead: async () => {
      log.push('head')
      return HEAD
    },
    readFile: async (commit) => {
      log.push(`read ${commit.slice(0, 4)}`)
      return new TextEncoder().encode(FILE)
    },
    push: async (change) => {
      log.push('push')
      pushes.push(change)
      return { commitId: 'b'.repeat(40) }
    },
    ...overrides,
  }
  return { value, log, pushes }
}

const input = {
  path: '/src/a.ts',
  startLine: 2,
  endLine: 2,
  original: ['two'],
  suggestion: ['TWO', 'and a half'],
  expectedHead: HEAD,
  message: 'Apply suggestion from Ada Reviewer\n\nPull request #7, thread 101',
}

describe('runApplySuggestion', () => {
  test('head check, line check, then one push of the whole new file on that head', async () => {
    const { value, log, pushes } = calls()
    expect(await runApplySuggestion(value, input)).toEqual({ ok: true, commitId: 'b'.repeat(40) })
    expect(log).toEqual(['head', 'read aaaa', 'push'])
    expect(pushes).toHaveLength(1)
    expect(pushes[0]?.oldObjectId).toBe(HEAD)
    expect(pushes[0]?.message).toBe(input.message)
    expect(Buffer.from(pushes[0]?.contentBase64 ?? '', 'base64').toString('utf8')).toBe(
      'one\nTWO\nand a half\nthree\n',
    )
  })

  test('a moved branch stops before reading or pushing', async () => {
    const { value, log } = calls({ branchHead: async () => 'c'.repeat(40) })
    expect(await runApplySuggestion(value, input)).toEqual({
      ok: false,
      problem: { kind: 'stale' },
      pushed: false,
    })
    expect(log).toEqual([])
  })

  test('a deleted branch stops', async () => {
    const { value, log } = calls({ branchHead: async () => null })
    expect((await runApplySuggestion(value, input)).ok).toBe(false)
    expect(log).not.toContain('push')
  })

  test('changed lines (or lines past the end) stop before pushing', async () => {
    for (const changed of [
      { original: ['two '] },
      { original: ['two', 'three'] },
      { startLine: 3, endLine: 4, original: ['three', ''] },
    ]) {
      const { value, log } = calls()
      expect(await runApplySuggestion(value, { ...input, ...changed })).toEqual({
        ok: false,
        problem: { kind: 'lines-changed' },
        pushed: false,
      })
      expect(log).not.toContain('push')
    }
  })

  test('a binary or non-UTF-8 file stops', async () => {
    const { value, log } = calls({ readFile: async () => new Uint8Array([0x74, 0xff, 0x0a]) })
    expect(await runApplySuggestion(value, input)).toMatchObject({
      ok: false,
      problem: { kind: 'not-text' },
    })
    expect(log).not.toContain('push')
  })

  test('a refused push is reported once: stale for a moved branch, else the error', async () => {
    const moved = calls({
      push: async () => {
        throw new AzureDevOpsError('unexpected', 'TF401028: already been updated', 409)
      },
    })
    expect(await runApplySuggestion(moved.value, input)).toEqual({
      ok: false,
      problem: { kind: 'stale' },
      pushed: true,
    })
    const denied = new AzureDevOpsError('forbidden', 'TF401027', 403)
    const forbidden = calls({
      push: async () => {
        throw denied
      },
    })
    expect(await runApplySuggestion(forbidden.value, input)).toEqual({
      ok: false,
      problem: { kind: 'failed', error: denied },
      pushed: true,
    })
  })

  test('a failed read is reported and nothing is pushed', async () => {
    const error = new AzureDevOpsError('network', 'offline')
    const { value, log } = calls({
      readFile: async () => {
        throw error
      },
    })
    expect(await runApplySuggestion(value, input)).toEqual({
      ok: false,
      problem: { kind: 'failed', error },
      pushed: false,
    })
    expect(log).toEqual(['head'])
  })
})
