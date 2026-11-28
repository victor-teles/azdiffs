// "3 / 4 viewed" with a small ring (pulls.review), in the review top bar.
import { useT } from '../../../i18n/index.ts'

export function ViewedProgress({ viewed, total }: { viewed: number; total: number }) {
  const t = useT()
  const radius = 6
  const circumference = 2 * Math.PI * radius
  const fraction = total === 0 ? 0 : viewed / total
  const done = total > 0 && viewed === total
  return (
    <span
      className="flex h-8 shrink-0 items-center gap-2 rounded-[7px] px-2 text-[13px] text-muted"
      data-testid="viewed-count"
      title={t.files.viewedProgress.title(viewed, total)}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 -rotate-90">
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="var(--azd-border-strong)"
          strokeWidth="2"
        />
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke={done ? 'var(--azd-added)' : 'var(--azd-fg)'}
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${fraction * circumference} ${circumference}`}
          className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
        />
      </svg>
      <span className="tabular-nums">
        <span className="font-medium text-fg">{viewed}</span> / {total}
        <span className="ml-1">{t.files.viewedProgress.word}</span>
      </span>
    </span>
  )
}
