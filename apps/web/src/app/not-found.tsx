import { Link } from '@tanstack/react-router'
import { useT } from '../i18n/index.ts'
import { PageMessage, PlainPage } from './shell.tsx'

export function NotFound() {
  const t = useT()
  return (
    <PlainPage>
      <PageMessage title={t.common.notFound.title}>
        <p>{t.common.notFound.text}</p>
        <p>
          <Link to="/" className="text-accent hover:underline">
            {t.common.notFound.home}
          </Link>
        </p>
      </PageMessage>
    </PlainPage>
  )
}
