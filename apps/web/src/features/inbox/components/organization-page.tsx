import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AppFrame } from '../../../app/shell.tsx'
import { CenteredEmptyState, HomeTopBar, PasteUrlForm } from '../../home/home-page.tsx'
import { savedSettingsQuery } from '../queries.ts'
import { findSavedOrganization } from '../saved-settings.ts'
import { InboxSidebar } from './inbox.tsx'

/** `/{org}`: one organization's inbox. A saved organization starts on its default project. */
export function OrganizationPage({ organization }: { organization: string }) {
  const saved = useQuery(savedSettingsQuery())
  if (saved.isPending) return null
  const entry = findSavedOrganization(saved.data, organization)
  return (
    <AppFrame
      sidebarLabel="Inbox"
      sidebar={
        <InboxSidebar
          organizations={[{ name: entry?.name ?? organization, project: entry?.project ?? null }]}
          linkOrganizations={false}
        />
      }
      topBar={<HomeTopBar title={organization} />}
    >
      <CenteredEmptyState
        title={organization}
        text="Select a pull request from the sidebar, or paste a link."
        aside={
          <Link to="/" className="block text-xs text-muted hover:text-fg hover:underline">
            All organizations
          </Link>
        }
      >
        <PasteUrlForm />
      </CenteredEmptyState>
    </AppFrame>
  )
}
