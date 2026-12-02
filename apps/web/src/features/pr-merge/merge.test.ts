import { afterEach, describe, expect, test } from 'bun:test'
import type { PolicyEvaluation, PullRequest } from '@azdiffs/azure-devops'
import { setLocale } from '../../i18n/locale.ts'
import type { Check } from '../pr-overview/checks.ts'
import { completionOutcome } from './completion-state.ts'
import { mergeActions } from './merge-actions.ts'
import {
  allowedMergeStrategies,
  initialMergeStrategy,
  strategiesWithResolutions,
} from './strategies.ts'

// Hand-written fixtures only: no real organization, person, or code.
const ME = 'aaaaaaaa-0000-0000-0000-000000000001'
const AUTHOR = 'bbbbbbbb-0000-0000-0000-000000000002'

function pr(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    pullRequestId: 7,
    title: 'Fixture',
    description: '',
    status: 'active',
    isDraft: false,
    author: { id: ME, displayName: 'Me' },
    creationDate: '2026-11-01T00:00:00.000Z',
    closedDate: null,
    sourceBranch: 'feature',
    targetBranch: 'main',
    sourceRefName: 'refs/heads/feature',
    targetRefName: 'refs/heads/main',
    mergeStatus: 'succeeded',
    lastMergeSourceCommit: 'a'.repeat(40),
    lastMergeTargetCommit: null,
    lastMergeCommit: null,
    reviewers: [],
    labels: [],
    repository: { id: 'repo', name: 'api', projectId: 'p', projectName: 'P' },
    supportsIterations: true,
    autoCompleteSetBy: null,
    completionOptions: null,
    mergeFailureMessage: null,
    ...overrides,
  }
}

function check(state: Check['state'], blocking = true): Check {
  return { id: `${state}-${blocking}`, name: state, state, blocking, source: 'policy' }
}

describe('mergeActions: one case per row of the state table', () => {
  const cases: Array<
    [string, Partial<PullRequest>, Check[], ReturnType<typeof mergeActions>['primary'], string[]]
  > = [
    [
      'no conflicts, no blocking check failing or pending → Complete',
      {},
      [check('passed'), check('failed', false), check('running', false)],
      'complete',
      ['set-auto-complete', 'mark-draft', 'abandon'],
    ],
    [
      'a blocking check failing → Set auto-complete',
      {},
      [check('failed'), check('passed')],
      'set-auto-complete',
      ['mark-draft', 'abandon'],
    ],
    [
      'a blocking check pending → Set auto-complete',
      {},
      [check('pending')],
      'set-auto-complete',
      ['mark-draft', 'abandon'],
    ],
    [
      'a blocking check running → Set auto-complete',
      {},
      [check('running')],
      'set-auto-complete',
      ['mark-draft', 'abandon'],
    ],
    [
      'conflicts → Resolve conflicts',
      { mergeStatus: 'conflicts' },
      [],
      'resolve-conflicts',
      ['mark-draft', 'abandon'],
    ],
    [
      'auto-complete already set → Cancel auto-complete',
      { autoCompleteSetBy: { id: ME, displayName: 'Me' } },
      [check('pending')],
      'cancel-auto-complete',
      ['abandon'],
    ],
    ['abandoned → Reactivate', { status: 'abandoned' }, [], 'reactivate', []],
    ['completed → none', { status: 'completed' }, [check('failed')], null, []],
    ['draft → Publish, explained', { isDraft: true }, [], 'publish', ['abandon']],
    [
      'a draft with failing checks → still Publish',
      { isDraft: true },
      [check('failed')],
      'publish',
      ['abandon'],
    ],
  ]
  for (const [name, overrides, checks, primary, secondary] of cases) {
    test(name, () => {
      const actions = mergeActions({ pullRequest: pr(overrides), checks, currentUserId: ME })
      expect(actions.primary).toBe(primary)
      expect(actions.secondary).toEqual(secondary as never)
    })
  }

  test('explanations: conflicts name the target; auto-complete names who set it', () => {
    expect(
      mergeActions({ pullRequest: pr({ mergeStatus: 'conflicts' }), checks: [], currentUserId: ME })
        .explanation,
    ).toBe('This pull request conflicts with main.')
    const counted = (conflictCount: number) =>
      mergeActions({
        pullRequest: pr({ mergeStatus: 'conflicts' }),
        checks: [],
        currentUserId: ME,
        conflictCount,
      }).explanation
    expect(counted(1)).toBe('1 file conflicts with main.')
    expect(counted(5)).toBe('5 files conflict with main.')
    expect(
      mergeActions({
        pullRequest: pr({ autoCompleteSetBy: { id: ME.toUpperCase(), displayName: 'Me' } }),
        checks: [],
        currentUserId: ME,
      }).explanation,
    ).toContain('set by you')
    expect(
      mergeActions({
        pullRequest: pr({ autoCompleteSetBy: { id: AUTHOR, displayName: 'Ada Example' } }),
        checks: [],
        currentUserId: ME,
      }).explanation,
    ).toContain('set by Ada Example')
    expect(
      mergeActions({
        pullRequest: pr(),
        checks: [check('failed'), check('running')],
        currentUserId: ME,
      }).explanation,
    ).toBe('Required checks: 1 failing, 1 not finished. Auto-complete merges once they pass.')
  })

  test('Mark as draft is never offered while auto-complete is set, nor once closed', () => {
    for (const overrides of [
      { autoCompleteSetBy: { id: ME, displayName: 'Me' } },
      { status: 'completed' as const },
      { status: 'abandoned' as const },
      { isDraft: true },
    ]) {
      const actions = mergeActions({ pullRequest: pr(overrides), checks: [], currentUserId: ME })
      expect([actions.primary, ...actions.secondary]).not.toContain('mark-draft')
    }
  })

  test('the draft explanation says how to go on', () => {
    const actions = mergeActions({
      pullRequest: pr({ isDraft: true }),
      checks: [],
      currentUserId: ME,
    })
    expect(actions.explanation).toBe(
      'This is a draft. Publish it to ask for reviews and complete it.',
    )
  })

  test('the current user not being the author: actions are still offered', () => {
    const actions = mergeActions({
      pullRequest: pr({ author: { id: AUTHOR, displayName: 'Ada' } }),
      checks: [],
      currentUserId: ME,
    })
    expect(actions.primary).toBe('complete')
    expect(mergeActions({ pullRequest: pr(), checks: [], currentUserId: null }).primary).toBe(
      'complete',
    )
  })
})

function strategyPolicy(
  settings: Record<string, unknown>,
  extra: Partial<PolicyEvaluation['configuration']> = {},
): PolicyEvaluation {
  return {
    evaluationId: 'e',
    status: 'approved',
    configuration: {
      id: 3,
      isBlocking: true,
      isEnabled: true,
      isDeleted: false,
      type: { id: 'fa4e907d-c16b-4a4c-9dfa-4916e5d171ab', displayName: 'Require a merge strategy' },
      settings,
      ...extra,
    },
    context: null,
    startedDate: null,
    completedDate: null,
  }
}

const ALL = ['noFastForward', 'squash', 'rebase', 'rebaseMerge']

describe('allowedMergeStrategies', () => {
  test('no policy, or evaluations not loaded → all four', () => {
    expect(allowedMergeStrategies([])).toEqual(ALL as never)
    expect(allowedMergeStrategies(undefined)).toEqual(ALL as never)
    const build = strategyPolicy({ allowSquash: true }, { type: { id: 'x', displayName: 'Build' } })
    expect(allowedMergeStrategies([build])).toEqual(ALL as never)
  })

  test('a policy allowing only squash → one', () => {
    expect(
      allowedMergeStrategies([
        strategyPolicy({
          allowNoFastForward: false,
          allowSquash: true,
          allowRebase: false,
          allowRebaseMerge: false,
        }),
      ]),
    ).toEqual(['squash'])
    // Matched by name when the id differs; absent flags mean not allowed.
    expect(
      allowedMergeStrategies([
        strategyPolicy(
          { allowSquash: true, allowRebase: true },
          {
            type: { id: 'other', displayName: 'Require a merge strategy' },
          },
        ),
      ]),
    ).toEqual(['squash', 'rebase'])
    expect(allowedMergeStrategies([strategyPolicy({ useSquashMerge: true })])).toEqual(['squash'])
  })

  test('malformed settings → four', () => {
    expect(allowedMergeStrategies([strategyPolicy({})])).toEqual(ALL as never)
    expect(allowedMergeStrategies([strategyPolicy({ allowSquash: 'yes' })])).toEqual(ALL as never)
    expect(
      allowedMergeStrategies([strategyPolicy({ allowSquash: true, allowRebase: 'yes' })]),
    ).toEqual(ALL as never)
    expect(
      allowedMergeStrategies([strategyPolicy({ allowSquash: false, allowRebase: false })]),
    ).toEqual(ALL as never)
  })

  test('disabled or deleted policies are ignored; several intersect', () => {
    expect(
      allowedMergeStrategies([strategyPolicy({ allowSquash: true }, { isEnabled: false })]),
    ).toEqual(ALL as never)
    expect(
      allowedMergeStrategies([
        strategyPolicy({ allowSquash: true, allowRebase: true }),
        strategyPolicy({ allowRebase: true, allowNoFastForward: true }),
      ]),
    ).toEqual(['rebase'])
  })

  test('the initial choice', () => {
    expect(initialMergeStrategy(['squash', 'rebase'], 'rebase')).toBe('rebase')
    expect(initialMergeStrategy(['squash', 'rebase'], 'noFastForward')).toBe('squash')
    expect(initialMergeStrategy(ALL as never, null)).toBe('noFastForward')
  })
})

describe('completionOutcome', () => {
  test('completed is merged; conflicts, failure and policy rejection fail; otherwise pending', () => {
    expect(completionOutcome(pr({ status: 'completed' }))).toEqual({ kind: 'merged' })
    expect(completionOutcome(pr({ mergeStatus: 'queued' }))).toEqual({ kind: 'pending' })
    expect(completionOutcome(pr({ mergeStatus: 'succeeded' }))).toEqual({ kind: 'pending' })
    expect(completionOutcome(pr({ mergeStatus: 'conflicts' })).kind).toBe('failed')
    expect(
      completionOutcome(
        pr({ mergeStatus: 'rejectedByPolicy', mergeFailureMessage: 'Build failed.' }),
      ),
    ).toEqual({ kind: 'failed', reason: 'A branch policy rejected the merge. Build failed.' })
    expect(completionOutcome(pr({ mergeStatus: 'failure' })).kind).toBe('failed')
  })
})

describe('strategiesWithResolutions', () => {
  test('saved resolutions keep merge and squash only, within the policy', () => {
    const all = ['noFastForward', 'squash', 'rebase', 'rebaseMerge'] as const
    expect(strategiesWithResolutions(all, false)).toEqual([...all])
    expect(strategiesWithResolutions(all, true)).toEqual(['noFastForward', 'squash'])
    expect(strategiesWithResolutions(['squash', 'rebase'], true)).toEqual(['squash'])
    expect(strategiesWithResolutions(['rebase'], true)).toEqual([])
  })
})

describe('in other languages', () => {
  afterEach(() => setLocale('en'))

  test('explanations count files and checks in the page language', () => {
    const conflicts = (conflictCount: number) =>
      mergeActions({
        pullRequest: pr({ mergeStatus: 'conflicts' }),
        checks: [],
        currentUserId: ME,
        conflictCount,
      }).explanation
    setLocale('pt-BR')
    expect(conflicts(1)).toBe('1 arquivo tem conflito com main.')
    expect(conflicts(3)).toBe('3 arquivos têm conflitos com main.')
    expect(
      mergeActions({
        pullRequest: pr({ autoCompleteSetBy: { id: ME, displayName: 'Me' } }),
        checks: [],
        currentUserId: ME,
      }).explanation,
    ).toContain('ativada por você')
    setLocale('es')
    expect(
      mergeActions({
        pullRequest: pr(),
        checks: [check('failed'), check('running'), check('pending')],
        currentUserId: ME,
      }).explanation,
    ).toBe(
      'Comprobaciones obligatorias: 1 fallida, 2 pendientes. El completado automático fusiona en cuanto pasen.',
    )
  })

  test('a failed completion in Portuguese keeps the Azure DevOps message', () => {
    setLocale('pt-BR')
    expect(
      completionOutcome(
        pr({ mergeStatus: 'rejectedByPolicy', mergeFailureMessage: 'Build failed.' }),
      ),
    ).toEqual({ kind: 'failed', reason: 'Uma política de branch rejeitou o merge. Build failed.' })
  })
})
