// Small pieces the Overview's sections share: the section frame, loading lines, an inline
// error with Try again, and the state icons (always next to a word, never alone).
import type { ReactNode } from 'react'
import { SMALL_BUTTON } from '../../../components/ui/controls.tsx'
import { messages, useT } from '../../../i18n/index.ts'
import { isSessionError } from '../../session/session-error.ts'

/** One block of the side rail (Reviewers, Checks, Merge, Work items, Labels). */
export function RailSection({
  title,
  testId,
  aside,
  children,
}: {
  title: string
  testId: string
  /** Right of the title: a count or a short summary. */
  aside?: ReactNode
  children: ReactNode
}) {
  const id = `rail-${testId}`
  return (
    <section aria-labelledby={id} data-testid={testId}>
      <div className="mb-2.5 flex items-baseline gap-2">
        <h2 id={id} className="text-[13px] font-medium text-muted">
          {title}
        </h2>
        {aside !== undefined && (
          <span className="ml-auto text-xs tabular-nums text-muted">{aside}</span>
        )}
      </div>
      {children}
    </section>
  )
}

export function LoadingLines({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-2 py-0.5">
      {Array.from({ length: lines }, (_, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows.
          key={index}
          className="azd-pulse h-2.5 rounded-full bg-raised"
          style={{ width: `${[78, 62, 70, 54][index % 4]}%` }}
        />
      ))}
    </div>
  )
}

export function readErrorText(error: unknown): string {
  const words = messages().overview.parts
  if (isSessionError(error)) return words.notSignedIn
  return error instanceof Error && error.message.length > 0
    ? error.message
    : words.unexpectedResponse
}

/** A request of one section failed: what happened and Try again, without blanking the page. */
export function SectionError({
  what,
  error,
  onRetry,
}: {
  what: string
  error: unknown
  onRetry(): void
}) {
  const t = useT()
  return (
    <div role="alert" className="space-y-1.5 text-[13px]">
      <p className="text-fg">
        <WarningIcon className="mr-1 inline size-3.5 align-[-2px] text-danger" />
        {what}
      </p>
      <p className="break-words text-xs text-muted">{readErrorText(error)}</p>
      <button type="button" onClick={onRetry} className={SMALL_BUTTON}>
        {t.overview.parts.tryAgain}
      </button>
    </div>
  )
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="text-[13px] text-muted">{children}</p>
}

// --- icons (decorative: every use sits next to a text label) -------------------

interface IconProps {
  className?: string
}

function Svg({ className = 'size-3.5', children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 8.5l3 3 6-7" />
    </Svg>
  )
}

export function CrossIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </Svg>
  )
}

export function ClockIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 5v3.2l2 1.3" />
    </Svg>
  )
}

/** Running: a half-filled circle (no animation). */
export function RunningIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none" />
    </Svg>
  )
}

export function CircleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5" strokeDasharray="2 2" />
    </Svg>
  )
}

export function SlashIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M4.2 11.8l7.6-7.6" />
    </Svg>
  )
}

export function WarningIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 2.5l6 11H2z" />
      <path d="M8 6.5v3M8 11.5v.01" />
    </Svg>
  )
}

export function GroupIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="11" cy="6.5" r="1.8" />
      <path d="M2.5 13c0-2 1.6-3.5 3.5-3.5s3.5 1.5 3.5 3.5M10 9.6c1.9 0 3.5 1.4 3.5 3.4" />
    </Svg>
  )
}

export function ExternalIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9.5 3.5h3v3M12.5 3.5L7.5 8.5M11 9.5v3h-7.5v-7.5h3" />
    </Svg>
  )
}
