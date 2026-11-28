// `/`: the inbox of every saved organization in the sidebar, and a calm center with the
// pull request URL box (the whole page when nothing is saved or there is no launch key).
import { parsePullRequestUrl, toAppPath } from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { AppFrame, Breadcrumbs } from '../../app/shell.tsx'
import { PRIMARY_BUTTON } from '../../components/ui/controls.tsx'
import { InboxIcon } from '../../components/ui/icons.tsx'
import { InboxSidebar } from '../inbox/components/inbox.tsx'
import {
  QuickSwitcherButton,
  SWITCHER_SHORTCUT_LABEL,
} from '../inbox/components/quick-switcher.tsx'
import { savedSettingsQuery, useAccountLevelCalls } from '../inbox/queries.ts'
import { useOrganizations, useProfile } from '../session/queries.ts'
import { isSessionError } from '../session/session-error.ts'
import { SessionProblem } from '../session/sign-in-state.tsx'

const EXAMPLE_URL = 'https://dev.azure.com/contoso/Payments/_git/payments-api/pullrequest/1234'

interface HomePageProps {
  /** Opens the pull request; returns false when the input is not a pull request URL. */
  onOpen(input: string): boolean
}

export function HomePage({ onOpen }: HomePageProps) {
  const profile = useProfile(useAccountLevelCalls())
  const organizations = useOrganizations(profile.data?.id)
  const saved = useQuery(savedSettingsQuery())
  const savedOrganizations = saved.data?.organizations ?? []
  const hasInbox = savedOrganizations.length > 0

  return (
    <AppFrame
      sidebarLabel="Inbox"
      sidebar={
        <InboxSidebar
          organizations={savedOrganizations.map(({ name, project }) => ({ name, project }))}
          linkOrganizations={true}
        />
      }
      topBar={<HomeTopBar title="Inbox" />}
    >
      <CenteredEmptyState
        title={hasInbox ? 'Select a pull request' : 'Open a pull request'}
        text={
          hasInbox
            ? `Pick one from the sidebar, press ${SWITCHER_SHORTCUT_LABEL} to search, or paste a link.`
            : 'Paste an Azure DevOps pull request link to review it.'
        }
      >
        <PasteUrlForm onOpen={onOpen} />

        {organizations.data !== undefined && organizations.data.length > 0 && (
          <section aria-labelledby="organizations-heading" className="space-y-2 pt-2">
            <h2 id="organizations-heading" className="text-xs font-medium text-muted">
              Your organizations
            </h2>
            <ul className="flex flex-wrap gap-1.5">
              {organizations.data.map((name) => (
                <li key={name}>
                  <Link
                    to="/$organization"
                    params={{ organization: name }}
                    className="flex h-7 items-center rounded-[7px] border border-border bg-surface px-2.5 text-[13px] text-fg hover:border-border-strong hover:bg-hover"
                  >
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* A sign-in problem is worth showing here; an unavailable organization list is not. */}
        {profile.isError && isSessionError(profile.error) && (
          <SessionProblem
            variant="inline"
            error={profile.error}
            organization={null}
            onRetry={() => void profile.refetch()}
          />
        )}
      </CenteredEmptyState>
    </AppFrame>
  )
}

/** The top bar of pages outside a pull request: where you are, and the quick switcher. */
export function HomeTopBar({ title }: { title: ReactNode }) {
  return (
    <>
      <Breadcrumbs>
        <span className="truncate font-medium text-fg">{title}</span>
      </Breadcrumbs>
      <div className="ml-auto flex items-center gap-2">
        <QuickSwitcherButton />
      </div>
    </>
  )
}

export function CenteredEmptyState({
  title,
  text,
  children,
  aside,
}: {
  title: string
  text: ReactNode
  children?: ReactNode
  /** Above the title (a link back, a context line). */
  aside?: ReactNode
}) {
  return (
    <div className="azd-scrollbar min-h-0 flex-1 overflow-auto">
      <div className="mx-auto w-full max-w-[34rem] space-y-5 px-6 pt-[16vh] pb-16">
        <div className="space-y-3">
          <span className="flex size-10 items-center justify-center rounded-[10px] border border-border bg-surface text-muted">
            <InboxIcon className="size-5" />
          </span>
          {aside}
          <h1 className="text-xl font-semibold tracking-tight text-fg-strong">{title}</h1>
          <p className="text-[14px] text-muted">{text}</p>
        </div>
        {children}
      </div>
    </div>
  )
}

/** "Pull request URL" + Open. Navigates inside the app; says so when the link is not one. */
export function PasteUrlForm({ onOpen }: { onOpen?: (input: string) => boolean }) {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(false)
  const inputId = useId()
  const errorId = useId()
  const open =
    onOpen ??
    ((input: string) => {
      const ref = parsePullRequestUrl(input)
      if (ref === null) return false
      void navigate({ href: toAppPath(ref) })
      return true
    })

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    setInvalid(!open(value))
  }

  return (
    <form onSubmit={submit} className="space-y-1.5" noValidate>
      <label htmlFor={inputId} className="block text-xs font-medium text-muted">
        Pull request URL
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          type="url"
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setInvalid(false)
          }}
          placeholder={EXAMPLE_URL}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          autoComplete="off"
          spellCheck={false}
          className="h-9 min-w-0 flex-1 rounded-[8px] border border-border bg-surface px-3 font-mono text-xs text-fg placeholder:text-muted hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none aria-[invalid=true]:border-danger"
        />
        <button type="submit" className={`${PRIMARY_BUTTON} h-9`}>
          Open
        </button>
      </div>
      {invalid && (
        <p id={errorId} className="text-xs text-danger">
          That is not an Azure DevOps pull request URL. Example: {EXAMPLE_URL}
        </p>
      )}
    </form>
  )
}
