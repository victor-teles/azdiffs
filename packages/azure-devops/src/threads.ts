import * as v from 'valibot'
import type { AzureDevOpsClient } from './client.ts'
import { AzureDevOpsError } from './errors.ts'
import type { PullRequestScope } from './iterations.ts'
import { isoDate, listOf, parseResponse } from './parse.ts'
import type { IdentityRef } from './pull-requests.ts'

export const THREAD_STATUSES = [
  'active',
  'pending',
  'fixed',
  'wontFix',
  'closed',
  'byDesign',
  'unknown',
] as const
export type ThreadStatus = (typeof THREAD_STATUSES)[number]

export const COMMENT_TYPES = ['text', 'codeChange', 'system', 'unknown'] as const
export type CommentType = (typeof COMMENT_TYPES)[number]

/** A position in a file: `line` is 1-based, `offset` is the 1-based character column. */
export interface ThreadPosition {
  line: number
  offset: number
}

/** Where a file thread points. Right = the new version, left = the old version. */
export interface ThreadFileContext {
  /** The file path with a leading `/`. */
  filePath: string
  leftFileStart: ThreadPosition | null
  leftFileEnd: ThreadPosition | null
  rightFileStart: ThreadPosition | null
  rightFileEnd: ThreadPosition | null
}

export interface ThreadIterationContext {
  firstComparingIteration: number
  secondComparingIteration: number
}

export interface PullRequestThreadContext {
  changeTrackingId: number | null
  iterationContext: ThreadIterationContext | null
}

export interface ThreadComment {
  id: number
  /** 0 for the thread's first comment. */
  parentCommentId: number
  author: IdentityRef
  /** Markdown. */
  content: string
  commentType: CommentType
  publishedDate: string | null
  lastUpdatedDate: string | null
  isDeleted: boolean
  likes: number
}

export interface CommentThread {
  id: number
  /** Absent on system threads (activity records). */
  status: ThreadStatus | null
  isDeleted: boolean
  publishedDate: string | null
  lastUpdatedDate: string | null
  comments: ThreadComment[]
  /** Null: a pull-request-level discussion thread. */
  threadContext: ThreadFileContext | null
  pullRequestThreadContext: PullRequestThreadContext | null
  /** People the thread mentions (`@<GUID>` in comment content), from its `identities` map. */
  identities: IdentityRef[]
  /**
   * The `CodeReviewThreadType` property of system threads (activity records), for example
   * `VoteUpdate`, `RefUpdate`, `ReviewersUpdate`, `StatusUpdate`, `PolicyStatusUpdate`.
   */
  threadType?: string
  /** The `CodeReviewVoteResult` property of a `VoteUpdate` record (10, 5, 0, -5, -10). */
  voteResult?: number
}

const PositionSchema = v.optional(
  v.nullable(v.object({ line: v.number(), offset: v.optional(v.number(), 1) })),
)

const IdentitySchema = v.object({
  id: v.optional(v.string(), ''),
  displayName: v.optional(v.string(), 'Unknown'),
  uniqueName: v.optional(v.string()),
})

const CommentSchema = v.object({
  id: v.number(),
  parentCommentId: v.optional(v.number(), 0),
  author: v.optional(IdentitySchema, { id: '', displayName: 'Unknown' }),
  content: v.optional(v.nullable(v.string())),
  commentType: v.optional(v.fallback(v.picklist(COMMENT_TYPES), 'unknown'), 'text'),
  publishedDate: v.optional(v.nullable(v.string())),
  lastUpdatedDate: v.optional(v.nullable(v.string())),
  isDeleted: v.optional(v.boolean(), false),
  usersLiked: v.optional(v.array(v.unknown()), []),
})

const ThreadSchema = v.object({
  id: v.number(),
  status: v.optional(v.nullable(v.fallback(v.picklist(THREAD_STATUSES), 'unknown'))),
  isDeleted: v.optional(v.boolean(), false),
  publishedDate: v.optional(v.nullable(v.string())),
  lastUpdatedDate: v.optional(v.nullable(v.string())),
  comments: v.optional(v.array(v.unknown()), []),
  identities: v.optional(v.nullable(v.record(v.string(), v.unknown()))),
  properties: v.optional(v.nullable(v.record(v.string(), v.unknown()))),
  threadContext: v.optional(
    v.nullable(
      v.object({
        filePath: v.optional(v.nullable(v.string())),
        leftFileStart: PositionSchema,
        leftFileEnd: PositionSchema,
        rightFileStart: PositionSchema,
        rightFileEnd: PositionSchema,
      }),
    ),
  ),
  pullRequestThreadContext: v.optional(
    v.nullable(
      v.object({
        changeTrackingId: v.optional(v.nullable(v.number())),
        iterationContext: v.optional(
          v.nullable(
            v.object({
              firstComparingIteration: v.number(),
              secondComparingIteration: v.number(),
            }),
          ),
        ),
      }),
    ),
  ),
})

export interface ListThreadsParams extends PullRequestScope {
  /** `$iteration`: positions are tracked to this iteration (right side). */
  iteration?: number
  /** `$baseIteration`: positions are tracked with this iteration as the left side. */
  baseIteration?: number
}

/**
 * Every comment thread of a pull request, including system threads; callers filter.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/list
 */
export async function listThreads(
  client: AzureDevOpsClient,
  { iteration, baseIteration, ...scope }: ListThreadsParams,
): Promise<CommentThread[]> {
  const response = await client.json({
    path: [
      scope.project,
      '_apis',
      'git',
      'repositories',
      scope.repositoryId,
      'pullRequests',
      scope.pullRequestId,
      'threads',
    ],
    query: { $iteration: iteration, $baseIteration: baseIteration },
    ...(scope.signal === undefined ? {} : { signal: scope.signal }),
  })
  const items = parseResponse(listOf(v.unknown()), response.data, 'thread list')
  const threads: CommentThread[] = []
  for (const item of items) {
    // One thread Azure DevOps shapes differently must not hide the others.
    const parsed = v.safeParse(ThreadSchema, item)
    if (parsed.success) threads.push(toThread(parsed.output))
  }
  if (items.length > 0 && threads.length === 0) {
    throw new AzureDevOpsError('unexpected', 'Azure DevOps returned an unexpected thread list')
  }
  return threads
}

function position(value: v.InferOutput<typeof PositionSchema>): ThreadPosition | null {
  return value === undefined || value === null ? null : { line: value.line, offset: value.offset }
}

function toIdentity(identity: v.InferOutput<typeof IdentitySchema>): IdentityRef {
  return {
    id: identity.id,
    displayName: identity.displayName,
    ...(identity.uniqueName === undefined ? {} : { uniqueName: identity.uniqueName }),
  }
}

function toComment(comment: v.InferOutput<typeof CommentSchema>): ThreadComment {
  return {
    id: comment.id,
    parentCommentId: comment.parentCommentId,
    author: toIdentity(comment.author),
    content: comment.content ?? '',
    commentType: comment.commentType,
    publishedDate: isoDate(comment.publishedDate),
    lastUpdatedDate: isoDate(comment.lastUpdatedDate),
    isDeleted: comment.isDeleted,
    likes: comment.usersLiked.length,
  }
}

function toThread(raw: v.InferOutput<typeof ThreadSchema>): CommentThread {
  const comments: ThreadComment[] = []
  for (const item of raw.comments) {
    const parsed = v.safeParse(CommentSchema, item)
    if (parsed.success) comments.push(toComment(parsed.output))
  }
  const identities: IdentityRef[] = []
  for (const item of Object.values(raw.identities ?? {})) {
    const parsed = v.safeParse(IdentitySchema, item)
    if (parsed.success && parsed.output.id.length > 0) identities.push(toIdentity(parsed.output))
  }
  const context = raw.threadContext
  const filePath = context?.filePath
  const prContext = raw.pullRequestThreadContext
  const threadType = propertyText(raw.properties, 'CodeReviewThreadType')
  const voteText = propertyText(raw.properties, 'CodeReviewVoteResult')
  const voteResult = voteText === null || !/^-?\d+$/.test(voteText.trim()) ? null : Number(voteText)
  return {
    id: raw.id,
    status: raw.status ?? null,
    isDeleted: raw.isDeleted,
    publishedDate: isoDate(raw.publishedDate),
    lastUpdatedDate: isoDate(raw.lastUpdatedDate),
    comments,
    threadContext:
      context === undefined || context === null || filePath === undefined || filePath === null
        ? null
        : {
            filePath,
            leftFileStart: position(context.leftFileStart),
            leftFileEnd: position(context.leftFileEnd),
            rightFileStart: position(context.rightFileStart),
            rightFileEnd: position(context.rightFileEnd),
          },
    pullRequestThreadContext:
      prContext === undefined || prContext === null
        ? null
        : {
            changeTrackingId: prContext.changeTrackingId ?? null,
            iterationContext: prContext.iterationContext ?? null,
          },
    identities,
    ...(threadType === null ? {} : { threadType }),
    ...(voteResult === null ? {} : { voteResult }),
  }
}

/** A thread property's value: properties arrive as `{ "$type": "System.String", "$value": … }`. */
function propertyText(
  properties: Record<string, unknown> | null | undefined,
  name: string,
): string | null {
  const entry = properties?.[name]
  const value =
    typeof entry === 'object' && entry !== null && '$value' in entry ? entry.$value : entry
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' && value.length > 0 ? value : null
}

// --- writes -------------------------------------------------------------------
// Request samples in the REST reference send enums as integers; responses return
// strings. https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads

/** `CommentThreadStatus` on the wire (the order of the enum's definition). */
export const THREAD_STATUS_CODES: Readonly<Record<ThreadStatus, number>> = {
  unknown: 0,
  active: 1,
  fixed: 2,
  wontFix: 3,
  closed: 4,
  byDesign: 5,
  pending: 6,
}

/** `CommentType.text` on the wire: a regular user comment. */
export const COMMENT_TYPE_TEXT = 1

/** Azure DevOps keeps at most this many comments in one thread. */
export const MAX_THREAD_COMMENTS = 500

/** Which version of a file a line thread points into: right = new, left = old. */
export type FileSide = 'left' | 'right'

export interface LineSpan {
  side: FileSide
  /** 1-based, `startLine <= endLine`. */
  startLine: number
  endLine: number
  /** Characters on `endLine`, without the line break. */
  endLineLength: number
}

/**
 * The positions of a whole-line span, in the convention the Azure DevOps web UI uses.
 * A single line is stored as start `{ L, 1 }`, end `{ L, 1 }` (observed live on a thread
 * the web UI created). A range ends after the last character of its last line,
 * `{ E, length + 1 }`; to be confirmed by the live write check.
 */
export function lineSpanPositions(span: LineSpan): { start: ThreadPosition; end: ThreadPosition } {
  const start = { line: span.startLine, offset: 1 }
  if (span.startLine === span.endLine) return { start, end: { line: span.endLine, offset: 1 } }
  return { start, end: { line: span.endLine, offset: span.endLineLength + 1 } }
}

/** A file thread's context: a line span on one side, or (span null) the file as a whole. */
export function fileThreadContext(filePath: string, span: LineSpan | null): ThreadFileContext {
  const context: ThreadFileContext = {
    filePath,
    leftFileStart: null,
    leftFileEnd: null,
    rightFileStart: null,
    rightFileEnd: null,
  }
  if (span === null) return context
  const { start, end } = lineSpanPositions(span)
  if (span.side === 'right') {
    context.rightFileStart = start
    context.rightFileEnd = end
  } else {
    context.leftFileStart = start
    context.leftFileEnd = end
  }
  return context
}

/** What a new file thread is anchored to in a pull request with iterations. */
export interface NewThreadPullRequestContext {
  changeTrackingId: number
  iterationContext: ThreadIterationContext
}

export interface CreateThreadParams extends PullRequestScope {
  /** Markdown. */
  content: string
  /** Defaults to `active`. */
  status?: ThreadStatus
  /** Omitted or null: a pull-request-level thread. */
  threadContext?: ThreadFileContext | null
  pullRequestThreadContext?: NewThreadPullRequestContext | null
}

function threadsPath(scope: PullRequestScope, ...rest: (string | number)[]): (string | number)[] {
  return [
    scope.project,
    '_apis',
    'git',
    'repositories',
    scope.repositoryId,
    'pullRequests',
    scope.pullRequestId,
    'threads',
    ...rest,
  ]
}

function signalOf(scope: PullRequestScope): { signal?: AbortSignal } {
  return scope.signal === undefined ? {} : { signal: scope.signal }
}

/** The thread context as the request sends it: the side not used is null. */
function wireThreadContext(context: ThreadFileContext) {
  return {
    filePath: context.filePath,
    leftFileStart: context.leftFileStart,
    leftFileEnd: context.leftFileEnd,
    rightFileStart: context.rightFileStart,
    rightFileEnd: context.rightFileEnd,
  }
}

/**
 * Starts a thread: a file thread with `threadContext` and `pullRequestThreadContext`, or
 * a pull-request-level thread without them. Sent once; never retried.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/create
 */
export async function createThread(
  client: AzureDevOpsClient,
  {
    content,
    status = 'active',
    threadContext = null,
    pullRequestThreadContext = null,
    ...scope
  }: CreateThreadParams,
): Promise<CommentThread> {
  const response = await client.json({
    method: 'POST',
    path: threadsPath(scope),
    body: {
      comments: [{ parentCommentId: 0, content, commentType: COMMENT_TYPE_TEXT }],
      status: THREAD_STATUS_CODES[status],
      ...(threadContext === null ? {} : { threadContext: wireThreadContext(threadContext) }),
      ...(pullRequestThreadContext === null
        ? {}
        : {
            pullRequestThreadContext: {
              changeTrackingId: pullRequestThreadContext.changeTrackingId,
              iterationContext: pullRequestThreadContext.iterationContext,
            },
          }),
    },
    ...signalOf(scope),
  })
  return toThread(parseResponse(ThreadSchema, response.data, 'thread'))
}

export interface ReplyParams extends PullRequestScope {
  threadId: number
  /** The comment answered; the thread's first comment for a plain reply. */
  parentCommentId: number
  content: string
}

/** https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-thread-comments/create */
export async function replyToThread(
  client: AzureDevOpsClient,
  { threadId, parentCommentId, content, ...scope }: ReplyParams,
): Promise<ThreadComment> {
  const response = await client.json({
    method: 'POST',
    path: threadsPath(scope, threadId, 'comments'),
    body: { content, parentCommentId, commentType: COMMENT_TYPE_TEXT },
    ...signalOf(scope),
  })
  return toComment(parseResponse(CommentSchema, response.data, 'comment'))
}

export interface CommentParams extends PullRequestScope {
  threadId: number
  commentId: number
}

/** https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-thread-comments/update */
export async function updateComment(
  client: AzureDevOpsClient,
  { threadId, commentId, content, ...scope }: CommentParams & { content: string },
): Promise<ThreadComment> {
  const response = await client.json({
    method: 'PATCH',
    path: threadsPath(scope, threadId, 'comments', commentId),
    body: { content },
    ...signalOf(scope),
  })
  return toComment(parseResponse(CommentSchema, response.data, 'comment'))
}

/**
 * Soft delete: the comment stays in the thread with `isDeleted: true`. The answer has no
 * body, so it is read as bytes and ignored.
 * https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-thread-comments/delete
 */
export async function deleteComment(
  client: AzureDevOpsClient,
  { threadId, commentId, ...scope }: CommentParams,
): Promise<void> {
  await client.binary({
    method: 'DELETE',
    path: threadsPath(scope, threadId, 'comments', commentId),
    accept: 'application/json',
    ...signalOf(scope),
  })
}

/** https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-request-threads/update */
export async function setThreadStatus(
  client: AzureDevOpsClient,
  { threadId, status, ...scope }: PullRequestScope & { threadId: number; status: ThreadStatus },
): Promise<CommentThread> {
  const response = await client.json({
    method: 'PATCH',
    path: threadsPath(scope, threadId),
    body: { status: THREAD_STATUS_CODES[status] },
    ...signalOf(scope),
  })
  return toThread(parseResponse(ThreadSchema, response.data, 'thread'))
}
