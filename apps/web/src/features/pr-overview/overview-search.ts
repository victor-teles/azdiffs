/** The Overview's search: `?section=discussion` shows the discussion instead of the description. */
export interface OverviewSearch {
  section?: 'discussion'
}

export function validateOverviewSearch(search: Record<string, unknown>): OverviewSearch {
  return search.section === 'discussion' ? { section: 'discussion' } : {}
}
