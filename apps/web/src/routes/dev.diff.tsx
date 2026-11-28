import { createFileRoute, notFound } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { RoutePending } from '../app/route-error.tsx'

// A constant `false` in the published build, so the fixture chunk is never emitted.
const DiffFixture = __AZDIFFS_FIXTURES__ ? lazy(() => import('../dev/diff-fixture.tsx')) : null

export const Route = createFileRoute('/dev/diff')({
  beforeLoad: () => {
    if (!__AZDIFFS_FIXTURES__) throw notFound()
  },
  component: DevDiffPage,
})

function DevDiffPage() {
  if (DiffFixture === null) return null
  return (
    <Suspense fallback={<RoutePending />}>
      <DiffFixture />
    </Suspense>
  )
}
