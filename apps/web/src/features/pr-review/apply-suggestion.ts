// Applying a suggestion: one commit on the pull request's source branch, written by the
// browser through Pushes - Create (Azure DevOps documents no API that applies one). The
// flow runs once per confirmation and never retries; nothing is written unless both
// guards pass: the branch still points at the commit the diff shows (head check), and the
// file still has the lines the suggestion replaces (line check). Azure DevOps enforces the
// head once more through the push's `oldObjectId`.
import { isStaleBranchError } from '@azdiffs/azure-devops'
import {
  applySuggestion,
  linesOf,
  readTextFile,
  sameLines,
  suggestionText,
  toBase64,
} from './suggestions.ts'

export interface ApplySuggestionInput {
  /** Repository path (leading `/`). */
  path: string
  startLine: number
  endLine: number
  /** The anchored lines as the suggestion box showed them ("removed"). */
  original: readonly string[]
  /** The replacement lines ("added"; empty deletes). */
  suggestion: readonly string[]
  /** The latest iteration's source commit: the version the diff shows. */
  expectedHead: string
  message: string
}

/** The three calls the flow makes; injected so the guards can be tested without a network. */
export interface ApplySuggestionCalls {
  /** The source branch's current commit (null: the branch is gone). */
  branchHead(): Promise<string | null>
  /** The file's bytes at a commit. */
  readFile(commitId: string): Promise<Uint8Array>
  /** One push; never retried. */
  push(change: { oldObjectId: string; contentBase64: string; message: string }): Promise<{
    commitId: string
  }>
}

export type ApplyProblem =
  | { kind: 'stale' }
  | { kind: 'branch-gone' }
  | { kind: 'lines-changed' }
  | { kind: 'not-text' }
  | { kind: 'failed'; error: unknown }

export type ApplyOutcome =
  | { ok: true; commitId: string }
  | { ok: false; problem: ApplyProblem; pushed: boolean }

const sameCommit = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

export async function runApplySuggestion(
  calls: ApplySuggestionCalls,
  input: ApplySuggestionInput,
): Promise<ApplyOutcome> {
  const fail = (problem: ApplyProblem, pushed = false): ApplyOutcome => ({
    ok: false,
    problem,
    pushed,
  })
  let head: string | null
  let bytes: Uint8Array
  try {
    // 1–2. The head check.
    head = await calls.branchHead()
    if (head === null) return fail({ kind: 'branch-gone' })
    if (!sameCommit(head, input.expectedHead)) return fail({ kind: 'stale' })
    // 3. The line check, on the bytes at that head.
    bytes = await calls.readFile(head)
  } catch (error) {
    return fail({ kind: 'failed', error })
  }
  const read = readTextFile(bytes)
  if (!read.ok) return fail({ kind: 'not-text' })
  const current = linesOf(read.file, input.startLine, input.endLine)
  if (current === null || !sameLines(current, input.original)) {
    return fail({ kind: 'lines-changed' })
  }
  // 4. The new file, in the file's own encoding details.
  const next = applySuggestion(
    bytes,
    input.startLine,
    input.endLine,
    suggestionText(input.suggestion),
  )
  if (!next.ok) return fail({ kind: next.reason === 'not-text' ? 'not-text' : 'lines-changed' })
  // 5. One push, guarded by the head it was built on.
  try {
    const pushed = await calls.push({
      oldObjectId: head,
      contentBase64: toBase64(next.bytes),
      message: input.message,
    })
    return { ok: true, commitId: pushed.commitId }
  } catch (error) {
    return fail(isStaleBranchError(error) ? { kind: 'stale' } : { kind: 'failed', error }, true)
  }
}

export const LINES_CHANGED_MESSAGE = 'The lines changed since this suggestion was made.'

export function staleMessage(branch: string): string {
  return `New commits were pushed to ${branch}. Refresh to see them, then apply.`
}
