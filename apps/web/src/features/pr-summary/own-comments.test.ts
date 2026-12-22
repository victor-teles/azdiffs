import { describe, expect, test } from 'bun:test'
import type { CommentThread } from '@azdiffs/azure-devops'
import { lineId } from './changed-lines.ts'
import { ownComments } from './own-comments.ts'

const thread = (extra: object = {}, author = 'ME', iteration = 3) =>
  ({
    id: 1,
    isDeleted: false,
    comments: [{ id: 1, author: { id: author }, isDeleted: false, commentType: 'text' }],
    threadContext: {
      filePath: '/src/a.ts',
      rightFileStart: { line: 4, offset: 1 },
      rightFileEnd: { line: 4, offset: 9 },
      leftFileStart: null,
      leftFileEnd: null,
    },
    pullRequestThreadContext: {
      iterationContext: { firstComparingIteration: 3, secondComparingIteration: iteration },
    },
    ...extra,
  }) as unknown as CommentThread

const lines = (...threads: CommentThread[]) => [...ownComments(threads, 'me', 3).keys()]

describe('ownComments', () => {
  test('finds the line of a comment the reviewer started on this update', () => {
    expect(lines(thread())).toEqual([lineId({ path: 'src/a.ts', side: 'additions', line: 4 })])
  })

  test('not another person’s, another update’s, a deleted one or one without a line', () => {
    expect(
      lines(
        thread({}, 'someone-else'),
        thread({}, 'me', 2),
        thread({ isDeleted: true }),
        thread({
          comments: [{ id: 1, author: { id: 'me' }, isDeleted: true, commentType: 'text' }],
        }),
        thread({ threadContext: null }),
        thread({ pullRequestThreadContext: null }),
      ),
    ).toEqual([])
  })
})
