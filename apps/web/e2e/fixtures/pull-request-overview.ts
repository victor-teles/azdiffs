// Hand-written Azure DevOps answers for the Overview and Commits tabs: policy evaluations,
// statuses, commits (two pages, ending in a root commit), commit changes, work items and
// activity threads. No real organization, person, or code.

export const PROJECT_ID = '00000000-0000-4000-8000-0000000000d1'
export const ARTIFACT_ID = `vstfs:///CodeReview/CodeReviewId/${PROJECT_ID}/1234`

const person = (name: string, id: string) => ({
  displayName: name,
  id: `00000000-0000-4000-8000-0000000000${id}`,
  uniqueName: `${name.toLowerCase().replace(/ /g, '.')}@example.test`,
})
const ADA = person('Ada Reviewer', 'a1')
const LIN = person('Lin Author', 'a2')
const BUILD = { displayName: 'Fixture Build Service', id: '00000000-0000-4000-8000-0000000000b9' }

// --- policy evaluations and statuses ---------------------------------------------

const policy = (
  evaluationId: string,
  status: string,
  type: string,
  extra: {
    blocking?: boolean
    enabled?: boolean
    settings?: Record<string, unknown>
    context?: Record<string, unknown>
  } = {},
) => ({
  evaluationId,
  artifactId: ARTIFACT_ID,
  status,
  startedDate: '2026-11-21T10:00:00Z',
  configuration: {
    id: Number(evaluationId.replace(/\D/g, '')) || 1,
    isBlocking: extra.blocking ?? true,
    isEnabled: extra.enabled ?? true,
    isDeleted: false,
    type: { id: `type-${evaluationId}`, displayName: type },
    settings: extra.settings ?? {},
  },
  ...(extra.context === undefined ? {} : { context: extra.context }),
})

/** Every evaluation state; one disabled and one not applicable (both hidden). */
export function evaluations() {
  return [
    policy('e1', 'running', 'Build', {
      settings: { buildDefinitionId: 12, displayName: 'Fixture CI' },
      context: { buildId: 77, isExpired: false },
    }),
    policy('e2', 'rejected', 'Minimum number of reviewers', {
      settings: { minimumApproverCount: 2 },
    }),
    policy('e3', 'approved', 'Comment requirements'),
    policy('e4', 'queued', 'Work item linking', { blocking: false }),
    policy('e5', 'broken', 'Required status', {
      blocking: false,
      settings: { statusName: 'scan', statusGenre: 'fixture' },
    }),
    policy('e6', 'approved', 'Disabled check', { enabled: false }),
    policy('e7', 'notApplicable', 'Path-filtered build'),
  ]
}

export function statuses() {
  return [
    {
      id: 1,
      state: 'pending',
      description: 'Lint is running',
      context: { name: 'lint', genre: 'fixture-ci' },
      iterationId: 1,
      creationDate: '2026-11-21T10:00:00Z',
      updatedDate: '2026-11-21T10:00:00Z',
    },
    {
      id: 2,
      state: 'failed',
      description: 'Two lint problems',
      context: { name: 'lint', genre: 'fixture-ci' },
      targetUrl: 'https://ci.example.test/lint/2',
      iterationId: 2,
      creationDate: '2026-11-21T11:00:00Z',
      updatedDate: '2026-11-21T11:00:00Z',
    },
    {
      id: 3,
      state: 'succeeded',
      description: '',
      context: { name: 'coverage', genre: '' },
      iterationId: 2,
      creationDate: '2026-11-21T11:00:00Z',
    },
    {
      id: 4,
      state: 'notApplicable',
      context: { name: 'docs', genre: 'fixture-ci' },
      creationDate: '2026-11-21T11:00:00Z',
    },
  ]
}

/** The order and states the Checks section shows for the fixtures above. */
export const EXPECTED_CHECKS = [
  ['Minimum number of reviewers', 'failed', 'true'],
  ['fixture-ci/lint', 'failed', 'false'],
  ['Required status', 'failed', 'false'],
  ['Fixture CI', 'running', 'true'],
  ['Work item linking', 'pending', 'false'],
  ['Comment requirements', 'passed', 'true'],
  ['coverage', 'passed', 'false'],
] as const

// --- commits ------------------------------------------------------------------------

export const COMMITS = {
  newest: 'd1'.repeat(20),
  middle: 'd2'.repeat(20),
  root: 'd3'.repeat(20),
} as const

const gitUser = (name: string, date: string) => ({
  name,
  email: `${name.toLowerCase().replace(/ /g, '.')}@example.test`,
  date,
})

const commitRef = (commitId: string, comment: string, date: string) => ({
  commitId,
  comment,
  author: gitUser('Lin Author', date),
  committer: gitUser('Lin Author', date),
})

export const COMMIT_SUBJECTS = {
  newest: 'Add backoff to the retry loop',
  middle: 'Pass request options through',
  root: 'Initial import of the fixture client',
} as const

/** Two pages: the server picks the page size; the client follows the token. */
export const COMMIT_PAGE_TOKEN = 'fixture-page-2'

export function commitPage(token: string | null) {
  if (token === COMMIT_PAGE_TOKEN) {
    return {
      token: null,
      body: {
        count: 1,
        value: [commitRef(COMMITS.root, `${COMMIT_SUBJECTS.root}\n`, '2026-11-19T09:00:00Z')],
      },
    }
  }
  return {
    token: COMMIT_PAGE_TOKEN,
    body: {
      count: 2,
      value: [
        commitRef(
          COMMITS.newest,
          `${COMMIT_SUBJECTS.newest}\n\nLonger explanation.`,
          '2026-11-21T09:30:00Z',
        ),
        commitRef(COMMITS.middle, COMMIT_SUBJECTS.middle, '2026-11-20T09:30:00Z'),
      ],
    },
  }
}

const PARENTS: Readonly<Record<string, string[]>> = {
  [COMMITS.newest]: [COMMITS.middle],
  [COMMITS.middle]: [COMMITS.root],
  [COMMITS.root]: [],
}

export function commit(commitId: string) {
  const parents = PARENTS[commitId]
  if (parents === undefined) return null
  const subject =
    commitId === COMMITS.newest
      ? COMMIT_SUBJECTS.newest
      : commitId === COMMITS.middle
        ? COMMIT_SUBJECTS.middle
        : COMMIT_SUBJECTS.root
  return {
    ...commitRef(commitId, subject, '2026-11-21T09:30:00Z'),
    parents,
    treeId: 'f'.repeat(40),
  }
}

const change = (changeType: string, path: string, objectId: string, originalObjectId?: string) => ({
  changeType,
  item: {
    gitObjectType: 'blob',
    path,
    objectId,
    ...(originalObjectId === undefined ? {} : { originalObjectId }),
    commitId: 'x',
  },
})

/** Blob ids refer to the Files fixture's BLOBS. */
export function commitChanges(commitId: string) {
  if (commitId === COMMITS.newest) {
    return {
      changeCounts: { Add: 1, Edit: 1 },
      changes: [
        change('edit', '/src/client/retry.ts', 'blob-retry-v2', 'blob-retry-v1'),
        change('add', '/src/client/backoff.ts', 'blob-backoff'),
        {
          changeType: 'edit',
          item: { gitObjectType: 'tree', path: '/src/client', isFolder: true },
        },
      ],
    }
  }
  if (commitId === COMMITS.middle) {
    return {
      changeCounts: { Edit: 1 },
      changes: [change('edit', '/src/http-client.ts', 'blob-http-new', 'blob-http-old')],
    }
  }
  if (commitId === COMMITS.root) {
    return {
      changeCounts: { Add: 2 },
      changes: [
        change('add', '/src/client/retry.ts', 'blob-retry-v1'),
        change('add', '/src/http-client.ts', 'blob-http-old'),
      ],
    }
  }
  return null
}

// --- work items ---------------------------------------------------------------------

export const WORK_ITEM_IDS = [4101, 4102] as const

/** Work items that exist but are not linked (Plan 020's picker). */
export const UNLINKED_WORK_ITEMS = {
  4103: { title: 'Log every retry attempt', state: 'New', type: 'Task' },
  4104: { title: "Document O'Brien's retry settings", state: 'Active', type: 'Task' },
  4105: { title: 'Cap the retry delay', state: 'Active', type: 'User Story' },
} as const

/** What "assigned to you" answers, most recently changed first. */
export const ASSIGNED_WORK_ITEM_IDS = [4103, 4101, 4105] as const

export function workItemRefs(ids: readonly number[] = WORK_ITEM_IDS) {
  return {
    count: ids.length,
    value: ids.map((id) => ({
      id: String(id),
      url: `https://dev.azure.com/fixture-org/_apis/wit/workItems/${id}`,
    })),
  }
}

export function workItemsBatch(ids: readonly number[]) {
  const known: Record<number, Record<string, string>> = {
    ...Object.fromEntries(
      Object.entries(UNLINKED_WORK_ITEMS).map(([id, item]) => [
        id,
        {
          'System.Title': item.title,
          'System.State': item.state,
          'System.WorkItemType': item.type,
        },
      ]),
    ),
    4101: {
      'System.Title': 'Retry failed requests with backoff',
      'System.State': 'Active',
      'System.WorkItemType': 'User Story',
    },
    4102: {
      'System.Title': 'Client gives up after one attempt',
      'System.State': 'Resolved',
      'System.WorkItemType': 'Bug',
    },
  }
  return {
    count: ids.length,
    value: ids.map((id) => (known[id] === undefined ? null : { id, rev: 1, fields: known[id] })),
  }
}

// --- discussion: activity records of every type and a human thread ------------------

const comment = (
  by: { displayName: string; id: string },
  content: string,
  publishedDate: string,
  extra: Record<string, unknown> = {},
) => ({
  id: 1,
  parentCommentId: 0,
  author: by,
  content,
  publishedDate,
  lastUpdatedDate: publishedDate,
  commentType: 'system',
  usersLiked: [],
  ...extra,
})

const activity = (
  id: number,
  type: string,
  by: { displayName: string; id: string },
  content: string,
  at: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  publishedDate: at,
  lastUpdatedDate: at,
  comments: [comment(by, content, at)],
  properties: { CodeReviewThreadType: { $type: 'System.String', $value: type } },
  isDeleted: false,
  ...extra,
})

export const OVERVIEW_TEXT = {
  question: 'Could the description mention the retry limits?',
  answer: 'Added a section on limits.',
  reviewersAdded: 'Lin Author added @Ada Reviewer as a reviewer',
  push: 'Lin Author pushed 1 commit',
  published: 'Lin Author published the pull request',
  policy: 'Fixture CI build failed',
} as const

/** Threads added to the Files fixture's: the Overview's timeline. Ids stay below 200. */
export function overviewThreads() {
  return [
    // Real records name the identity provider first; the timeline drops it.
    activity(
      111,
      'ReviewersUpdate',
      {
        displayName: 'Microsoft.VisualStudio.Services.TFS',
        id: '00000000-0000-4000-8000-0000000000b8',
      },
      `Microsoft.VisualStudio.Services.TFS: Lin Author added @<${ADA.id}> as a reviewer`,
      '2026-11-20T10:05:00Z',
      { identities: { 1: ADA } },
    ),
    {
      id: 114,
      status: 'active',
      publishedDate: '2026-11-20T11:00:00Z',
      lastUpdatedDate: '2026-11-20T11:30:00Z',
      comments: [
        comment(ADA, OVERVIEW_TEXT.question, '2026-11-20T11:00:00Z', { commentType: 'text' }),
        comment(LIN, OVERVIEW_TEXT.answer, '2026-11-20T11:30:00Z', {
          id: 2,
          parentCommentId: 1,
          commentType: 'text',
        }),
      ],
      isDeleted: false,
    },
    activity(110, 'RefUpdate', LIN, OVERVIEW_TEXT.push, '2026-11-21T10:00:00Z'),
    activity(112, 'StatusUpdate', LIN, OVERVIEW_TEXT.published, '2026-11-21T13:00:00Z'),
    activity(113, 'PolicyStatusUpdate', BUILD, OVERVIEW_TEXT.policy, '2026-11-21T13:05:00Z'),
  ]
}

/** The timeline in order: [kind, thread id] (the Files fixture adds 106 and 107 at 12:00). */
export const EXPECTED_TIMELINE = [
  ['activity', 111],
  ['thread', 114],
  ['activity', 110],
  ['activity', 106],
  ['thread', 107],
  ['activity', 112],
  ['activity', 113],
] as const
