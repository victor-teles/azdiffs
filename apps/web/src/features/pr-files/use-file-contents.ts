// Loads both versions of every changed file through the content queue, caches the bytes
// by version (blob id, or path at a commit), and reports per-file side states.
import { getBlobBytes, getItemBytesAtCommit, isAzureDevOpsError } from '@azdiffs/azure-devops'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { messages } from '../../i18n/index.ts'
import { clientFor } from '../../lib/azure-devops.ts'
import { isSessionError } from '../session/session-error.ts'
import { type ChangedFile, type ChangeSet, toRepositoryPath } from './change-set.ts'
import { createContentQueue } from './content-queue.ts'
import type { SideContent } from './diff-items.ts'
import { decodeFileContent } from './file-content.ts'
import { type FilesScope, filesKeys } from './queries.ts'

export interface FileSides {
  old: SideContent
  new: SideContent
}

/** Pull requests with more files than this load only the first `AUTO_LOAD_FILES` by themselves. */
export const LARGE_PULL_REQUEST_FILES = 1000
export const AUTO_LOAD_FILES = 300

/** Where one side of a file is read from. */
export type Source =
  | { kind: 'blob'; objectId: string }
  | { kind: 'item'; path: string; commitId: string }
  | { kind: 'missing'; reason: string }

export function oldSource(file: ChangedFile, baseCommit: string | null): Source | null {
  if (file.change === 'added') return null
  if (file.originalObjectId !== undefined) return { kind: 'blob', objectId: file.originalObjectId }
  if (baseCommit === null) return { kind: 'missing', reason: messages().files.errors.noBaseCommit }
  return {
    kind: 'item',
    path: toRepositoryPath(file.originalPath ?? file.path),
    commitId: baseCommit,
  }
}

export function newSource(file: ChangedFile): Source | null {
  if (file.change === 'deleted') return null
  if (file.objectId !== undefined) return { kind: 'blob', objectId: file.objectId }
  return { kind: 'missing', reason: messages().files.errors.noVersion }
}

/** The version key: what the content cache (`filesKeys.content`) is keyed by. */
export function sourceKey(source: Source): string {
  return source.kind === 'blob'
    ? `blob:${source.objectId}`
    : source.kind === 'item'
      ? `item:${source.commitId}:${source.path}`
      : `missing:${source.reason}`
}

type Side = 'old' | 'new'

interface Tracking {
  /** Version key → the file sides waiting for it. */
  waiting: Map<string, { path: string; side: Side }[]>
  sources: Map<string, Source>
  /** Path → its two version keys (null: that side does not exist). */
  keys: Map<string, { old: string | null; new: string | null }>
}

export interface FileContents {
  /** Per path; a new Map whenever anything changed. */
  sides: ReadonlyMap<string, FileSides>
  /** Moves these files to the front of the queue (queuing on-demand files). */
  prioritize(paths: readonly string[]): void
  /** Loads a failed file again. */
  retry(path: string): void
  /** Shows a file over the size limits ("Load diff"). */
  loadLarge(path: string): void
  /** The sign-in problem that stopped loading, if any. */
  sessionError: unknown
  /** After the sign-in is fixed: loads every failed file again. */
  retryFailed(): void
  /** Content requests in flight (diagnostics). */
  inFlight(): number
}

const CONTENT_GC_MS = 30 * 60_000

/**
 * One version's bytes through the shared content cache, so the Files view and the
 * summary never fetch the same version twice. Cancelling the query aborts the request.
 */
export function fetchContent(
  queryClient: QueryClient,
  scope: FilesScope,
  key: string,
  source: Source,
): Promise<Uint8Array> {
  if (source.kind === 'missing') return Promise.reject(new Error(source.reason))
  const client = clientFor(scope.organization)
  const repository = { project: scope.project, repositoryId: scope.repositoryId }
  return queryClient.fetchQuery({
    queryKey: filesKeys.content(scope, key),
    queryFn: async ({ signal }) => {
      const result =
        source.kind === 'blob'
          ? await getBlobBytes(client, { ...repository, objectId: source.objectId, signal })
          : await getItemBytesAtCommit(client, {
              ...repository,
              path: source.path,
              commitId: source.commitId,
              signal,
            })
      return new Uint8Array(result.bytes)
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: CONTENT_GC_MS,
    retry: false,
  })
}

export function useFileContents(
  scope: FilesScope | null,
  changeSet: ChangeSet | null,
): FileContents {
  const queryClient = useQueryClient()
  const [sides, setSides] = useState<ReadonlyMap<string, FileSides>>(() => new Map())
  const [sessionError, setSessionError] = useState<unknown>(null)
  const working = useRef(new Map<string, FileSides>())
  const ignoreLimits = useRef(new Set<string>())
  const bytes = useRef(new Map<string, Uint8Array>())
  const tracking = useRef<Tracking>({ waiting: new Map(), sources: new Map(), keys: new Map() })
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const scheduleFlush = useCallback(() => {
    if (flushTimer.current !== null) return
    // One React update per frame, however many responses arrive.
    flushTimer.current = setTimeout(() => {
      flushTimer.current = null
      setSides(new Map(working.current))
    }, 16)
  }, [])

  const setSide = useCallback(
    (path: string, side: Side, content: SideContent) => {
      const current = working.current.get(path)
      if (current === undefined) return
      working.current.set(path, { ...current, [side]: content })
      scheduleFlush()
    },
    [scheduleFlush],
  )

  const decodeInto = useCallback(
    (path: string, side: Side, data: Uint8Array) => {
      const content = decodeFileContent(data, { ignoreLimits: ignoreLimits.current.has(path) })
      setSide(path, side, { state: 'loaded', content })
    },
    [setSide],
  )

  const queue = useMemo(() => {
    if (scope === null) return null
    return createContentQueue({
      run: async (key, signal) => {
        const source = tracking.current.sources.get(key)
        const waiting = () => tracking.current.waiting.get(key) ?? []
        if (source === undefined) return
        const queryKey = filesKeys.content(scope, key)
        const onAbort = () => void queryClient.cancelQueries({ queryKey, exact: true })
        signal.addEventListener('abort', onAbort, { once: true })
        try {
          const data = await fetchContent(queryClient, scope, key, source)
          if (signal.aborted) return
          bytes.current.set(key, data)
          for (const { path, side } of waiting()) decodeInto(path, side, data)
        } catch (error) {
          if (signal.aborted) return
          if (isSessionError(error) || isAzureDevOpsError(error, 'unauthorized')) {
            setSessionError((previous: unknown) => previous ?? error)
          }
          const message =
            error instanceof Error ? error.message : messages().files.errors.loadFailed
          for (const { path, side } of waiting()) setSide(path, side, { state: 'error', message })
        } finally {
          signal.removeEventListener('abort', onAbort)
        }
      },
    })
  }, [scope, queryClient, decodeInto, setSide])

  useEffect(() => () => queue?.dispose(), [queue])

  // A new change set (another comparison): track its files and queue them in tree order.
  useEffect(() => {
    if (queue === null || changeSet === null) return
    const next: Tracking = { waiting: new Map(), sources: new Map(), keys: new Map() }
    const states = new Map<string, FileSides>()
    const autoLoad =
      changeSet.files.length > LARGE_PULL_REQUEST_FILES ? AUTO_LOAD_FILES : changeSet.files.length
    const initialKeys: string[] = []
    changeSet.files.forEach((file, index) => {
      const sources = { old: oldSource(file, changeSet.baseCommit), new: newSource(file) }
      const keys = { old: null as string | null, new: null as string | null }
      const fileState: FileSides = { old: { state: 'absent' }, new: { state: 'absent' } }
      for (const side of ['old', 'new'] as const) {
        const source = sources[side]
        if (source === null) continue
        const key = sourceKey(source)
        keys[side] = key
        next.sources.set(key, source)
        const list = next.waiting.get(key) ?? []
        list.push({ path: file.path, side })
        next.waiting.set(key, list)
        fileState[side] = index < autoLoad ? { state: 'pending' } : { state: 'idle' }
        if (index < autoLoad) initialKeys.push(key)
      }
      next.keys.set(file.path, keys)
      states.set(file.path, fileState)
    })
    tracking.current = next
    working.current = states
    setSides(new Map(states))
    // Versions already fetched (an earlier comparison, a previous visit) decode at once.
    for (const [key, entries] of next.waiting) {
      const cached =
        bytes.current.get(key) ??
        (scope === null
          ? undefined
          : queryClient.getQueryData<Uint8Array>(filesKeys.content(scope, key)))
      if (cached === undefined) continue
      bytes.current.set(key, cached)
      for (const { path, side } of entries) decodeInto(path, side, cached)
    }
    const toLoad = initialKeys.filter((key) => !bytes.current.has(key))
    // A version that failed for an earlier comparison is tried again.
    for (const key of toLoad) queue.forget(key)
    queue.add(toLoad)
  }, [queue, changeSet, scope, queryClient, decodeInto])

  const keysFor = useCallback((paths: readonly string[]): string[] => {
    const keys: string[] = []
    for (const path of paths) {
      const entry = tracking.current.keys.get(path)
      if (entry?.old != null) keys.push(entry.old)
      if (entry?.new != null) keys.push(entry.new)
    }
    return keys
  }, [])

  const prioritize = useCallback(
    (paths: readonly string[]) => {
      if (queue === null) return
      const keys = keysFor(paths).filter((key) => !bytes.current.has(key))
      for (const key of keys) {
        for (const { path, side } of tracking.current.waiting.get(key) ?? []) {
          if (working.current.get(path)?.[side].state === 'idle') {
            setSide(path, side, { state: 'pending' })
          }
        }
      }
      queue.prioritize(keys)
    },
    [queue, keysFor, setSide],
  )

  const retry = useCallback(
    (path: string) => {
      if (queue === null) return
      const keys = keysFor([path]).filter((key) => !bytes.current.has(key))
      for (const key of keys) {
        queue.forget(key)
        for (const waiting of tracking.current.waiting.get(key) ?? []) {
          setSide(waiting.path, waiting.side, { state: 'pending' })
        }
      }
      queue.prioritize(keys)
    },
    [queue, keysFor, setSide],
  )

  const retryFailed = useCallback(() => {
    setSessionError(null)
    for (const [path, state] of working.current) {
      if (state.old.state === 'error' || state.new.state === 'error') retry(path)
    }
  }, [retry])

  const loadLarge = useCallback(
    (path: string) => {
      ignoreLimits.current.add(path)
      const entry = tracking.current.keys.get(path)
      for (const side of ['old', 'new'] as const) {
        const key = entry?.[side]
        const data = key == null ? undefined : bytes.current.get(key)
        if (data !== undefined) decodeInto(path, side, data)
      }
    },
    [decodeInto],
  )

  useEffect(
    () => () => {
      if (flushTimer.current !== null) clearTimeout(flushTimer.current)
    },
    [],
  )

  return {
    sides,
    prioritize,
    retry,
    loadLarge,
    sessionError,
    retryFailed,
    inFlight: () => queue?.running() ?? 0,
  }
}
