import { createFileRoute } from '@tanstack/react-router'
import { OrganizationPage } from '../features/inbox/components/organization-page.tsx'

// `/{org}`: the inbox for one organization.
export const Route = createFileRoute('/$organization/')({
  component: OrganizationRoute,
})

function OrganizationRoute() {
  const { organization } = Route.useParams()
  return <OrganizationPage key={organization.toLowerCase()} organization={organization} />
}
