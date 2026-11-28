import type { ErrorComponentProps } from '@tanstack/react-router'
import { SECONDARY_BUTTON } from '../components/ui/controls.tsx'
import { PageMessage, PlainPage } from './shell.tsx'

export function RouteError({ error, reset }: ErrorComponentProps) {
  const message = error instanceof Error ? error.message : 'Unknown error'
  return (
    <PlainPage>
      <PageMessage title="Something went wrong">
        <p className="font-mono text-xs text-danger">{message}</p>
        <button type="button" onClick={reset} className={SECONDARY_BUTTON}>
          Try again
        </button>
      </PageMessage>
    </PlainPage>
  )
}

export function RoutePending() {
  return (
    <div className="flex items-center gap-2 px-6 py-5 text-[13px] text-muted" role="status">
      <span aria-hidden="true" className="azd-pulse size-1.5 rounded-full bg-muted" />
      Loading…
    </div>
  )
}
