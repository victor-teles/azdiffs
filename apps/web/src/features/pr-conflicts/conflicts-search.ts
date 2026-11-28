/** Search params of the Conflicts tab: `?file=/path` opens that conflicted file. */
export interface ConflictsSearch {
  file?: string
}

export function validateConflictsSearch(search: Record<string, unknown>): ConflictsSearch {
  const raw = search.file
  return typeof raw === 'string' && raw.startsWith('/') && raw.length < 2048 ? { file: raw } : {}
}
