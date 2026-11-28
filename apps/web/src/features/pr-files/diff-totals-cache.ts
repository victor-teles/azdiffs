// Line counts of a pull request's full comparison, remembered for this page once every
// file was counted in review mode, so the Overview can show `+a −d` without loading files.
export interface LineTotals {
  additions: number
  deletions: number
}

const remembered = new Map<string, LineTotals>()

export function totalsKey(scope: {
  organization: string
  repositoryId: string
  pullRequestId: number
  iteration: number
}): string {
  return `${scope.organization.toLowerCase()}:${scope.repositoryId}:${scope.pullRequestId}:${scope.iteration}`
}

export function rememberTotals(key: string, totals: LineTotals): void {
  remembered.set(key, totals)
}

export function rememberedTotals(key: string): LineTotals | undefined {
  return remembered.get(key)
}
