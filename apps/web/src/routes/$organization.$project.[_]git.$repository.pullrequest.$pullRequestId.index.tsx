import { createFileRoute } from '@tanstack/react-router'
import { OverviewView } from '../features/pr-overview/components/overview-view.tsx'
import { validateOverviewSearch } from '../features/pr-overview/overview-search.ts'

// The pull request's own address opens its Overview.
export const Route = createFileRoute(
  '/$organization/$project/_git/$repository/pullrequest/$pullRequestId/',
)({
  validateSearch: validateOverviewSearch,
  component: OverviewRoute,
})

function OverviewRoute() {
  const { section } = Route.useSearch()
  return <OverviewView section={section ?? 'description'} />
}
