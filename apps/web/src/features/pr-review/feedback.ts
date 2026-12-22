// The text "Copy feedback" puts on the clipboard (pure): the chosen open threads as quoted
// data for the author's coding assistant, after a fixed request. It names the pull request,
// never people, local addresses or credentials, and says where the positions come from.
import type { CommentThread, ThreadComment } from '@azdiffs/azure-devops'
import { type Messages, messages } from '../../i18n/index.ts'
import {
  anchorThread,
  compareThreads,
  isResolved,
  type ThreadAnchor,
  visibleComments,
} from '../pr-files/thread-anchors.ts'

type Words = Messages['feedback']

/** Published comments by people: a reply still being sent has a negative id. */
export function publishedComments(thread: CommentThread): ThreadComment[] {
  return visibleComments(thread).filter(
    (comment) => comment.id > 0 && comment.commentType !== 'system',
  )
}

/** The open, published threads, oldest first: activity, deleted and resolved ones stay out. */
export function openThreads(threads: readonly CommentThread[]): CommentThread[] {
  return threads
    .filter((thread) => {
      const { kind } = anchorThread(thread)
      return (
        thread.id > 0 &&
        kind !== 'deleted' &&
        kind !== 'system' &&
        !isResolved(thread.status) &&
        publishedComments(thread).length > 0
      )
    })
    .sort(compareThreads)
}

/** Where Azure DevOps says the thread is: `src/a.ts, lines 30–32 (old version)`. */
export function reportedPosition(anchor: ThreadAnchor, words: Words['position']): string {
  if (anchor.kind === 'file') return words.file(oneLine(anchor.path))
  if (anchor.kind !== 'line') return words.pullRequest
  const { path, side, startLineNumber, lineNumber } = anchor
  return words.lines(oneLine(path), startLineNumber, lineNumber, side === 'deletions')
}

/** What the first comment starts with, for choosing a thread. */
export function firstLine(thread: CommentThread): string {
  const lines = (publishedComments(thread)[0]?.content ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return plainText(lines.find((line) => !line.startsWith('```')) ?? lines[0] ?? '')
}

export interface FeedbackSource {
  /** `project/repository`. */
  repository: string
  pullRequestId: number
  sourceBranch: string
  /** The latest update and its commit; null while they are not known. */
  update: { id: number; commit: string | null } | null
}

export function feedbackPrompt(
  source: FeedbackSource,
  threads: readonly CommentThread[],
  words: Words = messages().feedback,
): string {
  const { update } = source
  return [
    words.prompt.request,
    '',
    words.prompt.repository(oneLine(source.repository)),
    words.prompt.pullRequest(source.pullRequestId),
    words.prompt.branch(oneLine(source.sourceBranch)),
    ...(update === null ? [] : [words.prompt.update(update.id, update.commit)]),
    '',
    words.prompt.untrusted,
    ...threads.flatMap((thread) => ['', ...threadBlock(thread, words)]),
    '',
  ].join('\n')
}

function threadBlock(thread: CommentThread, words: Words): string[] {
  const position = reportedPosition(anchorThread(thread), words.position)
  return [
    `<feedback thread="${thread.id}">`,
    words.prompt.position(quoted(position)),
    ...publishedComments(thread).flatMap((comment) => [
      '<comment>',
      quoted(comment.content.replace(/\r\n?/g, '\n')),
      '</comment>',
    ]),
    '</feedback>',
  ]
}

/** Opening or closing tags of the blocks in any spelling, so a comment cannot end its own. */
const BLOCK_TAG = /<(?=\s*\/?\s*(?:feedback|comment)\b)/gi

/** `@<GUID>` names a person by account id. */
const MENTION = /@<[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}>/gi

function quoted(text: string): string {
  return plainText(text).replace(MENTION, '@…').replace(BLOCK_TAG, '&lt;')
}

/**
 * Characters that show nothing or reorder what is shown: the preview must be what is
 * copied, so text that a person cannot see there does not go along.
 */
const INVISIBLE = /(?![\n\t])\p{Cc}|[\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e007f}]/gu

function plainText(text: string): string {
  return text.replace(INVISIBLE, '')
}

function oneLine(text: string): string {
  return plainText(text.replace(/\s+/g, ' ')).trim()
}
