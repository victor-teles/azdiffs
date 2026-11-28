import type { ErrorComponentProps } from '@tanstack/react-router'
import { SECONDARY_BUTTON } from '../components/ui/controls.tsx'
import { useT } from '../i18n/index.ts'
import { PageMessage, PlainPage } from './shell.tsx'

export function RouteError({ error, reset }: ErrorComponentProps) {
  const t = useT()
  const message = error instanceof Error ? error.message : t.common.unknownError
  return (
    <PlainPage>
      <PageMessage title={t.common.routeError.title}>
        <p className="font-mono text-xs text-danger">{message}</p>
        <button type="button" onClick={reset} className={SECONDARY_BUTTON}>
          {t.common.tryAgain}
        </button>
      </PageMessage>
    </PlainPage>
  )
}

export function RoutePending() {
  const t = useT()
  return (
    <div className="flex items-center gap-2 px-6 py-5 text-[13px] text-muted" role="status">
      <span aria-hidden="true" className="azd-pulse size-1.5 rounded-full bg-muted" />
      {t.common.loading}
    </div>
  )
}
