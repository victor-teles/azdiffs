import { parsePullRequestUrl, toAppPath } from '@azdiffs/azure-devops'
import { createFileRoute } from '@tanstack/react-router'
import { HomePage } from '../features/home/home-page.tsx'

export const Route = createFileRoute('/')({
  component: HomeRoute,
})

function HomeRoute() {
  const navigate = Route.useNavigate()
  return (
    <HomePage
      onOpen={(input) => {
        const ref = parsePullRequestUrl(input)
        if (ref === null) return false
        void navigate({ href: toAppPath(ref) })
        return true
      }}
    />
  )
}
