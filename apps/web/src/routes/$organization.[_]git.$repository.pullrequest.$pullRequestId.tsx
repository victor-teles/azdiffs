import { createFileRoute, Outlet } from '@tanstack/react-router'
import { PullRequestLayout } from '../features/pull-request/pull-request-layout.tsx'
import { toPullRequestId } from '../features/pull-request/route-params.ts'

// Mirrors https://dev.azure.com/{org}/_git/{repo}/pullrequest/{id}, the short form Azure
// DevOps uses when the project has the same name as the repository.
export const Route = createFileRoute('/$organization/_git/$repository/pullrequest/$pullRequestId')({
  params: {
    parse: (raw) => ({ ...raw, pullRequestId: toPullRequestId(raw.pullRequestId) }),
    stringify: (params) => ({ ...params, pullRequestId: String(params.pullRequestId) }),
  },
  component: PullRequestRoute,
})

function PullRequestRoute() {
  const { organization, repository, pullRequestId } = Route.useParams()
  return (
    <PullRequestLayout
      location={{ organization, project: repository, repository, pullRequestId }}
      shortForm={true}
    >
      <Outlet />
    </PullRequestLayout>
  )
}
