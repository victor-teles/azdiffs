import { createFileRoute } from '@tanstack/react-router'
import { ConflictsView } from '../features/pr-conflicts/components/conflicts-view.tsx'
import { validateConflictsSearch } from '../features/pr-conflicts/conflicts-search.ts'

// The Conflicts tab: resolve the pull request's merge conflicts (Plan 013).
export const Route = createFileRoute(
  '/$organization/$project/_git/$repository/pullrequest/$pullRequestId/conflicts',
)({
  validateSearch: validateConflictsSearch,
  component: ConflictsRoute,
})

function ConflictsRoute() {
  const { file } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <ConflictsView
      file={file ?? null}
      onFileChange={(next) => void navigate({ search: { file: next }, replace: true })}
    />
  )
}
