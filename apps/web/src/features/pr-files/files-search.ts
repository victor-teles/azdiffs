/** Search params of the Files tab: `?since=k` compares with update k instead of the base. */
export interface FilesSearch {
  since?: number
  /** `?panel=commits` opens the sidebar on its Commits panel (from the Conflicts tab). */
  panel?: 'commits'
}

export function validateFilesSearch(search: Record<string, unknown>): FilesSearch {
  const raw = search.since
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN
  const panel = search.panel === 'commits' ? { panel: 'commits' as const } : {}
  return Number.isSafeInteger(value) && value > 0 ? { since: value, ...panel } : panel
}
