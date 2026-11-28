/** Search params of the Files tab: `?since=k` compares with update k instead of the base. */
export interface FilesSearch {
  since?: number
}

export function validateFilesSearch(search: Record<string, unknown>): FilesSearch {
  const raw = search.since
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN
  return Number.isSafeInteger(value) && value > 0 ? { since: value } : {}
}
