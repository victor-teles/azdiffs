// A ```suggestion block inside a posted comment: the "Suggested change" box, and for the
// pull request's author the Apply action (or why it is not available).
import type { CommentThread, ThreadComment } from '@azdiffs/azure-devops'
import { useMemo, useRef, useState } from 'react'
import type { CodeBlockInfo } from '../../../components/markdown.tsx'
import { SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { ExternalIcon } from '../../../components/ui/icons.tsx'
import { anchorThread, isResolved } from '../../pr-files/thread-anchors.ts'
import { SessionProblem } from '../../session/sign-in-state.tsx'
import {
  type SuggestionEnvironment,
  useApplyState,
  useSuggestions,
} from '../suggestion-context.tsx'
import { extractSuggestions, suggestionCommitMessage, suggestionLines } from '../suggestions.ts'
import { isTemporary } from '../thread-cache.ts'
import { ApplySuggestionDialog } from './apply-suggestion-dialog.tsx'
import { SuggestedChange } from './suggested-change.tsx'

/** "Line 30" or "Lines 30–32". */
export function linesLabel(startLine: number, endLine: number): string {
  return startLine === endLine ? `Line ${endLine}` : `Lines ${startLine}–${endLine}`
}

export function CommentSuggestion({
  thread,
  comment,
  block,
}: {
  thread: CommentThread
  comment: ThreadComment
  block: CodeBlockInfo
}) {
  const environment = useSuggestions()
  const blocks = useMemo(() => extractSuggestions(comment.content), [comment.content])
  const suggestion = blocks[block.index]?.lines ?? suggestionLines(block.text)
  const anchor = anchorThread(thread)
  const right = anchor.kind === 'line' && anchor.side === 'additions' ? anchor : null
  const original =
    environment === null || right === null
      ? null
      : environment.newSideLines(right.path, right.startLineNumber, right.lineNumber)
  const where = right === null ? null : linesLabel(right.startLineNumber, right.lineNumber)
  const showApply =
    environment?.viewerIsAuthor === true &&
    right !== null &&
    block.index === 0 &&
    !isTemporary(thread.id) &&
    !isTemporary(comment.id)
  return (
    <SuggestedChange original={original} suggestion={suggestion} where={where}>
      {showApply && environment !== null && right !== null ? (
        <ApplyControls
          environment={environment}
          thread={thread}
          comment={comment}
          blockCount={blocks.length}
          path={right.path}
          startLine={right.startLineNumber}
          endLine={right.lineNumber}
          original={original}
          suggestion={suggestion}
        />
      ) : null}
    </SuggestedChange>
  )
}

function ApplyControls({
  environment,
  thread,
  comment,
  blockCount,
  path,
  startLine,
  endLine,
  original,
  suggestion,
}: {
  environment: SuggestionEnvironment
  thread: CommentThread
  comment: ThreadComment
  blockCount: number
  path: string
  startLine: number
  endLine: number
  original: readonly string[] | null
  suggestion: readonly string[]
}) {
  const key = `${thread.id}:${comment.id}`
  const state = useApplyState(environment, key)
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)

  if (state?.phase === 'done') {
    return (
      <p className="text-xs text-fg" role="status" data-testid="suggestion-applied">
        Suggestion committed to <span className="font-mono">{environment.branch}</span>{' '}
        <a
          href={state.url}
          target="_blank"
          rel="noreferrer noopener"
          className="font-mono text-accent underline-offset-2 hover:underline"
        >
          {state.commitId.slice(0, 8)}
        </a>
      </p>
    )
  }

  if (blockCount > 1) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
        This comment has {blockCount} suggestions; azdiffs applies one at a time.
        <a
          href={environment.pullRequestUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1 font-medium text-accent underline-offset-2 hover:underline"
        >
          Apply in Azure DevOps
          <ExternalIcon className="size-3" />
        </a>
      </p>
    )
  }

  const reason =
    environment.blocked ??
    (original === null ? 'The lines this suggestion replaces are not loaded here.' : null)
  if (reason !== null || original === null) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <button type="button" className={SMALL_BUTTON} disabled>
          Apply suggestion
        </button>
        <span data-testid="apply-blocked">{reason}</span>
      </div>
    )
  }

  const busy = state?.phase === 'busy'
  const close = () => {
    setOpen(false)
    environment.clear(key)
    requestAnimationFrame(() => opener.current?.focus())
  }
  const problem =
    state?.phase !== 'error' ? null : state.signIn !== null ? (
      <SessionProblem
        variant="inline"
        error={state.signIn}
        organization={environment.organization}
        onRetry={() => environment.clear(key)}
      />
    ) : (
      <p role="alert" className="text-[13px] text-danger" data-testid="apply-problem">
        {state.message}
      </p>
    )
  return (
    <>
      <button
        ref={opener}
        type="button"
        className={SMALL_BUTTON}
        onClick={() => setOpen(true)}
        data-testid="apply-suggestion"
      >
        Apply suggestion
      </button>
      {open && (
        <ApplySuggestionDialog
          path={path}
          where={linesLabel(startLine, endLine)}
          branch={environment.branch}
          defaultMessage={suggestionCommitMessage({
            reviewer: comment.author.displayName,
            pullRequestId: environment.pullRequestId,
            threadId: thread.id,
          })}
          canResolve={!isResolved(thread.status)}
          busy={busy}
          problem={problem}
          onConfirm={({ message, resolve }) =>
            environment.apply({
              key,
              thread,
              path,
              startLine,
              endLine,
              original,
              suggestion,
              message,
              resolve,
            })
          }
          onClose={close}
        />
      )}
    </>
  )
}
