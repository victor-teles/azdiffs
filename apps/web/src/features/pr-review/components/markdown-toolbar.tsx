// The composer's formatting toolbar: icon buttons with names and shortcut tooltips, one
// tab stop (arrow keys move between buttons). Buttons do not take focus from the text on
// click, so the selection they act on stays.
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useRef, useState } from 'react'
import { LinkIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import type { LineAction, WrapAction } from '../markdown-editing.ts'

export type ToolbarAction =
  | WrapAction
  | LineAction
  | 'code-block'
  | 'link'
  | 'suggestion'
  /** Opens the file picker (Plan 017). */
  | 'image'

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')

interface Shortcut {
  /** `event.key` (lower case) for letters, `event.code` for digits and punctuation. */
  key?: string
  code?: string
  shift: boolean
  /** As written in a tooltip after the modifier, for example `B` or `Shift+8`. */
  label: string
}

interface ToolbarItem {
  /** Also names its words (`t.review.toolbar`). */
  action: ToolbarAction
  shortcut: Shortcut | null
  icon: ReactNode
}

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

const GROUPS: readonly (readonly ToolbarItem[])[] = [
  [
    {
      action: 'heading',
      shortcut: null,
      icon: (
        <Glyph>
          <path d="M4 3v10M12 3v10M4 8h8" />
        </Glyph>
      ),
    },
    {
      action: 'bold',
      shortcut: { key: 'b', shift: false, label: 'B' },
      icon: (
        <Glyph>
          <path
            strokeWidth="1.9"
            d="M5 3h3.75a2.5 2.5 0 0 1 0 5H5zM5 8h4.25a2.5 2.5 0 0 1 0 5H5z"
          />
        </Glyph>
      ),
    },
    {
      action: 'italic',
      shortcut: { key: 'i', shift: false, label: 'I' },
      icon: (
        <Glyph>
          <path d="M7.5 3H12M4 13h4.5M10 3 6 13" />
        </Glyph>
      ),
    },
    {
      action: 'strikethrough',
      shortcut: { key: 'x', shift: true, label: 'Shift+X' },
      icon: (
        <Glyph>
          <path d="M2.75 8h10.5M11 4.75C10.5 3.75 9.4 3 8 3 6.3 3 5 4 5 5.3c0 .8.4 1.4 1.1 1.8M5 11.25C5.5 12.25 6.6 13 8 13c1.7 0 3-1 3-2.3 0-.5-.15-.95-.45-1.3" />
        </Glyph>
      ),
    },
  ],
  [
    {
      action: 'quote',
      shortcut: { code: 'Period', shift: true, label: 'Shift+.' },
      icon: (
        <Glyph>
          <path d="M3 3.5v9M6.5 5h6.5M6.5 8h6.5M6.5 11h4" />
        </Glyph>
      ),
    },
    {
      action: 'code',
      shortcut: { key: 'e', shift: false, label: 'E' },
      icon: (
        <Glyph>
          <path d="M5.75 4.5 2.5 8l3.25 3.5M10.25 4.5 13.5 8l-3.25 3.5" />
        </Glyph>
      ),
    },
    {
      action: 'code-block',
      shortcut: null,
      icon: (
        <Glyph>
          <rect x="2" y="2.75" width="12" height="10.5" rx="1.75" />
          <path d="M6.25 6.25 4.75 8l1.5 1.75M9.75 6.25 11.25 8l-1.5 1.75" />
        </Glyph>
      ),
    },
    {
      action: 'link',
      shortcut: { key: 'k', shift: false, label: 'K' },
      icon: <LinkIcon className="size-4" />,
    },
  ],
  [
    {
      action: 'bulleted-list',
      shortcut: { code: 'Digit8', shift: true, label: 'Shift+8' },
      icon: (
        <Glyph>
          <path d="M6.5 4h6.5M6.5 8h6.5M6.5 12h6.5" />
          <path strokeWidth="2.2" d="M3.25 4h.01M3.25 8h.01M3.25 12h.01" />
        </Glyph>
      ),
    },
    {
      action: 'numbered-list',
      shortcut: { code: 'Digit7', shift: true, label: 'Shift+7' },
      icon: (
        <Glyph>
          <path d="M7 4h6M7 8h6M7 12h6" />
          <path
            strokeWidth="1.25"
            d="M2.75 3.25 3.75 2.75v3M2.5 10.25c.3-.5 1.9-.6 1.6.5L2.5 13h2"
          />
        </Glyph>
      ),
    },
    {
      action: 'task-list',
      shortcut: null,
      icon: (
        <Glyph>
          <rect x="2.25" y="2.75" width="3.5" height="3.5" rx=".75" />
          <path d="M2.5 11.25 3.6 12.4 5.75 10M8 4.5h5M8 11.25h5" />
        </Glyph>
      ),
    },
  ],
]

const SUGGESTION: ToolbarItem = {
  action: 'suggestion',
  shortcut: { key: 'g', shift: false, label: 'G' },
  icon: (
    <Glyph>
      <path d="M8 2.75v5M5.5 5.25h5M5.5 11.5h5" />
      <rect x="2.25" y="1.75" width="11.5" height="12.5" rx="2" />
    </Glyph>
  ),
}

const IMAGE: ToolbarItem = {
  action: 'image',
  shortcut: null,
  icon: (
    <Glyph>
      <rect x="2" y="2.75" width="12" height="10.5" rx="1.75" />
      <circle cx="5.75" cy="6.25" r="1.1" />
      <path d="m2.5 11.75 3.5-3.5 2.5 2.5 1.75-1.75 3.25 3.25" />
    </Glyph>
  ),
}

const ALL_ITEMS: readonly ToolbarItem[] = [...GROUPS.flat(), SUGGESTION]

const MODIFIER = IS_MAC ? '⌘' : 'Ctrl+'

export function shortcutText(shortcut: Shortcut): string {
  return IS_MAC ? `⌘${shortcut.label.replace('Shift+', '⇧')}` : `${MODIFIER}${shortcut.label}`
}

function tooltip(item: ToolbarItem, label: string): string {
  return item.shortcut === null ? label : `${label} (${shortcutText(item.shortcut)})`
}

/** The helper a key press asks for (Cmd on macOS, Ctrl elsewhere), or null. */
export function shortcutAction(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  withSuggestion: boolean,
): ToolbarAction | null {
  const primary = IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!primary || event.altKey) return null
  for (const item of ALL_ITEMS) {
    const shortcut = item.shortcut
    if (shortcut === null || shortcut.shift !== event.shiftKey) continue
    if (item.action === 'suggestion' && !withSuggestion) continue
    const matches =
      shortcut.code !== undefined
        ? event.code === shortcut.code
        : event.key.toLowerCase() === shortcut.key
    if (matches) return item.action
  }
  return null
}

const BUTTON =
  'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--azd-focus)] disabled:cursor-not-allowed disabled:opacity-50'

export function MarkdownToolbar({
  onAction,
  suggestion,
  image = false,
  disabled,
  label,
}: {
  onAction(action: ToolbarAction): void
  /** Offer "Suggest change" (right-side lines only). */
  suggestion: boolean
  /** Offer "Attach image". */
  image?: boolean
  disabled: boolean
  /** The toolbar's accessible name. */
  label: string
}) {
  const names = useT().review.toolbar
  const groups = [...GROUPS, ...(suggestion ? [[SUGGESTION]] : []), ...(image ? [[IMAGE]] : [])]
  const items = groups.flat()
  const [active, setActive] = useState(0)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (active + 1) % items.length
    else if (event.key === 'ArrowLeft') next = (active - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next === null) return
    event.preventDefault()
    setActive(next)
    buttons.current[next]?.focus()
  }
  let index = 0
  return (
    <div
      role="toolbar"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
      className="flex min-w-0 flex-wrap items-center gap-px"
      data-testid="markdown-toolbar"
    >
      {groups.map((group, groupIndex) => (
        <div key={group[0]?.action ?? groupIndex} className="flex items-center gap-px">
          {groupIndex > 0 && (
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-[var(--azd-border)]" />
          )}
          {group.map((item) => {
            const position = index++
            const isSuggestion = item.action === 'suggestion'
            return (
              <button
                key={item.action}
                ref={(element) => {
                  buttons.current[position] = element
                }}
                type="button"
                tabIndex={position === active ? 0 : -1}
                aria-label={names[item.action]}
                title={
                  item.action === 'image' ? names.imageTitle : tooltip(item, names[item.action])
                }
                {...(item.shortcut?.key === undefined
                  ? {}
                  : {
                      'aria-keyshortcuts': `${IS_MAC ? 'Meta' : 'Control'}+${item.shortcut.shift ? 'Shift+' : ''}${item.shortcut.key.toUpperCase()}`,
                    })}
                disabled={disabled}
                // Keep the focus (and selection) in the text field.
                onMouseDown={(event) => event.preventDefault()}
                onFocus={() => setActive(position)}
                onClick={() => onAction(item.action)}
                className={
                  isSuggestion
                    ? 'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--azd-focus)] disabled:cursor-not-allowed disabled:opacity-50'
                    : BUTTON
                }
                data-action={item.action}
              >
                {item.icon}
                {/* The word shows where there is room; the name is always there. */}
                {isSuggestion && <span className="hidden @[27rem]:inline">{names.suggestion}</span>}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
