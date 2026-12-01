// The diff worker: computes one file's diff off the main thread. A large file (a lockfile, a
// generated client) can take a second or more to diff, and on the page that froze scrolling,
// typing and every other file while it ran.
import type { DiffJob, DiffJobResult } from './diff-compute.ts'
import { buildFileDiff } from './diff-items.ts'

interface Request {
  id: number
  job: DiffJob
}

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, job } = event.data
  let result: DiffJobResult
  try {
    const fileDiff = buildFileDiff(job.file, job.old, job.new, job.baseCommit, {
      hideWhitespace: job.hideWhitespace,
    })
    result = { ok: true, fileDiff }
  } catch (cause) {
    result = { ok: false, message: cause instanceof Error ? cause.message : null }
  }
  self.postMessage({ id, result })
}
