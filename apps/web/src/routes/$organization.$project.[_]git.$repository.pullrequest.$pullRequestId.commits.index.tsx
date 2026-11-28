import { createFileRoute } from '@tanstack/react-router'
import { OverviewView } from '../features/pr-overview/components/overview-view.tsx'

// The commits: the Overview with its Commits section.
export const Route = createFileRoute(
  '/$organization/$project/_git/$repository/pullrequest/$pullRequestId/commits/',
)({
  component: CommitsRoute,
})

function CommitsRoute() {
  return <OverviewView section="commits" />
}
