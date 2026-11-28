// A ```suggestion block as a "Suggested change" box: the anchored lines (removed) against
// the suggestion (added), each row marked with − / + and a hidden word, plus Copy. Without
// the anchored lines it shows the suggested text only.
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { CheckIcon, CopyIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { suggestionRows } from '../suggestions.ts'

export function SuggestedChange({
  original,
  suggestion,
  where,
  children,
}: {
  /** The anchored lines now; null when they cannot be known (no diff is shown). */
  original: readonly string[] | null
  suggestion: readonly string[]
  /** "Line 30", "Lines 30–32", shown next to the title when known. */
  where?: string | null
  /** Apply controls and notes, under the rows. */
  children?: ReactNode
}) {
  const words = useT().review.suggestion
  const rows =
    original === null
      ? suggestion.map((text) => ({ kind: 'added' as const, text }))
      : suggestionRows(original, suggestion)
  const deletesOnly = original !== null && suggestion.length === 0
  return (
    <figure
      className="my-1.5 overflow-hidden rounded-[8px] border border-border bg-canvas"
      data-testid="suggested-change"
      data-diff={original === null ? 'false' : 'true'}
    >
      <figcaption className="flex min-w-0 items-center gap-2 border-b border-border bg-header px-2.5 py-1 text-xs">
        <span className="font-medium text-fg">{words.title}</span>
        {where !== null && where !== undefined && original !== null && (
          <span className="truncate text-muted tabular-nums">{where}</span>
        )}
        {deletesOnly && <span className="text-muted">{words.deletesLines}</span>}
        <span className="ml-auto">
          <CopyButton text={suggestion.join('\n')} />
        </span>
      </figcaption>
      {rows.length === 0 ? (
        <p className="px-2.5 py-1.5 text-xs text-muted">{words.empty}</p>
      ) : (
        <div className="overflow-x-auto py-1 font-mono text-xs leading-5 [tab-size:4]">
          {rows.map((row, index) => (
            <div
              // Rows are positional: the same text may appear twice.
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own.
              key={index}
              className={`flex min-w-max ${
                original === null ? '' : row.kind === 'removed' ? 'bg-deleted/12' : 'bg-added/12'
              }`}
              data-row={original === null ? 'text' : row.kind}
            >
              {original !== null && (
                <span
                  aria-hidden="true"
                  className={`w-6 shrink-0 select-none text-center ${row.kind === 'removed' ? 'text-deleted' : 'text-added'}`}
                >
                  {row.kind === 'removed' ? '−' : '+'}
                </span>
              )}
              {original !== null && (
                <span className="sr-only">
                  {row.kind === 'removed' ? words.removed : words.added}
                </span>
              )}
              <span className={`whitespace-pre pr-3 text-fg ${original === null ? 'pl-2.5' : ''}`}>
                {row.text.length === 0 ? ' ' : row.text}
              </span>
            </div>
          ))}
        </div>
      )}
      {children !== undefined && children !== null && (
        <div className="border-t border-border px-2.5 py-1.5">{children}</div>
      )}
    </figure>
  )
}

function CopyButton({ text }: { text: string }) {
  const words = useT().review.suggestion
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 1500)
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted hover:bg-hover hover:text-fg"
      title={words.copyTitle}
    >
      {state === 'copied' ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      <span aria-live="polite">
        {state === 'copied' ? words.copied : state === 'failed' ? words.copyFailed : words.copy}
      </span>
    </button>
  )
}
