// The application frame every page uses: a full-height sidebar on the left (inbox, or the
// review sidebar), a 52px top bar, and the page's main area.
import { Link } from '@tanstack/react-router'
import type { CSSProperties, ReactNode } from 'react'
import { SessionIndicator } from '../features/session/session-indicator.tsx'
import { useT } from '../i18n/index.ts'
import { LanguageMenu } from '../i18n/language-menu.tsx'

export function AppFrame({
  sidebar,
  sidebarLabel,
  sidebarWidth = 260,
  sidebarId,
  afterSidebar,
  topBar,
  children,
}: {
  /** Absent: no sidebar (it may have been hidden by the reviewer). */
  sidebar?: ReactNode
  sidebarLabel?: string
  sidebarWidth?: number
  sidebarId?: string
  /** Rendered between the sidebar and the main column (a resize handle). */
  afterSidebar?: ReactNode
  topBar?: ReactNode
  children: ReactNode
}) {
  const t = useT()
  return (
    <div className="flex h-full min-h-0 bg-canvas">
      {sidebar !== undefined && (
        <aside
          aria-label={sidebarLabel ?? t.common.sidebar}
          {...(sidebarId === undefined ? {} : { id: sidebarId })}
          className="flex h-full min-h-0 shrink-0 flex-col border-r border-border bg-sidebar"
          style={{ width: sidebarWidth } satisfies CSSProperties}
        >
          {sidebar}
        </aside>
      )}
      {afterSidebar}
      <div className="flex h-full min-w-0 flex-1 flex-col">
        {topBar !== undefined && (
          <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-border px-4">
            {topBar}
          </header>
        )}
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </div>
    </div>
  )
}

/** The sidebar's skeleton: a top row, the body (scrolls by itself), the signed-in user. */
export function SidebarLayout({ top, children }: { top?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[52px] shrink-0 items-center gap-2 px-3">{top ?? <Brand />}</div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {/* Positioned: the sign-in help opens over this whole row, inside the sidebar. */}
      <div className="relative flex shrink-0 items-center gap-2 border-t border-border px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <SessionIndicator />
        </div>
        <LanguageMenu />
      </div>
    </div>
  )
}

/** The product mark: a link home. */
export function Brand() {
  return (
    <Link
      to="/"
      className="flex h-8 items-center gap-2 rounded-[7px] px-1.5 text-[14px] font-semibold tracking-tight text-fg-strong hover:bg-hover"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-[18px]">
        <rect x="1" y="1" width="18" height="18" rx="5" fill="currentColor" />
        <path
          d="M6 7.5h5M6 12.5h8M13.5 5v5"
          stroke="var(--azd-canvas)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
      azdiffs
    </Link>
  )
}

/** A page with no sidebar content of its own (not found, errors). */
export function PlainPage({ children }: { children: ReactNode }) {
  return (
    <AppFrame
      sidebar={
        <SidebarLayout>
          <span />
        </SidebarLayout>
      }
    >
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </AppFrame>
  )
}

export function PageMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-xl px-6 py-20">
      <h1 className="mb-3 text-xl font-semibold tracking-tight text-fg-strong">{title}</h1>
      <div className="space-y-3 text-[14px] leading-relaxed text-muted">{children}</div>
    </section>
  )
}

/** Breadcrumb parts separated by a slash, as in the top bar. */
export function Breadcrumbs({ children }: { children: ReactNode }) {
  const t = useT()
  return (
    <nav aria-label={t.common.breadcrumb} className="flex min-w-0 items-center gap-2 text-[13px]">
      {children}
    </nav>
  )
}

export function BreadcrumbSeparator() {
  return (
    <span aria-hidden="true" className="text-muted/60">
      /
    </span>
  )
}
