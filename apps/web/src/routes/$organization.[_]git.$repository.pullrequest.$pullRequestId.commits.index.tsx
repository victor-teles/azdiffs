import { createFileRoute } from '@tanstack/react-router'
import { OverviewView } from '../features/pr-overview/components/overview-view.tsx'

export const Route = createFileRoute(
  '/$organization/_git/$repository/pullrequest/$pullRequestId/commits/',
)({
  component: CommitsRoute,
})

function CommitsRoute() {
  return <OverviewView section="commits" />
}
