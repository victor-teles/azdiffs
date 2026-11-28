import type { ReactNode } from 'react'
import { RoutePending } from '../../app/route-error.tsx'
import { useCurrentUser } from './queries.ts'
import { SessionProblem } from './sign-in-state.tsx'

/**
 * Renders its children once the organization recognizes the signed-in user; otherwise
 * the matching sign-in state with a Try again button.
 */
export function SessionGate({
  organization,
  children,
}: {
  organization: string
  children: ReactNode
}) {
  const user = useCurrentUser(organization)
  if (user.isPending) return <RoutePending />
  if (user.isError) {
    return (
      <SessionProblem
        error={user.error}
        organization={organization}
        onRetry={() => void user.refetch()}
      />
    )
  }
  return children
}
