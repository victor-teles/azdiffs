// The interface's icons: 16×16 strokes, decorative (aria-hidden). Every use sits next to
// text or inside a control with an accessible name.
import type { ReactNode } from 'react'

export interface IconProps {
  className?: string
}

function Icon({
  className = 'size-4',
  children,
  filled = false,
}: IconProps & { children: ReactNode; filled?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`shrink-0 ${className}`}
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export const SearchIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="7" cy="7" r="4.25" />
    <path d="M10.25 10.25L13.5 13.5" />
  </Icon>
)

export const ExternalIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9.5 2.75h3.75V6.5M13.25 2.75L7.5 8.5M11.75 9.5v3.25a.5.5 0 0 1-.5.5h-8a.5.5 0 0 1-.5-.5v-8a.5.5 0 0 1 .5-.5H6.5" />
  </Icon>
)

export const ChevronDownIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.5 6.25L8 9.75l3.5-3.5" />
  </Icon>
)

export const ChevronRightIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6.25 4.5L9.75 8l-3.5 3.5" />
  </Icon>
)

export const ChevronLeftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9.75 4.5L6.25 8l3.5 3.5" />
  </Icon>
)

export const ChevronUpIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.5 9.75L8 6.25l3.5 3.5" />
  </Icon>
)

export const CheckIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Icon>
)

export const PlusIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 3.25v9.5M3.25 8h9.5" />
  </Icon>
)

export const CloseIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
  </Icon>
)

export const CopyIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="5.25" y="5.25" width="8" height="8" rx="1.75" />
    <path d="M10.75 5.25V4a1.25 1.25 0 0 0-1.25-1.25H4A1.25 1.25 0 0 0 2.75 4v5.5A1.25 1.25 0 0 0 4 10.75h1.25" />
  </Icon>
)

export const MoreIcon = (props: IconProps) => (
  <Icon {...props} filled>
    <circle cx="3.5" cy="8" r="1.25" />
    <circle cx="8" cy="8" r="1.25" />
    <circle cx="12.5" cy="8" r="1.25" />
  </Icon>
)

export const SlidersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.75 5h4.5M10.25 5h3M2.75 11h2M7.75 11h5.5" />
    <circle cx="8.75" cy="5" r="1.5" />
    <circle cx="6.25" cy="11" r="1.5" />
  </Icon>
)

export const PullRequestIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="4.5" cy="3.75" r="1.5" />
    <circle cx="4.5" cy="12.25" r="1.5" />
    <circle cx="11.5" cy="12.25" r="1.5" />
    <path d="M4.5 5.25v5.5M11.5 10.75V6.5a2 2 0 0 0-2-2H7.25M8.75 3l-1.5 1.5 1.5 1.5" />
  </Icon>
)

export const MergedIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="4.5" cy="3.75" r="1.5" />
    <circle cx="4.5" cy="12.25" r="1.5" />
    <circle cx="11.5" cy="8" r="1.5" />
    <path d="M4.5 5.25v5.5M4.5 5.5c0 1.75 1.5 2.5 3 2.5H10" />
  </Icon>
)

export const ClosedPullRequestIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="4.5" cy="3.75" r="1.5" />
    <circle cx="4.5" cy="12.25" r="1.5" />
    <circle cx="11.5" cy="12.25" r="1.5" />
    <path d="M4.5 5.25v5.5M11.5 7.5v3.25M10 3l3 3M13 3l-3 3" />
  </Icon>
)

export const DraftPullRequestIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="4.5" cy="3.75" r="1.5" />
    <circle cx="4.5" cy="12.25" r="1.5" />
    <circle cx="11.5" cy="12.25" r="1.5" />
    <path d="M4.5 5.25v5.5M11.5 4v.01M11.5 7.25v.01" />
  </Icon>
)

export const CommitIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="2.5" />
    <path d="M1.75 8h3.75M10.5 8h3.75" />
  </Icon>
)

export const FilesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 2.75v8.5a1 1 0 0 0 1 1h2.25M3 6.25h3.25" />
    <rect x="7.25" y="4.75" width="5.75" height="3" rx="1" />
    <rect x="7.25" y="10.25" width="5.75" height="3" rx="1" />
  </Icon>
)

export const CommentIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.75 4a1.25 1.25 0 0 1 1.25-1.25h8A1.25 1.25 0 0 1 13.25 4v5.5A1.25 1.25 0 0 1 12 10.75H7.5l-3 2.5v-2.5H4A1.25 1.25 0 0 1 2.75 9.5z" />
  </Icon>
)

export const CommentPlusIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.75 4a1.25 1.25 0 0 1 1.25-1.25h8A1.25 1.25 0 0 1 13.25 4v5.5A1.25 1.25 0 0 1 12 10.75H7.5l-3 2.5v-2.5H4A1.25 1.25 0 0 1 2.75 9.5z" />
    <path d="M8 4.75v4M6 6.75h4" />
  </Icon>
)

export const SidebarIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="2" />
    <path d="M6.25 2.75v10.5" />
  </Icon>
)

export const KeyboardIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="1.75" y="3.75" width="12.5" height="8.5" rx="1.75" />
    <path d="M4.5 6.5h.01M7 6.5h.01M9.5 6.5h.01M12 6.5h.01M5.5 9.5h5" />
  </Icon>
)

export const ArrowLeftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12.75 8H3.5M7.25 4.25L3.5 8l3.75 3.75" />
  </Icon>
)

export const BranchIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="4.5" cy="3.75" r="1.5" />
    <circle cx="4.5" cy="12.25" r="1.5" />
    <circle cx="11.5" cy="5.25" r="1.5" />
    <path d="M4.5 5.25v5.5M11.5 6.75c0 2.5-2 3-4 3.5-1.5.4-3 .75-3 2" />
  </Icon>
)

export const InboxIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.25 9.25l1.6-5.1a1 1 0 0 1 .95-.7h6.4a1 1 0 0 1 .95.7l1.6 5.1V12a1 1 0 0 1-1 1H3.25a1 1 0 0 1-1-1z" />
    <path d="M2.25 9.25H5.5l.75 1.5h3.5l.75-1.5h3.25" />
  </Icon>
)

export const LinkIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2.1-2.1a2.75 2.75 0 0 0-3.9-3.9l-.6.6M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2.1 2.1a2.75 2.75 0 0 0 3.9 3.9l.6-.6" />
  </Icon>
)

/** Two branches meeting at one point: a merge conflict. */
export const ConflictIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="4" cy="3.5" r="1.5" />
    <circle cx="12" cy="3.5" r="1.5" />
    <path d="M4 5c0 3 4 3 4 6.5M12 5c0 3-4 3-4 6.5" />
    <path d="M6.75 13.5h2.5" />
  </Icon>
)

export const PencilIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M10.75 2.75l2.5 2.5-7.5 7.5-3.25.75.75-3.25z" />
    <path d="M9.25 4.25l2.5 2.5" />
  </Icon>
)

export const UndoIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5.5 3.75L2.75 6.5 5.5 9.25" />
    <path d="M2.75 6.5h6.5a3.75 3.75 0 0 1 0 7.5H7" />
  </Icon>
)

/** Two arrows in opposite directions: swap an order. */
export const SwapIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.5 2.75v10M2.25 5L4.5 2.75 6.75 5M11.5 13.25v-10M9.25 11l2.25 2.25L13.75 11" />
  </Icon>
)

/** A small four-point spark: something azdiffs can do for you (always reviewed). */
export const SparkIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 2.25c.4 2.9 1.85 4.35 4.75 4.75-2.9.4-4.35 1.85-4.75 4.75-.4-2.9-1.85-4.35-4.75-4.75C6.15 6.6 7.6 5.15 8 2.25z" />
  </Icon>
)

export const InfoIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7.25v4M8 4.9v.1" />
  </Icon>
)

/** A small status glyph for a changed file; always used with a text label. */
export function ChangeGlyph({
  change,
  className = 'size-3.5',
}: {
  change: 'added' | 'modified' | 'deleted' | 'renamed'
  className?: string
}) {
  return (
    <Icon className={className}>
      <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="3" />
      {change === 'added' && <path d="M8 5.25v5.5M5.25 8h5.5" />}
      {change === 'deleted' && <path d="M5.25 8h5.5" />}
      {change === 'modified' && <circle cx="8" cy="8" r="1.75" fill="currentColor" stroke="none" />}
      {change === 'renamed' && <path d="M5.25 8h5.25M8.5 5.75L10.75 8 8.5 10.25" />}
    </Icon>
  )
}

export const GlobeIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M2.25 8h11.5M8 2.25c1.6 1.6 2.4 3.5 2.4 5.75S9.6 12.15 8 13.75C6.4 12.15 5.6 10.25 5.6 8S6.4 3.85 8 2.25Z" />
  </Icon>
)
