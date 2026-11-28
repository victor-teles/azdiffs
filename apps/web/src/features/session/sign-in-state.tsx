import { isAzureDevOpsError } from '@azdiffs/azure-devops'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { PageMessage } from '../../app/shell.tsx'
import { useProfile } from './queries.ts'
import { credentialMethod } from './session.ts'
import { isSessionError } from './session-error.ts'

/** A command as selectable text with a copy button. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="flex items-stretch gap-2">
      <code className="block flex-1 select-all overflow-x-auto whitespace-pre rounded-[7px] border border-border bg-raised px-3 py-2 font-mono text-xs text-fg">
        {command}
      </code>
      <button
        type="button"
        onClick={() => void copy()}
        className="shrink-0 rounded-[7px] border border-border bg-raised px-3 text-xs font-medium text-fg hover:border-border-strong hover:bg-hover"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

function TryAgain({ onRetry }: { onRetry: () => void }) {
  return (
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex h-8 items-center rounded-[7px] border border-border bg-raised px-3 text-[13px] font-medium text-fg hover:border-border-strong hover:bg-hover"
    >
      Try again
    </button>
  )
}

interface SessionProblemProps {
  error: unknown
  /** The organization being opened, or null on account-level pages. */
  organization: string | null
  onRetry: () => void
  /** `inline` renders a panel inside another page instead of a whole page. */
  variant?: 'page' | 'inline'
}

/** The sign-in state for a failed session or identity request. */
export function SessionProblem({ variant = 'page', ...props }: SessionProblemProps) {
  return (
    <ProblemVariant.Provider value={variant}>
      <SessionProblemBody {...props} />
    </ProblemVariant.Provider>
  )
}

const ProblemVariant = createContext<'page' | 'inline'>('page')

function SessionProblemBody({
  error,
  organization,
  onRetry,
}: Omit<SessionProblemProps, 'variant'>) {
  if (isSessionError(error)) {
    switch (error.kind) {
      case 'no-launch-key':
      case 'launch-key-refused':
        return (
          <Problem title="Open azdiffs from your terminal" onRetry={onRetry}>
            <p>This page needs to be opened by the azdiffs command, which signs it in.</p>
            <CopyCommand command="npx azdiffs" />
          </Problem>
        )
      case 'az-not-logged-in':
        return (
          <Problem title="Azure CLI session ended" onRetry={onRetry}>
            <p>Run az login in a terminal, then try again.</p>
            <CopyCommand command="az login" />
          </Problem>
        )
      case 'az-not-installed':
        return (
          <Problem title="Azure CLI not found" onRetry={onRetry}>
            <p>Install the Azure CLI (https://aka.ms/azure-cli), run az login, then try again.</p>
            <CopyCommand command="az login" />
          </Problem>
        )
      case 'az-failed':
        return (
          <Problem title="The Azure CLI could not sign in" onRetry={onRetry}>
            <p>Check the terminal running azdiffs for the Azure CLI error, then try again.</p>
          </Problem>
        )
      case 'server-unreachable':
        return (
          <Problem title="azdiffs is not running" onRetry={onRetry}>
            <p>azdiffs is no longer running. Start it again with npx azdiffs.</p>
            <CopyCommand command="npx azdiffs" />
          </Problem>
        )
      case 'invalid-organization':
        return (
          <Problem title="Not an organization name" onRetry={onRetry}>
            <p>Azure DevOps organization names use letters, digits and hyphens.</p>
          </Problem>
        )
      case 'pat-missing':
        return (
          <Problem title="No token stored" onRetry={onRetry}>
            <p>
              {organization ?? 'This organization'} is set up to sign in with a Personal Access
              Token, but none is stored. Run setup again, then try again.
            </p>
            <CopyCommand command={setupCommand(organization)} />
          </Problem>
        )
      case 'account-unavailable':
        // Expected when every saved organization uses a PAT: nothing to fix.
        return null
    }
  }

  if (organization !== null && isAzureDevOpsError(error, 'unauthorized')) {
    // A PAT cannot ask app.vssps.visualstudio.com who is signed in; say what to do instead.
    if (credentialMethod(organization) === 'pat') {
      return <TokenRefused organization={organization} onRetry={onRetry} />
    }
    return <OrganizationRefused organization={organization} onRetry={onRetry} />
  }

  return (
    <Problem title="Could not reach Azure DevOps" onRetry={onRetry}>
      <p className="font-mono text-xs text-danger">
        {error instanceof Error ? error.message : 'Unknown error'}
      </p>
    </Problem>
  )
}

function setupCommand(organization: string | null): string {
  return organization === null ? 'npx azdiffs setup' : `npx azdiffs setup --org ${organization}`
}

function TokenRefused({ organization, onRetry }: { organization: string; onRetry: () => void }) {
  return (
    <Problem title={`${organization} did not accept the token`} onRetry={onRetry}>
      <p>Your token expired or was revoked. Run: npx azdiffs setup</p>
      <CopyCommand command={setupCommand(organization)} />
    </Problem>
  )
}

function OrganizationRefused({
  organization,
  onRetry,
}: {
  organization: string
  onRetry: () => void
}) {
  const profile = useProfile()
  const who = profile.data?.displayName
  return (
    <Problem title={`No access to ${organization}`} onRetry={onRetry}>
      <p>
        {who === undefined ? 'Signed in' : `Signed in as ${who}`}, but this account cannot access{' '}
        {organization}. If it belongs to another tenant, restart with npx azdiffs --tenant
        &lt;tenant&gt;.
      </p>
      <CopyCommand command="npx azdiffs --tenant <tenant>" />
    </Problem>
  )
}

function Problem({
  title,
  onRetry,
  children,
}: {
  title: string
  onRetry: () => void
  children: ReactNode
}) {
  const variant = useContext(ProblemVariant)
  const body = (
    <>
      <div role="alert" className="space-y-3">
        {children}
      </div>
      <TryAgain onRetry={onRetry} />
    </>
  )
  if (variant === 'page') return <PageMessage title={title}>{body}</PageMessage>
  return (
    <section className="space-y-3 rounded-[10px] border border-border bg-surface p-4 text-[13px] text-muted">
      <h2 className="text-[14px] font-semibold text-fg-strong">{title}</h2>
      {body}
    </section>
  )
}
