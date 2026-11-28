// The sidebar's footer: who is signed in, how, and how to sign out.
import { useParams } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Avatar } from '../../components/ui/controls.tsx'
import { useAccountLevelCalls } from '../inbox/queries.ts'
import { useCurrentUser, useProfile } from './queries.ts'
import { credentialMethod } from './session.ts'
import type { CredentialMethod } from './token-holder.ts'

const METHOD_LABELS: Record<CredentialMethod, string> = {
  'azure-cli': 'via Azure CLI',
  pat: 'via PAT',
}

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
  return (
    <div className="flex min-w-0 items-center gap-2 text-[13px]" data-testid="session-indicator">
      <Avatar name={name} />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-fg">{name}</span>
        {method !== null && (
          <span className="ml-1.5 text-xs text-muted">{METHOD_LABELS[method]}</span>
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
  const [open, setOpen] = useState(false)
  const details = useRef<HTMLDetailsElement>(null)
  return (
    <details
      ref={details}
      className="relative"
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
        aria-label="Sign-in help"
        title="Sign-in help"
        className="flex size-6 cursor-pointer list-none items-center justify-center rounded-full text-xs text-muted hover:bg-hover hover:text-fg [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      <div className="absolute right-0 bottom-8 z-30 w-72 space-y-2 rounded-[10px] border border-border bg-surface p-3 text-[13px] leading-relaxed text-muted shadow-[var(--azd-shadow)]">
        {method === 'pat' ? (
          <>
            <p>
              azdiffs signs in to {organization} with a Personal Access Token stored on this
              computer.
            </p>
            <p>
              To remove it, run{' '}
              <code className="select-all font-mono text-xs text-fg">
                npx azdiffs config --remove {organization}
              </code>{' '}
              in a terminal.
            </p>
          </>
        ) : (
          <>
            <p>azdiffs signs in with your Azure CLI session. Nothing is stored by azdiffs.</p>
            <p>
              To sign out, run{' '}
              <code className="select-all font-mono text-xs text-fg">az logout</code> in a terminal.
            </p>
          </>
        )}
      </div>
    </details>
  )
}
