import { afterEach, describe, expect, test } from 'bun:test'
import { AzureDevOpsError, type CommentThread, type PullRequest } from '@azdiffs/azure-devops'
import { setLocale } from '../../i18n/locale.ts'
import { SessionError } from '../session/session-error.ts'
import { describeAnchor, newThreadKey, parseNewThreadKey } from './anchors.ts'
import { createDraftStore, draftStorageKey } from './drafts.ts'
import { withMentionNames } from './mentions.ts'
import {
  addThread,
  appendComment,
  optimisticComment,
  optimisticThread,
  patchComment,
  removeComment,
  removeThread,
  replaceComment,
  replaceThread,
} from './thread-cache.ts'
import { voteOption, withVote } from './votes.ts'
import { describeWriteError } from './write-errors.ts'

// Hand-written fixtures only: no real organization, person, or code.

afterEach(() => setLocale('en'))

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  }
}

const SCOPE = { organization: 'Contoso', repositoryId: 'REPO-ID', pullRequestId: 7 }

describe('draft store', () => {
  test('keyed per anchor, and survives a reload (a new store on the same storage)', () => {
    const storage = memoryStorage()
    const drafts = createDraftStore(storage, SCOPE)
    drafts.write('new|line|0|additions|30|30|src/a.ts', 'First thought')
    drafts.write('reply|101', 'A reply')
    expect(drafts.read('reply|101')).toBe('A reply')
    expect(drafts.read('reply|102')).toBe('')

    const afterReload = createDraftStore(storage, SCOPE)
    expect(afterReload.read('new|line|0|additions|30|30|src/a.ts')).toBe('First thought')
    expect(afterReload.keys()).toEqual(['new|line|0|additions|30|30|src/a.ts', 'reply|101'])
    expect([...storage.map.keys()]).toEqual([draftStorageKey(SCOPE)])
    expect(draftStorageKey(SCOPE)).toBe('azdiffs:drafts:contoso:repo-id:7')
  })

  test('cleared on submit; empty text is no draft; isolated per pull request', () => {
    const storage = memoryStorage()
    const drafts = createDraftStore(storage, SCOPE)
    drafts.write('reply|1', 'text')
    drafts.clear('reply|1')
    expect(createDraftStore(storage, SCOPE).read('reply|1')).toBe('')
    expect(storage.map.size).toBe(0)
    drafts.write('reply|2', '   ')
    expect(drafts.keys()).toEqual([])
    drafts.write('reply|3', 'here')
    expect(createDraftStore(storage, { ...SCOPE, pullRequestId: 8 }).read('reply|3')).toBe('')
  })

  test('unreadable or failing storage never throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    const drafts = createDraftStore(broken, SCOPE)
    drafts.write('reply|1', 'kept in memory')
    expect(drafts.read('reply|1')).toBe('kept in memory')
    const corrupt = memoryStorage()
    corrupt.setItem(draftStorageKey(SCOPE), '{not json')
    expect(createDraftStore(corrupt, SCOPE).keys()).toEqual([])
    expect(createDraftStore(null, SCOPE).read('x')).toBe('')
  })
})

describe('composer anchors', () => {
  test('line keys carry the comparison; file keys do not', () => {
    const line = {
      kind: 'line' as const,
      path: 'src/a|b.ts',
      side: 'deletions' as const,
      startLine: 3,
      endLine: 5,
    }
    const key = newThreadKey(line, 1)
    expect(parseNewThreadKey(key, 1)).toEqual(line)
    expect(parseNewThreadKey(key, 0)).toBeNull()
    const file = { kind: 'file' as const, path: 'src/a.ts' }
    expect(parseNewThreadKey(newThreadKey(file, 2), 0)).toEqual(file)
    expect(parseNewThreadKey('reply|4', 0)).toBeNull()
    expect(describeAnchor(line)).toBe('Comment on lines 3–5 (old version)')
    expect(describeAnchor({ ...line, side: 'additions', startLine: 5 })).toBe('Comment on line 5')
    expect(describeAnchor(file)).toBe('Comment on this file')
  })

  test('the composer names its anchor in the page language', () => {
    setLocale('pt-BR')
    const line = {
      kind: 'line' as const,
      path: 'a.ts',
      side: 'deletions' as const,
      startLine: 3,
      endLine: 5,
    }
    expect(describeAnchor(line)).toBe('Comentar nas linhas 3–5 (versão antiga)')
    expect(describeAnchor({ ...line, side: 'additions', startLine: 5 })).toBe('Comentar na linha 5')
    setLocale('es')
    expect(describeAnchor({ kind: 'file', path: 'a.ts' })).toBe('Comentar en este archivo')
  })
})

describe('mentions', () => {
  test('known GUIDs become names (escaped); unknown ones stay', () => {
    const id = '0000000a-0000-4000-8000-000000000001'
    expect(
      withMentionNames(`Ask @<${id.toUpperCase()}> and @<0000000b-0000-4000-8000-000000000002>`, [
        { id, displayName: 'Ada *Example*' },
      ]),
    ).toBe('Ask **@Ada \\*Example\\*** and @<0000000b-0000-4000-8000-000000000002>')
    expect(withMentionNames('no mentions', [])).toBe('no mentions')
  })
})

const ME = { id: 'me', displayName: 'Me' }

function thread(id: number): CommentThread {
  return optimisticThread(id, ME, `thread ${id}`, null, '2026-11-21T10:00:00.000Z')
}

describe('thread cache edits', () => {
  test('an optimistic thread is replaced by the server thread, or removed on failure', () => {
    const start = [thread(1)]
    const withTemp = addThread(start, thread(-1))
    expect(withTemp.map((entry) => entry.id)).toEqual([1, -1])
    expect(replaceThread(withTemp, -1, thread(9)).map((entry) => entry.id)).toEqual([1, 9])
    // A refetch dropped the optimistic one: the server thread is still added, once.
    expect(replaceThread(start, -1, thread(9)).map((entry) => entry.id)).toEqual([1, 9])
    expect(replaceThread([thread(9)], -1, thread(9)).map((entry) => entry.id)).toEqual([9])
    expect(removeThread(withTemp, -1).map((entry) => entry.id)).toEqual([1])
  })

  test('replies, edits and deletes change only their thread', () => {
    const list = [thread(1), thread(2)]
    const replied = appendComment(list, 1, optimisticComment(-5, ME, 'reply', 1))
    expect(replied[0]?.comments.map((comment) => comment.id)).toEqual([1, -5])
    expect(replied[1]).toBe(list[1] as CommentThread)
    const reconciled = replaceComment(replied, 1, -5, optimisticComment(2, ME, 'reply', 1))
    expect(reconciled[0]?.comments.map((comment) => comment.id)).toEqual([1, 2])
    expect(removeComment(replied, 1, -5)[0]?.comments.map((comment) => comment.id)).toEqual([1])
    const deleted = patchComment(list, 2, 2, { isDeleted: true })
    expect(deleted[1]?.comments[0]?.isDeleted).toBe(true)
    expect(deleted[1]?.lastUpdatedDate).not.toBe(list[1]?.lastUpdatedDate)
  })
})

describe('write errors', () => {
  const context = { repository: 'payments-api', method: 'azure-cli' as const }
  test('forbidden names the repository; with a PAT it adds the scope hint', () => {
    const forbidden = new AzureDevOpsError('forbidden', 'TF401027', 403)
    expect(describeWriteError(forbidden, context)).toEqual({
      kind: 'message',
      message: 'Your account does not have permission to do this in payments-api.',
    })
    expect(describeWriteError(forbidden, { ...context, method: 'pat' })).toEqual({
      kind: 'message',
      message: `Your account does not have permission to do this in payments-api. Your token may be missing Code: Read & write.`,
    })
  })

  test('sign-in problems show the sign-in state; throttling says so', () => {
    expect(describeWriteError(new AzureDevOpsError('unauthorized', 'x', 401), context).kind).toBe(
      'sign-in',
    )
    expect(describeWriteError(new SessionError('az-not-logged-in'), context).kind).toBe('sign-in')
    const throttled = describeWriteError(new AzureDevOpsError('rate-limited', 'x', 429), context)
    expect(throttled.kind === 'message' && throttled.message).toContain('throttling')
  })
})

describe('votes', () => {
  const pullRequest = {
    reviewers: [{ id: 'R1', displayName: 'Rev', vote: 0, isRequired: true, hasDeclined: false }],
  } as unknown as PullRequest

  test('updates the user as a reviewer, or adds them', () => {
    expect(withVote(pullRequest, { id: 'r1', displayName: 'Rev' }, 10).reviewers).toEqual([
      { id: 'R1', displayName: 'Rev', vote: 10, isRequired: true, hasDeclined: false },
    ])
    expect(withVote(pullRequest, ME, -5).reviewers[1]).toEqual({
      id: 'me',
      displayName: 'Me',
      vote: -5,
      isRequired: false,
      hasDeclined: false,
    })
    expect(voteOption(-10)?.state).toBe('Rejected')
    expect(voteOption(3)).toBeUndefined()
  })
})
