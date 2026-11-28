// Shared controls: button styles, icon buttons, segmented radio groups, a count badge.
import {
  type ButtonHTMLAttributes,
  forwardRef,
  type KeyboardEvent,
  type ReactNode,
  useRef,
} from 'react'
import { formatNumber } from '../../i18n/format.ts'
import { useT } from '../../i18n/index.ts'

const BASE =
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[7px] text-[13px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50'

/** The one strong action of a place (inverted: light on dark, dark on light). */
export const PRIMARY_BUTTON = `${BASE} h-8 px-3 bg-primary text-primary-fg hover:opacity-90`
/** Everything else that looks like a button. */
export const SECONDARY_BUTTON = `${BASE} h-8 px-3 border border-border bg-raised text-fg hover:border-border-strong hover:bg-hover`
/** Destructive confirmation. */
export const DANGER_BUTTON = `${BASE} h-8 px-3 bg-danger text-[var(--azd-canvas)] hover:opacity-90`
/** Low-emphasis text button. */
export const GHOST_BUTTON = `${BASE} h-7 px-2 text-muted hover:bg-hover hover:text-fg`
/** Small controls inside dense rows (thread actions, inline retry). */
export const SMALL_BUTTON =
  'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-border bg-raised px-2 text-xs text-fg hover:border-border-strong hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50'

/** A text input in the interface's style. */
export const INPUT =
  'h-8 w-full rounded-[7px] border border-border bg-surface px-2.5 text-[13px] text-fg placeholder:text-muted hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The accessible name; also the tooltip unless `title` is given. */
  label: string
  children: ReactNode
  size?: 'sm' | 'md'
  /** Drawn as a bordered square (top bar) instead of a bare icon. */
  framed?: boolean
}

/** An icon-only button: accessible name and tooltip from `label`. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, children, size = 'md', framed = false, className = '', title, ...rest },
  ref,
) {
  const dimension = size === 'sm' ? 'size-7' : 'size-8'
  const frame = framed
    ? 'border border-border bg-raised hover:border-border-strong'
    : 'hover:bg-hover'
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={title ?? label}
      className={`inline-flex ${dimension} shrink-0 items-center justify-center rounded-[7px] text-muted transition-colors hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:bg-hover aria-expanded:text-fg ${frame} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
})

/** An icon-only link that leaves azdiffs (new tab, no referrer). */
export function IconLink({
  href,
  label,
  children,
  framed = false,
}: {
  href: string
  label: string
  children: ReactNode
  framed?: boolean
}) {
  const frame = framed
    ? 'border border-border bg-raised hover:border-border-strong'
    : 'hover:bg-hover'
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={label}
      title={label}
      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-[7px] text-muted transition-colors hover:text-fg ${frame}`}
    >
      {children}
    </a>
  )
}

/** A small rounded count next to a label. */
export function Count({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <span
      className="ml-1.5 text-xs font-normal tabular-nums text-muted"
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      {children}
    </span>
  )
}

export interface SegmentedChoice<T extends string> {
  value: T
  label: ReactNode
  /** Accessible name when the label is not plain text. */
  name?: string
  /** Tooltip (an icon-only label). */
  title?: string
  testId?: string
}

/**
 * A segmented control as a radio group: one tab stop, arrow keys move and select.
 * `size="lg"` is the sidebar / section switcher, `sm` the dense option rows.
 */
export function Segmented<T extends string>({
  label,
  value,
  choices,
  onChange,
  size = 'sm',
  stretch = false,
  className = '',
}: {
  label: string
  value: T
  choices: readonly SegmentedChoice<T>[]
  onChange(value: T): void
  size?: 'sm' | 'lg'
  /** Fill the width: equal parts, or (`'content'`) parts that follow their labels. */
  stretch?: boolean | 'content'
  className?: string
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = choices.findIndex((choice) => choice.value === value)
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % choices.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = (index - 1 + choices.length) % choices.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = choices.length - 1
    const target = next === null ? undefined : choices[next]
    if (next === null || target === undefined) return
    event.preventDefault()
    onChange(target.value)
    buttons.current[next]?.focus()
  }
  const height = size === 'lg' ? 'h-8 text-[13px]' : 'h-7 text-xs'
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`inline-flex items-center gap-0.5 rounded-[8px] bg-raised p-0.5 ${stretch ? 'flex w-full' : ''} ${className}`}
    >
      {choices.map((choice, index) => {
        const checked = choice.value === value
        return (
          // biome-ignore lint/a11y/useSemanticElements: a segmented control is the WAI-ARIA radio group pattern built from buttons.
          <button
            key={choice.value}
            ref={(element) => {
              buttons.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            {...(choice.name === undefined ? {} : { 'aria-label': choice.name })}
            {...(choice.title === undefined ? {} : { title: choice.title })}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(choice.value)}
            className={`inline-flex ${height} items-center justify-center rounded-[6px] px-2.5 font-medium whitespace-nowrap text-muted transition-colors hover:text-fg aria-checked:bg-[var(--azd-selected)] aria-checked:text-fg aria-checked:shadow-[0_0_0_1px_var(--azd-border)] ${stretch === 'content' ? 'flex-auto' : stretch ? 'flex-1' : ''}`}
            {...(choice.testId === undefined ? {} : { 'data-testid': choice.testId })}
          >
            {choice.label}
          </button>
        )
      })}
    </div>
  )
}

/** Initials in a circle, for people without avatars. */
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  const dimension = size === 'sm' ? 'size-5 text-[9px]' : 'size-6 text-[10px]'
  return (
    <span
      aria-hidden="true"
      className={`inline-flex ${dimension} shrink-0 items-center justify-center rounded-full bg-[var(--azd-selected)] font-semibold text-fg shadow-[0_0_0_1px_var(--azd-border)]`}
    >
      {initials(name)}
    </span>
  )
}

export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  const letters = words.length > 1 ? [words[0], words.at(-1)] : [words[0]]
  return letters
    .map((word) => (word === undefined ? '' : (Array.from(word)[0] ?? '')))
    .join('')
    .toUpperCase()
}

/** `+n −m` in the addition / deletion colors. */
export function LineCounts({
  additions,
  deletions,
  className = '',
}: {
  additions: number
  deletions: number
  className?: string
}) {
  const t = useT()
  return (
    <span
      className={`inline-flex items-baseline gap-1 font-mono text-xs tabular-nums ${className}`}
    >
      <span aria-hidden="true" className="text-added">
        +{formatNumber(additions)}
      </span>
      <span aria-hidden="true" className="text-deleted">
        −{formatNumber(deletions)}
      </span>
      <span className="sr-only">{t.common.lineCounts(additions, deletions)}</span>
    </span>
  )
}
