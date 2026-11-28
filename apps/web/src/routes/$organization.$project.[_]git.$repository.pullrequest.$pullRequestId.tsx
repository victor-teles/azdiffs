import { createFileRoute, Outlet } from '@tanstack/react-router'
import { PullRequestLayout } from '../features/pull-request/pull-request-layout.tsx'
import { toPullRequestId } from '../features/pull-request/route-params.ts'

// Mirrors https://dev.azure.com/{org}/{project}/_git/{repo}/pullrequest/{id}.
// `[_]git` escapes the underscore, which would otherwise mark a pathless layout.
export const Route = createFileRoute(
  '/$organization/$project/_git/$repository/pullrequest/$pullRequestId',
)({
  params: {
    parse: (raw) => ({ ...raw, pullRequestId: toPullRequestId(raw.pullRequestId) }),
    stringify: (params) => ({ ...params, pullRequestId: String(params.pullRequestId) }),
  },
  component: PullRequestRoute,
})

function PullRequestRoute() {
  // Params arrive decoded; the REST client encodes them again for API calls.
  const { organization, project, repository, pullRequestId } = Route.useParams()
  return (
    <PullRequestLayout
      location={{ organization, project, repository, pullRequestId }}
      shortForm={false}
    >
      <Outlet />
    </PullRequestLayout>
  )
}
