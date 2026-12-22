/** Search params of the Files tab: `?since=k` compares with update k instead of the base. */
export interface FilesSearch {
  since?: number
  /**
   * What the sidebar opens with: `commits` its Commits panel (from the Conflicts tab),
   * `guide` the review guide (from the Overview's map).
   */
  panel?: 'commits' | 'guide'
}

export function validateFilesSearch(search: Record<string, unknown>): FilesSearch {
  const raw = search.since
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN
  const panel: FilesSearch =
    search.panel === 'commits' || search.panel === 'guide' ? { panel: search.panel } : {}
  return Number.isSafeInteger(value) && value > 0 ? { since: value, ...panel } : panel
}
