// The quick switcher (Cmd/Ctrl+K, on every page): search the inbox's pull requests by
// title or id, or paste an Azure DevOps pull request URL to open it. A native modal
// dialog: focus stays inside, Esc closes it, focus returns to where it was.
import { parsePullRequestUrl, toAppPath } from '@azdiffs/azure-devops'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { trapTab } from '../../../components/focus-trap.ts'
import { PullRequestIcon, SearchIcon } from '../../../components/ui/icons.tsx'
import { useT } from '../../../i18n/index.ts'
import { createdRows, type InboxRow, reviewRows, rowPath, switcherRows } from '../inbox.ts'
import {
  createdByMeQuery,
  currentUserQuery,
  savedSettingsQuery,
  toReviewQuery,
} from '../queries.ts'

/** True for Cmd+K (macOS) or Ctrl+K, without other modifiers. */
export function isSwitcherShortcut(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k'
  )
}

/** The key press comes from a Markdown comment box (`data-markdown-editor`). */
function isMarkdownEditorTarget(event: KeyboardEvent): boolean {
  const target = event.composedPath()[0] ?? event.target
  return target instanceof Element && target.closest('[data-markdown-editor]') !== null
}

const IS_MAC = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform ?? '')

export const SWITCHER_SHORTCUT_LABEL = IS_MAC ? '⌘K' : 'Ctrl+K'

// The dialog's open state lives outside React so the top bar's button (anywhere in the
// page) and the global shortcut share it.
let switcherOpen = false
let switcherOpener: Element | null = null
const switcherListeners = new Set<() => void>()
function setSwitcherOpen(value: boolean): void {
  if (value && !switcherOpen) switcherOpener = document.activeElement
  switcherOpen = value
  for (const listener of switcherListeners) listener()
}
function subscribeSwitcher(listener: () => void): () => void {
  switcherListeners.add(listener)
  return () => switcherListeners.delete(listener)
}

/** Opens the quick switcher (the top bar's search button). */
export function openQuickSwitcher(): void {
  setSwitcherOpen(true)
}

/** The top bar's button for the switcher. */
export function QuickSwitcherButton() {
  const t = useT()
  return (
    <button
      type="button"
      aria-label={t.inbox.switcher.title}
      title={t.inbox.switcher.buttonTitle(SWITCHER_SHORTCUT_LABEL)}
      aria-keyshortcuts="Meta+K Control+K"
      onClick={openQuickSwitcher}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] border border-border bg-raised px-2 text-xs text-muted hover:border-border-strong hover:text-fg"
      data-testid="quick-switcher-button"
    >
      <SearchIcon className="size-3.5" />
      <kbd className="font-sans tabular-nums">{SWITCHER_SHORTCUT_LABEL}</kbd>
    </button>
  )
}

/** The global shortcut and the dialog (mounted only while open). Rendered once, at the root. */
export function QuickSwitcher() {
  const open = useSyncExternalStore(subscribeSwitcher, () => switcherOpen)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSwitcherShortcut(event) || event.repeat) return
      // In a comment box Cmd/Ctrl+K makes a link (the composer's own shortcut).
      if (isMarkdownEditorTarget(event)) return
      event.preventDefault()
      event.stopPropagation()
      setSwitcherOpen(!switcherOpen)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const close = useCallback(() => {
    setSwitcherOpen(false)
    const previous = switcherOpener
    switcherOpener = null
    // After the dialog is gone: put focus back where it was.
    window.setTimeout(() => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }, 0)
  }, [])

  return open ? <SwitcherDialog onClose={close} /> : null
}

interface Option {
  id: string
  href: string
  title: string
  detail: string
}

function useSwitcherRows(query: string): { rows: InboxRow[]; loading: boolean } {
  const settings = useQuery(savedSettingsQuery())
  const organizations = settings.data?.organizations ?? []
  const users = useQueries({
    queries: organizations.map((organization) => currentUserQuery(organization.name)),
  })
  const userIds = organizations.map((_, index) => users[index]?.data?.id)
  // The inbox's own queries (saved default project), so both share one cache.
  const reviews = useQueries({
    queries: organizations.map((organization, index) => ({
      ...toReviewQuery(organization.name, organization.project, userIds[index] ?? ''),
      enabled: userIds[index] !== undefined,
    })),
  })
  const created = useQueries({
    queries: organizations.map((organization, index) => ({
      ...createdByMeQuery(organization.name, organization.project, userIds[index] ?? ''),
      enabled: userIds[index] !== undefined,
    })),
  })
  const loading =
    settings.isPending ||
    users.some((user) => user.isPending && user.fetchStatus === 'fetching') ||
    [...reviews, ...created].some((list) => list.isPending && list.fetchStatus === 'fetching')
  const version = [...reviews, ...created].map((list) => list.dataUpdatedAt).join(',')
  const names = organizations.map((organization) => organization.name).join(',')
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` and `names` stand for the query results.
  const rows = useMemo(
    () =>
      switcherRows(
        organizations.flatMap((organization, index) => [
          reviewRows(organization.name, reviews[index]?.data?.items ?? []),
          createdRows(organization.name, created[index]?.data?.items ?? []),
        ]),
        query,
      ),
    [version, names, query],
  )
  return { rows, loading }
}

function SwitcherDialog({ onClose }: { onClose(): void }) {
  const t = useT()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listId = useId()
  const titleId = useId()
  const { rows, loading } = useSwitcherRows(query)

  useEffect(() => {
    const element = dialog.current
    if (element !== null && !element.open) element.showModal()
    input.current?.focus()
  }, [])

  const pasted = parsePullRequestUrl(query)
  const options = useMemo<Option[]>(() => {
    const list: Option[] = []
    if (pasted !== null) {
      list.push({
        id: 'url',
        href: toAppPath(pasted),
        title: t.inbox.switcher.openById(pasted.pullRequestId),
        detail: `${pasted.organization} / ${pasted.project} / ${pasted.repository}`,
      })
    }
    for (const row of rows) {
      const pr = row.pullRequest
      list.push({
        id: `${row.organization}/${pr.repository.id}/${pr.pullRequestId}`,
        href: rowPath(row),
        title: pr.title,
        detail: `${row.organization} / ${pr.repository.name} #${pr.pullRequestId}`,
      })
    }
    return list
  }, [pasted, rows, t])
  const current = Math.min(active, Math.max(0, options.length - 1))

  const open = (option: Option | undefined) => {
    if (option === undefined) return
    onClose()
    void navigate({ href: option.href })
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (options.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + options.length) % options.length)
    } else if (event.key === 'Home' && event.ctrlKey) {
      setActive(0)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      open(options[current])
    }
  }

  const optionId = (index: number) => `${listId}-option-${index}`
  let hint: string | null = null
  if (options.length === 0) {
    if (query.trim().length === 0) {
      hint = loading ? t.inbox.switcher.loading : t.inbox.switcher.emptyHint
    } else {
      hint = loading ? t.inbox.switcher.loading : t.inbox.switcher.noMatch
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => {
        // A press on the backdrop (the dialog element itself, outside its box) closes it.
        if (event.target === dialog.current) onClose()
      }}
      aria-labelledby={titleId}
      onKeyDown={trapTab}
      className="mx-auto mt-[14vh] w-[min(38rem,calc(100vw-2rem))] overflow-hidden rounded-[12px] border border-border bg-surface p-0 text-fg shadow-[var(--azd-shadow)] backdrop:bg-black/50"
      data-testid="quick-switcher"
    >
      <h2 id={titleId} className="sr-only">
        {t.inbox.switcher.title}
      </h2>
      <div className="flex items-center gap-2 border-b border-border px-3.5">
        <SearchIcon className="size-4 text-muted" />
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={options.length > 0 ? optionId(current) : undefined}
          aria-label={t.inbox.switcher.inputLabel}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          placeholder={t.inbox.switcher.placeholder}
          autoComplete="off"
          spellCheck={false}
          className="h-12 w-full bg-transparent text-[15px] text-fg placeholder:text-muted focus:outline-none"
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={t.inbox.switcher.listLabel}
        className="azd-scrollbar max-h-[50vh] overflow-auto p-1.5"
      >
        {options.map((option, index) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox input handles the keys.
          <div
            key={option.id}
            id={optionId(index)}
            role="option"
            tabIndex={-1}
            aria-selected={index === current}
            onMouseMove={() => setActive(index)}
            onClick={() => open(option)}
            className="flex cursor-pointer items-start gap-2.5 rounded-[8px] px-2.5 py-2 aria-selected:bg-[var(--azd-selected)]"
            data-testid="quick-switcher-option"
          >
            <PullRequestIcon className="mt-0.5 size-4 text-added" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-fg">{option.title}</span>
              <span className="block truncate text-xs text-muted">{option.detail}</span>
            </span>
          </div>
        ))}
      </div>
      {hint !== null && (
        <p className="px-4 pt-1 pb-4 text-[13px] text-muted" role="status">
          {hint}
        </p>
      )}
      <p className="flex gap-4 border-t border-border px-4 py-2 text-xs text-muted">
        <span>{t.inbox.switcher.move('↑↓')}</span>
        <span>{t.inbox.switcher.open('Enter')}</span>
        <span>{t.inbox.switcher.close('Esc')}</span>
      </p>
    </dialog>
  )
}
