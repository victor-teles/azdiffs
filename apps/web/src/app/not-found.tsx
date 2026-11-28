import { Link } from '@tanstack/react-router'
import { PageMessage, PlainPage } from './shell.tsx'

export function NotFound() {
  return (
    <PlainPage>
      <PageMessage title="Page not found">
        <p>Nothing lives at this address.</p>
        <p>
          <Link to="/" className="text-accent hover:underline">
            Go to the home page
          </Link>
        </p>
      </PageMessage>
    </PlainPage>
  )
}
