import { describe, expect, test } from 'bun:test'
import type { Conflict, ConflictResolution, PullRequest } from '@azdiffs/azure-devops'
import { runSave, type SaveCalls } from './save.ts'

const SOURCE = '2'.repeat(40)
const TARGET = '3'.repeat(40)
const CONFLICT: Conflict = {
  conflictId: 2,
  path: '/app.config',
  type: 'editEdit',
  kind: 'content',
  mergeBaseCommit: '1'.repeat(40),
  mergeSourceCommit: SOURCE,
  mergeTargetCommit: TARGET,
  resolutionStatus: 'unresolved',
  resolutionError: 'none',
  resolvedBy: null,
  resolvedDate: null,
  baseBlob: 'a'.repeat(40),
  sourceBlob: 'b'.repeat(40),
  targetBlob: 'c'.repeat(40),
  mergeType: 'undecided',
}
const PR = {
  sourceBranch: 'scratch/feature',
  targetBranch: 'scratch/dev',
  lastMergeSourceCommit: SOURCE,
  lastMergeTargetCommit: TARGET,
} as PullRequest
const RESOLUTION: ConflictResolution = { kind: 'takeTarget' }

function calls(overrides: Partial<{ pr: PullRequest; list: Conflict[]; fail: unknown }> = {}) {
  const sent: ConflictResolution[] = []
  const api: SaveCalls = {
    pullRequest: async () => overrides.pr ?? PR,
    conflicts: async () => overrides.list ?? [CONFLICT],
    resolve: async (resolution) => {
      sent.push(resolution)
      if (overrides.fail !== undefined) throw overrides.fail
      return { ...CONFLICT, resolutionStatus: 'resolved', mergeType: 'takeTargetContent' }
    },
  }
  return { api, sent }
}

const input = {
  conflict: CONFLICT,
  resolution: RESOLUTION,
  currentUserId: 'me',
  replaceConfirmed: false,
}

describe('runSave', () => {
  test('saves once when nothing moved', async () => {
    const { api, sent } = calls()
    expect(await runSave(api, input)).toMatchObject({ kind: 'saved' })
    expect(sent).toEqual([RESOLUTION])
  })

  test('new commits on either branch stop before sending', async () => {
    for (const [field, branch] of [
      ['lastMergeSourceCommit', 'scratch/feature'],
      ['lastMergeTargetCommit', 'scratch/dev'],
    ] as const) {
      const { api, sent } = calls({ pr: { ...PR, [field]: 'f'.repeat(40) } })
      expect(await runSave(api, input)).toMatchObject({ kind: 'stale', branch })
      expect(sent).toEqual([])
    }
  })

  test("someone else's new resolution needs a confirmation", async () => {
    const other: Conflict = {
      ...CONFLICT,
      resolutionStatus: 'resolved',
      resolvedBy: { id: 'ana', displayName: 'Ana Souza' },
      resolvedDate: '2026-11-28T10:00:00.000Z',
    }
    const first = calls({ list: [other] })
    expect(await runSave(first.api, input)).toEqual({
      kind: 'confirm-replace',
      by: { id: 'ana', displayName: 'Ana Souza' },
      date: '2026-11-28T10:00:00.000Z',
    })
    expect(first.sent).toEqual([])
    const confirmed = calls({ list: [other] })
    expect(await runSave(confirmed.api, { ...input, replaceConfirmed: true })).toMatchObject({
      kind: 'saved',
    })
    const mine = calls({ list: [{ ...other, resolvedBy: { id: 'ME', displayName: 'Me' } }] })
    expect(await runSave(mine.api, input)).toMatchObject({ kind: 'saved' })
  })

  test('a conflict that disappeared is not written', async () => {
    const { api, sent } = calls({ list: [] })
    expect(await runSave(api, input)).toEqual({ kind: 'gone' })
    expect(sent).toEqual([])
  })

  test('a failure after sending says so', async () => {
    const { api, sent } = calls({ fail: new Error('network') })
    expect(await runSave(api, input)).toMatchObject({ kind: 'failed', sent: true })
    expect(sent).toHaveLength(1)
  })

  test('a failing guard read sends nothing', async () => {
    const { api, sent } = calls()
    api.pullRequest = async () => {
      throw new Error('offline')
    }
    expect(await runSave(api, input)).toMatchObject({ kind: 'failed', sent: false })
    expect(sent).toEqual([])
  })
})
