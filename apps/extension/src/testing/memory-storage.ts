import type { StorageArea } from '../browser-api.ts'

/** An in-memory storage area for tests; `data` exposes what was stored. */
export function memoryStorage(initial: Record<string, unknown> = {}): StorageArea & {
  data: Record<string, unknown>
} {
  const data: Record<string, unknown> = { ...initial }
  return {
    data,
    async get(keys) {
      const list = keys === null ? Object.keys(data) : Array.isArray(keys) ? keys : [keys]
      return Object.fromEntries(list.filter((key) => key in data).map((key) => [key, data[key]]))
    },
    async set(items) {
      Object.assign(data, items)
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]
    },
  }
}
