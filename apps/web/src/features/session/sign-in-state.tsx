import { isAzureDevOpsError } from '@azdiffs/azure-devops'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { PageMessage } from '../../app/shell.tsx'
import { useT } from '../../i18n/index.ts'
import { useProfile } from './queries.ts'
import { credentialMethod } from './session.ts'
import { isSessionError } from './session-error.ts'

/** A command as selectable text with a copy button. */
export function CopyCommand({ command }: { command: string }) {
  const t = useT()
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
        {copied ? t.session.copied : t.session.copy}
      </button>
    </div>
  )
}

function TryAgain({ onRetry }: { onRetry: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex h-8 items-center rounded-[7px] border border-border bg-raised px-3 text-[13px] font-medium text-fg hover:border-border-strong hover:bg-hover"
    >
      {t.session.tryAgain}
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
  const t = useT()
  const problems = t.session.problems
  if (isSessionError(error)) {
    switch (error.kind) {
      case 'no-launch-key':
      case 'launch-key-refused':
        return (
          <Problem title={problems.noLaunchKey.title} onRetry={onRetry}>
            <p>{problems.noLaunchKey.text}</p>
            <CopyCommand command="npx azdiffs" />
          </Problem>
        )
      case 'az-not-logged-in':
        return (
          <Problem title={problems.azNotLoggedIn.title} onRetry={onRetry}>
            <p>{problems.azNotLoggedIn.text}</p>
            <CopyCommand command="az login" />
          </Problem>
        )
      case 'az-not-installed':
        return (
          <Problem title={problems.azNotInstalled.title} onRetry={onRetry}>
            <p>{problems.azNotInstalled.text}</p>
            <CopyCommand command="az login" />
          </Problem>
        )
      case 'az-failed':
        return (
          <Problem title={problems.azFailed.title} onRetry={onRetry}>
            <p>{problems.azFailed.text}</p>
          </Problem>
        )
      case 'server-unreachable':
        return (
          <Problem title={problems.serverUnreachable.title} onRetry={onRetry}>
            <p>{problems.serverUnreachable.text}</p>
            <CopyCommand command="npx azdiffs" />
          </Problem>
        )
      case 'invalid-organization':
        return (
          <Problem title={problems.invalidOrganization.title} onRetry={onRetry}>
            <p>{problems.invalidOrganization.text}</p>
          </Problem>
        )
      case 'pat-missing':
        return (
          <Problem title={problems.patMissing.title} onRetry={onRetry}>
            <p>{problems.patMissing.text(organization)}</p>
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
    <Problem title={problems.unreachable.title} onRetry={onRetry}>
      <p className="font-mono text-xs text-danger">
        {error instanceof Error ? error.message : t.session.unknownError}
      </p>
    </Problem>
  )
}

function setupCommand(organization: string | null): string {
  return organization === null ? 'npx azdiffs setup' : `npx azdiffs setup --org ${organization}`
}

function TokenRefused({ organization, onRetry }: { organization: string; onRetry: () => void }) {
  const t = useT()
  return (
    <Problem title={t.session.problems.tokenRefused.title(organization)} onRetry={onRetry}>
      <p>{t.session.problems.tokenRefused.text}</p>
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
  const t = useT()
  const profile = useProfile()
  const who = profile.data?.displayName
  return (
    <Problem title={t.session.problems.organizationRefused.title(organization)} onRetry={onRetry}>
      <p>{t.session.problems.organizationRefused.text(who, organization)}</p>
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
