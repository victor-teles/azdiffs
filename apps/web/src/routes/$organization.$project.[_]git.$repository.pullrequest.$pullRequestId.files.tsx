import { createFileRoute } from '@tanstack/react-router'
import { FilesView } from '../features/pr-files/components/files-view.tsx'
import { validateFilesSearch } from '../features/pr-files/files-search.ts'

export const Route = createFileRoute(
  '/$organization/$project/_git/$repository/pullrequest/$pullRequestId/files',
)({
  validateSearch: validateFilesSearch,
  component: FilesRoute,
})

function FilesRoute() {
  const { organization, project, repository, pullRequestId } = Route.useParams()
  const { since, panel } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <FilesView
      location={{ organization, project, repository, pullRequestId }}
      since={since ?? null}
      initialPanel={panel ?? 'files'}
      onSinceChange={(next) => void navigate({ search: next === null ? {} : { since: next } })}
    />
  )
}
