import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AppFrame } from '../../../app/shell.tsx'
import { useT } from '../../../i18n/index.ts'
import { CenteredEmptyState, HomeTopBar, PasteUrlForm } from '../../home/home-page.tsx'
import { savedSettingsQuery } from '../queries.ts'
import { findSavedOrganization } from '../saved-settings.ts'
import { InboxSidebar } from './inbox.tsx'

/** `/{org}`: one organization's inbox. A saved organization starts on its default project. */
export function OrganizationPage({ organization }: { organization: string }) {
  const t = useT()
  const saved = useQuery(savedSettingsQuery())
  if (saved.isPending) return null
  const entry = findSavedOrganization(saved.data, organization)
  return (
    <AppFrame
      sidebarLabel={t.inbox.label}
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
        text={t.inbox.organizationPage.text}
        aside={
          <Link to="/" className="block text-xs text-muted hover:text-fg hover:underline">
            {t.inbox.organizationPage.allOrganizations}
          </Link>
        }
      >
        <PasteUrlForm />
      </CenteredEmptyState>
    </AppFrame>
  )
}
