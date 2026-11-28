import type { ReactNode } from 'react'

/** A link that leaves azdiffs: new tab, no referrer, no opener. */
export function ExternalLink({
  href,
  children,
  className = 'text-accent hover:underline',
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={className}>
      {children}
    </a>
  )
}
