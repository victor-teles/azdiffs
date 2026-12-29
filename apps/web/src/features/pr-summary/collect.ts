// The diff an AI summary or a review guide is made from: every changed file of a
// comparison as a unified diff, in tree order, within the size budget. Generated and
// binary files, files whose diff alone is too large, and everything after the budget is
// spent are left out with their reason. A review also gets the code around each change, as far
// as the budget goes. Contents come through the same sources and cache as the Files view.
import { createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff'
import type { ChangedFile, ChangeSet } from '../pr-files/change-set.ts'
import { createContentQueue } from '../pr-files/content-queue.ts'
import { decodeFileContent, type FileContent } from '../pr-files/file-content.ts'
import { isGeneratedFile } from '../pr-files/generated-files.ts'
import { newSource, oldSource, type Source, sourceKey } from '../pr-files/use-file-contents.ts'
import { type ChangedLines, indexChangedLines } from './changed-lines.ts'

/** Must match the server's limit (apps/cli/src/ai/summary-endpoint.ts). */
export const MAX_PATCH_BYTES = 300 * 1024
/** A file whose diff alone is larger is left out. */
export const MAX_FILE_PATCH_BYTES = 40 * 1024
/** Unchanged lines around a change in an ordinary diff. */
const FEW_LINES = 3
/** What is tried instead when the surroundings are asked for: the whole file, then less. */
const SURROUNDINGS = [Number.POSITIVE_INFINITY, 40]
/** Files loaded at once. */
export const COLLECT_CONCURRENCY = 4

export type SkipReason = 'generated' | 'binary' | 'too-large' | 'over-budget' | 'unavailable'

export interface SkippedFile {
  path: string
  reason: SkipReason
}

export interface CollectedPatch {
  patch: string
  files: { included: number; total: number }
  skipped: SkippedFile[]
  /** What changed in each file of the diff: the evidence a review guide may cite. */
  changedLines: ReadonlyMap<string, ChangedLines>
}

/** Loads one version's bytes by its version key (the content cache). */
export type LoadVersion = (key: string, source: Source) => Promise<Uint8Array>

export interface CollectOptions {
  changeSet: ChangeSet
  load: LoadVersion
  /**
   * Adds the unchanged code around the changes where the budget has room. With three lines a
   * reader can only guess what a type allows or whether a caller has a guard.
   */
  surroundings?: boolean
  signal?: AbortSignal
  concurrency?: number
}

interface SizedPatch {
  patch: string
  bytes: number
}

type FileResult =
  /** `around`: the same diff with that many unchanged lines around each change. */
  | ({ kind: 'patch'; around(context: number): SizedPatch } & SizedPatch)
  | { kind: 'skip'; reason: SkipReason }

const encoder = new TextEncoder()

export async function collectPatch({
  changeSet,
  load,
  surroundings = false,
  signal,
  concurrency = COLLECT_CONCURRENCY,
}: CollectOptions): Promise<CollectedPatch> {
  signal?.throwIfAborted()
  const files = changeSet.files
  const results = new Map<string, Deferred<FileResult>>()
  for (const file of files) results.set(file.path, deferred())

  const byPath = new Map(files.map((file) => [file.path, file]))
  const queue = createContentQueue({
    concurrency,
    run: async (path) => {
      const file = byPath.get(path) as ChangedFile
      const result = await filePatch(file, changeSet.baseCommit, load).catch(
        (): FileResult => ({ kind: 'skip', reason: 'unavailable' }),
      )
      results.get(path)?.resolve(result)
    },
  })
  const onAbort = (): void => queue.dispose()
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    queue.add(files.filter((file) => !isGeneratedFile(file.path)).map((file) => file.path))
    const included: Extract<FileResult, { kind: 'patch' }>[] = []
    const changedLines = new Map<string, ChangedLines>()
    const skipped: SkippedFile[] = []
    let total = 0
    let budgetSpent = false
    for (const file of files) {
      if (isGeneratedFile(file.path)) {
        skipped.push({ path: file.path, reason: 'generated' })
        continue
      }
      if (budgetSpent) {
        skipped.push({ path: file.path, reason: 'over-budget' })
        continue
      }
      const result = await abortable(
        (results.get(file.path) as Deferred<FileResult>).promise,
        signal,
      )
      if (result.kind === 'skip') {
        skipped.push({ path: file.path, reason: result.reason })
      } else if (total + result.bytes > MAX_PATCH_BYTES) {
        // Everything from here on is left out; nothing more needs loading.
        budgetSpent = true
        queue.dispose()
        skipped.push({ path: file.path, reason: 'over-budget' })
      } else {
        included.push(result)
        changedLines.set(file.path, indexChangedLines(result.patch))
        total += result.bytes
      }
    }
    // Only now: the surroundings of one file never cost another file its place.
    const parts = included.map((result) => {
      if (!surroundings) return result.patch
      const room = Math.min(MAX_FILE_PATCH_BYTES, MAX_PATCH_BYTES - total + result.bytes)
      for (const context of SURROUNDINGS) {
        const wider = result.around(context)
        if (wider.bytes > room) continue
        total += wider.bytes - result.bytes
        return wider.patch
      }
      return result.patch
    })
    return {
      patch: parts.join(''),
      files: { included: parts.length, total: files.length },
      skipped,
      changedLines,
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
    queue.dispose()
  }
}

async function filePatch(
  file: ChangedFile,
  baseCommit: string | null,
  load: LoadVersion,
): Promise<FileResult> {
  const read = async (source: Source | null): Promise<FileContent | null> => {
    if (source === null) return { kind: 'text', text: '' }
    try {
      return decodeFileContent(await load(sourceKey(source), source))
    } catch {
      return null
    }
  }
  const [before, after] = await Promise.all([
    read(oldSource(file, baseCommit)),
    read(newSource(file)),
  ])
  if (before === null || after === null) return { kind: 'skip', reason: 'unavailable' }
  if (before.kind === 'binary' || after.kind === 'binary') return { kind: 'skip', reason: 'binary' }
  if (before.kind === 'too-large' || after.kind === 'too-large') {
    return { kind: 'skip', reason: 'too-large' }
  }
  const around = (context: number): SizedPatch => {
    const patch = createTwoFilesPatch(
      file.change === 'added' ? '/dev/null' : `a/${file.originalPath ?? file.path}`,
      file.change === 'deleted' ? '/dev/null' : `b/${file.path}`,
      before.text,
      after.text,
      undefined,
      undefined,
      { context, headerOptions: FILE_HEADERS_ONLY },
    )
    return { patch, bytes: encoder.encode(patch).byteLength }
  }
  const few = around(FEW_LINES)
  return few.bytes > MAX_FILE_PATCH_BYTES
    ? { kind: 'skip', reason: 'too-large' }
    : { kind: 'patch', ...few, around }
}

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

/** Rejects with the signal's reason as soon as it aborts. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return promise
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason)
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}
