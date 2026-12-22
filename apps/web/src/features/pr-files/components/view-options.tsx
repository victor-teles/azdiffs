// The review top bar's "View options" popover: layout, long lines, whitespace changes,
// the syntax theme, which comments show, which changes are compared (all, or since an
// earlier update), and the saved review point.
import type { Iteration } from '@azdiffs/azure-devops'
import { type ReactNode, useId } from 'react'
import { IconButton, Segmented } from '../../../components/ui/controls.tsx'
import { KeyboardIcon, SlidersIcon } from '../../../components/ui/icons.tsx'
import { Popover } from '../../../components/ui/menu.tsx'
import { type Messages, useT } from '../../../i18n/index.ts'
import type { SyntaxTheme, ThemeMode } from '../../../lib/diffs/syntax-themes.ts'
import { absoluteTime } from '../../../lib/relative-time.ts'
import type { CommentFilter } from '../diff-items.ts'
import type { DiffStyle, Overflow, Whitespace } from '../view-state.ts'

export interface ViewOptionsProps {
  /** A single commit: no comparison picker and no comment filter. */
  readOnly?: boolean
  diffStyle: DiffStyle
  onDiffStyleChange(style: DiffStyle): void
  overflow: Overflow
  onOverflowChange(overflow: Overflow): void
  whitespace: Whitespace
  onWhitespaceChange(whitespace: Whitespace): void
  iterations: readonly Iteration[]
  since: number | null
  onSinceChange(since: number | null): void
  /** The saved review point, under the comparison it can open. */
  reviewPoint: ReactNode | null
  commentFilter: CommentFilter
  onCommentFilterChange(filter: CommentFilter): void
  /** The syntax themes of the color mode in effect, and that mode's choice. */
  themes: readonly Pick<SyntaxTheme, 'id' | 'label' | 'family'>[]
  theme: string
  themeMode: ThemeMode
  onThemeChange(id: string): void
  /** The label of a theme that could not be loaded, or null. */
  themeProblem: string | null
  onShowHelp(): void
}

const SELECT =
  'h-7 w-full min-w-0 rounded-md border border-border bg-raised px-1.5 text-xs text-fg hover:border-border-strong focus:border-[var(--azd-focus)] focus:outline-none'

export function ViewOptions(props: ViewOptionsProps) {
  const t = useT()
  const words = t.files.viewOptions
  const latest = props.iterations.at(-1)
  const earlier = props.iterations.filter(
    (iteration) => latest !== undefined && iteration.id < latest.id,
  )
  return (
    <Popover
      label={words.label}
      testId="view-options"
      trigger={(trigger) => (
        <IconButton
          {...trigger}
          ref={trigger.ref}
          label={words.label}
          framed={true}
          data-testid="view-options-button"
        >
          <SlidersIcon />
        </IconButton>
      )}
    >
      <div className="space-y-3.5">
        {!props.readOnly && (
          <Row label={words.changes}>
            <select
              aria-label={words.changes}
              value={props.since ?? ''}
              onChange={(event) => {
                const value = event.currentTarget.value
                props.onSinceChange(value === '' ? null : Number(value))
              }}
              className={SELECT}
              data-testid="since-select"
            >
              <option value="">{words.allChanges}</option>
              {[...earlier].reverse().map((iteration) => (
                <option key={iteration.id} value={iteration.id}>
                  {sinceLabel(iteration, t)}
                </option>
              ))}
            </select>
          </Row>
        )}
        {props.reviewPoint}
        <Row label={words.layout}>
          <Segmented<DiffStyle>
            label={words.layout}
            value={props.diffStyle}
            onChange={props.onDiffStyleChange}
            stretch={true}
            choices={[
              { value: 'split', label: words.split },
              { value: 'unified', label: words.unified },
            ]}
          />
        </Row>
        <Row label={words.longLines}>
          <Segmented<Overflow>
            label={words.longLines}
            value={props.overflow}
            onChange={props.onOverflowChange}
            stretch={true}
            choices={[
              { value: 'scroll', label: words.scroll },
              { value: 'wrap', label: words.wrap },
            ]}
          />
        </Row>
        <Row label={words.whitespace}>
          <Segmented<Whitespace>
            label={words.whitespace}
            value={props.whitespace}
            onChange={props.onWhitespaceChange}
            stretch={true}
            choices={[
              { value: 'show', label: words.showWhitespace },
              { value: 'hide', label: words.hideWhitespace },
            ]}
          />
        </Row>
        <SyntaxThemeRow {...props} />
        {!props.readOnly && (
          <Row label={words.comments}>
            <Segmented<CommentFilter>
              label={words.comments}
              value={props.commentFilter}
              onChange={props.onCommentFilterChange}
              stretch={true}
              choices={[
                { value: 'all', label: words.all },
                { value: 'active', label: words.active },
                { value: 'hidden', label: words.hidden },
              ]}
            />
          </Row>
        )}
        <div className="border-t border-border pt-2.5">
          <button
            type="button"
            onClick={props.onShowHelp}
            className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-xs text-muted hover:bg-hover hover:text-fg"
          >
            <KeyboardIcon className="size-3.5" />
            {words.shortcuts}
            <kbd className="ml-auto rounded border border-border px-1 font-mono text-[11px]">?</kbd>
          </button>
        </div>
      </div>
    </Popover>
  )
}

function SyntaxThemeRow({
  themes,
  theme,
  themeMode,
  onThemeChange,
  themeProblem,
}: ViewOptionsProps) {
  const words = useT().files.viewOptions
  const hintId = useId()
  const groups = [
    { label: words.pierreThemes, themes: themes.filter((entry) => entry.family === 'pierre') },
    { label: words.moreThemes, themes: themes.filter((entry) => entry.family === 'other') },
  ]
  return (
    <div className="space-y-1">
      <Row label={words.syntaxTheme}>
        <select
          aria-label={words.syntaxTheme}
          aria-describedby={hintId}
          value={theme}
          onChange={(event) => onThemeChange(event.currentTarget.value)}
          className={SELECT}
          data-testid="syntax-theme-select"
        >
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.themes.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Row>
      <p id={hintId} className="pl-[calc(5.5rem+0.5rem)] text-xs text-muted">
        {themeMode === 'dark' ? words.themeForDark : words.themeForLight}
      </p>
      {themeProblem !== null && (
        <p
          role="alert"
          className="pl-[calc(5.5rem+0.5rem)] text-xs text-danger"
          data-testid="syntax-theme-problem"
        >
          {words.themeLoadFailed(themeProblem)}
        </p>
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
      <span aria-hidden="true" className="text-xs text-muted">
        {label}
      </span>
      {children}
    </div>
  )
}

function sinceLabel(iteration: Iteration, t: Messages): string {
  const date = absoluteTime(iteration.createdDate)
  const who = iteration.author?.displayName
  return [t.files.viewOptions.since(iteration.id), date, who]
    .filter((part) => part !== undefined && part.length > 0)
    .join(' · ')
}
