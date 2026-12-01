// Where a file's diff is computed: in a small pool of workers (diff-worker.ts), so a large
// file never blocks the page. Without workers (tests, a refused worker) it is computed on the
// main thread instead, the way it always was.
import type { FileDiffMetadata } from '@pierre/diffs'
import type { ChangedFile } from './change-set.ts'
import { buildFileDiff, type SideContent } from './diff-items.ts'

export interface DiffJob {
  file: ChangedFile
  old: SideContent
  new: SideContent
  baseCommit: string | null
  hideWhitespace: boolean
}

export type DiffJobResult =
  | { ok: true; fileDiff: FileDiffMetadata | null }
  /** `message` is null when the failure carried none. */
  | { ok: false; message: string | null }

/** Two workers: one large file never holds up the small ones behind it. */
const POOL_SIZE = 2

interface PoolWorker {
  worker: Worker
  busy: number
}

let pool: PoolWorker[] | null = null
/** A worker could not start or crashed: compute on the main thread from then on. */
let broken = false
let nextId = 1
/** Jobs sent to a worker and not answered yet. */
const waiting = new Map<
  number,
  { job: DiffJob; owner: PoolWorker; resolve(result: DiffJobResult): void }
>()

function inline(job: DiffJob): DiffJobResult {
  try {
    return {
      ok: true,
      fileDiff: buildFileDiff(job.file, job.old, job.new, job.baseCommit, {
        hideWhitespace: job.hideWhitespace,
      }),
    }
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : null }
  }
}

/** Every job still waiting on a worker is computed here instead. */
function fallBack(): void {
  broken = true
  for (const entry of pool ?? []) entry.worker.terminate()
  pool = null
  const jobs = [...waiting.values()]
  waiting.clear()
  for (const entry of jobs) entry.resolve(inline(entry.job))
}

function startPool(): PoolWorker[] | null {
  if (broken || typeof Worker === 'undefined') return null
  if (pool !== null) return pool
  try {
    pool = Array.from({ length: POOL_SIZE }, (_, index) => {
      const worker = new Worker(new URL('./diff-worker.ts', import.meta.url), {
        type: 'module',
        name: `azdiffs-diff-${index + 1}`,
      })
      const entry: PoolWorker = { worker, busy: 0 }
      worker.onmessage = (event: MessageEvent<{ id: number; result: DiffJobResult }>) => {
        const { id, result } = event.data
        const pending = waiting.get(id)
        waiting.delete(id)
        if (pending === undefined) return
        pending.owner.busy--
        pending.resolve(result)
      }
      worker.onerror = (event) => {
        event.preventDefault()
        fallBack()
      }
      return entry
    })
    return pool
  } catch {
    broken = true
    return null
  }
}

/** The file's diff, computed off the main thread when the browser allows it. */
export function computeFileDiff(job: DiffJob): Promise<DiffJobResult> {
  const workers = startPool()
  if (workers === null) {
    // Still asynchronous, so callers behave the same either way.
    return new Promise((resolve) => setTimeout(() => resolve(inline(job)), 0))
  }
  const owner = workers.reduce((least, entry) => (entry.busy < least.busy ? entry : least))
  const id = nextId++
  owner.busy++
  return new Promise((resolve) => {
    waiting.set(id, { job, owner, resolve })
    try {
      owner.worker.postMessage({ id, job })
    } catch {
      fallBack()
    }
  })
}
