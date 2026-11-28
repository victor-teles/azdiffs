// A prioritized, concurrency-limited loader for file contents. Work starts in the order
// it was added (tree order); `prioritize` moves files the reviewer is looking at to the
// front. `dispose` aborts everything when the view goes away.

/** Azure DevOps content requests in flight at once. */
export const CONTENT_CONCURRENCY = 6

export interface ContentQueueOptions {
  concurrency?: number
  /** Loads one entry. Must handle its own errors; a rejection only frees the slot. */
  run(key: string, signal: AbortSignal): Promise<void>
}

export interface ContentQueue {
  /** Queues keys at the back, skipping any already queued, running or done. */
  add(keys: readonly string[]): void
  /** Moves these keys to the front, in this order (queuing them if new). */
  prioritize(keys: readonly string[]): void
  /** Forgets a finished key so it can be added again (Retry). */
  forget(key: string): void
  /** Keys waiting, in order (for tests and diagnostics). */
  pending(): readonly string[]
  /** Requests running now. */
  running(): number
  dispose(): void
}

export function createContentQueue({
  concurrency = CONTENT_CONCURRENCY,
  run,
}: ContentQueueOptions): ContentQueue {
  let queue: string[] = []
  const known = new Set<string>()
  const active = new Map<string, AbortController>()
  let disposed = false

  function pump(): void {
    while (!disposed && active.size < concurrency && queue.length > 0) {
      const key = queue.shift() as string
      const controller = new AbortController()
      active.set(key, controller)
      void run(key, controller.signal)
        .catch(() => {})
        .finally(() => {
          active.delete(key)
          pump()
        })
    }
  }

  return {
    add(keys) {
      if (disposed) return
      for (const key of keys) {
        if (known.has(key)) continue
        known.add(key)
        queue.push(key)
      }
      pump()
    },
    prioritize(keys) {
      if (disposed) return
      const front = keys.filter(
        (key) => !active.has(key) && (!known.has(key) || queue.includes(key)),
      )
      if (front.length === 0) return
      const moving = new Set(front)
      queue = [...front, ...queue.filter((key) => !moving.has(key))]
      for (const key of front) known.add(key)
      pump()
    },
    forget(key) {
      if (active.has(key)) return
      known.delete(key)
      queue = queue.filter((queued) => queued !== key)
    },
    pending: () => [...queue],
    running: () => active.size,
    dispose() {
      disposed = true
      queue = []
      for (const controller of active.values()) controller.abort()
      active.clear()
    },
  }
}
