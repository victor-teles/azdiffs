import { afterEach, describe, expect, test } from 'bun:test'
import type {
  CommentThread,
  PolicyEvaluation,
  PullRequestStatusEntry,
  ThreadComment,
} from '@azdiffs/azure-devops'
import { setLocale } from '../../i18n/locale.ts'
import {
  type Check,
  checksFromEvaluations,
  checksFromStatuses,
  hasActiveChecks,
  policyName,
  sortChecks,
  summarizeChecks,
} from './checks.ts'
import { activityKind, activityText, buildTimeline, summarizeFileComments } from './timeline.ts'

// Hand-written fixtures only: no real organization, person, or code.
const LINKS = { organization: 'contoso', project: 'Big Project' }

function evaluation(
  status: string,
  overrides: {
    blocking?: boolean
    enabled?: boolean
    deleted?: boolean
    type?: string
    settings?: Record<string, unknown>
    context?: Record<string, unknown> | null
    id?: string
  } = {},
): PolicyEvaluation {
  return {
    evaluationId: overrides.id ?? `e-${status}`,
    status: status as PolicyEvaluation['status'],
    configuration: {
      id: 1,
      isBlocking: overrides.blocking ?? true,
      isEnabled: overrides.enabled ?? true,
      isDeleted: overrides.deleted ?? false,
      type: { id: 't', displayName: overrides.type ?? 'Minimum number of reviewers' },
      settings: overrides.settings ?? {},
    },
    context: overrides.context ?? null,
    startedDate: null,
    completedDate: null,
  }
}

function status(
  state: string,
  overrides: Partial<PullRequestStatusEntry> & { name?: string; genre?: string } = {},
): PullRequestStatusEntry {
  return {
    id: overrides.id ?? 1,
    state: state as PullRequestStatusEntry['state'],
    description: overrides.description ?? '',
    context: { name: overrides.name ?? `check-${state}`, genre: overrides.genre ?? '' },
    targetUrl: overrides.targetUrl ?? null,
    iterationId: null,
    creationDate: overrides.creationDate ?? null,
    updatedDate: overrides.updatedDate ?? null,
  }
}

describe('checks: policy evaluations', () => {
  test('every evaluation state maps; not applicable and unknown are dropped', () => {
    const checks = checksFromEvaluations(
      ['rejected', 'broken', 'running', 'queued', 'approved', 'notApplicable', 'unknown'].map(
        (state) => evaluation(state, { id: state }),
      ),
      LINKS,
    )
    expect(checks.map((check) => [check.id, check.state])).toEqual([
      ['policy:rejected', 'failed'],
      ['policy:broken', 'failed'],
      ['policy:running', 'running'],
      ['policy:queued', 'pending'],
      ['policy:approved', 'passed'],
    ])
  })

  test('disabled and deleted policies are hidden; blocking comes from the configuration', () => {
    const checks = checksFromEvaluations(
      [
        evaluation('approved', { id: 'off', enabled: false }),
        evaluation('approved', { id: 'gone', deleted: true }),
        evaluation('approved', { id: 'optional', blocking: false }),
        evaluation('approved', { id: 'required', blocking: true }),
      ],
      LINKS,
    )
    expect(checks.map((check) => [check.id, check.blocking])).toEqual([
      ['policy:optional', false],
      ['policy:required', true],
    ])
  })

  test('name: settings.displayName first, then the type, then a fallback', () => {
    expect(
      policyName(evaluation('approved', { type: 'Build', settings: { displayName: ' CI ' } })),
    ).toBe('CI')
    expect(
      policyName(evaluation('approved', { type: 'Build', settings: { displayName: '' } })),
    ).toBe('Build')
    expect(
      policyName(evaluation('approved', { type: 'Build', settings: { displayName: 7 } })),
    ).toBe('Build')
    expect(policyName(evaluation('approved', { type: '' }))).toBe('Policy')
  })

  test('a build evaluation links to its build; an expired one says so', () => {
    const [check] = checksFromEvaluations(
      [evaluation('queued', { type: 'Build', context: { buildId: 88, isExpired: true } })],
      LINKS,
    )
    expect(check?.url).toBe('https://dev.azure.com/contoso/Big%20Project/_build/results?buildId=88')
    expect(check?.detail).toBe('Expired')
    const [other] = checksFromEvaluations(
      [evaluation('approved', { context: { buildId: 'x' } })],
      LINKS,
    )
    expect(other?.url).toBeUndefined()
  })
})

describe('checks: statuses', () => {
  test('every status state maps; not applicable is dropped; never blocking', () => {
    const checks = checksFromStatuses(
      ['failed', 'error', 'pending', 'notSet', 'succeeded', 'notApplicable'].map((state) =>
        status(state),
      ),
    )
    expect(checks.map((check) => [check.name, check.state, check.blocking])).toEqual([
      ['check-failed', 'failed', false],
      ['check-error', 'failed', false],
      ['check-pending', 'pending', false],
      ['check-notSet', 'pending', false],
      ['check-succeeded', 'passed', false],
    ])
  })

  test('genre/name, the latest status per context, safe target urls only', () => {
    const checks = checksFromStatuses([
      status('pending', { id: 1, genre: 'ci', name: 'lint', updatedDate: '2026-11-21T10:00:00Z' }),
      status('failed', {
        id: 2,
        genre: 'ci',
        name: 'lint',
        updatedDate: '2026-11-21T11:00:00Z',
        targetUrl: 'https://ci.example.test/2',
        description: 'Two problems',
      }),
      status('succeeded', { id: 3, name: 'scan', targetUrl: 'javascript:alert(1)' }),
    ])
    expect(checks).toEqual([
      {
        id: 'status:ci/lint',
        name: 'ci/lint',
        state: 'failed',
        blocking: false,
        source: 'status',
        url: 'https://ci.example.test/2',
        detail: 'Two problems',
      },
      { id: 'status:/scan', name: 'scan', state: 'passed', blocking: false, source: 'status' },
    ])
  })
})

describe('checks: order and summary', () => {
  const check = (name: string, state: Check['state'], blocking: boolean): Check => ({
    id: name,
    name,
    state,
    blocking,
    source: 'policy',
  })

  test('failing blocking first, then failing optional, running, waiting, passing', () => {
    const sorted = sortChecks([
      check('b-passed', 'passed', true),
      check('a-running', 'running', false),
      check('c-failed-optional', 'failed', false),
      check('d-pending', 'pending', true),
      check('e-failed-required', 'failed', true),
      check('a-passed', 'passed', false),
    ])
    expect(sorted.map((entry) => entry.name)).toEqual([
      'e-failed-required',
      'c-failed-optional',
      'a-running',
      'd-pending',
      'b-passed',
      'a-passed',
    ])
  })

  test('summary sentences', () => {
    expect(summarizeChecks([]).text).toBe('No checks')
    expect(summarizeChecks([check('a', 'failed', false)]).text).toBe('No required checks')
    expect(summarizeChecks([check('a', 'passed', true), check('b', 'failed', false)]).text).toBe(
      'All required checks passed',
    )
    expect(summarizeChecks([check('a', 'running', true)]).text).toBe(
      '1 of 1 required check not passed',
    )
    const mixed = summarizeChecks([
      check('a', 'failed', true),
      check('b', 'pending', true),
      check('c', 'passed', true),
      check('d', 'passed', true),
      check('e', 'passed', true),
      check('f', 'failed', false),
    ])
    expect(mixed).toEqual({
      required: 5,
      requiredNotPassed: 2,
      failed: 2,
      text: '2 of 5 required checks not passed',
    })
  })

  test('running or waiting checks are active', () => {
    expect(hasActiveChecks([check('a', 'passed', true)])).toBe(false)
    expect(hasActiveChecks([check('a', 'running', false)])).toBe(true)
    expect(hasActiveChecks([check('a', 'pending', true)])).toBe(true)
  })
})

const author = { id: 'a1', displayName: 'Ada Example' }
function comment(
  id: number,
  publishedDate: string,
  extra: Partial<ThreadComment> = {},
): ThreadComment {
  return {
    id,
    parentCommentId: id === 1 ? 0 : 1,
    author,
    content: `comment ${id}`,
    commentType: 'text',
    publishedDate,
    lastUpdatedDate: publishedDate,
    isDeleted: false,
    likes: 0,
    ...extra,
  }
}
function thread(
  id: number,
  publishedDate: string,
  extra: Partial<CommentThread> = {},
): CommentThread {
  return {
    id,
    status: 'active',
    isDeleted: false,
    publishedDate,
    lastUpdatedDate: publishedDate,
    comments: [comment(1, publishedDate)],
    threadContext: null,
    pullRequestThreadContext: null,
    identities: [],
    ...extra,
  }
}
const system = (id: number, at: string, threadType?: string): CommentThread =>
  thread(id, at, {
    status: null,
    comments: [comment(1, at, { commentType: 'system' })],
    ...(threadType === undefined ? {} : { threadType }),
  })
const fileContext = {
  filePath: '/a.ts',
  leftFileStart: null,
  leftFileEnd: null,
  rightFileStart: { line: 3, offset: 1 },
  rightFileEnd: { line: 3, offset: 1 },
}

describe('timeline', () => {
  test('pull-request threads and activity in order of the first comment; files and deleted left out', () => {
    const entries = buildTimeline([
      thread(5, '2026-11-21T12:00:00Z'),
      system(3, '2026-11-21T09:00:00Z', 'RefUpdate'),
      thread(4, '2026-11-21T10:00:00Z', { threadContext: fileContext }),
      thread(6, '2026-11-21T08:00:00Z', { isDeleted: true }),
      thread(7, '2026-11-21T08:30:00Z', {
        comments: [comment(1, '2026-11-21T08:30:00Z', { isDeleted: true })],
      }),
      // Thread date later than its first comment: the comment decides.
      thread(2, '2026-11-22T00:00:00Z', { comments: [comment(1, '2026-11-21T07:00:00Z')] }),
      thread(1, '2026-11-21T12:00:00Z'),
    ])
    expect(entries.map((entry) => [entry.kind, entry.thread.id])).toEqual([
      ['thread', 2],
      ['activity', 3],
      ['thread', 1],
      ['thread', 5],
    ])
  })

  test('activity classification by CodeReviewThreadType', () => {
    const at = '2026-11-21T09:00:00Z'
    expect(
      [
        'VoteUpdate',
        'RefUpdate',
        'ReviewersUpdate',
        'StatusUpdate',
        'PolicyStatusUpdate',
        'MergeAttempt',
        'Other',
      ].map((type) => activityKind(system(1, at, type))),
    ).toEqual(['vote', 'push', 'reviewers', 'status', 'policy', 'merge', 'other'])
    expect(activityKind(system(1, at))).toBe('other')
    const [entry] = buildTimeline([system(9, at, 'VoteUpdate')])
    expect(entry?.kind === 'activity' && entry.activity).toBe('vote')
  })

  test('file comment summary: line and file threads, active = not resolved', () => {
    expect(
      summarizeFileComments([
        thread(1, '2026-11-21T09:00:00Z', { threadContext: fileContext }),
        thread(2, '2026-11-21T09:00:00Z', { threadContext: fileContext, status: 'fixed' }),
        thread(3, '2026-11-21T09:00:00Z', {
          threadContext: { ...fileContext, rightFileStart: null, rightFileEnd: null },
        }),
        thread(4, '2026-11-21T09:00:00Z'),
        system(5, '2026-11-21T09:00:00Z', 'VoteUpdate'),
        thread(6, '2026-11-21T09:00:00Z', { threadContext: fileContext, isDeleted: true }),
      ]),
    ).toEqual({ total: 3, active: 2 })
  })
})

describe('activity text and reviewers', () => {
  test('mentions by name, whitespace collapsed, actor added when missing', async () => {
    const { activityText } = await import('./timeline.ts')
    const id = '00000000-0000-4000-8000-0000000000b1'
    const base = system(1, '2026-11-21T09:00:00Z', 'ReviewersUpdate')
    const withMention: CommentThread = {
      ...base,
      identities: [{ id, displayName: 'Lin Example' }],
      comments: [
        comment(1, '2026-11-21T09:00:00Z', {
          commentType: 'system',
          content: `Ada Example added\n @<${id.toUpperCase()}> as a reviewer`,
        }),
      ],
    }
    expect(activityText(withMention)).toBe('Ada Example added @Lin Example as a reviewer')
    const withoutActor: CommentThread = {
      ...base,
      comments: [
        comment(1, '2026-11-21T09:00:00Z', { commentType: 'system', content: 'voted 10' }),
      ],
    }
    expect(activityText(withoutActor)).toBe('Ada Example: voted 10')
  })

  test('reviewers: required first, vote states with declined, group names shortened', async () => {
    const { groupReviewers, reviewerName, reviewerState } = await import('./reviewers.ts')
    const reviewer = (displayName: string, vote: number, extra: Record<string, unknown> = {}) => ({
      id: displayName,
      displayName,
      vote,
      isRequired: false,
      hasDeclined: false,
      ...extra,
    })
    const list = [
      reviewer('Zed', 0, { isRequired: true }),
      reviewer('Amy', 10),
      reviewer('[Big Project]\\Core Team', -5, { isRequired: true, isContainer: true }),
      reviewer('Bob', 0, { hasDeclined: true }),
      reviewer('Cat', 5),
      reviewer('Dan', -10),
    ]
    const groups = groupReviewers(list)
    expect(groups.required.map(reviewerName)).toEqual(['Core Team', 'Zed'])
    expect(groups.optional.map((entry) => [entry.displayName, reviewerState(entry)])).toEqual([
      ['Dan', 'rejected'],
      ['Amy', 'approved'],
      ['Cat', 'approved-with-suggestions'],
      ['Bob', 'declined'],
    ])
    expect(reviewerState(reviewer('Eve', 10, { hasDeclined: true }))).toBe('approved')
  })
})

describe('activity text: real system sentences', () => {
  const at = '2026-11-21T09:00:00Z'
  const record = (
    content: string,
    threadType: string,
    extra: Partial<CommentThread> = {},
    authorName = 'Ada Example',
  ): CommentThread => ({
    ...system(1, at, threadType),
    comments: [
      comment(1, at, {
        commentType: 'system',
        content,
        author: { id: 'a1', displayName: authorName },
      }),
    ],
    ...extra,
  })

  test.each([
    // [content, thread type, vote property, author, expected]
    ['Ada Example voted 10', 'VoteUpdate', undefined, 'Ada Example', 'Ada Example approved'],
    [
      'Ada Example voted 5',
      'VoteUpdate',
      undefined,
      'Ada Example',
      'Ada Example approved with suggestions',
    ],
    ['Ada Example voted 0', 'VoteUpdate', undefined, 'Ada Example', 'Ada Example reset their vote'],
    [
      'Ada Example voted -5',
      'VoteUpdate',
      undefined,
      'Ada Example',
      'Ada Example is waiting for the author',
    ],
    ['Ada Example voted -10.', 'VoteUpdate', undefined, 'Ada Example', 'Ada Example rejected'],
    // The property wins over the number in the sentence.
    ['Ada Example voted 10', 'VoteUpdate', -10, 'Ada Example', 'Ada Example rejected'],
    // No name in the sentence: the voter is the author.
    ['voted 10', 'VoteUpdate', undefined, 'Ada Example', 'Ada Example approved'],
    // An unknown number or wording passes through.
    ['Ada Example voted 7', 'VoteUpdate', undefined, 'Ada Example', 'Ada Example voted 7'],
    [
      'Ada Example changed the vote',
      'VoteUpdate',
      10,
      'Ada Example',
      'Ada Example changed the vote',
    ],
    // "voted" in another record type is left alone.
    ['Ada Example voted 10', 'StatusUpdate', undefined, 'Ada Example', 'Ada Example voted 10'],
    // The identity provider prefix goes; a provider-named author is not added back.
    [
      'Microsoft.VisualStudio.Services.TFS: Ada Example joined as a reviewer',
      'ReviewersUpdate',
      undefined,
      'Microsoft.VisualStudio.Services.TFS',
      'Ada Example joined as a reviewer',
    ],
    [
      'Microsoft.VisualStudio.Services.TFS: Ada Example voted 10',
      'VoteUpdate',
      undefined,
      'Ada Example',
      'Ada Example approved',
    ],
    // An ordinary colon is not a provider prefix.
    [
      'Note: the build failed',
      'PolicyStatusUpdate',
      undefined,
      'Fixture Build',
      'Fixture Build: Note: the build failed',
    ],
    [
      'Lin Example pushed 2 commits',
      'RefUpdate',
      undefined,
      'Lin Example',
      'Lin Example pushed 2 commits',
    ],
  ] as const)('%s (%s)', async (content, type, vote, author, expected) => {
    const { activityText } = await import('./timeline.ts')
    const thread = record(content, type, vote === undefined ? {} : { voteResult: vote }, author)
    expect(activityText(thread)).toBe(expected)
  })
})

describe('in other languages', () => {
  afterEach(() => setLocale('en'))
  const check = (name: string, state: Check['state'], blocking: boolean): Check => ({
    id: name,
    name,
    state,
    blocking,
    source: 'policy',
  })

  test('the checks summary agrees with its counts', () => {
    setLocale('pt-BR')
    expect(summarizeChecks([check('a', 'running', true)]).text).toBe(
      '1 de 1 verificação obrigatória não passou',
    )
    expect(summarizeChecks([check('a', 'failed', true), check('b', 'failed', true)]).text).toBe(
      '2 de 2 verificações obrigatórias não passaram',
    )
    setLocale('es')
    expect(summarizeChecks([check('a', 'failed', true), check('b', 'passed', true)]).text).toBe(
      '1 de 2 comprobaciones obligatorias sin pasar',
    )
  })

  test('fallback names and an expired evaluation', () => {
    setLocale('es')
    expect(policyName(evaluation('approved', { type: '' }))).toBe('Directiva')
    const [expired] = checksFromEvaluations(
      [evaluation('queued', { context: { isExpired: true } })],
      LINKS,
    )
    expect(expired?.detail).toBe('Vencida')
  })

  test('votes follow the voter in the page language', () => {
    const vote = (content: string): CommentThread => ({
      ...system(1, '2026-11-21T09:00:00Z', 'VoteUpdate'),
      comments: [comment(1, '2026-11-21T09:00:00Z', { commentType: 'system', content })],
    })
    setLocale('pt-BR')
    expect(activityText(vote('Ada Example voted 5'))).toBe('Ada Example aprovou com sugestões')
    setLocale('es')
    expect(activityText(vote('Ada Example voted -10'))).toBe('Ada Example rechazó')
  })
})
