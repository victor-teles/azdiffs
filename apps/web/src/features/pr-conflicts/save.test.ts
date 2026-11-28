import { describe, expect, test } from 'bun:test'
import {
  AzureDevOpsError,
  type Conflict,
  type ConflictResolution,
  type PullRequest,
} from '@azdiffs/azure-devops'
import { failureText, runSave, type SaveCalls } from './save.ts'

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

  test('a failure after sending reads the conflict again: not saved', async () => {
    const { api, sent } = calls({ fail: new Error('network') })
    expect(await runSave(api, input)).toMatchObject({ kind: 'failed', sent: true, saved: false })
    expect(sent).toHaveLength(1)
  })

  test('a failure whose resolution did land is a save', async () => {
    let reads = 0
    const { api } = calls({ fail: new Error('unreadable answer') })
    api.conflicts = async () =>
      reads++ === 0 ? [CONFLICT] : [{ ...CONFLICT, resolutionStatus: 'resolved' }]
    expect(await runSave(api, input)).toMatchObject({
      kind: 'saved',
      conflict: { resolutionStatus: 'resolved' },
    })
  })

  test('failure wording: a write refused without an answer, with a PAT, names the scope', () => {
    const network = new AzureDevOpsError('network', 'Failed to fetch')
    const describe = () => 'described'
    expect(
      failureText(
        { kind: 'failed', error: network, sent: true, saved: false },
        {
          method: 'pat',
          describe,
        },
      ),
    ).toContain('needs Code (Read & write)')
    expect(
      failureText(
        { kind: 'failed', error: network, sent: true, saved: null },
        {
          method: 'pat',
          describe,
        },
      ),
    ).toContain('may have been saved')
    expect(
      failureText(
        { kind: 'failed', error: network, sent: false, saved: false },
        {
          method: 'azure-cli',
          describe,
        },
      ),
    ).toContain('nothing was saved')
    expect(
      failureText(
        { kind: 'failed', error: new Error('x'), sent: true, saved: false },
        { method: 'pat', describe: () => 'Could not. Your text is kept; try again.' },
      ),
    ).toBe('Could not. Your choices are kept; try again.')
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

describe('failureText for a 401 on the write', () => {
  test('is a refusal, not a sign-in problem', () => {
    const unauthorized = new AzureDevOpsError('unauthorized', 'refused', 401)
    expect(
      failureText(
        { kind: 'failed', error: unauthorized, sent: true, saved: null },
        {
          method: 'pat',
          describe: () => 'sign in again',
        },
      ),
    ).toContain('needs Code (Read & write)')
  })
})
