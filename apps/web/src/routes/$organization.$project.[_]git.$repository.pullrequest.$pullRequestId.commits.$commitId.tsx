import { createFileRoute } from '@tanstack/react-router'
import { toCommitId } from '../features/pr-commits/commit-id.ts'
import { CommitDiffView } from '../features/pr-commits/components/commit-diff-view.tsx'

export const Route = createFileRoute(
  '/$organization/$project/_git/$repository/pullrequest/$pullRequestId/commits/$commitId',
)({
  params: {
    parse: (raw) => ({ ...raw, commitId: toCommitId(raw.commitId) }),
    stringify: (params) => ({ ...params, commitId: params.commitId }),
  },
  component: CommitDiffRoute,
})

function CommitDiffRoute() {
  const { organization, project, repository, pullRequestId, commitId } = Route.useParams()
  return (
    <CommitDiffView
      location={{ organization, project, repository, pullRequestId }}
      commitId={commitId}
      shortForm={false}
    />
  )
}
