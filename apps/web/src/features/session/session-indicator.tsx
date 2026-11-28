// The sidebar's footer: who is signed in, how, and how to sign out.
import { useParams } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Avatar } from '../../components/ui/controls.tsx'
import { useT } from '../../i18n/index.ts'
import { useAccountLevelCalls } from '../inbox/queries.ts'
import { useCurrentUser, useProfile } from './queries.ts'
import { credentialMethod } from './session.ts'
import type { CredentialMethod } from './token-holder.ts'

/** Who is signed in, and how. Shows nothing until a user is known. */
export function SessionIndicator() {
  const params = useParams({ strict: false })
  const organization = params.organization ?? null
  return organization === null ? (
    <AccountIndicator />
  ) : (
    <OrganizationIndicator organization={organization} />
  )
}

function OrganizationIndicator({ organization }: { organization: string }) {
  const user = useCurrentUser(organization)
  if (user.data === undefined) return null
  return (
    <Identity
      name={user.data.displayName}
      method={credentialMethod(organization)}
      organization={organization}
    />
  )
}

function AccountIndicator() {
  // Profile needs the Azure CLI; a PAT-only setup has no account-level sign-in.
  const profile = useProfile(useAccountLevelCalls())
  if (profile.data === undefined) return null
  return (
    <Identity name={profile.data.displayName} method={credentialMethod(null)} organization={null} />
  )
}

function Identity({
  name,
  method,
  organization,
}: {
  name: string
  method: CredentialMethod | null
  organization: string | null
}) {
  const t = useT()
  return (
    <div className="flex min-w-0 items-center gap-2 text-[13px]" data-testid="session-indicator">
      <Avatar name={name} />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-fg">{name}</span>
        {method !== null && (
          <span className="ml-1.5 text-xs text-muted">{t.session.indicator.methods[method]}</span>
        )}
      </span>
      <SignInHelp method={method} organization={organization} />
    </div>
  )
}

function SignInHelp({
  method,
  organization,
}: {
  method: CredentialMethod | null
  organization: string | null
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const details = useRef<HTMLDetailsElement>(null)
  return (
    <details
      ref={details}
      className="static"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          setOpen(false)
          details.current?.querySelector('summary')?.focus()
        }
      }}
    >
      <summary
        aria-label={t.session.indicator.help}
        title={t.session.indicator.help}
        className="flex size-6 cursor-pointer list-none items-center justify-center rounded-full text-xs text-muted hover:bg-hover hover:text-fg [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      {/* Spans the sidebar's footer row (its positioned ancestor), so it never leaves the sidebar. */}
      <div
        className="absolute inset-x-2 bottom-full z-30 mb-1.5 space-y-2 rounded-[10px] border border-border bg-surface p-3 text-[13px] leading-relaxed break-words text-muted shadow-[var(--azd-shadow)]"
        data-testid="sign-in-help"
      >
        {method === 'pat' ? (
          <>
            <p>{t.session.indicator.patStored(organization)}</p>
            <p>
              {t.session.indicator.removeHint(
                <code className="select-all font-mono text-xs text-fg">
                  npx azdiffs config --remove {organization}
                </code>,
              )}
            </p>
          </>
        ) : (
          <>
            <p>{t.session.indicator.cliSession}</p>
            <p>
              {t.session.indicator.signOutHint(
                <code className="select-all font-mono text-xs text-fg">az logout</code>,
              )}
            </p>
          </>
        )}
      </div>
    </details>
  )
}
