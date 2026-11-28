import { type QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router'
import { NotFound } from '../app/not-found.tsx'
import { RouteError, RoutePending } from '../app/route-error.tsx'
import { QuickSwitcher } from '../features/inbox/components/quick-switcher.tsx'

export interface RouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFound,
  errorComponent: RouteError,
  pendingComponent: RoutePending,
})

/** Every page renders its own frame (app/shell.tsx); the quick switcher is global. */
function RootLayout() {
  const { queryClient } = Route.useRouteContext()
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <QuickSwitcher />
    </QueryClientProvider>
  )
}
