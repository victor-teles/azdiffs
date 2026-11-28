// `/`: the inbox of every saved organization in the sidebar, and a calm center with the
// pull request URL box (the whole page when nothing is saved or there is no launch key).
import { parsePullRequestUrl, toAppPath } from '@azdiffs/azure-devops'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { AppFrame, Breadcrumbs } from '../../app/shell.tsx'
import { PRIMARY_BUTTON } from '../../components/ui/controls.tsx'
import { InboxIcon } from '../../components/ui/icons.tsx'
import { useT } from '../../i18n/index.ts'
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
  const t = useT()
  const profile = useProfile(useAccountLevelCalls())
  const organizations = useOrganizations(profile.data?.id)
  const saved = useQuery(savedSettingsQuery())
  const savedOrganizations = saved.data?.organizations ?? []
  const hasInbox = savedOrganizations.length > 0

  return (
    <AppFrame
      sidebarLabel={t.inbox.label}
      sidebar={
        <InboxSidebar
          organizations={savedOrganizations.map(({ name, project }) => ({ name, project }))}
          linkOrganizations={true}
        />
      }
      topBar={<HomeTopBar title={t.inbox.label} />}
    >
      <CenteredEmptyState
        title={hasInbox ? t.home.selectTitle : t.home.openTitle}
        text={hasInbox ? t.home.selectText(SWITCHER_SHORTCUT_LABEL) : t.home.openText}
      >
        <PasteUrlForm onOpen={onOpen} />

        {organizations.data !== undefined && organizations.data.length > 0 && (
          <section aria-labelledby="organizations-heading" className="space-y-2 pt-2">
            <h2 id="organizations-heading" className="text-xs font-medium text-muted">
              {t.home.organizations}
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
  const t = useT()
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
        {t.home.urlForm.label}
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
          {t.home.urlForm.open}
        </button>
      </div>
      {invalid && (
        <p id={errorId} className="text-xs text-danger">
          {t.home.urlForm.invalid(EXAMPLE_URL)}
        </p>
      )}
    </form>
  )
}
